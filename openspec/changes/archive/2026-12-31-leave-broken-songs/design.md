# Design

- **The error itself is the sign.** Mopidy's audio sends no event for a broken stream and core learns nothing, but `mopidy.audio.gst` logs an error for each. The listener actor adds a handler to that logger. Tried with real GStreamer: refused (403), missing and damaged songs log it at once, and a source that answers after 8 seconds logs nothing.
- **Not the position.** An earlier design left a song whose position stayed 0. While a song loads, Mopidy still names the one before it, with position 0, so slow songs looked broken.
- **Nobody says which song it was.** It is the current one, or one that Mopidy has chosen and never made current. `next()` starts from the chosen one, so it is right for both.
- **Random mode** strikes a song off its list only when it is heard, so `next()` names the broken one again. What broke after we went to it is remembered, and another song is chosen by chance. That may be one that was heard before: Mopidy's list is private.
- **A missing file** is refused at once, and Mopidy goes on by itself, but the error is logged all the same. So the server waits 0.3 seconds and does nothing if music is heard.
- **Paused** songs are left alone: resuming starts one anew whose connection was lost.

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
