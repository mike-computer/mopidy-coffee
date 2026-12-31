# Design

- **The server says whether a folder can be added** (`tooMany`), so that its limit is not repeated in the page.
- **A request that was replaced marks its level as outdated.** It is asked again when it is shown, as after a save.
- **The version is an attribute of the page**, like the other settings. `sessionStorage` keeps for which version the tab has reloaded, against a loop.
- **Waiting times reach the rows through a context**, and song rows are memoised, so that a pause or an addition does not draw a list of hundreds.
- **A remembered song without a length is asked about each time**, at most 5 s. The alternative, a time stamp, needs another table for the few songs that have none.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow | Others wait for one lookup, not for a part of 25 |
| Backend failing or missing | Rows found so far stay, with "did not answer. Try again" |
| Core busy | "Undo" is offered again |
| Client disconnects mid-request | "Undo" is offered again; if it had worked, the next one is refused |
| Concurrent sessions | No change |
| Empty or partial results | Odd entries cost only themselves; cut lists say so |
