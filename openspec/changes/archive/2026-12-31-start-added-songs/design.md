# Design

- **When the music has ended** is one property, `Look.is_finished`: no current entry, and the entry heard last is the last of the queue, or the queue is empty. Mopidy keeps the current entry during a pause and after a stop, so neither counts. A queue that nobody has heard yet, such as one that Mopidy restored, does not count either: one press must not start an old queue.
- **Looking, adding and starting are one lane call.** Of several people who add at once, the first starts the music and the others find a current song. A song that needs more than a second to start is not current yet, but it waits unheard, so it is not cut off.
- **In its last seconds, a song has no successor any more.** Mopidy looks for one some seconds before the end. A song that is added behind the last one is therefore remembered as due. If the music ends all the same, the hub starts it, once: not in single mode, which stops there on purpose, and not in random mode. A pause or a stop forgets the due song, and so does an end that leaves the state at "playing", as a removal does: somebody wants silence then.
- **Adding to the end still does not count as "somebody has acted"**, so that a pressed play that hit a broken song starts over as before.
- **A chosen song is moved, then played.** The queue then says the truth in one order, as the page, "Clear played" and the waiting times need it. Remembering single heard songs instead would leave heard ones between those to come. In random mode the order says nothing, so nothing moves.
- **`play_now = false`** is checked with what the command has just read, not with what the page knew. The page hides the button and ignores Enter by the same rule.
- **Going back to a played song** is governed by `play_again` alone.
- **Random mode** cannot be repaired from outside: Mopidy shuffles again in `_trigger_tracklist_changed`. The mode is shown while it is on, because it changes what everybody hears.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow | The answer waits for the song to start, as with "Play now"; after 15 s the page says that it may still happen |
| Backend failing or song broken | The song is added, nothing plays, and "Play" tries what comes after it |
| Core busy | As for every command: a message, and it may be tried again |
| Client disconnects mid-request | The command goes on |
| Concurrent sessions | Commands take turns; a refused play says that songs wait for their turn |
| Empty or partial results | Nothing to add: 404, and nothing starts |
