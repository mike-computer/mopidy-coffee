# Design

## Context

In Mopidy 4.0.5, `TracklistController` tells `PlaybackController` when the queue changes, and a current song that is gone is set to None without touching the state (`_on_tracklist_change`). The state and the song are only set together again when the audio output reports a new stream (`_on_stream_changed`), which never happens for a song that fails to load.

## Decision

`StateHub._read_playback` takes a read without a current song for `stopped`. It is the one place where the state is read, so the position is not asked for either.

A normal change of songs is not affected: core keeps the old song as current until the new one is heard, and sets the new one before it sets the state. When the new song arrives after all, Mopidy's events have the state read again, and the page shows it.

Pressing play needs no change: without a current song `go_play` starts the first song to come, whatever the state.

*Accepted:* when another client removes the song that plays, the audio output can play on until that song ends, while the page says that nothing is playing and offers no pause. Play starts the next song. Before, the page offered a pause without saying what would be paused.

*Alternative:* tell Mopidy to stop. Reading the state must not change what a shared player does.

## Failure modes

| Case | Outcome |
| --- | --- |
| Backend slow to start the next song after the current one was removed | `stopped` until it is heard, then `playing` with it |
| Backend cannot play the next song | `stopped`, and play tries the next one |
| Core busy | As before: the last known state, and the page says that Mopidy does not answer |
| Client disconnects, push connection lost | As before: the next snapshot has the same rule |
| Concurrent sessions | Every client is told the same; a second press of play does no harm |
| Empty queue | Core stops by itself |

Waiting on Mopidy does not change: the same read in the core lane, with its limit.

## Tests

With the real Core and the fake audio of `tests/fakes.py`, in `tests/test_hub.py`.
