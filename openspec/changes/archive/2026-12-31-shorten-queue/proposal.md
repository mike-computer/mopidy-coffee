# Proposal

## Why

Nothing takes heard songs out of the queue, so "Played" grows all day. The current song sinks to the bottom of a queue that is always open, and what comes next is out of sight. A long "Next", such as an added playlist, buries the rest as well. "Clear" is no help: it also removes the songs to come.

## What Changes

- The queue shows the song heard last, the current one and the next 10. A button shows all of a group, and fewer again.
- "Clear played" removes only the songs that were heard, and can be undone.
- Pour says how many songs are to come, as Line does.

## Capabilities

### Modified Capabilities

- `queue-control`: clearing only what was played, over the API and in every template.
- `now-showing`: long groups are shortened.

## Out of scope

- Removing heard songs without being asked: the queue is everybody's, and repeat mode needs them. Consume mode is there for that.
- A button that clears only the songs to come.
- Scrolling along with the current song.

## Impact

- Python: `queue_api.py`. Web: `core/queue.ts`, `core/queue-actions.ts`, `core/store.ts`, `shared/QueueControls.tsx`, the queue lists of both templates. No new dependency.
