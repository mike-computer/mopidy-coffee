# Proposal

## Why

When the stream of a song breaks, as with a YouTube address that has expired, Mopidy stops the audio but says that it plays on. The music stands still until somebody notices and presses next.

## What Changes

- The server goes on with the next song, in every mode and without a page open.
- After five broken songs in a row the music stops.

## Capabilities

### Modified Capabilities

- `playback-control`: songs whose stream breaks.

## Out of scope

- Repairing a stream, or trying the same song again.
- Saying on the page which song was left out. Mopidy's log has the error.

## Impact

- Python: new `broken_songs.py`; `frontend.py`, `web.py`. No new dependency.
