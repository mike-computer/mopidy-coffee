# Design

`PlaybackController._on_end_of_stream` in Mopidy 4.0.5 sets the current track to `None`, and `play()` without one starts with `next_track(None)`, the first of the queue. Reproduced on a real Mopidy.

- **In the hub, not in the browser**, so that every device agrees, also one that is opened later. The hub reads the current entry anyway and keeps the last one.
- **Commands get it at the time of the request** and use it only if core has no current song by then.
- **A removed entry hands over to the nearest one before it**, from the order that the hub read last.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow, failing or missing | No change: nothing asks a backend |
| Core busy | The last known entry is used; core decides whether there is a current song |
| Client disconnects mid-request | No change |
| Concurrent sessions | All get the same entry from the server |
| Empty or partial results | A song that ended before the hub had read it is not remembered; the one before it is |
