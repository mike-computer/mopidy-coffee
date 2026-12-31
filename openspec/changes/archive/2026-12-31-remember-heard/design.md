# Design

- **`coffee/heard.json` in Mopidy's data folder** holds the `tlid` and the address of the entry heard last. `Bookmark` writes it when it has learned something new, about once per song, and replaces the file in one step.
- **It is compared once, with the first reading of the queue.** Mopidy restores its state before it starts the web server, and keeps the `tlid`s. So the entry is either in the first queue that is read, or this is a new queue. That first queue is empty without `restore_state`, and the file is then forgotten before anybody can add a song that gets the same id.
- **Written in core's lane**, where the bookmark lives. A few dozen bytes without waiting for the disk to finish take less time than a call to core.
- **What plays when Mopidy stops** counts as heard if it does not play again after the restart. Normally Mopidy starts it again itself.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow, failing or missing | Not involved |
| Core busy | Nothing was read, so nothing is written |
| Client disconnects mid-request | Not involved: the hub learns it without clients |
| Concurrent sessions | One bookmark for all, used by one thread |
| Empty or partial results | A missing, damaged or unwritable file is logged, and the queue counts as not heard |
