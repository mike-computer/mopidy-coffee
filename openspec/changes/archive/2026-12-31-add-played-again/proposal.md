# Proposal

## Why

The button of a played song goes back to it: the song that everybody hears is cut off, and all songs after the chosen one are played again. A user who wanted to hear one song again got the whole evening back.

## What Changes

- The button of a played song adds this song alone to the end of the queue, and says so with a "+". It can be undone.
- `coffee/play_again` chooses between that, `add`, the default, and going back as before, `jump`.

## Capabilities

### Modified Capabilities

- `queue-control`: a command that adds an entry again, and the button of played songs.
- `queue-adding`: the setting.
- `keyboard-shortcuts`: Enter does what the button does.

## Out of scope

- The button of songs that are still to come: it plays the song at once, also when `coffee/play_now` is off.
- Random mode, where nothing counts as played.

## Impact

- Python: `__init__.py`, `ext.conf`, `web.py`, `queue_api.py`. Web: `core/jumps.ts`, `core/queue-actions.ts`, `core/shortcuts.ts`, `shared/QueueControls.tsx`, `shared/Dialogs.tsx`, `shared/use-shortcuts.ts`, the rows of both templates. No new dependency.
