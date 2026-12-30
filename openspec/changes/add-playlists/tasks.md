# Tasks

Start only when `add-library-pages` is merged. Test first in every task: write the named scenarios as tests, see them fail, then implement. `make check` passes at the end of each. Sections are those of design.md; take its code as it is. Section 7 lists the only existing tests that may change.

## 1. Server

- [x] 1.1 **Sources with playlists, and their list.** `bridge.py`, `ready`, `with_playlists`, `fresh` and `command` in `sources.py`, `list_playlists`, the type `playlists`, and the ban on `core.playlists` (sections 2 and 3).
  - Tests in the new `tests/test_playlist_api.py`, over HTTP with `running_server`, and its support (section 7): all scenarios of "The stored playlists are listed", and the first half of "A stored playlist is read anew every time". Hold slow sources at a `Gate` and wait until it is reached. In `tests/test_architecture.py`: `core.playlists` is found.
- [ ] 1.2 **Opening a playlist.** `song_memory.py`, `open_playlist`, `with_details`, `make_playlist_rows` and the type `playlist` (section 3).
  - Tests in `tests/test_playlist_api.py`: all scenarios of "A stored playlist can be opened", and the rest of "A stored playlist is read anew every time"; patch `search.DETAILS_LIMIT` for the stuck source. In the new `tests/test_song_memory.py`: a song comes back equal, one with only a title is not kept, one that cannot be read hides only itself, and "A damaged memory does no harm", also with `get_data_dir` raising `OSError`, where the page itself is still served.
- [ ] 1.3 **Adding a playlist.** `add_api.py` (section 3).
  - Tests in `tests/test_add_api.py`: all scenarios of "A stored playlist can be added".
- [ ] 1.4 **Saving the queue.** `playlist_api.py`, `carry_out`, the route (section 4).
  - Tests in `tests/test_playlist_api.py`: all scenarios of "The queue can be saved as a playlist", "Saving never replaces a playlist" and "Details of saved songs are remembered". Patch `playlist_api.SAVE_LIMIT` for the slow disk. Compare the files in `tmp_path` before and after a refused save. The restart is a second `running_server` with the same data directory.

## 2. Shared core

- [ ] 2.1 **Session, adding and saving.** `api/commands.ts`, `core/commands.ts`, `core/search.ts`, `core/add.ts` and `core/playlists.ts` (section 5).
  - Tests: "A name that is taken is not a failed command" in `core/commands.test.ts`; in `core/search.test.ts` the words of `noteOf`, "The list stays while it is asked for again", and the bodies of both types; in `core/add.test.tsx` the body with `playlist`.

## 3. The popup, in both looks

- [ ] 3.1 **Finding, opening and adding.** `BrowseRow`, `FolderItem`, `PlaylistHead`, `List`, `AlbumItem`, the icons (section 5).
  - Contract tests in the new `templates/playlists.contract.test.tsx` with `describeTemplates`: all scenarios of "Playlists are found in the search popup", "A whole playlist can be added from the popup" and "The phone's back button leaves one step at a time". Change the contract tests that section 7 names.
- [ ] 3.2 **Saving.** `SaveQueue` and the styles (section 5).
  - Contract tests in the same file: the other scenarios of "The queue is saved from the list of playlists", "Typing a name is not a shortcut", and `findAxeViolations` for "Every playlist page is readable and accessible".

## 4. Real browser

- [ ] 4.1 **Layout checks** in the new `web/layout/playlists.spec.ts`, for both looks: the first three scenarios of "Playlists work with any mix of touch, mouse and keys" with real taps, clicks and keys, and 200 playlists; "No odd name breaks a playlist page" and "Every control of a playlist page can be tapped" (both `@edge`); "The form does not move"; the contrast. On pages with hundreds of rows wait with `locator.waitFor()`, not `expect(locator)`, and run the new file once with `--repeat-each=20`. Change the layout tests that section 7 names, and in `layout/search.spec.ts` add playlists to "Every shortened text of a search result is readable in full".
  - `make layout` passes. Look at the start page, the list with each of the three lines above the field, an opened playlist with 12 songs, with titles only and with 500, at 320, 360, 740 x 360 and 1280 px in both looks.

## 5. Smoke run and docs

- [ ] 5.1 **On the dev Mopidy**, on a port of its own, with two windows, one per look, 360 px with touch and 1280 px: build a queue from Local media, Files and YouTube, save it, try the same name in the other window, clear the queue, restart Mopidy, and add the playlist again; all artists and lengths are there. Put 200 playlists and one of 1,000 songs into its folder and do it once more. Open "Playlists" below the results of a search. Screenshots go to the lead, not into the PR. Add playlists to the list in `README.md`, with the folder of the files. Do not edit `CLAUDE.md`: report to the lead what its layout table needs. Stop the Mopidy.
