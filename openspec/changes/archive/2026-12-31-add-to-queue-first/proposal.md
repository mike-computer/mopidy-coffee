# Proposal

## Why

The user found "Play now" and "Play next" too easy to press by mistake: both pass by what others have queued. The song details and the search popup looked messy, and in Pour the queue's rows ended short of the column's edge.

## What Changes

- A result has one button, "+", which adds to the end of the queue. "Play next" and "Play now" appear when a song is unfolded, or behind "More" for a whole album, playlist, folder or link.
- `coffee/play_now` and `coffee/play_next` switch them off for everyone.
- The search popup has one row of types, a list of sources, and square covers. The song details are one piece with a cover, without technical data.
- Pour's queue fills its column on a desktop.
- Videos no longer show the album "YouTube Playlist", which mopidy-youtube gives to all without one.

## Capabilities

### Modified Capabilities

- `queue-adding`: play now and play next can be switched off.
- `search-popup`, `library-pages`, `playlists`, `keyboard-shortcuts`: adding to the queue comes first.
- `now-showing`: the song details, and the width of Pour's queue.
- `state-push`: a stand-in for a missing album is not an album.

## Out of scope

- Switching off that a queued song is played by pressing its cover.
- A setting per device or per user.

## Impact

- Python: `__init__.py`, `ext.conf`, `web.py`, `add_api.py`, `state.py`. Web: the shared popup and dialogs, so Line changes too. No new dependency.
