# Design

## Context

`api/search` and `api/open` stream their answers (`search-engine`), `CommandHandler`, `Source.ask` and `runCommand` exist, and both templates have an empty `Search.tsx` and `SearchButton.tsx`. Mopidy 4.0.5, Pykka 4.6.0, mopidy-youtube 4.0.4 and mopidy-local 4.0.1 were tried with a throwaway prototype, on the dev Mopidy and in Chromium. Section 8 says what could not be tried.

Keep it to normal use. What is left out is listed under "Later"; do not add it.

## 1. Adding to the queue: `add_api.py`

`POST <path>/api/queue/add` with `{"uri": "...", "at": "now" | "next" | "end"}`, `uri` 1 to 2,000 characters. It shares the checks of `api-requests` (403, 413, 415).

| Case | Answer |
| --- | --- |
| Done | 204 |
| Invalid `uri` or `at` | 400 `invalid_request` |
| No source owns the URI, or it finds nothing | 404 `not_found` |
| The lookup or Mopidy raises | 502 `mopidy_error` |
| The lookup takes more than 10 s | 504 `mopidy_timeout`, `sent: false`. The late answer goes into the cache, so the next attempt works |
| Core is too slow | 504 `mopidy_timeout` with `sent`, from `run_command` |

```python
COMMAND_LIMIT = 15.0  # For everything, below the browser's 20 s.
LOOKUP_LIMIT = 10.0

type Place = Literal["now", "next", "end"]

def add(core: CoreProxy, tracks: Sequence[Track], place: Place, *, ending: bool) -> MopidyFuture[Any]:
    tracklist = core.tracklist
    if place == "end":
        return tracklist.add(tracks)

    def insert(seen: Iterable[Any]) -> MopidyFuture[Any]:
        current, playing = seen
        # Without a current song, the first of the queue is the next one.
        position = 0 if current is None else current + 1
        if place == "next" and current is not None and ending:
            position += 1  # Mopidy has already chosen the song after this one.
        added = tracklist.add(tracks, at_position=position)
        if place == "next":
            return added
        # Ends when Mopidy names the new song, not the old one (bridge.py).
        return then(added, lambda new: switched(core, core.playback.play(tlid=new[0].tlid), playing))

    # Without arguments: the index of the current song.
    return then(tracklist.index().join(core.playback.get_current_tlid()), insert)

async def find_tracks(source: Source, uri: str) -> Sequence[Track]:
    known = source.find_track(uri)
    if known:
        return [known]
    if not can_open_uri(source, uri):
        return []
    question = Question(source)
    try:
        async with asyncio.timeout(LOOKUP_LIMIT) as limit:
            await question.open_uri(uri)
    except Exception as error:
        if limit.expired():
            raise ApiError(HTTPStatus.GATEWAY_TIMEOUT, "mopidy_timeout",
                f"{source.name} did not answer in time. Nothing was added.", sent=False) from None
        logger.warning("Mopidy Coffee: %s could not look up a song: %r", source.name, error)
        raise not_done() from error
    return await asyncio.to_thread(listed_tracks, question.found)

def listed_tracks(found: Answer) -> list[Track]:
    """The songs that the opened album shows: duplicates are listed once."""
    tracks = {track.uri: track for track in found.tracks}
    return [tracks[row["uri"]] for row in make_rows(found)["tracks"]]

class AddHandler(CommandHandler):
    def initialize(self, *, sources: Sources, hub: StateHub, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._sources, self._hub = sources, hub

    async def post(self) -> None:
        loop = asyncio.get_running_loop()
        started = loop.time()
        body = self.read_body()
        text = read_text(body, "uri").strip()
        place = body.get("at")
        if not text or place not in ("now", "next", "end"):
            raise invalid('uri must be a text, and at "now", "next" or "end".')
        uri = to_uri(text)  # A pasted link, translated as in a search.
        uri = text if uri is None else uri  # "" is a link that nobody opens.
        source = find_owner(await self._sources.ready(), uri)
        tracks = await find_tracks(source, uri) if source else []
        if not tracks:
            raise ApiError(HTTPStatus.NOT_FOUND, "not_found", "There is no such song.")
        ending = self._hub.is_ending()
        left = COMMAND_LIMIT - (loop.time() - started)
        await self.run_command(lambda core: add(core, tracks, place, ending=ending), left)
        self.set_status(204)
```

Route in `web.py`: `(absolute_rule(base + "/api/queue/add"), AddHandler, {"sources": sources, "hub": hub, **commands})`.

- **A link that leads to nothing** (`to_uri` gives `""`) is not found, as in a search. With `to_uri(text) or text`, the address of a YouTube page would go to the stream backend, which would scan the web page.
- **`Source.find_track(uri)`** in `sources.py` goes through the entries of `self._cache` whose key starts with this source's `id`. An entry is an `Answer` (use its `tracks`) or a tuple that may hold `Track`s (also `Names`, so check with `isinstance`). It returns the first `Track` with that URI, or `None`. A song from a search is therefore added in 1 ms, also while its source is stuck; asking again took as long as the source was busy. *Alternative:* always look up; needed anyway for albums and for songs that the cache has forgotten.
- **`add(tracks)` and not `add(uris=...)`**: with `uris`, core looks them up itself and stands still meanwhile. Mopidy calls `tracks` deprecated, but 4.0.5 has no other way to add songs that were looked up already. Its warning is raised in Pykka's thread and does not trip pytest's filter.
- **`StateHub.is_ending()`** in `hub.py`, constant `ENDING = 6_000` (ms): false without a current song, without a length, or when stopped; otherwise `length - self._playback.position_at(self._clock()) < ENDING`. No wait, only the cached state. Measured with 20 s tones: a song inserted straight after the current one was played with 4 s left and skipped with 3 s left. With this rule, songs added with 7 to 0.4 s left went in behind the chosen one, and "now" worked at each of these moments.
- One request adds one URI, 500 songs at most (the limit of `from_tracks`), and exactly the listed ones: an answer still holds duplicates, which only `make_rows` removes. Without `listed_tracks`, an album of 10 songs that shows 3 would add 10. Entries by others stay: `at_position` only inserts. Five "now" at once lost nothing. "Now" ends the current song; it is not resumed.

**Waiting.** The lookup waits in `Source.ask`, in that source's own lane. The core call waits in the shared core lane, through `run_command`. Neither is on the IOLoop. `index`, `add` and `play` are one lane call, so no other command of this extension comes between them. As in every Mopidy client, `play` makes core wait for the song's backend: the first YouTube song took 12.5 s. Then other commands wait, but searches and the page do not.

## 2. The stream: `api/search.ts`

`askSources(path: "search" | "open", body, onAnswer): { stop, ended: Promise<"complete" | "replaced" | "invalid" | "lost"> }`. `ended` never rejects.

- `fetch` with `POST` and JSON; read lines with one `TextDecoder` and `{ stream: true }`, keep the unfinished rest, and parse each line with a valibot `variant` on `type`. The fields are in `search_api.py` and `results.py`; `status` in `start` is `searching` or `not_supported`, in `source` it is `done`, `failed` or `timed_out`.
- 400 is `invalid`. Any other error, an unreadable line, or an end without an `end` line is `lost`. Abort after 30 s without a chunk; the server's limit for a source is 20 s.

## 3. The session: `core/search.ts`

A zustand store of its own: `{ draft, levels, kind: "all" | "tracks" | "artists" | "albums", source: string | null, recent }`. A **level** is one list on the screen: `levels[0]` is the search, and each opened artist or album is one more.

```ts
type Level = {
  id: number;            // Never reused, so late answers go nowhere.
  subject: { kind: "search"; text } | { kind: "artist"; source; uri: string | null; name }
         | { kind: "album"; source; uri; name; artists };
  status: "searching" | "done" | "stopped" | "lost" | "invalid";   // The last three: without any source.
  link: boolean;
  sources: { id, name, status: "searching" | "done" | "failed" | "timed_out" | "stopped", tracks, artists, albums }[];
  arrived: string[];     // Source ids in the order of their answers: the order of the blocks.
  unfolded: string[];    // Whole lists and unfolded rows.
};
```

- `const session = Math.random().toString(36).slice(2)`. Not `crypto.randomUUID`: it does not exist on a page served over plain HTTP, which is the normal case here.
- `search(text)`: trims; nothing if empty. If `levels[0]` is a running search for the same text, drop only the levels above it. Otherwise stop every running request, make one new level, set `draft` and `source: null`, keep `kind`, and ask. The text goes into `recent` when the `start` line arrives, so a rejected one does not.
- `openSubject(subject, depth)` keeps `levels.slice(0, depth)` and adds one. It does not stop the search below.
- A `start` line leaves `not_supported` sources out. In a retry it is ignored.
- `retry(level)`: `missing` are the sources whose status is not `done`. They become `searching`, and those without rows leave `arrived`, so that their blocks come last. For a search, one request with `sources: missing`; the server lets the first stream go on. Without any sources, or for an opened item, the whole request again.
- When a request ends other than `complete`: sources still `searching` become `failed`; without any sources the level is `lost`. "Stop" makes them `stopped`, and without any sources the level. A request that was stopped changes nothing when it ends.
- `clearSearch()` stops everything and empties text, levels and filters.
- `groupsOf(level, filters)` returns the lists to show: for each id in `arrived` tracks, artists, albums without the empty ones, 5, 3 and 3 rows under "All" unless unfolded. An opened item or a link is always shown whole and ignores the filters.
- `noteOf(level)` returns the one line about the state with its action, in this order:

| State | Text | Action |
| --- | --- | --- |
| `invalid` | There is nothing to search for in this text. | |
| `lost` | No connection to Mopidy Coffee. | Try again |
| `stopped` (before `start`) | Stopped. | Try again |
| searching | Searching YouTube and Spotify… ("Searching…" before `start`) | Stop |
| some failed or too slow | YouTube did not answer. | Try again |
| some stopped | Stopped before YouTube answered. | Try again |
| results | 23 results; for an album or a link: 12 songs | |
| nothing | Nothing was found. / Nothing was found at this link. / opened: Nothing is listed here. | |

**Order.** One block per source, in the order of the answers. *Alternative:* one list per type over all sources, as drawn in the concepts. Then every later answer pushes artists and albums down, or gets inserted above what somebody is about to press.

**`core/recent.ts`**: `readRecent()` and `writeRecent(texts)` with the key `mopidy-coffee.searches`; both survive storage that throws and a value that is not a list of texts.

## 4. Open, closed and back: `core/search-page.ts`

Each step into the popup is one entry in the browser's history **without a new address**, so the queue sheet's `#/queue` stays and no `hashchange` fires. The phone's back button then works by itself. *Alternative:* `#/search`, which would close the queue sheet below.

```ts
/** Going back takes a moment. A second Escape must not leave the page. */
let leaving: number | undefined;

export function searchDepth(): number { /* history.state.search if it is a number, else 0 */ }
export const useSearchDepth = () => useSyncExternalStore(subscribe, searchDepth);   // listens to popstate

function announce() { window.clearTimeout(leaving); leaving = undefined; /* call the listeners */ }

function push(depth: number) {
  window.history.pushState({ inApp: true, search: depth }, "");
  announce();
}
export function openSearch() { if (!searchDepth() && !leaving) push(1); }
export function openInSearch(subject: Subject) {
  const depth = searchDepth();
  if (!depth || leaving) return;
  openSubject(subject, depth);
  push(depth + 1);
}
function goBack(steps: number) {
  if (leaving || steps < 1) return;
  // If the browser does not go back, close anyway instead of getting stuck.
  leaving = window.setTimeout(() => {
    window.history.replaceState({ inApp: true }, "");
    announce();
  }, 500);
  window.history.go(-steps);
}
export const closeSearch = () => goBack(searchDepth());
export const backInSearch = () => goBack(Math.min(searchDepth(), 1));
/** From an opened album, back to the results first: the history must not stay deeper than the levels. */
export function submitSearch(text: string) {
  if (!text.trim()) return;   // An opened album stays open.
  search(text);
  goBack(searchDepth() - 1);
}
/** The cross in the field. */
export function resetSearch() { clearSearch(); goBack(searchDepth() - 1); }
```

`popstate` calls `announce`. `inApp` is what `core/page.ts` looks for. The shown level is `levels[Math.min(depth, levels.length) - 1]`; without one the start page is shown. The `search` kind of `core/dialog.ts` goes, with its case in `Dialogs.tsx` and its test.

## 5. Adding from the page: `core/add.ts`

- `useAdd(uri, title, place)` returns `{ pending, added, disabled, onPress }`. The command name is `add <place> <uri>`; a press while it is pending does nothing, and so does one within 500 ms of its success, or a slow double click adds the song twice. `added` shows a check mark for 2 s. `disabled` is "next" in random mode: Mopidy shuffles again after every change, so the promise could not be kept.
- **One after another:** the presses form a chain. `runCommand(name, path, body, turn?: Promise<unknown>)` sets the command to pending and then awaits `turn` before it sends (in `sendCommand`, see section 9). So order is kept, and the 20 s of the browser count from the sending. `runCommand` never rejects, so the chain goes on after a failure.
- `useAddedText()` for screen readers: "Playing X", "Playing next: X", "Added to the end: X".
- `queuedUris(queue, current, random)`: the `Set` of the URIs that are playing or still to come, from `splitQueue`; in random mode or without a current entry, of all entries. `SearchPopup` builds it once with `useMemo` and passes it to the rows, or 100 rows search 1,000 entries each.

## 6. The popup: `shared/SearchDialog.tsx`, `shared/SearchPopup.tsx`, `shared/search.css`

Structure and behaviour are shared, the look is the template's: each `Search.tsx` is `<SearchPopup look={look} />` with `look: { icons, Cover, Badge?, words?, sourceColour? }` (`words` are the short ones on the action buttons of a row, Line's "Now", "Next" and "End"), and CSS under `.pour` or `.line`. *Alternative:* the whole popup in each template: twice the states and accessibility for two looks that differ in rows and surfaces. A later template with another composition can still build its own from `core/`. `Cover`, `artistsText` and `drawingIndex` take `Pick<Entry, ...>`, so that results fit.

**`SearchDialog`** is a native `dialog` with `showModal()`, `aria-label="Search"`. Order matters here:

1. On mount: `showModal()`, then the focus. With `(pointer: coarse)` and existing results the list gets it with `preventScroll`, otherwise the field, with its text selected.
2. In a later layout effect that depends on the level's id **and** the depth: if the dialog is not open, `showModal()` and focus the list. Then `list.scrollTo({ top: remembered, behavior: "instant" })`. Before `showModal()` it does nothing. Do not assign `scrollTop`; ESLint rejects it. Remember the position in a module-level `Map` by level id, in `onScroll`.
3. When the level changes and `document.activeElement` is `body`, focus the list: the pressed button is gone.
4. `onKeyDown`, for Esc unless `event.nativeEvent.isComposing`: `preventDefault()` and `backInSearch()`. The browser then sends no `cancel`.
5. `onCancel`, for what is not a key, such as Android's back gesture: always `preventDefault()`, but `backInSearch()` only if `event.cancelable`. Otherwise the browser closes the dialog anyway, and `onClose` follows.
6. `onClose`, when the dialog is not open and `searchDepth()` is not 0: `backInSearch()`. Point 2 opens the dialog again if a level is left.
7. A click whose target is the dialog itself is beside it: `closeSearch()`, but only if the press began there too, as `onPointerDown` remembers. A press in the field that is released elsewhere, as when selecting its text, sends its `click` to the dialog. On unmount `close()`, which returns the focus.

Points 2 and 4 to 6 belong together. Chromium lets a page refuse `cancel` only after a click or key press of the user since the last time. With `preventDefault()` in `onCancel` alone, Esc after a pause closed the dialog, the history stayed one step deep, and the search could not be opened again. Without the depth in point 2 the same happened after a reload with an album open, because the start page has the same level before and after.

The list is a `div` with `tabIndex={-1}`, `role="region"`, `aria-label="Results"`. `<Messages heir={list} />` lies at the bottom of the popup, because the plate of the page is inert behind it (`heir`: section 9). The list ends with 72 px of free room plus the safe area, so that its last row can be scrolled above the plate (a list with only a message, such as "No artists here.", has none), and the plate's place lets presses through where it is empty. Two `role="status"` texts for screen readers: the note, and what was added.

**Parts, from the top**

- Head: a form with `role="search"`; the field (`type="text"`, `inputMode` and `enterKeyHint` `"search"`, `maxLength` 2000, label "Song, artist, album or link"), "Clear search" when there is text, "Search", and "Close search" beside it. On submit the focus goes to the list, which also puts the phone's keyboard away; a blank text does nothing. "Clear search" calls `resetSearch()` and then focuses the field in the same handler, before point 3 can take the focus to the list.
- Start page: the hint "Search all your music sources at once, or paste a link to a song, album or playlist.", or "Recent searches" with "Clear" and one button per text.
- Choosing another type or source scrolls the list to the top; closing, reopening and going back keep the position. "Show fewer" brings the heading of its list into view with `block: "nearest"`.
- Filters, only for a search that is not a link: buttons with `aria-pressed`, All, Songs, Artists, Albums, and from two sources on All sources and one per source with a second line: Searching, 23 found, Nothing, Failed, Too slow, Stopped.
- The note with its action, always of one height (48 px, 44 px on a low screen), so that a change of state moves nothing.
- An opened item: "Back", the name and "Artist" or "Album by …", never shortened. An album, and a link with more than one song, has the three actions for all its songs: `uri` is the album's, or the text of the link.
- Blocks with headings "Songs · YouTube". Write the heading as **one** string, ``{`${word} · ${name}`}``: as three text nodes axe leaves the contrast undecided.
- A song: drawing, a button with title (2 lines) and by-line (artists, length, "In queue") that unfolds the row, and the actions, named "Play now: Title", "Play next: Title", "Add to end: Title". Unfolded, nothing is shortened, and album, source and address are added, and without a length "No length: a live stream, or an address that does not play." Use `MusicText` for every text of music.
- An artist or album: one button for the whole row, with an arrow.
- In the list, where the blocks would be, when `groupsOf` is empty although the level has results: "No songs here.", "No artists here.", "No albums here.", or under "All" with a source chosen "Nothing here." Only when every source that the filter lets through is `done`; otherwise the grey rows or the note say why.
- While something is searching, three grey rows below the results, `aria-hidden`.

| | Pour | Line |
| --- | --- | --- |
| Opened with | the accent-coloured button "Find a song", from 1200 px "Find a song, artist or album" | "Search": in the bar on desktop, in the dock otherwise; only the icon in landscape |
| Surface | paper, round field and buttons, no lines | head in the colour of the current line, square white field with a 3 px ink edge, a thin line under each row |
| Close icon | chevron down | cross |
| Row, phone | 76 px: drawing 48, text, "+" for the end. Unfolded: the three labelled buttons below | 92 px, no drawing: title, artist, badge and length on lines of their own, and always "Now", "Next", "End", 46 x 56 px each |
| Row from 560 px | the same | 80 px, with the drawing; badge and length beside the artist |
| Row on desktop | three round buttons without words | as from 560 px |
| Source filter | 48 px | 52 px, with a 6 px lower edge in the source's colour (`lines[sourceOf(id + ":").line]`) |

Icons follow each concept's line weight; the concepts have search, cross and play.

**Sizes for both**

- Phone: `width: 100%; height: 100dvh`; field 52 px, type filters 44 px in 4 columns, source filters in columns of at least 104 px, headings 36 px (Line 44), artist and album rows 68 px. Rows of songs start at 20 px, like the rest.
- Desktop, `(min-width: 900px) and (min-height: 560px)`: `min(1080px, 100vw - 64px)` by `min(820px, 100dvh - 64px)`; type and source filters in one row, 24 px apart so that they read as two groups; in each block songs left (3fr), artists and albums right (2fr). A block with one kind takes the whole width.
- `display: flex` only for `[open]`, or the closed dialog shows. `overscroll-behavior: contain` on dialog and list, `overflow-anchor: none` on the list. Rows have `content-visibility: auto` with `contain-intrinsic-size`, and `visible` when unfolded.
- `z-index: 10` on the dialog, although it is in the top layer: axe does not know that layer and otherwise takes the player's fixed parts for being above it.
- Below 560 px "In queue" takes the place of the length. The labelled add buttons, above an album or a link and in Pour's unfolded song, have at least 8 px on both sides of their words: below 560 px the icon stands above the word, and below 360 px the word is 13 px instead of 14.
- A low screen, `(max-height: 420px)`: the two groups of filters are one row of 44 px that scrolls sideways, each filter of one width, so that none moves when another's words change; the head and the note are lower. At 568 x 320 two whole rows of songs fit below the heading. The row is marked `data-scrolls-sideways` for the layout checks.

| State | What both looks show |
| --- | --- |
| Nothing searched | hint or recent searches |
| Searching | note, "Stop", grey rows; results so far can be used |
| Empty, failed, stopped, offline | the note of section 3, with its action |
| Filtered to nothing | "No artists here." in the list |
| Adding | the icon pulses after 0.4 s, `aria-busy`; without motion only the latter |
| Added | check mark for 2 s, then "In queue" stays |
| Adding failed, busy, reconnecting | the message plate at the bottom of the popup; the search keeps working when the server can be reached |
| An offer to undo | the same plate, after any problem or failure |

## 7. Failure modes

| Case | Outcome |
| --- | --- |
| Source slow | Others show at once; "Too slow" after 20 s with "Try again". Adding a listed song does not wait for it; an unknown one gives up after 10 s, and nothing is added |
| Source fails or is missing | "Failed" and "Try again" for it alone; adding: "That did not work. Try again." |
| Source cannot search | Not listed |
| Core busy | Searches go on; adding is pending, then the plate says that it was not done or may still happen |
| Page leaves during a search | The request is aborted and the server drops queued work (`search-engine`). An addition is still carried out |
| Push connection lost | Results stay; the plate says "Reconnecting…"; the marks "In queue" are the last known |
| Several people | Each page has its own session. Additions run one after another in the core lane, and nothing is lost |
| Empty or partial results | Notes of section 3; missing names and lengths as in the queue |
| The browser does not go back | Closed after 500 ms anyway |

## 8. What was tried, and what was not

Tried on the dev Mopidy: all of section 1, except a lookup that fails or exceeds its limit (`listed_tracks` only with a fake source); YouTube playlists of 12 to 20 songs (0.2 to 2.4 s) added as "next" while others pressed "next" and "now"; five quick presses while another client pressed play. In Chromium with both looks: history, focus and scroll positions, results arriving late, offline and broken streams, touch scrolling, and the odd music on all nine screens of `make layout`, without a finding at the end.

Esc in Chromium 159 on a small page with the logic of sections 4 and 6, at depths 1 to 4, with pauses of 0 to 1,000 ms and after a reload: every press led one step back, and the dialog was never closed in between.

Only partly: the unshortened names in the opened view, and the running search kept on a second submit (320 and 360 px only). Not tried: the block that moves to the end after a retry, an on-screen keyboard, iOS Safari, Firefox, Android's back gesture (it may arrive as `cancel`, which goes one step back too). The smoke run looks at a real phone if one is at hand.

Found by `make layout` while building it, and corrected: `Add to end` did not fit a third of a 360 px screen, so the labelled buttons are as wide as their words need, at 14 px; the 13 px below 360 px is for those buttons and not for Line's columns; a line height set in a component class lost to `MusicText`'s own; a low screen showed "No artists here." scrolled half away, so a list with only such a message has no room below it. Headless Chromium left the player's pixels in the note's row of an opened album at 320 px, although nothing lies there, so the row paints the popup's background itself.

## 9. Working beside `add-queue`

`add-queue` (its section 8) is expected to merge first, and this section is written for that. If it has not when a task needs it, tell the lead.

- **Who owns what.** This change: `api/queue/add` in `add_api.py`, and `core/add.ts`. `add-queue`: every other path below `api/queue/`, in `queue_api.py`. Both use the same core lane and `CommandHandler`. Adding has no undo; "Remove" is one press. Undo there keeps songs that were added since.
- **`turn` moves into `sendCommand`.** `core/commands.ts` then has `sendCommand(name, path, body, turn?)`, which resolves to `{ result, undo }`, and `runCommand` as a wrapper that resolves to a boolean. Give both the optional `turn`: `sendCommand` sets the command to pending, awaits `turn` and then sends; `runCommand` hands it on, and its result stays a boolean. `core/add.ts` calls `runCommand` only; `queue/add` answers 204, so there is no `undo`. Moves have an order of their own and need no `turn`.
- **The popup shows the offer to undo**, because it shows `Messages`: whoever removes a song and opens the search at once can still undo it there. The offer goes by itself 20 s after the last step. When its button goes while it has the focus, `Messages` gives the focus to the queue's heading, which is inert behind the popup. So `Messages` gets an optional prop `heir: RefObject<HTMLElement | null>`: the element that gets the focus instead, with `preventScroll`. The popup passes its list; the templates pass nothing and keep the heading. `holdOffer(false)` stays as it is there.
- **The queue.** The marks "In queue" read `player.queue` with `splitQueue`, not `useQueue()`, which is only for showing the queue.
- **When rebasing:** the routes in `web.py`; `Dialogs.tsx`, where only the `search` kind goes and their `data-details` stays; the resets in `contract.tsx`, theirs and those of section 10; the lists of places in `web/layout/templates.spec.ts` (task 4.1). `core/store.ts` needs nothing from this change.

## 10. Test support

- Python: `running_mopidy(libraries={"shop": Shop})` with a small library that has `search` and `lookup`, and `Gate` for a stuck one. `LibraryBackend` has no playback, so core skips songs with `shop:` addresses. Let `Shop.lookup("shop:album:1")` return songs with `fake:` addresses, which `FakeBackend` plays. For the web link, give the library the scheme `youtube`. For "last seconds": give the fake tracks a length, `mopidy.play()`, set `controls.position_ms`, then start the server and read one state from `server.events()`, so that the hub knows it.
- `web/src/test/search.ts`: `fakeSources()` stubs `fetch` and keeps each request to `api/search` and `api/open` with `path`, `body`, `aborted`, `send(line)`, `end()` and `breakOff()`, on a `ReadableStream`; aborting makes the stream fail, as in a browser.
- `test/contract.tsx`: before each test `clearSearch()`, `clearRecent()`; `localStorage` and the history state are reset there already. `test/setup.ts`: jsdom has no `Element.prototype.scrollTo`; let it set `scrollTop`. History works in jsdom, but goes back asynchronously: use `waitFor`. Its `dialog` does not return the focus, so focus is checked in `web/layout`.
- The buttons that open the search have `data-opens="search"`. Line has two; CSS hides one.
- `web/layout/checks.ts`: `data-layer` marks the message's place, which floats over the rows, and `data-scrolls-sideways` a row that is meant to scroll; neither excuses anything else.
- `web/layout/search.ts`: `installSources(page)` replaces `fetch` for `api/search` and `api/open` in the page, like `installPlayer`, and `answer(page, line)` sends a line. Playwright's `route.fulfill` can only send the whole answer at once.

## Later

Left out on purpose; each gets the generic message or Mopidy's own behaviour:

- Search: highlighting the matching letters; removing one recent search; the browser's forward button after a new search; after a reload with an album open, the popup shows the start page and needs one more Esc.
- Adding: a queue that is full (Mopidy adds what fits, without telling anybody), or that ends in the seconds in which a song is added; "play next" while a slow song has not started yet or with single mode; asking before adding a playlist of hundreds of songs.
