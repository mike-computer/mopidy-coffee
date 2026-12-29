# Design

## Context

See proposal.md for the motivation. The rules under "Architecture" in `CLAUDE.md` and the design of `add-app-foundation` are binding: only `bridge.py` waits on Mopidy, everything else runs on the IOLoop.

### Evidence

Read in the installed source (Mopidy 4.0.5, Pykka 4.6.0, Tornado 6.6.2, mopidy-youtube 4.0.4, mopidy-local 4.0.1, mopidy-spotify 5.0.1). Measured with a complete throwaway prototype of this design on real actors, on a dev Mopidy with YouTube and mopidy-local (generated library of 20,000 tracks), and through nginx 1.31.11, Caddy and Chromium. Spotify was only read, because it needs an account.

| # | Finding | Consequence |
| --- | --- | --- |
| E1 | One backend stuck in 2 s searches with more waiting: a fast source answered in 0.05 s; volume, state, next and playing another source's track took about 1 ms or less; 200 requests for the version took at most 2 ms each; the event loop stalled for 2 to 8 ms at worst | The structure works. Named tests keep it so |
| E2 | `core.playback.play` calls `backend.playback.change_track(...).get()` and then `play().get()`. A waiting search that is sent when the running one ends lands between the two. Playing a track (0.3 s to translate) of a backend in the middle of a 1 s search took **2.2 s** instead of 1.2 s. A test for the order of calls failed in 6 of 12 runs without this wait and in none of 12 with it | Before each call, wait until nobody else uses the backend (decision 1) |
| E3 | The base `LibraryProvider.search` returns `None`. mopidy-youtube also returns `None` for a query it does not support, and an **empty** `SearchResult` when YouTube cannot be reached. mopidy-spotify returns an empty one when it is offline | `None` does not mean "not supported": look for an overridden method. Never cache empty answers. A dead YouTube looks like "nothing found"; nobody can tell |
| E4 | `actor_ref.ask(ProxyGetAttr(attr_path=("library",)), block=False)` returns the provider object. `type(provider).search is LibraryProvider.search` tells whether it is overridden. `uri_schemes` may be set on the instance (mopidy-tidal, mopidy-bandcamp), so ask the actor | `describe_library` |
| E5 | mopidy-local: `any` returns the first 100 matching tracks in database order, whole words only, accents and non-ASCII case matter. "queen" returned 100 tracks and **none** by the artist Queen, also with `{"artist": ["queen"]}`. "mua" found nothing | One search is not enough for sources that return only tracks (decision 3) |
| E6 | mopidy-local `get_distinct("track_name")`, `("artist")`, `("album")`: 11 ms for 20,000 tracks, 48 ms for 100,000. Folding 15,000 names 14 ms, matching 1 ms. `search({"artist": [name]}, exact=True)` 0.2 ms | Match names ourselves, then search for the originals exactly |
| E7 | `get_distinct("track_name")` returns an empty set at once in mopidy-youtube (default) and mopidy-spotify, while Spotify's `artist` and `album` load all playlists | Ask for the titles first and stop if there are none |
| E8 | mopidy-local raises on an unpaired `"`, `(`, and capital `OR`, `NEAR` at the end | Clean the text |
| E9 | mopidy-youtube: search 0.5 to 2.9 s, once 7.4 s. Albums are playlists. Tracks name their artist `"Queen Official (Channel)"` with a URI, playlists `"Queen Official"` without one, several artists become one name without URI. The placeholder album `YouTube Playlist` has no URI | Decision 3 |
| E10 | mopidy-youtube `browse` of a channel answers in 0.3 s but then loads every playlist in the background: opening a playlist right after took **9 to 20 s** instead of 0.6 to 1.0 s, and the backend is busy all that time | Do not browse YouTube artists |
| E11 | mopidy-youtube `lookup` of something it cannot find returns `Track(uri="youtube:video:unknown")`. It does not know `/shorts/` links. A `watch` link with `list=` opens the list | Drop that track, translate links ourselves |
| E12 | mopidy-spotify: `lookup_many` of an artist loads all albums with all tracks; `browse` returns top tracks and albums as refs, albums named `"Artist - Album"`. mopidy-local `lookup` of an album returns database order | Decision 4 |
| E13 | A POST answered with chunks of `application/x-ndjson` reached Chromium's `fetch` 1 ms after sending, and each later chunk at once: directly, through nginx with default settings, with `gzip on; gzip_types *`, and through Caddy with `encode`. Closing the client connection closed ours through nginx too, and the waiting search was never sent | HTTP streaming needs no proxy setup |
| E14 | Chromium with one event stream and four open searches still sent a request; with five it blocked | A page uses two of six connections (decision 2) |
| E15 | 100 tracks with artist and album take 410 KB as Mopidy models. A result message is 5 to 17 KB and takes 2 ms to build | Limit the cache by items; build off the loop |

## Goals / Non-Goals

**Goals:** cancel what was not sent, never block others, one result shape. **Non-Goals:** a search index of our own, ranking across sources, paging, interrupting a running call (impossible, see "What cannot be avoided").

## Modules and shared helpers

| Module | Contents |
| --- | --- |
| `bridge.py` (added) | `Library`, `find_backends()`, `describe_library()`, `in_turn()`, `let_others_finish()`. `ActorLane.call` accepts `max_wait=None` |
| `sources.py` | `Source` (one backend: queue, sharing, cache) and `Sources` (all of them). **Every later library call must go through `Source.ask`** |
| `results.py` | Pure functions: `Answer`, `Found`, `fold`, `rank`, merging, `make_search_rows`, `make_rows` |
| `search.py` | `clean(text)` and `Question`: which calls answer a search, an opened artist or album, a link |
| `links.py` | `to_uri(text) -> str \| None` |
| `search_api.py` | `SearchHandler`, `OpenHandler` |
| `api.py` (changed) | New `StreamHandler(ApiHandler)` with `send(text)`, taken out of `EventsHandler`, which then uses it. `read_body` moves from `CommandHandler` to `ApiHandler` |
| `state.py` (changed) | `make_track_row(track)` and `names_of(artists)`, taken out of `make_entry`, whose output stays the same |

## Decisions

### 1. One queue per backend

`Source` owns the queue; its `ActorLane` never holds more than one call. This code passed the experiments above:

```python
class _Call:
    def __init__(self, send: Callable[[], MopidyFuture[Any]]) -> None:
        self.send = send
        self.started: asyncio.Future[None] = asyncio.Future()
        self.answer: asyncio.Future[Any] = asyncio.Future()
        self.callers = 0

class Source:
    # self._calls: dict[key, _Call], waiting or running
    # self._waiting: OrderedDict[key, _Call]; self._worker: Task | None
    async def ask[T](self, key: Hashable, send: Callable[[], MopidyFuture[T]],
                     report_waiting: Callable[[bool], None]) -> T:
        cached = self._cache.get((self.id, key))
        if cached is not None:
            return cached
        call = self._calls.get(key)
        if call is None:
            if len(self._waiting) >= MAX_WAITING:
                raise SourceOverloaded
            call = self._calls[key] = self._waiting[key] = _Call(send)
            if self._worker is None:
                self._worker = asyncio.create_task(self._work())
        call.callers += 1
        try:
            await asyncio.wait([call.started], timeout=0.3)
            if not call.started.done():
                report_waiting(True)
                await asyncio.shield(call.started)
                report_waiting(False)
            return await asyncio.shield(call.answer)
        finally:
            call.callers -= 1
            if not call.callers and not call.started.done():
                del self._calls[key], self._waiting[key]

    async def _work(self) -> None:
        try:
            while self._waiting:
                with suppress(Exception):  # The call itself will say what is wrong.
                    await self._lane.call(
                        lambda: let_others_finish(self.library.backend), None
                    )
                if self._waiting:  # Its callers may have left meanwhile.
                    await self._run(*self._waiting.popitem(last=False))
        finally:
            self._worker = None

    async def _run(self, key: Hashable, call: _Call) -> None:
        call.started.set_result(None)
        try:
            answer = await self._lane.call(call.send, None)
        except Exception as error:
            call.answer.set_exception(error)
            call.answer.exception()  # Perhaps nobody waits for it any more.
        else:
            call.answer.set_result(answer)
            if answer:
                with suppress(ValueError):  # Larger than the whole cache.
                    self._cache[self.id, key] = answer
        finally:
            del self._calls[key]
```

Whatever `send` returns must have a length and be falsy when empty: an `Answer` or a list, made with `.map(...)`. Give callers the answer before caching it, so that a mistake in the cache cannot leave them waiting.

| Question | Decision | Alternative |
| --- | --- | --- |
| Fairness | First come, first served. A session has at most one current search text and one opened item, so nobody can fill the queue. A search that needs several calls joins the end again for each | Round robin between sessions: the same order in practice, with more state |
| Session | A random `session` text that the page makes when it loads and sends with each request. It only groups requests and protects nothing | A cookie: shared by all tabs, so two tabs would replace each other's search. The IP address: a whole party can share one |
| Replacing | A new search stops the session's other searches **with a different text**. The same text runs alongside and shares the calls, so retrying one source does not stop the rest. The same rule holds separately for opened items | A request id and a cancel endpoint: a second way to do what closing the connection does |
| Why both abort and replace | A phone that loses its network does not close the connection. Its next search still replaces the old one | |
| Sharing | By source and call, not by whole search, so opening an artist reuses the calls of a search | |
| Time limit | One limit of 20 s per source and request, waiting included. Spotify's own limit is 10 s per web request; nginx cuts silent streams after 60 s | A limit per call: a user could wait several times as long |
| The slot after a timeout | Stays taken until the backend answers. The late answer goes into the cache, so the retry gets it at once | Dropping it: a source that needs 25 s could never answer |
| Limit on waiting work | 100 calls per source; the next one fails at once. Bounds memory if a script floods the server | |
| What a waiting user is told | After 0.3 s in the queue `waiting: true`, then `waiting: false` when the call is sent | The position in the queue: changes with every cancelled search and tells nothing about time |

**Playback goes first (E2).** Before each call the worker asks the backend for a `ping()`. If the answer takes longer than 10 ms, somebody else was using it: pause 50 ms, so that core can send its next call, and ask again. After 20 rounds the call is sent anyway. An idle backend costs less than 0.5 ms. While this goes on, waiting calls can still be dropped. It also protects MPD, Iris and the change to the next track. In `bridge.py`:

```python
QUIET, PAUSE, ROUNDS = 0.01, 0.05, 20

def let_others_finish(backend: BackendProxy) -> MopidyFuture[bool]:
    asked = time.monotonic()

    def settle(answer: bool) -> bool:  # Runs in the lane's thread.
        nonlocal asked
        for _ in range(ROUNDS):
            if time.monotonic() - asked < QUIET:
                break
            time.sleep(PAUSE)
            asked = time.monotonic()
            answer = backend.ping().get()
        return answer

    return backend.ping().map(settle)
```

*Alternative:* pause searching while one of our own commands runs. That stops all sources whenever core is blocked, and does not see other clients.

`in_turn(sends)` sends several messages in one lane call, each after the previous answer, so the mailbox is never filled:

```python
def in_turn[T](sends: Sequence[Callable[[], MopidyFuture[T]]]) -> MopidyFuture[list[T]]:
    first, *rest = sends
    return first().map(lambda answer: [answer, *(send().get() for send in rest)])
```

**Finding the backends.** `Sources.start` runs as an IOLoop callback next to `hub.start`. For each actor of `pykka.ActorRegistry.get_by_class(Backend)` it makes a lane and asks for `describe_library`:

```python
METHODS = ("browse", "get_distinct", "lookup", "lookup_many", "search")

@dataclass(frozen=True)
class Library:
    schemes: tuple[str, ...]
    name: str                 # of the root directory, else the first scheme
    methods: frozenset[str]   # those that the backend overrides
    backend: BackendProxy

    @property
    def calls(self) -> LibraryProviderProxy:
        return self.backend.library

def describe_library(backend: BackendProxy) -> MopidyFuture[Library | None]:
    provider = backend.actor_ref.ask(ProxyGetAttr(attr_path=("library",)), block=False)

    def describe(answers: Any) -> Library | None:
        schemes, library = answers
        if library is None or not schemes:
            return None
        root = library.root_directory
        methods = frozenset(
            name
            for name in METHODS
            if getattr(type(library), name) is not getattr(LibraryProvider, name)
        )
        name = (root and root.name) or schemes[0]
        return Library(tuple(schemes), name, methods, backend)

    return backend.uri_schemes.join(provider).map(describe)
```

Core has asked every backend similar questions before the web server starts, so they do answer then. A request waits up to 5 s for this at most. Sources are sorted by `id`, the first scheme.

### 2. The API

`POST api/search` with `{"session": "k3f9", "text": "mua", "sources": ["youtube"]}`. `sources` is optional and used for a retry. `POST api/open` with `{"session": "k3f9", "source": "local", "type": "artist" | "album", "uri": "local:artist:1" | null, "name": "Queen"}`. `name` is needed for artists.

Limits: `session` 64 characters, all other texts 2,000, body 1 MiB as everywhere.

| Failure | Response |
| --- | --- |
| Other website, wrong content type, too large | 403, 415, 413 as in `api-requests` |
| Invalid field (see spec) | 400 `invalid_request` |
| Anything after the first message | A status in the stream; the HTTP status is already 200 |

The answer is `application/x-ndjson`, one JSON object per line, with `X-Accel-Buffering: no`:

```jsonc
{"type": "start", "link": false, "sources": [
  {"id": "file", "name": "Files", "status": "not_supported"},
  {"id": "local", "name": "Local media", "status": "searching"},
  {"id": "youtube", "name": "YouTube", "status": "searching"}]}
{"type": "source", "id": "youtube", "status": "searching", "waiting": true}   // only when busy
{"type": "source", "id": "local", "status": "done",      // or "failed", "timed_out"; always final
  "tracks":  [{"uri": "local:track:1", "title": "Mưa Hồng", "artists": ["A"], "album": "B", "lengthMs": 200000}],
  "artists": [{"uri": "local:artist:1", "name": "A"}],   // "uri" may be null: open it by name
  "albums":  [{"uri": "local:album:1", "name": "B", "artists": ["A"], "trackCount": 12}]} // or null
{"type": "end", "reason": "complete"}                    // or "replaced"
```

- **First byte.** `start` is written before any source is asked. `link` lets the UI say "nothing found at this link". `api/open` sends it as `false`.
- **Order.** One final message per source, in the order in which they finish. Between them only `waiting` messages.
- **End.** Without `end` the connection was cut and the results are incomplete.
- **Partial results.** `timed_out` and `failed` carry what the source had already given.
- **No pings.** The stream lasts 20 s at most.
- **Disconnect.** `on_connection_close` cancels the work; `Source.ask` drops calls that were not sent.
- **Slow clients.** `send()` waits until the client has taken the message, at most `SEND_LIMIT` (30 s), then closes. A stream has at most four messages per source, so nothing grows.
- **Connections.** A page has one event stream and one search or opened item, so four of six stay free (E14). `add-search-ui` must abort the old request before it sends a new one, and `add-covers` must not load more than two slow images at once.

*Alternatives:* `text/event-stream` as an answer to POST works too, but `EventSource` cannot send a body, so its framing would only add parsing. Sending results through the push connection saves a connection, but needs routing to one client, loses results on each reconnect, and mixes a private search into shared state. A GET with the text in the URL would let any website start searches, because `Origin` is not checked for GET.

The handlers run one task per source. Each puts messages into an `asyncio.Queue`; the handler writes them:

- The status of a source: `asyncio.timeout(ANSWER_LIMIT)` as `limit` around the question. On an exception it is `timed_out` if `limit.expired()`, else `failed`; a backend may raise `TimeoutError` itself.
- Add a done callback to the work task that puts `None` into the queue, which ends the stream. Otherwise a bug in rendering would leave the client waiting.
- Render with `asyncio.to_thread`.
- Active requests are kept in a dict by `(session, "search" or "open")`, and removed in `finally`.

### 3. From a backend's answer to rows

`Question.search(text)` for one source, each step through `Source.ask`:

1. `search(query={"any": [text]}, uris=None, exact=False)`, as core calls it. Anything but a `SearchResult` counts as failed. If there are artists or albums in it, or `get_distinct` is not overridden: done.
2. `get_distinct("track_name", None)`; stop if empty (E7). Then `"artist"` and `"album"`. The answers are lists of `(folded, original)` pairs, made in the lane's thread and cached like everything else.
3. The best 20 titles, 5 artists and 5 albums with a rank below 3 (below) become `search({field: [original]}, exact=True)` calls, sent as one `in_turn` and merged to at most 500 tracks.

A failure in step 2 or 3 is logged at `debug`, and the source is `done` with the results of step 1. Together the steps took 5 to 55 ms for 20,000 tracks.

*Alternative for 2 and 3:* `{"artist": [text]}` and `{"album": [text]}` searches. They miss the same names (E5) and YouTube ignores them. *Alternative:* leave out steps 2 and 3. Then "mua finds Mưa" from the roadmap fails for local files, and so does finding an artist by name.

**Cleaning the text** for backends and as cache key: NFC, lower case (which also disarms `OR`, E8), parentheses to spaces, quotes removed if their number is odd, spaces collapsed. If `fold` of that is empty, the request is invalid.

**`fold(text)`** for matching: `casefold`, NFKD, drop combining characters, map letters that do not decompose (`đ ø ł æ œ` to `d o l ae oe`), every run of `\W` to one space. If nothing is left, keep the text without that last step ("!!!" is a band).

**`rank(query, name, context)`**, all folded:

| Rank | Match |
| --- | --- |
| 0 | Equal |
| 1 | Name starts with the query. Also a track whose artist's name equals it |
| 2 | Every word of the query starts a word of the name |
| 3 | The same, with the context: artists and album for a track, artists for an album |
| 4 | Anything else the source returned |

Sorting is stable, so the source's order decides between equals. *Alternative:* a fuzzy matching library such as RapidFuzz (compiled) gives scores that are hard to predict, and the sources have done the fuzzy part.

| Case | Rule |
| --- | --- |
| Only tracks (mopidy-local) | Artists: the tracks' artists with a rank below 3. Albums: the tracks' albums with a rank below 4. An album without artists gets those of the track. Only for a type that the source did not return itself, so YouTube gets derived artists beside its own playlists |
| Playlists as albums | Kept as they are; the source calls them albums |
| Duplicate tracks | Merge by URI, then by folded title, folded artists and whole seconds of length if all three are known. The first one stays |
| Duplicate artists | Merge by URI. One without a URI is dropped if another has the same folded name |
| Duplicate albums | Merge by URI only. Two editions of an album have different songs |
| Missing metadata | Title from the URI as in the queue; artists without a name and albums without a name or URI are left out |
| Limits | 100 tracks, 50 artists, 50 albums, cut after ordering; 500 tracks for an album or link |

### 4. Opening artists, albums and links

| What | Calls | A backend without support |
| --- | --- | --- |
| Album | `lookup_many([uri])`. Sort by disc and track number if every track has a number | Neither `lookup` nor `lookup_many` overridden: `not_supported` |
| Artist | `browse(uri)`: track refs (at most 25) are looked up with one `lookup_many`, album and playlist refs become albums. Then the search of decision 3 for the name, keeping what is by the artist: same URI, or same folded name without YouTube's suffix ` (Channel)`. Refs and derived albums with one URI are merged, keeping the details of the derived one | Without `browse`, or without a URI, only the search. Neither: `not_supported` |
| Artist on YouTube | Only the search, because of E10. One constant in `search.py` names the schemes `youtube:` and `yt:` and says why | |
| URI or link | `lookup_many([uri])`. If the second part of the URI is `artist` or `channel`: `browse` as above without the search, and `lookup_many` only if that finds nothing | No owner: `start` without sources, then `end` |

- Album refs named `"<artist> - <album>"` lose the prefix if it is the opened artist (E12).
- `lookup_many` exists on every backend; the base class calls `lookup` for each URI. Use `result.get(uri) or ()`, and drop `youtube:video:unknown`.

*Alternative for artists:* `lookup_many([artist])` alone. On Spotify it loads every album, which keeps the backend and its playback busy (E12).

**`to_uri(text)`.** Only if the whole text matches `[a-zA-Z][a-zA-Z0-9+.-]*:\S+`. Hosts are compared exactly, after removing `www.` or `m.`:

| Address | URI |
| --- | --- |
| `youtu.be/ID`, `youtube.com` or `music.youtube.com` with `/watch?v=ID` (`list` is ignored), `/shorts/ID`, `/live/ID`, `/embed/ID` | `youtube:video:ID`, ID is 11 of `[A-Za-z0-9_-]` |
| `/playlist?list=ID`, `/channel/ID` | `youtube:playlist:ID`, `youtube:channel:ID` |
| `open.spotify.com[/intl-xx]/(track\|album\|artist\|playlist)/ID` | `spotify:<type>:ID` |
| Anything else on these hosts | `youtube:` or `spotify:`, which finds nothing. Otherwise Mopidy's stream backend would scan a web page |
| Other web addresses | Unchanged; the backend for `http` streams answers |

A URI whose scheme no source owns is ordinary text ("AC:DC"), unless the text was a web address. *Alternative:* ask every backend with `{"uri": [link]}`: mopidy-local searches for the words in it, and YouTube returns its "unknown" track.

### 5. Cache

`cachetools.TTLCache(maxsize=5000, ttl=300, getsizeof=weigh)`, one for all sources, read and written only on the IOLoop.

- **Key:** source id, kind of call and its arguments: `("search", "any", text)`, `("names", text)`, `("distinct", field)`, `("lookup", uris)`, `("browse", uri)`.
- **Size:** one unit per track, artist or album (about 4 KB, E15), one per 30 names; about 20 MB at most. A larger answer raises `ValueError` and is not kept.
- **Time:** 5 minutes. A party repeats searches within minutes; a rescanned library shows up soon.
- **Never kept:** exceptions, and anything empty (E3), so `Answer` needs `__bool__`.

*Alternative:* an `OrderedDict` with times and weights is about 30 lines that we would have to test. `functools.lru_cache` has neither time nor weight. A cache per source would need a size for each.

### 6. Sharing the backend with covers later

`add-covers` must use the same `Source`, because an actor does one thing at a time. It adds a parameter `background: bool` to `ask` and a second `OrderedDict` that `_work` takes from only when `_waiting` is empty. A call that is already waiting in the background moves to the front queue when a search asks for the same key. A running call cannot be interrupted, so the longest wait that covers can cause is one batch: at most 10 URIs per `get_images` call. Nothing of this is built here, because it would be unused.

*Alternative:* a time limit or a pause for covers while people search. The order of the queues already does that.

## Where every wait on Mopidy happens

| Wait | Thread | Limit for the user | Cannot stall |
| --- | --- | --- | --- |
| Library calls, `ping`, `get_distinct` | The lane of that backend, one thread each | 20 s per request | The IOLoop, which awaits; core, which is not involved; other backends, which have their own lane |
| `describe_library` | The lane of that backend | 5 s, then the sources known so far | The same |
| Folding names | The lane's thread, inside `Future.map` | 20 s | The IOLoop |
| Matching names, making rows | `asyncio.to_thread`, no Mopidy call | none needed | The IOLoop |
| Sending to a client | none: `await flush()` | 30 s | Other clients |

The lane itself waits without a limit (`max_wait=None`), as `CLAUDE.md` demands: the slot is taken until the backend answers.

### What cannot be avoided

- **Playing a track of a backend that is searching waits for that one call**, 0.5 to 3 s on YouTube, and core with all its commands waits too, because core calls the backend and blocks. The same happens when a song ends and the next one is from that backend. Only Mopidy can change this. Waiting searches do not add to it.
- Other clients that search through core still block it.
- An unreachable YouTube or Spotify is `done` with no results, not `failed` (E3).

## Failure modes

| Failure | Expected outcome |
| --- | --- |
| Backend slow | `waiting`, or `searching` until 20 s, then `timed_out`. Others are not affected. The late answer is cached |
| Backend never answers | Its slot and one thread stay taken. Every search ends after 20 s, other sources work |
| Backend raises or returns `None` | `failed`, logged as a warning that names the source. A retry asks again |
| Backend hides its failure | `done` without results, not cached |
| Backend stopped | `ActorDeadError` at once: `failed` |
| Backend missing | Not listed. Its links find nothing |
| Search, lookup or browse not supported | `not_supported`, not asked |
| Backend fails while its names are read | `done` with the results of the plain search |
| Core busy or stopped | Search does not need core and works |
| IOLoop blocked by another extension | Nothing arrives until it ends; then the stream continues |
| Client disconnects | Waiting calls that nobody shares are dropped; a running one finishes and is cached |
| Client reads slowly or stops | Disconnected after 30 s |
| Push connection lost | Independent; a running search continues |
| Page reloaded | The old connection closes; the new page has a new session |
| Same session searches twice | The older stream ends as `replaced` |
| Many sessions, one slow source | First come, first served; those beyond 20 s time out and are never sent |
| Flood of requests | 100 waiting calls per source, then `failed` |
| No sources at all | `start` with an empty list, then `end` |
| Empty or partial results | Empty lists; `timed_out` with what is there |
| Bug while making rows | The stream ends without `end`; the exception is logged |

## Tests that prove the isolation

All on a real `Core` and real actors, with `Gate` from `tests/fakes.py` instead of sleeping:

- `test_a_slow_source_delays_neither_other_sources_nor_core_nor_the_web_server` and `test_a_track_of_another_source_starts_while_a_source_is_stuck` in `tests/test_search_api.py`, over HTTP: everything is checked **before** the gate opens.
- `test_playback_goes_before_waiting_searches` in `tests/test_sources.py`: the order of calls that the backend records.

## Risks / Trade-offs

- [The first search after a start finds nothing on Spotify and would load all playlists for their names] → Titles are asked first, which Spotify answers with nothing at once (E7).
- [A backend with a slow `get_distinct` for titles, such as mopidy-tidal's favourites] → Only used if it named no artists or albums, and cached.
- [`ping` is a guess about who uses the backend] → Wrong guesses cost 50 ms or one search's length, never correctness.
- [Merging by title, artists and length hides a second recording of the same length] → Rare, and both would sound the same to most.
- [Rules for YouTube in shared code] → Three constants with comments, each with evidence above. No backend is required to exist.

## Handed over to `add-search-ui`

One `session` per page load. Abort before sending again. Hide `not_supported` sources. Offer a retry for `failed`, `timed_out`, and perhaps for an empty source. Ignore everything after an abort, and treat a missing `end` as a lost connection.

## Handed over to `add-queue`

`core.tracklist.add(uris=...)` looks the URIs up inside core and blocks it, up to 20 s for a YouTube playlist (E10). Look up through `Source.ask` first, which also fills the backend's own cache.

## Migration Plan

Nothing is released. `add-app-foundation` must be merged first.
