# Proposal

## Why

A review of the core found cases in normal use where something was lost or stood still without a word: a cleared queue after one failed "Undo", covers of a whole batch, parts of an audio book, and everybody's controls while somebody opened a folder on a slow disk.

## What Changes

- "Undo" stays until it was done or refused, and its time runs only while it can be seen.
- One odd cover, one song without a length, or one failed step of a search costs only itself, and is said.
- Songs of sources without a lookup for many are looked up one by one in folders too.
- Opened albums list all their songs; what is cut is said.
- A page knows its own version.

## Capabilities

### Modified Capabilities

- `queue-control`, `now-showing`, `frontend-core`, `covers`, `playlists`, `library-pages`, `search-engine`

## Impact

- Python: `covers.py`, `results.py`, `search.py`, `song_memory.py`, `web.py`. Web: `undo.ts`, `connection.ts`, `search.ts`, `waits.ts`; `SearchPopup.tsx` is split. Messages of folders have a new field, `tooMany`. No new dependency.
