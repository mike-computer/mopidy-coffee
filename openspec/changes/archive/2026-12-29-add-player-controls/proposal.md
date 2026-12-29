# Proposal

## Why

Pour and Line show what is playing, but nobody can control it from Mopidy Coffee yet. This change fills their empty places with the everyday controls. It joins the roadmap rows `add-playback` and `add-mixer`, on the lead's decision, to save a review cycle; the features stay as listed there.

## What Changes

- Seven commands under `<path>/api/`: play, pause, next, previous, seek, volume and mute.
- Play/pause, next and previous buttons, a progress slider that seeks, a volume slider and a mute button, in Pour and Line, on phones, phones in landscape and desktops.
- Skip is a plain action. A press on "next" names the song it means, so two people who press it together skip one song.
- While a slider is moved, the server's updates do not pull it away, and it does not jump back after release.
- The controls and their logic live once in the shared core. The templates only place and style them.

## Capabilities

### New Capabilities

- `playback-control`: play, pause, next, previous and seek, as API and as controls.
- `volume-control`: volume and mute, as API and as controls, in sync across clients.

### Modified Capabilities

- `state-push`: after a playback event, position changes of less than a second are pushed too. Without it, one arrow key step on the progress slider would be undone.

Pending and failed commands use the existing rules of `api-requests`, `frontend-core` and `now-showing`.

## Out of scope

- Covers: `add-covers`.
- Playing a chosen queue entry, editing the queue, repeat, random, single and consume: `add-queue`.
- Search: `add-search-ui`. Shortcuts: `add-keyboard-shortcuts`, which reuses the actions of this change.
- Vote-to-skip: never.
- The templates on hold.
- The rarer cases listed under "Later" in design.md.

## Impact

- **Python**: new `player_api.py`; a helper `then` in `bridge.py`; a smaller tolerance after events in `state.py`; routes in `web.py`, which shares the hub's core lane with the commands; the helper `invalid` moves from `search_api.py` to `api.py`.
- **Web**: new `core/player.ts`, `core/wishes.ts` and `shared/Controls.tsx`; `core/store.ts` and `core/position.ts` grow; `Transport.tsx`, `Volume.tsx`, `Progress.tsx`, the icons and the styles of both templates.
- **Tests**: `tests/fakes.py` learns mute and a slow start; three checks in `web/layout/templates.spec.ts` change because there are now more controls to reach.
- **Existing APIs used** (installed versions): Mopidy 4.0.5 `core.playback`, `core.tracklist.get_next_tlid` and `get_previous_tlid`, `core.mixer`; React 19.3, zustand 5.1.1.
- **New dependencies**: none.
