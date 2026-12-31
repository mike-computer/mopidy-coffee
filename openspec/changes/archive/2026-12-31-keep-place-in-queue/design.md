# Design

- **`Bookmark` lives in the core lane's thread.** It is brought up to date from each reading of the queue and the current entry, by the hub or by a command, so that nothing comes between reading and concluding.
- **A removed song is left, not prevented.** Mopidy 4.0.5 does not say what it has chosen (`_pending_tl_track` is private), and `next_track` starts from the front for an entry that is gone. When the hub sees such a song play, it starts the one after its place, once per entry. To end playback, it moves the first entry onto itself after `stop()`: only a change of the tracklist makes Mopidy forget the song.
- **A dead song is known only by waiting.** `play()` fails silently and keeps the dead song as pending. After 5 s, as for `next`, the first song is started, unless another command has looked at the queue since. The wait is outside the lane.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow | Passing over waits at most 1 s for the next song; a new song that needs more than 5 s after a finished queue loses to the first one |
| Backend failing or missing | The song cannot be played: Mopidy takes the next, or play starts over |
| Core busy | Reads time out and are repeated, as before |
| Client disconnects mid-request | The command goes on |
| Concurrent sessions | All commands share the bookmark, in one lane |
| Empty or partial results | An empty queue has no place |
