# Proposal

## Why

A review of the queue found three things that surprise people in normal use:

- After the last song, or with an empty queue, an added song stayed silent until somebody pressed play.
- Playing a song further down marked all songs before it as played, although nobody had heard them. "Clear played" then removed them. It also cut off the current song where the administrator had switched "Play now" off.
- In random mode, Mopidy shuffles everything again after each change of the queue, songs that were heard included. With people adding songs, some play two or three times while others wait.

## What Changes

- An added song plays at once when the music has ended. It stays silent during a pause, and while songs wait that nobody has heard.
- A chosen song moves behind the current one before it plays, so the songs it passes still wait.
- With `play_now = false`, songs to come cannot be played while another song is on.
- "Random" is gone. It appears only when another client has switched random mode on, to switch it off. "Shuffle" does the same in a way that everybody sees.

The user has confirmed all four.

## Capabilities

### Modified Capabilities

- `queue-adding`: when adding starts the music, and what `play_now` covers.
- `queue-control`: playing an entry, adding one again, and the mode buttons.

## Out of scope

- What was heard is still forgotten when Mopidy restarts: the next change.
- A song that cannot be played, added to an ended queue, leaves the music silent until somebody presses play.
- The API still accepts `random`.

## Impact

- Python: `bookmark.py`, `add_api.py`, `queue_api.py`, `web.py`. Web: `core/queue-actions.ts`, `shared/QueueControls.tsx`, the rows and styles of both templates. No new dependency.
