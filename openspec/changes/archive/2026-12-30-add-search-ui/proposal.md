# Proposal

## Why

The server can search every source, but the page has no search and nobody can add a song from Mopidy Coffee yet. Search is the feature users touch most and the main reason for replacing mopidy-party.

## What Changes

- A search popup in Pour and Line, above the current screen: the field, filters by type and source, results per source as they arrive, and artists and albums opened in place.
- Play now, play next and add to end, for a song and for a whole album, playlist or link. "Play now" keeps everything that others have queued.
- A server command that adds to the queue. It looks songs up without occupying core, so a slow source holds up nobody else.
- Songs already in the queue are marked, live.
- Recent searches, kept on the device and clearable.
- The search survives closing the popup, changing the look, visiting the queue and reconnecting.
- The phone's back button, Esc and the close button lead back to where the user was.

## Capabilities

### New Capabilities

- `queue-adding`: the command that adds songs to the queue, and what it promises about other people's songs.
- `search-popup`: the search session of a page and the popup that shows it.

### Modified Capabilities

- `layout-robustness`: a shortened text in a search result is read in full in its unfolded row instead of the song details.

## Out of scope

- Removing, moving, clearing, shuffling and playing queue entries, playback modes, and undo: `add-queue`. "Working beside `add-queue`" in design.md says what the two expect from each other.
- Keyboard shortcuts, also those that move through results: `add-keyboard-shortcuts`. Here only Enter, Esc and Tab.
- Artist and album pages outside search, and browsing folders: `add-library-pages`. Stored playlists: `add-playlists`.
- Real covers: `add-covers`. The rows show the drawings that stand in for them.
- The templates on hold.
- The rarer cases under "Later" in design.md.

## Impact

- **Python**: new `add_api.py`; `Source.find_track` in `sources.py`; `StateHub.is_ending` in `hub.py`; one route in `web.py`.
- **Web**: new `api/search.ts`; `core/search.ts`, `core/search-page.ts`, `core/recent.ts`, `core/add.ts`; `shared/SearchDialog.tsx`, `shared/SearchPopup.tsx`, `shared/search.css`. `sendCommand` and `runCommand` get an optional parameter, and `Messages` an optional prop. `Search.tsx`, `SearchButton.tsx`, `Cover.tsx`, icons and CSS of both templates. The unused `search` kind goes from `core/dialog.ts` and `shared/Dialogs.tsx`.
- **Existing APIs used** (installed versions): this extension's `api/search` and `api/open`; Mopidy 4.0.5 `core.tracklist.index`, `core.tracklist.add`, `core.playback.play`; Pykka 4.6.0; React 19.3, zustand 5.1.1, valibot 1.6.
- **New dependencies**: none.
