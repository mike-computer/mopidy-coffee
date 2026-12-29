# Proposal

## Why

`add-app-foundation` delivers live state but no design: its page is plain text. This change gives Mopidy Coffee its look. Each user picks a template on their own device, and the first two, **Pour** and **Line**, get their frame: the places where the Wave 2 changes put their controls. It also brings the odd-music fixtures and layout checks, so that no later change can break a layout unnoticed.

The roadmap row is too large for one reviewable PR. It is split in two:

1. **`add-templates` (this change):** everything that works without image files. Each track gets the template's own drawing in place of a cover.
2. **`add-covers` (next):** the server route for images, palettes derived from them, and Pour's moving ink. It can run in parallel with Wave 2. design.md records the facts already verified for it.

## What Changes

- A template registry. A template is loaded only when it is chosen, and adding one touches no other template.
- A dialog to choose the look, opened from every template. The choice is remembered on the device. A failed load keeps the current look.
- `coffee/template` in `mopidy.conf`: the look for devices without a choice, `pour` by default. The server writes it into the page, so the wrong look never appears first.
- The Pour and Line frames for phone, landscape phone and desktop. They show the current track, the position, the queue, the connection status and failed commands, and reserve room for the controls of later changes.
- A song details dialog that shows every shortened text in full, also on touch.
- A drawing in place of a missing cover, in each template's style.
- Queues of 1,000 entries and more stay fast.
- Fonts that ship with the extension, with their licences.
- The shared odd-music fixtures, contract tests that run for every template, and layout checks in a real browser without Mopidy, in CI.
- A plain page with "Choose another look" when a look crashes.
- The placeholder page of `add-app-foundation` is removed.

## Capabilities

### New Capabilities

- `templates`: choosing, remembering, preselecting and loading the look of the page.
- `now-showing`: what every template shows of the player: track, position, queue, connection status, failed commands and song details.
- `layout-robustness`: the layout, touch, readability, contrast and speed rules that every template passes with odd music.

### Modified Capabilities

- `frontend-core` (created by `add-app-foundation`, archived before this change): the placeholder page requirement is removed.

## Out of scope

- Cover images, the server route for them, palettes from covers and Pour's moving ink: `add-covers`.
- Play, pause, next, previous, seek and the progress bar: `add-playback`. This change shows the position as text.
- Volume and mute: `add-mixer`.
- Playing, removing and moving entries, shuffle, clear, playback modes, undo, waiting times, and following the current entry while scrolling: `add-queue`.
- Search and its popup: `add-search-ui`. Shortcuts: `add-keyboard-shortcuts`. Artist, album and playlist pages: Wave 3.
- The templates Sleeves, Order rail and Deck: Wave 5. They must fit the registry; they are not designed here.
- A listener count (not planned), a global dark or light mode (not planned).

## Impact

- **Python**: the config value `template` in `__init__.py` and `ext.conf`; `PageHandler` in `web.py`. No new call to Mopidy.
- **Web**: new `src/templates/`, `src/templates.ts`, `src/shared/`; new `template.ts`, `page.ts`, `dialog.ts`, `queue.ts` and `notice.ts` in `core/`; `core/store.ts` re-exports the type `Entry`; `App.tsx`, `main.tsx` and `index.css` change.
- **Tooling**: `web/layout/` with its own Playwright configuration, `make layout`, a CI job, and two checks in `scripts/check_wheel.py`.
- **Existing APIs used** (versions from the lock files): Mopidy 4.0.5 `mopidy.config.String(choices=...)`; Tornado 6.6.2 `RequestHandler`; React 19, Vite 8.4.6, Tailwind 4.3, `zustand` 5.1.1.
- **New dependencies** (web, both SIL OFL 1.1, files only, no code): `@fontsource-variable/commissioner` 6.0.1 and `@fontsource-variable/geologica` 6.0.1. The wheel grows by about 0.5 MB; a browser loads 25 to 200 kB of it, once.
- **Licence**: the wheel's licence expression becomes `Apache-2.0 AND OFL-1.1`.
