# Design

Written after the implementation, which the user tried and approved on their own Mopidy.

- **The settings reach the page in its HTML** (`data-jumps`), like the default look: no request, and no flash of a button that then goes. They change only with a restart of Mopidy, so an open page may be out of date; the server therefore refuses by itself with 403.
- **"Play next" and "Play now" are in the row but hidden while it is folded**, so that the shortcuts press the same buttons.
- **The source filter is a native `select`**: any number of sources fits on a phone, and the state of each is in its entry.
- **Pour's column is masked as a whole** with its wavy edge. The edge was an element of its own beside the list before, so the rows could not reach it. The focus ring is on the card inside the row, clear of the waves.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow, failing or missing | As before: adding still goes through the source first |
| Core busy | As before |
| Client disconnects mid-request | As before |
| Concurrent sessions | A page that was opened before a setting changed gets 403 and a message, and nothing is added |
| Empty or partial results | As before; the source list says how each one is doing |
