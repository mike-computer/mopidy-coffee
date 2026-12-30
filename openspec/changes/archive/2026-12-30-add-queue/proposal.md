# Proposal

## Why

Pour and Line show the queue, but nobody can change it from Mopidy Coffee yet. This change makes it editable, and lets everybody undo their own mistakes instead of asking them to confirm.

## What Changes

- Commands under `<path>/api/`: play an entry, remove, move, clear, shuffle, undo, and the modes repeat, random, single and consume.
- Entries are named by their id, never by position. A command for an entry that is gone does nothing.
- Undo after removing, clearing, moving and shuffling, offered for 20 seconds in the place for messages. It brings back what the step took away and keeps what others did meanwhile.
- In Pour and Line, on phones, phones in landscape and desktops: the drawing of an entry plays it; buttons to remove and to move; Shuffle and Clear; four mode buttons.
- An entry is moved by dragging, or with buttons that also work with a keyboard and a screen reader.
- Every song to come shows its waiting time ("in 7 min"), as long as it can be known.

## Capabilities

### New Capabilities

- `queue-control`: changing the queue and the modes, undo, and waiting times, as API and as controls.

### Modified Capabilities

- `playback-control`: next in random mode never starts the current song again while the queue has another one.
- `api-requests`: a command may answer with data (200) instead of an empty 204.
- `now-showing`: the place for messages also shows the offer to undo; the queue may scroll to follow an entry that the user moves.
- `layout-robustness`: the passing time and a new track may change waiting times in the queue.

## Out of scope

- Adding songs (play now, play next, add to end), marking songs that are already queued, and the search popup: `add-search-ui`, specified at the same time. What the two changes expect of each other is in design.md, section 8.
- Shortcuts: `add-keyboard-shortcuts`, which will call the actions of this change.
- Covers: `add-covers`. Adding albums: `add-library-pages`. Saving the queue: `add-playlists`.
- Confirmation questions, locks and rights: everybody has full control.
- Selecting several entries, redo, the templates on hold, and the rare cases under "Later" in design.md.

## Impact

- **Python**: new `queue_api.py`; routes in `web.py`; `go_next` in `player_api.py`.
- **Web**: new `core/queue-actions.ts`, `core/undo.ts`, `core/waits.ts`, `shared/QueueControls.tsx` and `shared/drag.ts`; `api/commands.ts`, `core/commands.ts`, `core/queue.ts`, `core/store.ts`, `shared/Controls.tsx`, `shared/Messages.tsx` and `shared/Dialogs.tsx` grow; `QueueTools.tsx`, `Modes.tsx`, `QueueList.tsx`, `QueueRow.tsx`, the icons and the styles of both templates.
- **Tests**: `tests/fakes.py` learns to choose a song while paused. Tests that look for "the button" of a row now have several to choose from (tasks 6 and 8).
- **Existing APIs used** (installed versions): Mopidy 4.0.5 `core.tracklist` and `core.playback`; React 19.3, zustand 5.1.1, valibot.
- **New dependencies**: none. design.md, section 5, says why no drag library.
