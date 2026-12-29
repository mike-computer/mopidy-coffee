# Tasks

Test names are the scenario names: `test_the_page_is_served_at_the_root_by_default` in Python, `"the page is served ..."` in TypeScript. Write each test first and see it fail. `make check` must pass at the end of every task. Never wait with `sleep` in tests: use events with a timeout, or fake timers. Add names called only by Tornado, Pykka or Mopidy to `ignore_names` of vulture in `pyproject.toml`.

## 1. Web path

- [ ] 1.1 Add `webpath.py`, `path = /` in `ext.conf` and the schema entry in `__init__.py` (design 1). Verify with `tests/test_webpath.py`, through `Extension().get_config_schema().deserialize(...)`: "Equivalent spellings of a path are the same path" (normalised value), "An invalid path is a configuration error", "A path that belongs to Mopidy is a configuration error". Update the default config test in `tests/test_extension.py`.
- [ ] 1.2 Create `tests/mopidy_http.py`: a helper that starts the real `HttpFrontend` through its entry point, with `coffee`, a fake web client `iris` and a temporary static directory, on port 0, and stops all actors afterwards. Then change `make_routes` in `web.py`: `absolute_rule`, the route table and the redirects. Verify with `tests/test_web_path.py`: all scenarios of "The web path is configurable", "Other web clients stay reachable" and "The default Mopidy address leads to the page"; "Equivalent spellings of a path are the same path" (served address); "Cache rules are the same at every path". Move the tests that assume `/coffee` in `tests/test_web.py` over or adapt them.
- [ ] 1.3 Make the frontend independent of the path: `base: "./"` and the object form of the `/api` proxy in `web/vite.config.ts`, `baseURL` in `web/playwright.config.ts`, relative asset URLs in `scripts/check_wheel.py`. Verify "The built page refers to its files relatively" in `tests/test_check_wheel.py`, and that `make wheel` passes.
- [ ] 1.4 Move the dev Mopidy to `/`: the health check in `dev/mopidy/compose.yaml`, and `default_app` removed from `dev/mopidy/mopidy.conf`. Update `README.md`: `coffee/path` with examples, `http/default_app`, conflicts with other extensions, the dev address, and a reverse proxy section (keep `Host`, or set `http/allowed_origins`). Verify that `docker compose ... up --wait` becomes healthy, `pnpm -C web e2e` passes, and `grep -rn "/coffee/" web scripts dev README.md` shows only intended mentions.

## 2. Bridge

- [ ] 2.1 Add `bridge.py` with `ActorLane` and `MopidyTimeout` (design 2), and `tests/fakes.py` with a real `Core`, fake backends that answer, raise or block until a test event is set, and guaranteed clean-up. Verify with `tests/test_bridge.py`: "A result arrives within the timeout", "An error raised by Mopidy reaches the caller", "A call that was sent times out as sent", "An actor stays occupied after a timeout", "A call that times out before it was sent never happens", "A call cancelled before it was sent never happens", "A stuck backend delays neither core nor other backends".

## 3. State push

- [ ] 3.1 Add `state.py`: entries, sections and `Playback` with its position arithmetic (design 3 and 5). Verify with `tests/test_state.py`: "A track without metadata still has a title", "Artists are listed in a stable order".
- [ ] 3.2 Add `hub.py` with the cache, refresh loop, busy flag and subscriptions, without the position or the periodic read. Verify with `tests/test_hub.py`, calling `on_core_event` directly: "A volume change is pushed without the queue", "A changed option is pushed with its new value", "An event without a visible change is not pushed", "An empty Mopidy has a valid state", "A client that connects while core is blocked gets the last known state", "A client that connects before any state is known is told to wait", "Clients are told when Mopidy is busy and when it recovers". Timeouts are constructor parameters, so tests can shorten them.
- [ ] 3.3 Add `find_audio()` to `bridge.py` and the position to the hub, with the periodic read while clients are connected. Use a fake audio actor (`pykka.ThreadingActor` with `mopidy.audio.Audio`). Verify in `tests/test_hub.py`: "A late client gets the current position", "A position that drifted while buffering is corrected", "A steady position is not pushed again", "Reading the position does not wait for a busy backend", "A stopped player keeps its current track".
- [ ] 3.4 Add `api.py` with `ApiHandler` (error JSON only), `EventsHandler` and the moved `VersionHandler`, and the `api/events` route. Verify with `tests/test_events.py` over HTTP: "A new client gets the complete state first", "A change right after the snapshot is not missed", "A reconnecting client gets what it missed", "Two clients get the same change", "A quiet connection gets pings", "A client that leaves is forgotten", "A slow client gets only the latest state", "A client that stops reading is disconnected". The last two use a raw socket with a small receive buffer and a queue larger than the socket buffers.
- [ ] 3.5 Add `frontend.py`, register it in `setup()`, and connect it in `make_routes` (design 7). Verify with `tests/test_frontend.py` on the real `HttpFrontend`: "State is live when the web server starts first", "State is live when the listener starts first", "Changes still arrive when the listener has stopped", "Events after the web server has stopped are harmless". Update the registration test in `tests/test_extension.py`.

## 4. Command requests

- [ ] 4.1 Add the request checks to `ApiHandler` (design 8). Verify with `tests/test_api_requests.py`, using a handler defined in the test: all scenarios of "Other websites cannot send commands" and "Commands are JSON objects".
- [ ] 4.2 Add `CommandHandler` with `read_body` and `run_command`. Verify in `tests/test_api_requests.py`, with test handlers that call `core.tracklist`: all scenarios of "Failures have a stable code" and "A command timeout says what happened", and "The web server answers while core is blocked".

## 5. Frontend core

- [ ] 5.1 Add `zustand` 5.1.1 and `valibot` 1.6.0, `api/messages.ts` and `core/store.ts`. Verify with `web/src/core/store.test.tsx`: "An update changes only its sections", "A snapshot replaces everything", "A volume change does not re-render the queue" (count renders).
- [ ] 5.2 Add `api/events.ts`, `core/connection.ts` and `src/test/fake-event-source.ts`, and call `startConnection()` in `main.tsx`. Verify with `web/src/core/connection.test.ts` and fake timers: "API requests are resolved against the page address" (push connection) and all scenarios of "The page always has one connection status", "The connection recovers by itself", "Hidden pages hold no connection" and "The page and the server run the same version".
- [ ] 5.3 Add `core/position.ts`. Verify with `web/src/core/position.test.tsx` and fake timers: all scenarios of "The playback position moves without re-rendering the page", and `formatTime` for 0, 61 seconds and more than an hour.
- [ ] 5.4 Add `api/commands.ts` and `core/commands.ts`. Verify with `web/src/core/commands.test.ts` and a fake `fetch`: "API requests are resolved against the page address" (commands), and all scenarios of "Every command has a visible outcome".
- [ ] 5.5 Rewrite the placeholder `App.tsx` (design 12). Verify with `web/src/App.test.tsx`: "The placeholder page shows live state", "The placeholder page explains missing state".

## 6. Integration

- [ ] 6.1 Extend `web/e2e/smoke.spec.ts`: the page reaches "Connected" without console errors, and a song added through Mopidy's own JSON-RPC (`/mopidy/rpc`, `core.tracklist.add` with a `file:///music` URI) appears in the queue count of two open pages without a reload. Clear the queue afterwards. Verify with `pnpm -C web e2e` against the dev Mopidy.
- [ ] 6.2 Add the new modules to the Layout table in `CLAUDE.md`. Then smoke-test on the dev Mopidy with your own `COMPOSE_PROJECT_NAME` and a port from 6700 up, and put the output in the PR:
  - `curl -N <base>/api/events` while playing, pausing, seeking and changing volume and options through `/mopidy/rpc`; also while a YouTube track starts.
  - `docker restart` of the container: the page shows `reconnecting` and recovers without a reload.
  - A cross-site POST and a POST without `Origin` to `api/version`: 403 and 415.
  - A second container started with `-o coffee/path=/party/box`: the page, `/coffee/` and `/mopidy/`. One with `-o "coffee/path=/a b"`: the log message.
  - `pnpm -C web dev`: the page connects through the proxy.
  - Mopidy stops without errors in the log while a page is open.
  - Screenshots of the placeholder at 360 px and 1280 px, in the states `live` and `reconnecting`.
