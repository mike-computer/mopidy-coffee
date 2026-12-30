# Tasks

Test first in every task: write the named scenarios as tests, see them fail, then implement. `make check` passes at the end of each. Sections are those of design.md; take its code as it is. Section 6 lists the only existing tests that may change.

## 1. Server

- [x] 1.1 **Folders.** `root` in `bridge.py`; `from_refs`, `with_details` and `make_folder_rows` in `results.py`; `make_title` in `state.py`; `show_root`, `open_folder` and `_list` in `search.py`; `weigh` in `sources.py`; the types `sources` and `folder` and sources by any scheme in `search_api.py` (section 2).
  - Tests in the new `tests/test_browse_api.py`, over HTTP with `running_server`: all scenarios of "The sources with folders are listed", "A folder can be opened" and "Browsing holds up nobody", and "The source of a song is found by the scheme of its address". Hold the slow source at a `Gate` and wait until it is reached. In `tests/test_sources.py`: a large folder leaves other answers in the cache.
- [x] 1.2 **Adding a folder, and addresses of a song.** `folder` in `add_api.py`; `albumUri` and `artistUris` in `state.py` (section 2).
  - Tests in `tests/test_add_api.py`: all scenarios of "The songs of a folder can be added together"; patch `add_api.LOOKUP_LIMIT` for the slow one; 101 entries of which two are the same song are added. In `tests/test_state.py` and `tests/test_hub.py`: both scenarios of "A song names the addresses of its artists and album".

## 2. Shared core

- [ ] 2.1 **Session and history.** The schemas in `api/`, `base`, `levelAt`, `openSubject`, `showSearch`, `groupsOf`, `noteOf` and `openBody` in `core/search.ts`; `openSearch`, `openInSearch` and `submitSearch` in `core/search-page.ts`; `folder` in `core/add.ts`; the test support (sections 3 and 6).
  - Tests in `core/search-page.test.ts`: "Browsing leads from the start page to an album and back", also after a reload in between (history state without levels), "The last search is still there afterwards", "A search from an album of the page starts at the results", "`/` in an opened folder keeps the folder" (`openSearch` changes neither the level nor the depth), and the close button two steps deep with the address `#/queue`. In `core/search.test.ts`: "A cut folder says so", "A folder that failed can be tried again", "A folder whose source has gone is empty", "The sources are listed anew every time", and the words for songs, entries and sources.

## 3. The popup, in both looks

- [ ] 3.1 **Folders.** `BrowseRow` in both places, `FolderItem`, the list of sources, the head with covers, `factsOf` and adding a folder, rows with only a name, `opened` in `SearchDialog`, the icon in both looks, `search.css`, the text of the shortcut (section 4).
  - Contract tests in the new `templates/library.contract.test.tsx` with `describeTemplates`: the other scenarios of "Folders are browsed in the search popup", all of "A folder says what adding it takes", with 100 and 101 songs, "`/` in an opened folder keeps the folder" with the key, and `findAxeViolations` for "Every library page is readable and accessible".
- [ ] 3.2 **From a song to its artists and album.** `SongLinks.tsx`, in `Dialogs.tsx` and in the unfolded row (section 4).
  - Contract tests in the same file: all scenarios of "A song leads to its artists and its album". In "The field is ready for typing" of the popup: a page that is opened from the details has the focus in the list.

## 4. Real browser

- [ ] 4.1 **Layout checks** in the new `web/layout/library.spec.ts`, for both looks: "Going back returns to the queue" with each of the four ways, in Pour on a phone at `#/queue`; "Folders are used with the keyboard", "Browse folders is reached with the keyboard below the results" and "Results lead to the folders and back" with real keys; "Browse folders does not move under a finger", also when the last source fails; "No odd name breaks a library page" and "Every control of a library page can be tapped" (both `@edge`), also the details of songs with many artists and with names of one letter; the contrast; and that the list, not the field, has the focus in a page opened from the details. In `layout/search.spec.ts`: folders in "Every shortened text of a search result is readable in full".
  - `make layout` passes. Look at the start page, the sources, results with the new last row, "Nothing was found.", a folder with songs and folders, an album from the queue and the details at 320, 360, 740 x 360 and 1280 px, in both looks.

## 5. Smoke run and docs

- [ ] 5.1 **On the dev Mopidy**, on a port of its own, with two windows, one per look, 360 px with touch and 1280 px: browse Files, Local media and YouTube from the start page and from below results; add a folder and an album; from the current song and from the queue to its album and artist and back with the browser's back button; a YouTube song's channel; a file's artist. Screenshots go to the lead, not into the PR. Add browsing and the ways from a song to the list in `README.md`. Do not edit `CLAUDE.md`: report to the lead what its layout table needs. Stop the Mopidy.
