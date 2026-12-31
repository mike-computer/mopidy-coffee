# Proposal

## Why

The review of the queue found smaller faults beside those of `start-added-songs` and `remember-heard`:

- In consume mode, the page got the shorter queue before the new current song. For a moment nothing was current, so an unfolded queue folded, and the reader lost their place at every song.
- A song dragged or moved to the front fell among the played ones when the next song started.
- Heard songs were new again when steps were undone in another order.
- "Play" did nothing with repeat and consume on and one song in the queue.
- A paused song stood below "Playing now", and nothing said that "Play" would begin the whole queue anew.

## What Changes

- Queue and playback reach the page together when both have changed.
- Songs that are moved stay behind the current one, whatever that is by then.
- The other faults are fixed, and the words follow the player.

## Capabilities

### Modified Capabilities

- `playback-control`: one song with repeat and consume, the name of the play button.
- `state-push`: queue and playback together.
- `queue-control`: moves when the song changes, undo in another order.
- `now-showing`: the words for a paused song and an ended queue.

## Out of scope

- A song whose stream breaks: `leave-broken-songs`.

## Impact

- Python: `hub.py`, `player_api.py`, `queue_api.py`. Web: `core/queue.ts`, `core/queue-actions.ts`, `core/player.ts`, `Song.tsx` of both templates. No new dependency.
