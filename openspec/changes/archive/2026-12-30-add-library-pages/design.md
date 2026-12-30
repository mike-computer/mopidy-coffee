# Design

## Context

The popup of `search-popup` opens artists and albums from a search (`api/open`, `core/search.ts`, `SearchPopup.tsx`) with add-all, states, keys and going back. Two things are missing: a way there from a song that is not a search result, and folders. This change adds both to that popup and builds no second place.

Checked against Mopidy 4.0.5, mopidy-local 4.0.1, mopidy-youtube 4.0.4 and, in its source only, mopidy-spotify 5.0.1. The code below comes from a throwaway prototype; take it as it is. Keep to normal use: what is under "Later" is left out on purpose.

## 1. What the sources do

`LibraryProvider.root_directory` is a `Ref` or None. `browse(uri)` returns a list of `Ref(uri, name, type)`, where `name` may be None and `type` is `directory`, `artist`, `album`, `playlist` or `track`. A `Ref` has nothing else, so no artists and no length.

| Source | Folders | An album or artist of a song |
| --- | --- | --- |
| mopidy-local | Albums, Artists, Genres, Release Years, Tracks and more. Below "Albums" and "Artists" `album` and `artist`; below genres and years only `directory` | Both have addresses, and open today |
| `file` | The folders on the disk; songs by file name. No search, so browsing is the only way to them | Names from the tags, never an address |
| mopidy-youtube | "My Youtube playlists" and "artists", both empty unless `youtube/channel_id` is set | The artist is a channel with an address, unless a video has several. The album of a single video is "YouTube Playlist" without an address |
| mopidy-spotify | Top lists, Your music, Playlists: `track`, `artist`, `album`, `playlist` | Both have addresses |
| `stream`, `m3u` | None: no `root_directory`, or no library | Names at most |

Measured: 30,000 songs in one local folder were listed in 0.04 s, 5,000 files in 0.12 s; looking up 100 files took 0.07 s and 100 local songs 0.002 s, all on a local disk. A network disk may need 100 times as long, and the scan of a broken file up to 1 s. "My Youtube artists" of a channel with 30 playlists took 7 s, once.

`lookup` of a folder's address is no way to its songs: mopidy-local logs an error and gives nothing, and `file` gives one "song" that cannot play. So the server has to be told that an address is a folder.

## 2. Server

**`bridge.py`**: `Library` gets `root: str | None`, from `root.uri if root else None`.

**`results.py`**: `Answer` gets `folders: tuple[Ref, ...] = ()` and `more: bool = False`; `__len__` and `merge` stay as they are, as a folder is neither cached nor merged as an `Answer`. `state._make_title(track)` becomes `make_title(name, uri)`, for everything without a name.

```python
MAX_LISTED = 2000  # Entries of a folder.

def from_refs(refs: tuple[Ref, ...]) -> Answer:
    """What a folder lists. Of its songs, only the names are known."""
    # refs[:MAX_LISTED]: Track(uri, name) of TRACK, Artist of ARTIST, Album of
    # ALBUM and PLAYLIST, the Ref itself of DIRECTORY; more=len(refs) > MAX_LISTED.

def with_details(found: Answer, known: Iterable[Track]) -> Answer:
    details = {track.uri: track for track in known}
    return replace(found, tracks=tuple(details.get(track.uri, track) for track in found.tracks))

def make_folder_rows(found: Answer) -> Json:
    # "folders": [{"uri", "name"}] once per URI, _track_rows, _artist_rows and
    # _album_rows without the limits of a search, and "more". Songs are merged by
    # URI only: a book in parts has one title, artist and length for every file.
```

**`search.py`**, in `Question`. `_browse` takes its refs from `_list` too; both share the cache.

```python
FOLDER_SONGS = 100  # So many are looked up, and can be added at once.

async def open_folder(self, uri: str) -> None:
    refs = await self._list(uri)
    self.found = from_refs(refs)
    songs = list(dict.fromkeys(ref.uri for ref in refs if ref.type == Ref.TRACK))
    if len(songs) > FOLDER_SONGS:
        return
    # In parts, so that others can use the backend in between.
    for part in batched(songs, BROWSED_TRACKS, strict=False):
        self.found = with_details(self.found, await self._lookup(part))

async def _list(self, uri: str) -> tuple[Ref, ...]:
    library = self._source.library
    # Cut before the event loop sees it. One more than is shown tells that there are more.
    return await self._source.ask(("browse", uri),
        lambda: library.calls.browse(Uri(uri)).map(lambda refs: tuple(refs)[: MAX_LISTED + 1]))

async def show_root(self) -> None:
    """The source itself, as a folder. Asks nobody."""
    library = self._source.library
    root = Ref.directory(uri=Uri(library.root or ""), name=library.name)
    self.found = Answer(folders=(root,))
```

In `sources.py`, `weigh` counts a tuple of `Ref`s as `1 + len(answer) // 8`: a `Ref` takes 0.6 kB and a `Track` 4.4 kB, and three large folders would otherwise push all search results out of the cache.

**`search_api.py`**: two new types of `POST api/open`, and no new route. Without `sources`, the page would have to know them from a search.

| Body | Answer |
| --- | --- |
| `{"session", "type": "sources"}` | The sources with a `root` that `can("browse")`, sorted by ID. The message of each has one folder: its root, named like the source in the search |
| `{"session", "source", "type": "folder", "uri"}` | The entries of the folder; `not_supported` if the source cannot browse |

```python
kind = body.get("type")  # Read before `source`, which this type does not have.
if kind == "sources":
    listed = [(source, True) for source in await self._sources.ready()
              if source.library.root and source.can("browse")]
    show = Question.show_root
    await self.stream(key, Request(kind), False, listed, show, make_folder_rows)
    return
```

- The message of a source has `folders` and `more` beside `tracks`, `artists` and `albums`. Errors are those of `api/open`: 400 `invalid_request`, also for a folder without `uri`, 403, 413, 415. The limit is 20 s per source.
- `source` may be any scheme of the source: `source_id in s.library.schemes`. A page knows only the address of a song, and `yt:` belongs to the source `youtube`.
- *Alternative for the list:* the entries at the top of all sources together, one level less to press. But the root of `file` is the music directory itself when `media_dirs` has one entry, so 500 folders of artists would bury the other sources, and songs at the top could not be added together.

**`add_api.py`**: `folder = body.get("folder") is True`. Then `find_tracks` skips `find_track`, needs `source.can("browse")` instead of `can_open_uri`, and calls `open_folder` within the same `LOOKUP_LIMIT`. `listed_tracks` takes the rows of a folder for one, so exactly the listed songs are added, and `if folder and len(tracks) > FOLDER_SONGS: raise invalid(...)` counts those, like the page. A folder that is open on somebody's page is in the cache and is added without asking its source.

**`state.py`**: `make_track_row` adds `albumUri` if the album has a name and an address, and `artistUris`, a list in the order of `artists` with None for those without, if any artist has one. Both are left out otherwise. *Cost:* 1,000 local songs grow from 186 to 315 kB per push, 1,000 files or streams not at all. *Alternative:* a request that looks the song up when its details open. It needs an endpoint, a pending state and a source that answers, to save bytes on a local network.

**Waiting.** `browse` and `lookup_many` go only through `Source.ask`: they wait in the lane thread of that source, one call at a time, and the page's wait has a limit. The list of sources waits for nobody: `root` and the name are read once when Mopidy starts. With core and a source stuck it took 1.5 ms. Between two parts of a folder, `Source` sends whatever was asked before the next part, and gives core a chance to use the backend. Nothing waits on core, except adding, in the shared core lane as today. On the event loop, making 2,000 rows from refs took 1.6 ms, and the JSON is made in a thread like that of a search.

**What "add all" means.** The songs that stand directly in the folder, at most 100. *Alternative:* everything below it, which means browsing an unknown number of folders and may add a whole library to a queue that everybody shares. 100 is also the limit of the lookup, so the page knows the length and artist of everything that it offers to add together.

## 3. The session: `core/search.ts`, `core/search-page.ts`

- `Subject` gets `{ kind: "browse" }` and `{ kind: "folder"; source; uri; name }`. `SourceState` gets `folders` and `more`; in `api/search.ts` they are `v.optional(..., [])` and `v.optional(v.boolean(), false)`. `Entry` and `TrackRow` get `albumUri?: string` and `artistUris?: (string | null)[]`.
- `groupsOf`: folders come first, then songs, artists, albums. In `noteOf`, before counting: "Only the first 2000 entries are listed." if a source has `more`, and "Nothing is listed here." for the status `invalid` of anything but a search: its source has gone. A folder with nothing but songs has "12 songs", others "14 entries", the list of sources "3 sources".
- `openBody`: `{ type: "sources" }` for `browse`; the type `folder` with `source` and `uri`. The list of sources is asked for anew every time, so it is right after a restart.

**Levels no longer start at the search.** Until now `levels[depth - 1]` was shown. A page that is opened from the song details stands at depth 1 while the search is kept, and "Browse folders" stands at depth 2 above a start page that is no level. So the state gets `base`: the index in `levels` of what depth 1 shows, `-1` when that is the start page.

```ts
export const levelAt = ({ levels, base }, depth: number): Level | undefined =>
  levels[Math.min(base + depth, levels.length) - 1];

/** Show something one step deeper than `depth`. At 0 the popup is closed, and the search is kept. */
export function openSubject(subject: Subject, depth: number): void {
  const { base, levels } = searchStore.getState();
  if (depth) keepLevels(Math.max(base + depth, 0));
  else keepLevels(levels[0]?.subject.kind === "search" ? 1 : 0);
  const level = newLevel(subject);
  searchStore.setState(({ levels }) => ({ levels: [...levels, level], base: levels.length - depth }));
  ask(level.id);
}

/** For the popup that is opened by itself: the search, else the start page. */
export function showSearch(): void {
  if (searchStore.getState().levels[0]?.subject.kind !== "search") keepLevels(0);
  searchStore.setState({ base: 0 });
}
```

`search()` sets `base: 0` in both of its branches, and `initial` has `base: 0`, so `clearSearch` resets it. `Popup` uses `levelAt(state, depth)`.

In `search-page.ts`:

```ts
export function openSearch(): void {
  // `/` calls this while the popup is open, too.
  if (!searchDepth() && !leaving) { showSearch(); push(1); }
}
// openInSearch: `if (leaving) return;` only. At depth 0 it opens the popup.
// submitSearch, after search(text): at depth 0 there is nothing to go back.
if (searchDepth()) goBack(searchDepth() - 1);
else if (!leaving) push(1);
```

Everything else follows from the existing history: one entry per step without a new address, so the phone's back button, Esc, "Back" and the close button work, `#/queue` stays below, and the focus returns to the song. *Alternative:* pages with addresses of their own, such as `#/album/...`. They could be shared as links, but need a second list with all its states in two looks, a way to add without losing the player's place, and a rule for what lies above what. The popup has all of that.

**An artist without an address** is searched for in all sources, but only from the song details. `api/open` could open it by name, but only in the song's own source: `file` and streams cannot search, and "Live Aid and Queen Official" on YouTube is the artist of one video. Inside the popup the name is plain text, as a search would replace the results or folders that the user is looking at. An album without an address stays text everywhere: "YouTube Playlist" would find nothing useful.

## 4. The popup and the details

- **`shared/SongLinks.tsx`**: `ArtistLinks` and `AlbumLink`, with `song`, `className` and an optional `onLeave`. With an address each is a button: `onLeave?.()`, then `openInSearch({ kind, source, uri, name })`, for an album with `artists: []`. `source` is the scheme, `uri.slice(0, uri.indexOf(":")).toLowerCase()`. An artist without one is a button for `submitSearch(name)` if there is an `onLeave`, else a `MusicText`. `Dialogs.tsx` uses them in "Song details" with `onLeave={closeDialog}`: the browser then gives the focus back to the song first, and after the popup too. `SearchPopup.tsx` uses them without it in an unfolded song, below "Artists" and "Album".
- **`BrowseRow`**: a `<ul role="list">` with one `FolderItem` "Browse folders", which does `openInSearch({ kind: "browse" })`, so `openSubject({ kind: "browse" }, 1)`. It stands in two places:
  - on the start page above the hint or the recent searches, where a phone's keyboard does not cover it;
  - at the end of `Results`, if the level is a search, also of a link: `searching ? <Placeholders /> : <BrowseRow />`. While sources are answering, the grey rows stand at the end, and pressing them does nothing. The row takes their place once nothing more can come above it, so it never moves under a finger. It does not depend on the filters, and comes after "No artists here."

  *Alternative:* a button of its own in the player: a new place in two layouts for something that few use daily.
- **The list of sources** in `Results`: grey rows while searching, then one list without headings, in the order of the first message. Its head is "Back" and "Folders", without a second line.
- **`Opened`** for a folder: its name, and below it what the buttons take. `AddAll` gets `folder`, which `useAdd` passes on as `folder: true`, and `` title={`${name}, ${adds}`} ``, so the words are in the names of the buttons and in what is said after adding. `more` is that of any source.

  | Folder | Line | Buttons add |
  | --- | --- | --- |
  | No songs | Folder | none |
  | `more`, or over 100 songs | Folder · too many songs to add at once | none |
  | 1 song | Folder · 1 song | none: the song has its own |
  | Only songs | Folder · 12 songs | 12 songs |
  | Other entries too | Folder · adds its 12 songs, not its folders | its 12 songs, not its folders |

  At 320 px the last line takes 249 px in Pour and 271 px in Line, of 280. With 100 songs Line needs a second line there, which breaks nothing.
- Albums and artists get `<look.Cover size="row">` beside the name.
- **`Results`** of a folder: a third column `search-folders` before songs and others, over the whole width on a desktop. `FolderItem` looks like an artist's row with the icon in place of a drawing, name in 2 lines.
- **What is not known is not said.** An album's row without artists has no second line and a name of up to 2 lines. A song in a folder without artists and length has no artist line and no sentence about a missing length.
- **`SearchDialog`** gets `opened`: whether there is a level that is something other than a search. Then the list gets the focus instead of the field, on every device: no keyboard covers the page, and Down goes to its first song. `hasResults` is also true while a search is running, for an artist that is searched for from a phone.
- **`Look.icons`** gets `folder`, drawn in each look's own line weight. In `core/shortcuts.ts`, `addEnd` "does" becomes "Add to the end, or open an artist, album or folder". No new shortcuts.

| Size | Both looks |
| --- | --- |
| 320 and 360 px | Rows of 68 px with a square of 48 px for the icon, rounded by the look's `--radius` (at most 14 px). In the details, artists and album are buttons that wrap, at least 44 by 44 px: a name of one letter was 42 px wide |
| Landscape, up to 420 px high | The same rows; the head scrolls away with the list, as for an opened album |
| Desktop | Folders over the whole width, below them songs left, artists and albums right |

Pour has paper, round buttons and its tint behind the icon; Line has a thin line below each row and square corners. Both come from the existing rules for `.search-item` and `--wash`. New rules in `search.css`: `.search-folder`, `.search-subject` (cover beside the name), `.search-links`, `.search-link`. On a desktop, `.search-folders` and `.search-folders + :last-child` get `grid-column: 1 / -1`: songs with nothing beside them take the whole width. `.search-list:has(.search-empty)` becomes `:has(.search-empty:last-child)`, as a row may follow the message now.

| State | What is shown |
| --- | --- |
| Loading | "Searching Files…" with "Stop", and grey rows |
| Empty, failed, too slow, stopped, offline | The notes of the search with "Try again"; "Nothing is listed here." |
| Adding, added, reconnecting, undo | As in the search |

## 5. Failure modes

| Case | Outcome |
| --- | --- |
| Source slow | The list of sources and the folders of others open at once. After 20 s "Files did not answer." with "Try again", which gets the late answer from the cache. Names that were listed stay |
| Lookup of a folder's songs slow | The parts that came have details, the rest names. Adding all gives up after 10 s and adds nothing |
| Source fails | "Try again"; adding: "That did not work. Try again." |
| Source missing or without folders | Not listed; none at all: "Nothing is listed here.", also for a folder of a source that has gone since |
| Address outside the shared folders | `file` refuses it itself and lists nothing |
| Core busy | Browsing goes on; adding is pending, then says what happened |
| Page leaves, or opens something else | The rest of the folder is not asked for |
| Push connection lost | Folders and pages stay, the plate says "Reconnecting…" |
| Several people | A session of its own each; the same folder is asked for once |
| Huge folder | The first 2,000 entries and a note. A phone (4x slowed Chromium) showed 2,000 in 0.7 to 1 s, 5,000 in 2 s |
| Browser does not go back | Closed after 500 ms, as today |

## 6. Tests

These existing tests change, because the behaviour does. All others passed unchanged with the prototype (601 Python, 664 web, 744 layout), and must.

- `core/search-page.test.ts`, "nothing is opened while the popup is closed": now it opens the popup.
- `Dialogs.test.tsx`, "the song details show every field in full": the artists are separate buttons, without a comma.
- `shortcuts.contract.test.tsx`, "Enter runs a recent search": one more Down, past "Browse folders".
- `shortcuts.contract.test.tsx`, "The player keys work on the page" and "The player keys work in the search popup": not because of the behaviour. A busy machine let the song play on, so they now hold `playbackReceivedAt` and check the exact position.
- `layout/search.spec.ts`, "Recent searches are offered on the next visit": still the exact order, but of the buttons in the list below the heading "Recent searches".
- `layout/search.spec.ts`, "Results on the screen stay where they are": leave out the new last row, like those of "tube". All others must still have exactly the same place.
- `layout/shortcuts.spec.ts`, "Going back returns to an album that was clicked": 9 rows, and `rows.nth(7)` instead of 6: with a row below the albums, the seventh is partly hidden before it is clicked.
- `layout/templates.spec.ts`, "every shortened text is readable in full": only a text that equals `track.artists.join(", ")` is compared artist by artist. Every other text must be there whole.

Support: `search-lines.ts` gets `folder(name)`, and `answered` takes `folders` and `more`. The path stays `api/open`, so the fake servers of the web tests need nothing new. In Python a `LibraryProvider` with `root_directory`, `browse`, `lookup_many` and a list of its calls. `layout/search.ts` answers only the last request, so wait for the new one before answering.

## 7. What was tried, and what was not

With the prototype on the dev Mopidy: all requests of section 2 for local, files and YouTube, also with a channel. In both looks at 360 and 1280 px there: a search, "Browse folders" below it, Files (whose root is its one directory, with three songs at the top), adding them, `/`, and back step by step to the same results.

With fake backends: the list of sources while core and a source are stuck; the parts of a folder, a search between them, 100, 101 and 2,500 entries, the same song twice, failure and empty folders. In Chromium in both looks at 320, 360 and 1280 px: the list of sources, the new row while searching, below results, with each filter and under "Nothing was found.", Down, Up, Enter and Esc on it, an artist without an address in a row and in the details. At 360 and 1280 px: album, artist and unknown artist from the queue, back in all four ways, focus and scroll position, the kept search, four levels of folders and a reload in between. The odd names on all nine screens, also tapping and contrast; the only fault was the button of 42 px.

Not tried: Spotify; a network disk; a real phone, iOS Safari and Firefox; a folder that is too slow; the pages with a screen reader.

## Later

- Browsing: opening the popup again at the folder where one was; jumping to a letter in a long folder; artists and lengths in folders with more than 100 songs; the end of the alphabet beyond 2,000 entries, which search still finds; sources whose names for the same song differ between folder and lookup.
- Adding a folder with everything below it, or all songs of an artist.
- "My Youtube artists" of a channel with very many playlists may need "Try again".
- If the queue row that opened the details is removed while the album is open, closing leaves the focus on the page body.
- A reload deep in folders shows the start page, and each step then needs its own Back.
- A folder page that is open for more than 5 minutes is read again when it is added.
