# Proposal

## Why

A review of `fix-finished-queue` found that the place in the queue was worked out in four spots, each with its own answer when the entry is gone. Reproduced: play started an old song right after the last one was removed or that was undone; play did nothing when only a dead song followed; and a song that was removed while it loaded played anyway, made every queue command fail, and led back to the first song.

## What Changes

- One object, `Bookmark`, knows where the queue stands. The hub and every command ask it.
- A song that starts although it was removed is passed over.

## Capabilities

### Modified Capabilities

- `queue-control`: a finished queue, and removed songs.

## Impact

- Python: new `bookmark.py`; `hub.py`, `player_api.py`, `queue_api.py`, `add_api.py`, `web.py`. Web: `core/queue.ts`. No new dependency.
