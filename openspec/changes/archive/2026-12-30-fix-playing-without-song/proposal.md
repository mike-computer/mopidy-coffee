# Proposal

## Why

Mopidy's core can report `playing` or `paused` while it has no current song. This happens when the current song is removed from the queue and no other one has started: at once when another client removes it, and for good when our own removing moves on to a song that cannot be played, such as an unavailable video. The page passed this on, and showed "Nothing is playing" beside a pause button, whose first press only turned it into play.

## What Changes

- While Mopidy has no current song, clients are told that playback is stopped.

## Capabilities

### Modified Capabilities

- `state-push`: playback without a current song is `stopped`.

## Out of scope

- Making Mopidy stop, or skipping the song that cannot be played.
- A sound that goes on after another client removed the song that plays.

## Impact

- Python: reading the playback section in `hub.py`. No web change.
- Existing APIs of Mopidy 4.0.5: `core.playback.get_state` and `get_current_tl_track`. No new dependency.
