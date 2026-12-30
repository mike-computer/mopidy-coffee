# Design

## Context

Builds on `add-library-pages` as if merged: its popup (`BrowseRow`, `FolderItem`, `levelAt`, `openInSearch`), its rows, add-all, keys, covers and history are reused. The code below comes from a throwaway prototype on commit `8b842ae` of that change; take it as it is. Where a name differs after the merge, follow the merged code.

## 1. What Mopidy does

Read in Mopidy 4.0.5, mopidy-local 4.0.1, mopidy-youtube 4.0.4 and, only in its source, mopidy-spotify 5.0.1; the first three also run.

| Source | `as_list()` | `lookup(uri)` | `create(name)`, `save(playlist)` |
| --- | --- | --- | --- |
| Mopidy's `m3u` (enabled by default) | `Ref`s of the `.m3u` and `.m3u8` files directly in its folder, by name | `Playlist` whose tracks have only `uri` and `name`; None if gone | Both work at once |
| mopidy-spotify | The user's playlists, from the web | Full tracks | Overridden, but do nothing and return None |
| local, YouTube, `file`, `stream` | No provider: `backend.playlists` is None | | |

- **Where files go:** `m3u/playlists_dir`, else `<core/data_dir>/m3u`: `~/.local/share/mopidy/m3u` for a user, `/var/lib/mopidy/m3u` for the system service. Mopidy creates the folder. Saving worked on the dev Mopidy without any configuration.
- **`create` empties an existing file of the same name without a word.** `save` then writes the songs, and returns None after an `OSError`.
- **What is kept of a song:** `#EXTINF:-1,<name>` and the address. No artist, album or length. A line break in a title is written as it is, so the rest of the title becomes a song of its own.
- `/` in a name becomes `|`; nothing leaves the folder. A file name may have 255 bytes.
- `as_list` may return None, and a `Ref` or `Track` may have no name.
- **`core.playlists` waits in core's thread** for the backend, `as_list` for all of them: a slow disk or Spotify would stop play, pause and volume for everybody. So it is never used. What core adds is one event, which we send ourselves.

Measured on the dev Mopidy: 200 playlists listed in 0.014 s; 500 songs of `m3u` read, and not found in local, in 0.1 to 0.25 s; 500 files looked up in 2 s; 10,000 songs saved in 0.04 s. **YouTube needs 0.6 to 1 s for each song**, also for several in one call: 10 in 8 s, so a saved evening of 60 songs would take a minute. This shapes section 3.

## 2. Server: the sources

**`bridge.py`**: `Library` gets `playlist_methods: frozenset[str] = frozenset()`, `has_songs: bool = True`, and the property `playlists -> PlaylistsProviderProxy` (`self.backend.playlists`). `describe_library` asks for `library` and `playlists` with `ProxyGetAttr` and joins both. It returns None only if both are None or there is no scheme; `has_songs=library is not None`, `root` and `methods` are empty without a library. The comparison with the base class becomes `overridden(provider, base, names)`, for `METHODS` and `PLAYLIST_METHODS = ("as_list", "lookup")`.

**`sources.py`**: the present `ready()` becomes `_all()`. `ready()` returns those with `has_songs`, so searches, covers and folders see what they saw before. `with_playlists()` returns those that have `as_list` and `lookup`.

- `Source.ask(..., fresh=True)`: shared and queued like any call, but neither taken from the cache nor kept (`_Call.keep`). For what others may change at any time.
- `Source.command(send, max_wait)`: `self._lane.call(send, max_wait)`. For what changes something: never shared, never in the queue of reads.

**`tests/test_architecture.py`** also forbids `core.playlists`, like `core.library`.

## 3. Server: listing, opening, adding

**`search_api.py`**, two types of `POST api/open`; errors and the limit of 20 s are those of `api/open`:

| Body | Message of each source |
| --- | --- |
| `{"session", "type": "playlists"}` | From `with_playlists()`. The playlists in `albums`, by `from_refs` and `make_folder_rows` |
| `{"session", "source", "type": "playlist", "uri"}` | `tracks` and `more`; `source` is looked for in `with_playlists()`, else 400 |

**`search.py`**, in `Question`:

```python
DETAILS_LIMIT = 5.0  # For the songs of a playlist; below the limit for adding it.

async def list_playlists(self) -> None:
    # ask(("playlists",), as_list().map(lambda refs: tuple(refs or ())[: MAX_LISTED + 1]), fresh=True)
    # self.found = from_refs(refs)

async def open_playlist(self, uri: str, sources: Iterable[Source], memory: SongMemory) -> None:
    # 1. ask(("playlist", uri), lookup(uri).map(tracks[: MAX_OPENED_TRACKS + 1], or () for None), fresh=True)
    # 2. The first 500, once per address; more=len(tracks) > MAX_OPENED_TRACKS.
    # 3. with_details(found, await asyncio.to_thread(memory.recall, <the addresses>))
    # 4. Group what still has neither artists nor length by find_owner(sources, uri),
    #    without web addresses: a dead radio station takes 5 s, and has no length anyway.
    # 5. All owners at the same time within asyncio.timeout(DETAILS_LIMIT). For each owner
    #    batched(uris, BROWSED_TRACKS if owner.can("lookup_many") else 1), with
    #    Question(owner)._lookup(part), then with_details. An error ends that owner's part
    #    with a warning in the log; the timeout ends all. Neither changes the status.
    #    A lookup of one address: detail.replace(uri=<that address>) before anything else.
    # 6. await asyncio.to_thread(memory.remember, <the tracks that were found>)
```

- One by one, because only a source with its own `lookup_many` (Spotify) is quicker with 25, and a running call cannot be stopped: others get their turn after each song.
- `sources` is `ready()`, the owners of the songs; `self._source` is the owner of the playlist.
- **A song that is gone:** some sources still answer. mopidy-youtube gives a track `youtube:video:unknown` named "Unknown", and Mopidy's `file` one named after the missing file. Only an answer with a named artist or a length above 0 is used or remembered (`results.says_more`), so the listed title stays. When mopidy-youtube finds no data on a page it answers with one artist without a name and a length of 0: remembered, that would have kept the song without its artist for good. Added while implementing.
- **The listed address is kept.** YouTube answers the lookup of `yt:video:x` with a track named `youtube:video:x`. `with_details` and `remember` go by the address, so without this such songs would never get their details, and each opening would take the full 5 s.
- `with_details` keeps the listed name if a lookup has none: `detail.replace(name=detail.name or track.name)`.
- `results.make_playlist_rows(found)`: `make_track_row` for every track, without `_track_rows`, which merges songs with equal title, artists and length. In the prototype it swallowed 3 of 7 songs that were in two sources.

**`song_memory.py`**, new, about 50 lines: `SongMemory(config)` with `remember(tracks)` and `recall(uris) -> list[Track]`. One SQLite table `songs (uri TEXT PRIMARY KEY, track TEXT)` with `track.model_dump_json(exclude_defaults=True)` and `Track.model_validate_json`; `INSERT OR REPLACE`. Both methods begin with `with closing(sqlite3.connect(path)) as db, db:` (`closing` alone does not commit) and `CREATE TABLE IF NOT EXISTS`. Only songs with artists or a length are kept. Both methods block and run in `asyncio.to_thread`; both catch `sqlite3.Error` and `OSError`, log a warning, and go on without. In `recall` a row that cannot be read (`ValueError`) is skipped by itself. `SongMemory(config)` is made in `web.make_routes` and handed to the search, add and save handlers. The file is `Extension.get_data_dir(config) / "songs.db"`, and **that call belongs into the two methods, inside the `try`**: it creates the folder and raises when it cannot, and in `make_routes` this would take the whole page away. The file needs no clean-up, at about 260 bytes a song. 10,000 songs: 2.6 MB, written in 0.03 s, 500 read in 0.003 s. With it, 60 YouTube songs were open with all details in 0.003 s after a restart, instead of 8 of 60 after 5 s.
*Alternatives:* titles only, but then the player has no length: no waiting times, no seeking, and no artist. Waiting for all lookups: a minute. The artist inside the saved title: it would be shown twice, and other clients would show it, too. Looking up later: entries of Mopidy's queue cannot be changed.

**`add_api.py`**: `{"uri", "at", "playlist": true}`. The source comes from `with_playlists()`, and `find_tracks` gets how to open what is asked for: `Question.open_uri`, `open_folder`, or `partial(open_playlist, sources=..., memory=...)`. For a playlist it skips `source.find_track` and `can_open_uri`, and returns `question.found.tracks`, not `listed_tracks`. The limit stays 10 s.
**Limit:** the first 500 songs, as many as are listed, and the page says so. *Alternative:* refusing a long one as for a folder (100): then a saved queue of 150 songs could never be put back.

## 4. Server: saving

`POST api/playlists/save` with `{"name"}`, in the new `playlist_api.py`:

| Status, code | When |
| --- | --- |
| 204 | Saved |
| 400 `invalid_request` | `name` is not a text of 1 to 60 characters (`read_text`), nothing is left of it without spaces and dots, or the queue is empty |
| 404 `not_found` | No source with the ID `m3u` |
| 409 `name_taken` | A playlist of that name exists |
| 502, 504 | As for every command, `SAVE_LIMIT = 15.0` seconds for all of it |

```python
name = " ".join(read_text(self.read_body(), "name", MAX_NAME).split())  # not name.strip(". "): 400

def save(library: Library, name: str, tracks: Sequence[Track]) -> MopidyFuture[bool]:
    playlists = library.playlists

    def create(refs: Iterable[Ref] | None) -> MopidyFuture[bool] | bool:
        if any(alike(ref.name) == alike(name) for ref in refs or ()):
            return False  # `create` would empty it.
        return then(playlists.create(name), fill)

    def fill(playlist: Playlist | None) -> MopidyFuture[bool]:
        if playlist is None:
            raise NotSaved  # An exception of this module; the backend's log says why.
        songs = tuple(on_one_line(track) for track in tracks)
        return then(playlists.save(playlist.replace(tracks=songs)), report)

    def report(saved: Playlist | None) -> bool:
        if saved is None:
            raise NotSaved
        CoreListener.send("playlist_changed", playlist=saved)  # As core does. Waits for nobody.
        return True

    return then(playlists.as_list(), create)
```

- `alike(name)`: NFKC, `casefold()`, `/` as `|`. On macOS "party" and "Party" are one file, and on every system "AC/DC" and "AC|DC".
- **All of it is one call of the source's lane**, so of two people with one name the second is refused. Do not split it. Six at once gave one 204 and five 409.
- `on_one_line(track)`: `track.replace(name=" ".join((track.name or "").split()) or None)`.
- The queue comes from `core.tracklist.get_tracks()` through `run_command`. Its `try` and `except` become `CommandHandler.carry_out(call)`, which also wraps `source.command(lambda: save(...), <what is left of SAVE_LIMIT>)`. Then `memory.remember(tracks)`.
- 60 characters are at most 240 bytes, plus `.m3u8`.
- **`m3u` by name**, against the rule to hardcode no source: a playlist of the queue needs a place that takes songs of every source, Spotify overrides `create` without doing anything, so support cannot be seen, and Mopidy's MPD server has the same default.
- **No replacing.** *Alternative:* a question "Replace?". It is an edit, which is not on the feature list, needs one more state in both looks, and one person could still replace what another has just saved.

**Waiting.** `as_list`, `lookup`, `create` and `save` wait in the lane thread of the playlist's source, songs in those of their sources, the queue in the core lane, SQLite in a worker thread. The event loop only awaits. Core waits for none of them; `m3u` has neither songs nor playback, so even a stuck disk only stops playlists.

## 5. The page

**Where.** "Playlists" is a second `FolderItem` in `BrowseRow`, after "Browse folders", so it stands on the start page and below finished results in both looks, and `/`, Down still leads to the folders. `FolderItem` gets `icon`, and `Look.icons` gets `playlist`: Pour's `QueueIcon`, and in Line a new `PlaylistIcon` (`<path d="M3 6h18M3 12h9M3 18h9" />` and `solid("M15 10.500v10l7-5z")`).
**Saving** stands at the head of that list. *Alternatives:* a third button beside "Shuffle" and "Clear": a new place in two layouts for a rare action, and the name would still need a dialog. One level deeper among the folders: harder to find, and playlists have no folder.

**`core/search.ts`**: `Subject` gets `{ kind: "playlists" }` and `{ kind: "playlist"; source; uri; name }`; `openBody` sends `{ type: "playlists" }` and the type `playlist`. `noteOf`: "3 playlists", "12 songs", "There are no playlists yet.", and with `more` "Only the first 500 songs are listed." `outdate(id)` marks a level whose list has changed, and `refreshOutdated(id)`, which `SaveQueue` calls in an effect, asks again: only while the list is shown, as the server takes a request for what is opened in place of the one before. The rows stay until the answer replaces them.
**`core/add.ts`**: `folder?: boolean` becomes `list?: "folder" | "playlist"`, sent as `[list]: true`.
**`api/commands.ts`**: 409 gives the result `taken`. In `core/commands.ts` it leaves no failed command, like `done`.
**`core/playlists.ts`**, new: `SAVE = "save-playlist"` and `saveQueue(name)`, the only place that sends the command; after `done` it calls `say("Playlist saved")`.

**`SearchPopup.tsx`**
- `List` has the heading "Playlists · m3u" for `playlists`, and `AlbumItem` gets `kind`. `inFolder` is also true in a playlist.
- `PlaylistHead`: cover and name as in `ItemHead`, and `playlistFacts`: "Playlist", "Playlist · 1 song", "Playlist · 12 songs", "Playlist · adds its first 500 songs"; `AddAll` from 2 songs on, with `title` `` `${name}, 12 songs` `` or `` `${name}, its first 500 songs` ``.
- `SaveQueue`, between `Opened` and `Results` for `playlists`: a `<form className="search-save">` with `<p role="status">` and a row of a `.search-field` with an `<input type="text" maxLength={60} enterKeyHint="done" autoComplete="off" aria-label="Name of the new playlist" placeholder="Name">` and `<button type="submit" className="search-add" data-place="end">Save</button>`, which has `aria-busy` while pending and `aria-disabled` without songs. Without `autoComplete="off"` a browser may offer the user's own name, and its list takes Down and Esc. The first input of the popup stays the search field, to which `/` leads.

```tsx
const save = async () => {
  if (empty || pending) return;
  if (!name.trim()) return field.current?.focus();
  const result = await saveQueue(name);
  // Not if the user has gone on meanwhile.
  const here = form.current?.contains(document.activeElement);
  if (result === "taken") {
    setTaken(true); // Until the next letter.
    if (here) { field.current?.focus(); field.current?.select(); }
    return;
  }
  if (result === "done") { setName(""); outdate(level.id); }
  // A phone's keyboard would cover the message.
  if (here) list.current?.focus({ preventScroll: true });
};
```

The line says one of "Save the queue as a playlist", "This name is taken. Choose another.", "The queue is empty: nothing to save." Each fits one line at 320 px (at most 262 of 280 px). It is there and not in the message at the bottom because a phone's keyboard covers that one.

| Size | Both looks |
| --- | --- |
| 320 and 360 px | Field and "Save" (72 px) in one row of 52 px; rows of 68 px, names in 2 lines |
| Landscape, up to 420 px high | The same; the form scrolls away with the list |
| Desktop | The form is at most 560 px wide; the playlists use the whole width |

New rules in `search.css`: `.search-save` (padding `0 20px 12px`, 15 px, `max-width: 560px`) and `.search-save-row` (flex, gap 8 px, margin 4 px above; its button 72 by 52 px at least, padding 16 px). In `line.css`, `.search-opened .search-add` becomes `:is(.search-opened, .search-save) .search-add`, or "Save" has no edge. Pour has its round field and dark button from the existing rules.

| State | What is shown |
| --- | --- |
| Loading | "Searching m3u…" with "Stop", the form, grey rows |
| Empty, failed, stopped, offline | "There are no playlists yet.", and the notes of the popup with "Try again"; the form stays |
| Saving, adding, reconnecting | The button pulses; the rest as in the search |

## 6. Failure modes

| Case | Outcome |
| --- | --- |
| Source of playlists slow or failing | Others are listed; after 20 s "… did not answer." with "Try again". Adding: 10 s, nothing added |
| Source of the songs slow, failing, missing | After 5 s titles only, for listing and adding. Songs found by then are remembered, so it gets better each time |
| Song that no longer exists | Listed and added with its title; Mopidy skips it when its turn comes |
| `m3u` disabled, folder not writable, disk full | "That did not work. Try again." |
| Writing the new playlist fails or raises | The empty one that the request made is deleted. If that fails too, or the call runs out of time, it stays, and its name counts as taken |
| A song parsed from JSON (restored queue, cache of mopidy-youtube) | Copied with `model_copy`: `replace` fails for it |
| A name with half a character (`\ud800`) | 400: it would be written as another name |
| Core busy | Lists work; adding and saving are pending, then say what happened |
| Page leaves | Opening: the rest is not asked for. Saving goes on |
| Push connection lost | The pages stay, "Reconnecting…"; a save without an answer "may still happen", and a second try then says that the name is taken |
| Several people save at once | One after the other; the second with one name is refused |
| Empty playlist, or gone meanwhile | "Nothing is listed here."; adding: 404 |
| `songs.db` damaged, or it or its folder not writable | A warning in the log, and titles until the source has answered |

**Added while implementing:** the help sheet and the README name playlists among what Enter opens; a delta for `search-popup` (an opened playlist lasts as long as an opened album); the requirement of `library-pages` about "Browse folders" is shorter, to stay below 500 characters.

## 7. Tests

These existing tests change; all others passed unchanged with the prototype (Python, web, and the three layout files below at every size), and must:
- `library.contract.test.tsx`, "A search that found nothing offers the folders" and "Browse folders does not move under a finger": two rows at the end instead of one.
- `shortcuts.contract.test.tsx`, "Enter runs a recent search": one more Down.
- `web/layout/` as of commit `8e0beff`, with "Playlists" as one more row at the end: `library.spec.ts`, "Browse folders does not move under a finger": the text of the last element is "Browse foldersPlaylists". `search.spec.ts`, "Results on the screen stay where they are": the filter also leaves "Playlists" out. `shortcuts.spec.ts`, "Going back returns to an album that was clicked": 10 rows, in a window 488 px high instead of 420, so that the album clicked is as far from the end as before. `templates.spec.ts` passed as it is.
- `shortcuts.contract.test.tsx`, "The help lists what works": the help names playlists.
- `web/layout/search.spec.ts`, "Every shortened text of a search result is readable in full": also the names of playlists.
- `tests/test_architecture.py`: `core.playlists` is banned as `core.library` is, and so is `replace()` of a Mopidy model.

Support: in Python the real `m3u` backend on `tmp_path`, without a running Mopidy. Load it like `http` in `tests/mopidy_http.py`: `entry_points(group="mopidy.ext")["m3u"].load()().setup(registry)`, then `registry["backend"][0].start(config=..., audio=None)` with `{"core": {"data_dir"}, "m3u": {"playlists_dir", "base_dir": None, "default_encoding": "utf-8", "default_extension": ".m3u8"}}`, inside `running_mopidy()` and before `running_server()`. For slow, failing and Spotify-like sources a fake `PlaylistsProvider` with a `Gate`. `playlists.spec.ts` answers `api/playlists/save` itself, so `web/layout/search.ts` did not change.

## 8. What was tried, and what was not

On the dev Mopidy with 200 playlists, one of them with 1,000 songs of files and YouTube, in both looks at 320, 360, 740 x 360 and 1280 px: listing, a taken name, saving, opening, adding, Esc back to the same row, closing; saving by touch and going on with keys at `#/queue`; "Playlists" below the results of a search, closing from there, and the same results again; the queue of 60 YouTube songs saved and opened after a restart; a full queue of 10,000 saved; six saves at once; the names of the spec; dead stations, missing files and removed videos; the event as another client gets it.

Not tried: Spotify, a network disk, a real phone and its keyboard, iOS Safari and Firefox, a screen reader, two sources of playlists at once, and the odd names in every place and size of `make layout`.

## Later

- Playlists: songs beyond the first 500; a filter or natural order ("Evening 10" before "Evening 2") for hundreds of playlists; a new playlist scrolled into view; saving when `m3u` is disabled, with words of its own; on a disk that ignores case, an existing `Friday.M3U8` is not listed and could be replaced; a damaged `songs.db` is not repaired; a save that runs out of time while the queue is read says "It may still happen"; another program that creates the same name in the milliseconds between our look and our write; an empty playlist that stays after the disk was full; entries that are albums or folders; a song whose tags changed keeps the remembered ones; names with control characters.
