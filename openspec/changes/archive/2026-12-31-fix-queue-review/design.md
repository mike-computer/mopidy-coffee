# Design

- **How a broken song is recognised.** After an error, GStreamer has no position, and Mopidy's audio answers 0. A song that merely buffers keeps the position it had. So: Mopidy says that it plays, the song has a length, and the position is 0 for 15 seconds after it was above 0. Before that, the song may only load slowly, or its backend may not play through Mopidy's audio. That was tried with a damaged and a missing file in a real Mopidy. There is no event for it.
- **Then Mopidy's own `next()`**, which goes on behind the song that it had chosen but could not start. If that one is broken too, the same happens after another 15 seconds. The last one ends the music.
- **Also without a page open.** Phones are asleep during a party. While a song plays and nobody is connected, the hub reads as often as with clients; while nothing plays, it still reads nothing. When the last client leaves, it reads once more, which starts this.
- **Queue and playback together.** The hub tells clients about one of them only when the other is not waiting to be read. What core does not answer is waited for, as before; the other sections do not wait.
- **A move is placed again with every state.** `applyMoves` follows the server's rule: never before the current song or what was heard, and only songs to come. So "to the front" stays the front, and a dragged song that starts to play drops out of the move.
- **Undo of removals** in a finished queue marks every entry up to the one heard last, because that one may be gone.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow | A song that was not heard yet is never left, however long it loads |
| Backend failing or missing | The songs of that source are passed over, one every 15 s |
| Core busy | Nothing was read, so nothing is concluded; the page says that Mopidy is busy |
| The audio does not answer | Its position is unknown, which is not silence |
| Client disconnects mid-request | Not involved |
| Concurrent sessions | The hub asks core again whether that song still plays before it goes on |
| Empty or partial results | An empty queue has no current song: nothing is watched |
