# Proposal

## Why

`bootstrap` serves a static page at a fixed path. Every later feature needs the same four things: a way to wait on Mopidy without freezing anybody, live state in the browser, one safe way to send commands, and shared frontend logic for the templates to render. This change builds them once. It also makes the web path configurable with `/` as the default, so that guests can type a short address.

## What Changes

- **BREAKING** (nothing is released yet): the page moves from `/coffee/` to a configurable path, `coffee/path`, which defaults to `/`. `/coffee/` redirects there. The frontend no longer knows its path at build time.
- A bridge that waits on Mopidy actors in worker threads. It has timeouts, uses at most one thread per actor, and can withdraw calls that were not sent yet.
- Server push of playback, mixer, options and queue state over Server-Sent Events at `<path>/api/events`: a snapshot first, then changes. Memory per client is bounded.
- One request pattern for commands: JSON only, `Origin` checked, stable error codes, and a timeout that says whether the command may still happen.
- The shared frontend core: store, connection with reconnect, command states, playback position, and one connection status. No visual design. The placeholder page shows them as plain text until `add-templates` replaces it.

## Capabilities

### New Capabilities

- `web-path`: where the web client is served, how the path is configured, and which other URLs stay untouched.
- `mopidy-bridge`: the guarantees for every wait on Mopidy.
- `state-push`: how player state reaches connected clients and stays correct.
- `api-requests`: checks, errors and timeouts shared by all requests that change something.
- `frontend-core`: the state, connection handling, command states and playback position that every template uses.

### Modified Capabilities

None. There are no main specs yet.

## Out of scope

- Playback, volume and queue commands with their endpoints and controls: `add-playback`, `add-mixer`, `add-queue`. This change ships **no** endpoint that changes anything; the request pattern is tested with handlers that exist only in the tests.
- Search, the per-backend scheduler, caching and streamed results: `add-search-engine`. Library reads of any kind.
- Templates, the template registry, covers and visual design: `add-templates`.
- Page navigation: `add-library-pages` and `add-templates`. Only the rule that it uses the URL hash is decided here.

## Impact

- **Python**: new modules `webpath.py`, `bridge.py`, `state.py`, `hub.py`, `frontend.py` and `api.py`; changes to `__init__.py`, `web.py` and `ext.conf`.
- **Web**: new `src/api/` and `src/core/`; changes to `App.tsx`, `main.tsx` and the Vite, Playwright and TypeScript setup.
- **Hardcoded `/coffee/`**: `web/vite.config.ts`, `web/playwright.config.ts`, `scripts/check_wheel.py`, `dev/mopidy/compose.yaml`, `dev/mopidy/mopidy.conf`, `README.md`, `tests/test_web.py`, `tests/test_extension.py`, `tests/test_check_wheel.py`.
- **Existing APIs used** (versions from `uv.lock`):
  - Mopidy 4.0.5: `mopidy.core` (`CoreProxy`, `CoreListener`, `CoreEvent`), `mopidy.audio.Audio`, `mopidy.config.String`, `mopidy.ext.Registry`
  - Pykka 4.6.0: `ThreadingActor`, `Future`, `ActorRegistry`
  - Tornado 6.6.2: `RequestHandler`, `StaticFileHandler`, `RedirectHandler`, `IOLoop`
- **New dependencies** (web, both MIT, both without runtime dependencies, together under 3 kB gzipped in a test build): `zustand` 5.1.1 for the store and `valibot` 1.6.0 for parsing server messages.
- **Declared dependency** (Python): `pykka >= 4.1`, the range Mopidy 4.0.5 itself requires. It is already installed with Mopidy, but the extension now imports it directly.
