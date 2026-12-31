# Design

- **A command of its own, `POST api/queue/again`.** `queue/add` asks the source of a song first, which may be slow. The queue already has the song, so core copies it, and no source is involved.
- **A copy, not a move.** The played entry stays as history, and "Clear played" takes it away.
- **The page decides by the setting which command a button sends**, as it knows it from its own HTML (`data-again`), like `data-jumps`. Both commands do what the button said, also when another person has just changed the queue.
- **Undo** takes the copy out again. When it is already playing it stays, because an undo should not cut off what everybody hears.
- **A second press within half a second is ignored**, as for adding in the search. Without it a double click adds two copies.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow, failing or missing | Not involved; a song that cannot be played is passed over when its turn comes |
| Core busy | As for every command: a message, nothing added |
| Client disconnects mid-request | The command goes on |
| Concurrent sessions | Two people who press it add two copies, as in the search |
| Empty or partial results | The entry is gone: 204, nothing changes |
