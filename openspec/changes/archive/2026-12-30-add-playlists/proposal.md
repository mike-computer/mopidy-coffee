# Proposal

## Why

A queue that took an evening to build is gone afterwards, and playlists that are stored on the Mopidy server cannot be reached from the page at all.

## What Changes

- "Playlists", below "Browse folders" on the start page of the search popup and below the results of a search, lists the stored playlists of all sources.
- A playlist opens like an album: its songs, with play now, play next and add to end for all of them. Of a playlist with more than 500 songs the first 500 are listed and added, and the page says so.
- Above the list, the queue can be saved as a new playlist under a name. A name that exists is refused, so a playlist is never replaced.
- Mopidy's playlists keep only the address and title of a song. The extension remembers artists, album and length of saved songs in a small file, because YouTube needs about a second to look up each song again.
- No new place in the player, in neither look.

## Capabilities

### New Capabilities

- `playlists`: listing, opening and saving playlists, and their pages in the popup.

### Modified Capabilities

- `queue-adding`: a stored playlist can be added, also while the source of its songs is slow.
- `search-engine`: stored playlists are never answered from the cache.
- `frontend-core`: a name that is taken is not a failed command.
- `library-pages`: "Browse folders" is no longer the last row, "Playlists" follows it.
- `search-popup`: an opened playlist lasts as long as an opened album.
- `keyboard-shortcuts`: the keys of the results also work on playlists.
- `layout-robustness`: the shortened name of a playlist is read in full in the opened playlist.

## Out of scope

- Renaming, editing, reordering, deleting and replacing playlists: not on the feature list.
- Folders, albums and artists: `add-library-pages`, on which this change builds. Do not start before it is merged.
- What is under "Later" in design.md, and the templates on hold.

## Impact

- Python: new `playlist_api.py` and `song_memory.py`; `bridge.py`, `sources.py`, `search.py`, `results.py`, `search_api.py`, `add_api.py`, `api.py` and `web.py`. New route `api/playlists/save`; `api/open` gets the types `playlists` and `playlist`, and `api/queue/add` the field `playlist`. New file `coffee/songs.db` in Mopidy's data directory.
- Web: new `core/playlists.ts`; `api/`, `core/search.ts`, `core/add.ts`, `core/commands.ts`, `core/shortcuts.ts`, the shared popup, and one icon in Line.
- Existing APIs of Mopidy 4.0.5: `PlaylistsProvider.as_list`, `lookup`, `create` and `save`, `CoreListener.send`, `core.tracklist.get_tracks`, `Extension.get_data_dir`. `sqlite3` from the standard library. No new dependency.
