# Proposal

## Why

A user reported that after the queue had been heard, adding one more song brought all old songs back. They were not added again, but it was more than a wrong display: when the last song ends, Mopidy forgets the current one. The page then showed every song as new, play started with the first old song, and "Play now" and "Play next" put the new song before the old ones, which were then all played again.

## What Changes

- The server remembers the entry that was heard last, and tells the clients.
- Play, adding, moving, shuffling and undoing go on from there.

## Capabilities

### Modified Capabilities

- `queue-control`: a finished queue goes on behind what was heard.
- `now-showing`: what was heard stays marked as played.

## Out of scope

- Removing songs that were heard: that is what consume mode is for.
- Remembering over a restart of Mopidy.

## Impact

- Python: `hub.py`, `state.py`, `player_api.py`, `queue_api.py`, `add_api.py`. Web: `core/queue.ts` and what uses it. The playback section may have a new field, `heard`. No new dependency.
