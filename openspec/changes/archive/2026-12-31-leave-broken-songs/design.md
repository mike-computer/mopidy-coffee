# Design

- **The error itself is the sign.** Mopidy's audio sends no event for a broken stream and core learns nothing, but `mopidy.audio.gst` logs an error for each. The listener actor adds a handler to that logger. Tried with real GStreamer: refused (403), missing and damaged songs log it at once, and a source that answers after 8 seconds logs nothing.
- **Not the position.** An earlier design left a song whose position stayed 0. While a song loads, Mopidy still names the one before it, with position 0, so slow songs looked broken.
- **Nobody says which song it was.** It is the current one, or one that Mopidy has chosen and never made current. `next()` starts from the chosen one, so it is right for both.
- **Random mode** strikes a song off its list only when it is heard, so `next()` names the broken one again. What broke after we went to it is remembered, and another song is chosen by chance. That may be one that was heard before: Mopidy's list is private.
- **A missing file** is refused at once, and Mopidy goes on by itself, but the error is logged all the same. The audio then also logs that its state could not be set, before or after the error. One such line explains one error, if they come within 0.3 seconds. Whether music is heard says nothing: the next song may load slowly.
- **Paused** songs are left alone: resuming starts one anew whose connection was lost. But core also says "paused" while a song loads that was chosen in a pause. `switched` remembers our last change until the new song is there. A pause clears that, and so does the hub when it reads that another song is current.
- **A refused last song.** Core's `next()` ends the music when nothing is left, but its `play` with a song only gives up. So for each song that core calls unplayable, the server looks whether it was the last one while our change is still waiting, and then calls `next()`.
- **From a stopped or paused player**, `next()` keeps the state. In a stopped one it makes the next song current without a sound, and to play that counts as hearing it twice, so consume mode removes it. So the state is set to "playing" first, with core's `set_state`. Mopidy calls that internal, but the state is only corrected to what play has asked for, and no public call does it.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow | No error, so nothing is done |
| Backend failing or missing | Its songs are passed over; after five in a row the music stops |
| Core busy | The server tries until core has taken the call |
| Client disconnects mid-request | Not involved |
| Concurrent sessions | Somebody who presses next within 0.3 seconds of the error may skip one song more |
| Empty or partial results | Without a next song the music ends |
| Mopidy renames its logger | Broken songs stand still as before; the trial shows it |
