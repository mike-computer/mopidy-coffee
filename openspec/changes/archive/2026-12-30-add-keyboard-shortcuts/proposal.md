# Proposal

## Why

Everything Mopidy Coffee can do needs a mouse or a finger. Somebody at a computer wants to pause, change the volume, search and arrange the queue from the keyboard. All the actions exist; this change gives the common ones a key.

## What Changes

- Keys that work everywhere: Space plays or pauses, Left and Right seek 5 seconds, `-` and `+` change the volume, `/` opens the search, Esc closes or goes back, `?` shows the help.
- In the search results: Down and Up move, Enter adds to the end or opens an artist or album, Shift+Enter plays next, Ctrl or Cmd+Enter plays now, 1 2 3 4 choose the type.
- In the queue: Down and Up move, Enter plays, Delete removes, Alt+Up and Alt+Down (Option on a Mac) move the song.
- No shortcut is a letter, as the user decided. Next, previous, mute, shuffle, repeat, undo and "go to the queue" have no key.
- A help sheet lists the keys. It opens with `?` and from "Choose a look". Tooltips name the keys on devices with a mouse or trackpad.
- The signs and digits can be turned off on a device (WCAG 2.1.4).
- The message plate says what a key did.

## Capabilities

### New Capabilities

- `keyboard-shortcuts`: which keys do what and where, when they stay out of the way, how the page answers, the help sheet and the switch.

### Modified Capabilities

None. The actions keep the rules of `playback-control`, `volume-control`, `queue-control`, `queue-adding` and `search-popup`.

## Out of scope

- New actions, and changes of the server.
- Covers, drawings and colours: `add-covers`.
- Keys for the library pages and playlists: `add-library-pages`, `add-playlists`.
- Choosing one's own keys, and media keys.
- The templates on hold, and what design.md lists under "Later".

## Impact

- **Web**: new `core/shortcuts.ts` and `shared/use-shortcuts.ts`. Small changes in `core/` (`dialog`, `notice`, `page`, `player`), in `shared/` (`Controls`, `Dialogs`, `Messages`, `QueueControls`, `SearchDialog`, `SearchPopup`) and in the rows, play and search controls of both templates.
- **Python**: none.
- **Existing APIs used** (installed versions): React 19.3, zustand 5.1.1; DOM `KeyboardEvent.key` and `code`.
- **New dependencies**: none; design.md says why.
- **Roadmap**: "Keyboard shortcuts" follows the user's decision about letters.
