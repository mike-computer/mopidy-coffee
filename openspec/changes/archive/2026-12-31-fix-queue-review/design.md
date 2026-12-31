# Design

- **Queue and playback together.** The hub tells clients about one of them only when the other is not waiting to be read. What core does not answer is waited for, as before; the other sections do not wait.
- **A move is placed again with every state.** `applyMoves` follows the server's rule: never before the current song or what was heard, and only songs to come. So "to the front" stays the front, and a dragged song that starts to play drops out of the move.
- **Undo of removals** in a finished queue marks every entry up to the one heard last, because that one may be gone.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow, failing or missing | Not involved |
| Core busy | Nothing was read, so nothing is concluded; the page says that Mopidy is busy |
| Client disconnects mid-request | Not involved |
| Concurrent sessions | A move is placed again when somebody else changes the queue; steps can be undone in any order |
| Empty or partial results | Play on an empty queue does nothing |
