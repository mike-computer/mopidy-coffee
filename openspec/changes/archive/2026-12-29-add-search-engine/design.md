# Design

## Context

The rules under "Architecture" in `CLAUDE.md` and the merged foundation are binding: only `bridge.py` waits on Mopidy, everything else runs on the IOLoop.

### Evidence

Read in the installed source (Mopidy 4.0.5, Pykka 4.6.0, Tornado 6.6.2, mopidy-youtube 4.0.4, mopidy-local 4.0.1, mopidy-spotify 5.0.1). Measured with throwaway prototypes on a real `Core`, on a dev Mopidy with YouTube and mopidy-local (20,000 generated tracks), and through nginx, Caddy and Chromium. The code below was run on top of the merged foundation and passes ruff and ty. Spotify was only read, because it needs an account.

| # | Finding | Consequence |
| --- | --- | --- |
| E1 | With one backend stuck in 2 s searches, a fast source answered in 0.05 s and volume, state and next in about 1 ms; the event loop stalled for at most 8 ms | The structure works |
| E2 | `core.playback.play` calls `change_track(...).get()` and then `play().get()` on the backend. A waiting search sent in between delays the song. If translating the track took 5 ms or more, that happened in 120 of 120 runs without a guard and in 0 of 120 with it. Below that the guard can miss: 1 of 40 runs here, 6 of 80 in review | Before each call, let others finish (decision 1) |
| E3 | Another client keeps the backend busy with 0.5 s calls: our search waited 0.9 s with one check, but 11 s with one repeated until the backend is quiet | Check once |
| E4 | The base `LibraryProvider.search` returns `None`. mopidy-youtube also returns `None` for a query it does not support, and an **empty** `SearchResult` when YouTube cannot be reached; mopidy-spotify too when offline | "Not supported" means: the method is not overridden. Never cache empty answers |
| E5 | `actor_ref.ask(ProxyGetAttr(attr_path=("library",)), block=False)` returns the provider object. `uri_schemes` may be set on the instance (mopidy-tidal), so ask the actor | `describe_library` |
| E6 | mopidy-local: `any` returns the first 100 matching tracks in database order, whole words only; accents and non-ASCII case matter. "queen" returned 100 tracks and **none** by Queen, also with `{"artist": ["queen"]}`. "mua" found nothing | One search is not enough for sources that return only tracks (decision 3) |
| E7 | mopidy-local `get_distinct` for `track_name`, `artist`, `album`: 11 ms for 20,000 tracks. `search({"artist": [name]}, exact=True)` 0.2 ms. Folding 100,000 names 0.3 s | Match names ourselves, then search for the originals exactly |
| E8 | `get_distinct("track_name")` returns an empty set at once in mopidy-youtube and mopidy-spotify, while Spotify's `artist` and `album` load all playlists | Ask for the titles first and stop if there are none |
| E9 | SQLite raises on an unpaired `"`, on parentheses, and on capital `NOT`, `AND`, `OR` at the end | Clean the text |
| E10 | mopidy-youtube: search 0.5 to 2.9 s, once 7.4 s. Albums are playlists. Tracks name their artist `"Queen Official (Channel)"` with a URI, playlists `"Queen Official"` without one. The placeholder album `YouTube Playlist` has no URI | Decision 3 |
| E11 | mopidy-youtube `browse` of a channel answers in 0.3 s, then loads every playlist in the background: the next playlist took 2.17 s instead of 0.25 s, and 9 to 20 s in other runs. `lookup` of a channel waits for every video of every playlist **inside the actor** | Search for YouTube artists; browse channel links, never look them up |
| E12 | mopidy-youtube `lookup` of something it cannot find returns `Track(uri="youtube:video:unknown")`. A `watch` link with `list=` opens the list | Drop that track, translate links ourselves |
| E13 | mopidy-spotify: `lookup_many` of an artist loads all albums with all tracks; `browse` returns top tracks and albums as refs named `"Artist - Album"`. mopidy-local `lookup` of an album returns database order | Decision 4 |
| E14 | A POST answered with chunks of `application/x-ndjson` reached Chromium's `fetch` at once, also through nginx with gzip and Caddy. Closing the client connection closed ours too | No proxy setup |
| E15 | Chromium with one event stream and four open searches still sent a request; with five it blocked | Limit connections (handover) |
| E16 | Mopidy's stream backend answers an address that is dead, 404 or a web page with `Track(uri=uri)` and nothing else; a WAV file without tags has a length and a bit rate. By its code, a live stream without tags looks like a dead one. `file:` outside `file/media_dirs` gives `[]` | Decision 4, "Pasted addresses" |

**Non-goals:** a search index of our own, ranking across sources, interrupting a running call (impossible).

## Modules and shared helpers

| Module | Contents |
| --- | --- |
| `bridge.py` (added) | Library access, see decision 1 |
| `sources.py` | One queue and cache per backend. **Every later library call must go through `Source.ask`** |
| `api.py` (changed) | `StreamHandler(ApiHandler)` with `send(text)`, taken out of `EventsHandler`. `read_body` moves from `CommandHandler` to `ApiHandler` |
| `state.py` (changed) | `make_track_row(track)` and `names_of(artists)`, taken out of `make_entry`, whose output stays the same |
| `results.py`, `search.py`, `links.py`, `search_api.py` | See below. `links.py` has `to_uri(text)` and `is_web_address(text)` |

### Interfaces

```python
# results.py. Everything here is pure.
@dataclass(frozen=True)
class Answer:  # What one call gave, and also what a Question has found so far.
    tracks: tuple[Track, ...] = ()
    artists: tuple[Artist, ...] = ()
    albums: tuple[Album, ...] = ()
    def __len__(self) -> int: ...  # All items, so an empty answer is falsy.

class Names(tuple[tuple[str, str], ...]):
    """Sorted pairs (folded, original)."""

def from_search(result: SearchResult | None) -> Answer: ...  # TypeError if it is no SearchResult.
def from_tracks(tracks: Iterable[Track]) -> Answer: ...  # At most 500; drops youtube:video:unknown.
def from_names(names: Iterable[str] | None) -> Names: ...
def best_names(names: Names, text: str, count: int) -> list[str]: ...  # Originals with a rank below 3.
def merge(first: Answer, second: Answer) -> Answer: ...  # Appends; rows remove duplicates.
def by_artist(answer: Answer, name: str, uri: str | None) -> Answer: ...
def in_album_order(answer: Answer) -> Answer: ...
def fold(text: str) -> str: ...
def rank(query: str, name: str, context: Iterable[str] = ()) -> int: ...  # All folded.
def make_search_rows(found: Answer, text: str) -> Json: ...  # Derives, orders, cuts.
def make_rows(found: Answer) -> Json: ...  # {"tracks": [...], "artists": [...], "albums": [...]}

# search.py
def clean(text: str) -> str: ...

class Question:
    found: Answer  # Replaced after each step, so that a timeout keeps what is there.
    def __init__(self, source: Source) -> None: ...
    async def search(self, text: str) -> None: ...  # `text` is cleaned.
    async def open_artist(self, name: str, uri: str | None) -> None: ...
    async def open_uri(self, uri: str) -> None: ...  # An album or a pasted link.

# search_api.py: the final message of one source; one task each.
async def answer(source: Source, ask: Callable[[Question], Awaitable[None]],
                 render: Callable[[Answer], Json]) -> Json:
    question = Question(source)
    limit = asyncio.timeout(ANSWER_LIMIT)
    status = "done"
    try:
        async with limit:
            await ask(question)
    except Exception as error:
        # A backend may raise TimeoutError itself.
        status = "timed_out" if limit.expired() else "failed"
        if status == "failed":
            logger.warning("Mopidy Coffee: %s could not answer: %r", source.name, error)
    rows = await asyncio.to_thread(render, question.found)
    return {"type": "source", "id": source.id, "status": status, **rows}
```

A separate class `Found` would have the same three fields.

## Decisions

### 1. One queue per backend

`Source` owns the queue; its `ActorLane` never holds more than one call.

```python
class _Call:
    def __init__(self, send: Callable[[], MopidyFuture[Any]]) -> None:
        self.send = send
        self.answer: asyncio.Future[Any] = asyncio.Future()
        self.callers = 0

class Source:
    # library, id = library.schemes[0], name = library.name
    # _calls: dict[Hashable, _Call], waiting or running
    # _waiting: OrderedDict[Hashable, _Call]; _worker: asyncio.Task[None] | None
    async def ask[T: Sized](self, key: Hashable, send: Callable[[], MopidyFuture[T]]) -> T:
        cached: Any = self._cache.get((self.id, key))
        if cached is not None:
            return cached
        call = self._calls.get(key)
        if call is None:
            if len(self._waiting) >= MAX_WAITING:
                raise SourceOverloaded(self.name)
            call = self._calls[key] = self._waiting[key] = _Call(send)
            if self._worker is None:
                self._worker = asyncio.create_task(self._work())
        call.callers += 1
        try:
            return await asyncio.shield(call.answer)
        finally:
            call.callers -= 1
            # By identity: the key may already belong to a newer call.
            if not call.callers and self._waiting.get(key) is call:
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

Whatever `send` returns must have a length and be falsy when empty: an `Answer`, `Names` or a tuple, made with `.map(...)`.

| Question | Decision | Alternative |
| --- | --- | --- |
| Fairness | First come, first served. Different texts of one session replace each other, so nobody can fill the queue. A search that needs several calls joins the end again for each | Round robin: the same order in practice, with more state |
| Session | A random `session` text that the page makes when it loads. It only groups requests | A cookie: two tabs would replace each other's search |
| Replacing | By the server, see "Requests of a session", because a phone that loses its network does not close the connection | A cancel endpoint: a second way to do what closing the connection does |
| Sharing | By source and call, so opening an artist reuses the calls of a search | |
| Time limit | 20 s per source and request, waiting included | A limit per call: a user could wait several times as long |
| The slot after a timeout | Stays taken until the backend answers. The late answer goes into the cache, so a retry gets it | Dropping it: a source that needs 25 s could never answer |
| Waiting work | At most 100 calls per source; the next one fails at once | |

**Let others finish (E2, E3).** Before each call the worker asks the backend for a `ping()`. If the answer takes longer than 10 ms, somebody else was using it: pause 50 ms once, so that core can send its next call, then send. Another client that never stops thus delays us by about two of its calls. It also protects other clients and the change to the next track. In `bridge.py`:

```python
# An answer that takes longer means that somebody else was using the backend.
QUIET = 0.01
# Long enough for core to send its next call.
PAUSE = 0.05

def let_others_finish(backend: BackendProxy) -> MopidyFuture[bool]:
    asked = time.monotonic()

    def pause(answer: bool) -> bool:  # Runs in the lane's thread.
        if time.monotonic() - asked > QUIET:
            time.sleep(PAUSE)
        return answer

    return backend.ping().map(pause)

def in_turn[T](sends: Sequence[Callable[[], MopidyFuture[T]]]) -> MopidyFuture[list[T]]:
    """Several messages in one lane call, each sent after the previous answer."""
    first, *rest = sends
    return first().map(lambda answer: [answer, *(send().get() for send in rest)])
```

*Alternative:* pausing while one of our own commands runs. It stops all sources whenever core is blocked, and does not see other clients.

**Finding the backends.** `Sources.start` runs as an IOLoop callback next to `hub.start`. For each proxy of `find_backends()` it makes a lane and asks for `describe_library`. `await Sources.ready()` returns the sources sorted by `id`, waiting at most 5 s for `start`. Core has asked them similar questions before the web server starts.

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

def find_backends() -> list[BackendProxy]:
    refs = pykka.ActorRegistry.get_by_class(cast(type[pykka.Actor], Backend))
    return [cast(BackendProxy, ref.proxy()) for ref in refs]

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

### 2. The API

`POST api/search` with `{"session": "k3f9", "text": "mua", "sources": ["youtube"]}`. `sources` is optional and used for a retry. `POST api/open` with `{"session": "k3f9", "source": "local", "type": "artist" | "album", "uri": "local:artist:1" | null, "name": "Queen"}`. `name` is needed for artists.

Limits: `session` 64 characters, all other texts 2,000, body 1 MiB as everywhere.

Added in review: a text is searched only if its cleaned form has a letter, digit, punctuation mark or symbol and `fold` leaves something of it (`is_searchable`), so a text of invisible characters is a 400.

| Failure | Response |
| --- | --- |
| Other website, wrong content type, too large | 403, 415, 413 as in `api-requests` |
| Invalid field (see spec) | 400 `invalid_request` |
| Anything after the first message | A status in the stream; the HTTP status is already 200 |

The answer is `application/x-ndjson`, one JSON object per line, with `X-Accel-Buffering: no`:

```jsonc
{"type": "start", "link": false, "sources": [
  {"id": "file", "name": "Files", "status": "not_supported"},
  {"id": "local", "name": "Local media", "status": "searching"}]}
{"type": "source", "id": "local", "status": "done",      // or "failed", "timed_out"; always final
  "tracks":  [{"uri": "local:track:1", "title": "Mưa Hồng", "artists": ["A"], "album": "B", "lengthMs": 200000}],
  "artists": [{"uri": "local:artist:1", "name": "A"}],   // "uri" may be null: open it by name
  "albums":  [{"uri": "local:album:1", "name": "B", "artists": ["A"], "trackCount": 12}]} // or null
{"type": "end", "reason": "complete"}                    // or "replaced"
```

- **Order.** `start` is written before any source is asked, then one final message per source in the order in which they finish. Without `end` the connection was cut and the results are incomplete.
- `timed_out` and `failed` carry what the source had already given.
- **`link`** lets the UI say "nothing found at this link". `api/open` sends `false`.
- `send()` waits until the client has taken the message, at most `SEND_LIMIT` (30 s), then closes.

**The stream.** After `start`, make one `answer(...)` task per supported source, then loop: `asyncio.wait({*tasks, request.stopped}, return_when=FIRST_COMPLETED)`, and send each finished one. A bug in rendering raises out of `task.result()`; Tornado logs it and ends the stream without `end`.

**Requests of a session.** `make_routes` creates one `defaultdict(set)` that both handlers share: `(session, "search" | "open")` to the running `Request`s. A `Request` has a `subject`, its `tasks`, a future `stopped`, a flag `replaced`, and `stop()`, which resolves `stopped` and cancels the tasks.

- A new request stops **all** requests of its key with another subject, sets their `replaced` flag, and joins the set. Requests with the same subject run alongside and share the calls, so retrying one source does not stop the rest.
- The subject of a search is the cleaned text, or the URI of a link; of an opened item, `(source, type, uri, name)`.
- `on_connection_close` calls `stop()` too, but without the flag: nothing more is sent.
- `finally`: `stop()`, leave the set, and remove the key when the set is empty.

*Alternatives:* the push connection would need routing to one client and lose results on each reconnect. A GET would let any website start searches, because `Origin` is not checked for it.

### 3. From a backend's answer to rows

`Question.search(text)`, each step through `Source.ask`:

1. `search(query={"any": [text]}, uris=None, exact=False)`, as core calls it. If it has artists or albums, or `get_distinct` is not overridden: done.
2. `get_distinct("track_name", None)`; stop if empty (E8). Then `"artist"` and `"album"`.
3. `best_names`: 20 titles, 5 artists, 5 albums. They become `search(query={field: [original]}, uris=None, exact=True)` calls, sent as one `in_turn` and joined with `from_tracks`.

A failure in step 2 or 3 is logged at `debug`, and the source is `done` with the results of step 1. All steps took 5 to 55 ms for 20,000 tracks.

**`clean(text)`** for backends and as cache key: NFC, lower case (which also disarms `OR`, E9), parentheses to spaces, quotes removed if their number is odd, spaces collapsed. If `fold` of that is empty, the request is invalid.

**`fold(text)`** for matching: `casefold`, NFKD, map letters that do not decompose (`đ ø ł æ œ` to `d o l ae oe`), drop characters with a `unicodedata.combining` class, turn every character whose category does not start with L, N or M into a space, collapse spaces. If nothing is left, keep the text without that step ("!!!" is a band). `\W` is wrong here: it splits "हिन्दी" and "สวัสดี", because vowel signs are marks (M), and it keeps `_`.

**`rank`**, all folded:

| Rank | Match |
| --- | --- |
| 0 | Equal |
| 1 | Name starts with the query. Also a track whose artist's name equals it |
| 2 | Every word of the query starts a word of the name |
| 3 | The same, with the context: artists and album for a track, artists for an album |
| 4 | Anything else the source returned |

Sorting is stable, so the source's order decides between equals.

| Case | Rule |
| --- | --- |
| Only tracks (mopidy-local) | Artists: the tracks' artists with a rank below 3. Albums: the tracks' albums with a rank below 4; one without artists gets those of the track. Only if the source returned none of that type, so YouTube gets derived artists beside its own playlists |
| Duplicate tracks | Merge by URI, then by folded title, folded artists and whole seconds of length if all three are known. The first one stays |
| Duplicate artists | Merge by URI. One without a URI is dropped if one with a URI has the same folded name; two without are merged by name |
| Duplicate albums | Merge by URI only, because two editions have different songs. One with artists replaces one without, in its place |
| Missing metadata | Title from the URI as in the queue; artists without a name and albums without a name or URI are left out |
| Limits | 100 tracks, 50 artists, 50 albums, cut after ordering; 500 tracks for an album or link (`make_rows`, which keeps the source's order and the same limits for artists and albums) |

### 4. Opening artists, albums and links

| What | Calls | Supported if overridden |
| --- | --- | --- |
| Album or link (`open_uri`) | `lookup_many([uri])`. If the second part of the URI is `album`, sort by disc and track number, provided every track has a number; playlists keep their order | `lookup` or `lookup_many` |
| Link to an artist or channel (second part `artist` or `channel`) | `browse(uri)` and **no lookup of that URI**, also if nothing is found (E11, E13). Only a source without `browse` is asked for a lookup | the same, or `browse` |
| Artist (`open_artist`) | `browse(uri)`, then the search of decision 3 for the name, filtered with `by_artist` | `search`, or `browse` with a URI |
| Artist on YouTube | Only the search (E11). One constant in `search.py` names the schemes `youtube:` and `yt:` and says why | `search` |

- `browse`: album and playlist refs become albums and lose the prefix `"<artist> - "` (E13); the first 25 track refs are looked up with one `lookup_many`; others are ignored.
- `by_artist` keeps tracks and albums that have the artist's URI or folded name, both without the suffix ` (Channel)`, and adds the albums of the kept tracks by the same rule.
- A link says no artist name, so the albums of a browsed link keep such a prefix.
- A track's album without artists of its own counts as one by the track's artists, as when albums are derived.
- `lookup_many` exists on every backend; the base class calls `lookup`. Use `result.get(uri) or ()`.
- **Cost of a channel link:** YouTube then loads all playlists of the channel, and the next one opened takes seconds longer (E11). Accepted, because pasting a channel is rare and otherwise finds nothing.

**`to_uri(text)`** returns `None` for ordinary text and `""` for a link that nobody can open. Only if the whole text matches `[a-zA-Z][a-zA-Z0-9+.-]*:\S+`. Hosts are compared exactly, after removing `www.` or `m.`:

| Address | URI |
| --- | --- |
| `youtu.be/ID`, `youtube.com` or `music.youtube.com` with `/watch?v=ID` (`list` is ignored), `/shorts/ID`, `/live/ID`, `/embed/ID` | `youtube:video:ID`, ID is 11 of `[A-Za-z0-9_-]` |
| `/playlist?list=ID`, `/channel/ID` | `youtube:playlist:ID`, `youtube:channel:ID` |
| `open.spotify.com[/intl-xx]/(track\|album\|artist\|playlist)/ID` | `spotify:<type>:ID` |
| Anything else on these hosts, also `/@name`; malformed addresses | `""`. Otherwise Mopidy's stream backend would scan a web page |
| Other web addresses and URIs | Unchanged |

If a source owns the scheme, only that source is asked. If none does, a pasted web address (also one that was translated, such as a `youtu.be` link without mopidy-youtube) gets `start` with `"link": true` and no sources, then `end`; anything else is ordinary text ("AC:DC").

**Pasted addresses.** An address that Mopidy cannot read comes back as a track with nothing but its URI (E16). It is listed with a title made from the address, like any song without metadata. If it is dead, Mopidy marks it as unplayable and goes on to the next song. *Alternative:* hide it. A live stream without tags looks the same and could then never be added.

Mopidy's server fetches `http:` addresses, also of hosts in the internal network. Accepted: Mopidy's own RPC allows the same to everyone who can open the page, and `file:` stays limited to the media directories.

### 5. Cache

`cachetools.TTLCache(maxsize=5000, ttl=300, getsizeof=weigh)`, one for all sources, used only on the IOLoop.

- **Key:** source id and one of `("search", text)`, `("names", text)`, `("distinct", field)`, `("lookup", uris)`, `("browse", uri)`.
- **Size:** `len(answer)`, for `Names` `1 + len // 30`; about 20 MB at most (100 tracks take 410 KB).
- **Time:** 5 minutes, so that a rescanned library shows up soon.
- **Never kept:** exceptions, and anything empty (E4).

*Alternative:* about 30 lines of our own around an `OrderedDict`; `functools.lru_cache` has neither time nor weight.

## Where every wait on Mopidy happens

| Wait | Thread | Limit for the user | Cannot stall |
| --- | --- | --- | --- |
| Library calls, `ping`, `get_distinct`, folding names in `.map` | The lane of that backend, one thread each | 20 s per request | The IOLoop, which awaits; core, which is not involved; other backends, which have their own lane |
| `describe_library` | The lane of that backend | 5 s, then the sources known so far | The same |
| Matching names, making rows | `asyncio.to_thread`, no Mopidy call | none needed | The IOLoop |
| Sending to a client | none: `await flush()` | 30 s | Other clients |

The lane itself waits without a limit (`max_wait=None`), because the slot is taken until the backend answers. The limit of `answer` ends the wait of each caller of `Source.ask`.

Added in review: a backend may raise `concurrent.futures.CancelledError`, which `asyncio.wrap_future` turns into a cancellation that would end the queue's worker. So `ActorLane.call` takes the answer from the concurrent future, not from the asyncio one.

### What cannot be avoided

- **Playing a track of a backend that is searching waits for that one call**, 0.5 to 3 s on YouTube, and core with all its commands waits too. Only Mopidy can change this.
- **Rarely it waits for one more call.** `ping` shows only that the backend *was* in use. If translating the track takes less than 10 ms, a waiting search can still slip in before `play` (E2).
- An unreachable YouTube or Spotify is `done` with no results, not `failed` (E4).

## Failure modes

| Failure | Expected outcome |
| --- | --- |
| Backend slow | `searching` until 20 s, then `timed_out` with what is there. Others are not affected |
| Backend never answers | Its slot and one thread stay taken. Every search ends after 20 s, other sources work |
| Backend raises, returns `None`, has stopped, or has 100 calls waiting | `failed`, logged as a warning that names the source. While its names are read: `done` with the results of the plain search |
| Backend missing | Not listed. Its links find nothing |
| Search, lookup or browse not supported | `not_supported`, not asked |
| Pasted address is dead, slow or no audio | Listed under its address without a length, after at most `stream/timeout` (5 s) |
| Pasted `file:` address outside the media directories | `done` without results; Mopidy logs a warning |
| Core busy or stopped | Search works without it |
| Client disconnects | Waiting calls that nobody shares are dropped; a running one finishes and is cached |
| Push connection lost | Independent; a running search continues |
| Same session searches another text | Its older stream and all retries end as `replaced` |
| Many sessions, one slow source | First come, first served; those beyond 20 s time out and are never sent |
| Empty results, or no sources at all | `done` with empty lists; `start` with an empty list, then `end` |

## Risks / Trade-offs

- [`ping` only guesses who uses the backend] → A wrong guess costs 50 ms or the length of one search, never correctness.
- [A backend with a slow `get_distinct`] → Only used if its search named no artists or albums, and cached.
- [Merging by title, artists and length hides a second recording of the same length] → Rare, and both would sound the same to most.

## Handed over

**`add-search-ui`**

- One `session` per page load. Hide `not_supported` sources. Offer a retry for `failed`, `timed_out`, and perhaps for an empty source.
- A browser opens six connections per host, and the push stream takes one. Abort the old request only before a **different** text, never for a retry; run at most one retry at a time. With a search, a retry and an opened item that makes four.
- Show an error after about 30 s without a message, and treat a missing `end` as a lost connection.
- For a link whose song has no length, say that it is a live stream or an address that does not play.

**`add-templates`:** covers must use the same `Source`: add a parameter `background: bool` to `ask` and a second `OrderedDict` that `_work` takes from only when `_waiting` is empty, with at most 10 URIs per `get_images`. A page loads one cover at a time while the four connections above are open, so that one stays free for commands.

**`add-queue`:** `core.tracklist.add(uris=...)` looks the URIs up inside core and blocks it. Look up through `Source.ask` first, which also fills the backend's own cache.
