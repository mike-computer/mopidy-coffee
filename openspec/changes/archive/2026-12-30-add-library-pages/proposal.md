# Proposal

## Why

An album or artist opens only from a search result, so nobody gets from the song that plays to the rest of its album. Folders cannot be seen at all, and for sources without a search, such as Mopidy's own `file` extension, that means that their music cannot be reached from the page.

## What Changes

- The song details, which open from the current song and from every song in the queue, lead to the song's artists and album. So does an unfolded song in the search results.
- "Browse folders", on the start page of the search popup and below the results of a search, lists the sources that have folders. Each opens like a folder, as deep as they go. Artists, albums and playlists in them open like search results.
- The songs of a folder, from 2 to 100, can be added together: play now, play next or add to end. The page says how many they are, and that folders inside are left out. Albums can be already.
- The page of an album or artist shows its cover.
- All of this opens in the search popup, which becomes the shared layout of the library. It is smaller than the roadmap row sounds: opened artists and albums, adding a whole album, going back, the states, the keys and the styles of both looks exist and are reused.

## Capabilities

### New Capabilities

- `library-pages`: browsing the folders of the sources, and the ways from a song to its artists and album.

### Modified Capabilities

- `search-popup`: it also opens from the song details, with the focus in the list; what was opened lasts until the popup is closed.
- `search-engine`: a source can be named by any of its URI schemes.
- `keyboard-shortcuts`: the keys of the results also work on folders and "Browse folders".
- `queue-adding`: the songs of a folder can be added together.
- `state-push`: a song names the addresses of its artists and album, if it has them.
- `layout-robustness`: the shortened name of a folder is read in full in the opened folder.

## Out of scope

- Stored playlists and saving the queue: `add-playlists`. It can reuse this layout: a playlist is one more subject of the popup with the same rows and "add all", and the list of playlists one more row on the start page.
- Adding a folder with everything below it, adding all songs of an artist, and the other cases under "Later" in design.md.
- The templates on hold.

## Impact

- Python: `bridge.py`, `state.py`, `results.py`, `search.py`, `search_api.py`, `sources.py` and `add_api.py`. No new route: `api/open` gets the types `sources` and `folder`, and `api/queue/add` the field `folder`.
- Web: `api/`, `core/search.ts`, `core/search-page.ts`, `core/add.ts`, the shared popup and dialogs, and one icon in each look.
- Existing APIs of Mopidy 4.0.5: `LibraryProvider.root_directory`, `browse` and `lookup_many`, `Ref` and `ModelType`. No new dependency.
