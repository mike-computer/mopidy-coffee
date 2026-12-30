# Proposal

## Why

Pour and Line show a generated drawing for every song. Real covers make songs quicker to recognise, and Pour was designed to take its colours from them.

## What Changes

- The server finds the covers of songs, albums and artists and hands them to the page itself, so that the page can read their colours. It only does so for what is in the queue or was found by a search.
- Sources are asked for covers behind everything else, in small batches, and only for what is on the screen.
- Pour and Line show covers in the player, in the queue and in search results. The drawing shows at once, and stays when there is no cover or it is broken.
- Pour takes its colours and inks from the cover of the current song, with enough contrast for every cover. Line keeps the colours of the sources.
- Pour's ink drifts slowly while music plays. It stands still when paused, on a hidden page, with reduced motion and without WebGL.

## Capabilities

### New Capabilities

- `covers`: how covers are found, delivered, loaded and shown, the colours made from them, and the drifting ink.

### Modified Capabilities

- `now-showing`: the drawing stands in for a cover until the cover has arrived, no longer always.

## Out of scope

- Covers on artist, album and playlist pages: `add-library-pages` and `add-playlists`, which reuse `CoverPicture`.
- A picture for artists from sources that give none: they keep the drawing.
- What else the concept's ink does: spreading from a point on a new song, ripples, and reacting to volume and seeking.
- The templates on hold.
- The rarer cases under "Later" in design.md.

## Impact

- **Python**: new `covers.py` and `cover_api.py`; `Source.ask` gets background calls; `hub.py` tells whether a song is queued; `search_api.py` notes what it has sent; two routes in `web.py`.
- **Web**: new `api/covers.ts`, `core/covers.ts`, `core/image.ts`, `shared/CoverPicture.tsx`, `shared/cover.css`; `Cover.tsx` of both looks; Pour's `palette.ts`, `Pool.tsx` and `drift.ts`, and changes in its `schemes.ts`, `marbling.ts` and `index.tsx`.
- **Existing APIs used** (installed versions): Mopidy 4.0.5 `LibraryProvider.get_images` and `mopidy.httpclient`; Tornado 6.6.2; cachetools 8.0.5; React 19.3, zustand 5.1.1.
- **New dependency**: httpx, declared as `httpx>=0.28.1`, the range that Mopidy 4 itself requires, so nothing new is installed. Locked: 0.29.0 (2026-11-26), BSD-3-Clause, maintained.
