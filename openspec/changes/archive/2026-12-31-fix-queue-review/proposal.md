# Proposal

## Why

The review of the queue found smaller faults beside those of `start-added-songs` and `remember-heard`:

- When the stream of a song breaks, Mopidy stops the audio but says that it plays on. The music stands still until somebody presses next, twice.
- In consume mode, the page got the shorter queue before the new current song. For a moment nothing was current, so an unfolded queue folded, and the reader lost their place at every song.
- A song dragged or moved to the front fell among the played ones when the next song started.
- Heard songs were new again when steps were undone in another order.
- "Play" did nothing with repeat and consume on and one song in the queue.
- A paused song stood below "Playing now", and nothing said that "Play" would begin the whole queue anew.

## What Changes

- The server goes on when a song has been silent for 15 seconds.
- Queue and playback reach the page together when both have changed.
- Songs that are moved stay behind the current one, whatever that is by then.
- The other faults are fixed, and the words follow the player.

## Capabilities

### Modified Capabilities

- `playback-control`: a song that breaks off, one song with repeat and consume, the name of the play button.
- `state-push`: queue and playback together.
- `queue-control`: moves when the song changes, undo in another order.
- `now-showing`: the words for a paused song and an ended queue.

## Out of scope

- Finding out why a stream broke, or telling anybody but the log.
- Live streams: they have no length, and Mopidy may not know their position.

## Impact

- Python: `hub.py`, `bookmark.py`, `player_api.py`, `queue_api.py`. Web: `core/queue.ts`, `core/queue-actions.ts`, `core/player.ts`, `Song.tsx` of both templates. No new dependency.
