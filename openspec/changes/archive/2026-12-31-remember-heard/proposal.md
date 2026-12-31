# Proposal

## Why

With `core/restore_state`, Mopidy brings its queue back after a restart, but the page forgot how far it was heard. All songs were "In the queue" again, and "Play" began with the first old song.

## What Changes

- The entry heard last is kept on disk, and taken up again when Mopidy has restored its queue.

## Capabilities

### Modified Capabilities

- `queue-control`: what was heard survives a restart.

## Out of scope

- Restoring the queue itself: that is Mopidy's own setting, off by default.
- The steps that can be undone, which a restart still forgets.

## Impact

- Python: new `place_file.py`; `bookmark.py`, `hub.py`, `web.py`. The second Mopidy of `make e2e` restores its state. No new dependency.
