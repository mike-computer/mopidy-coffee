# Design

## Context

See proposal.md for the motivation. The blocking facts and rules under "Architecture" in `CLAUDE.md` are binding, as are `.claude/rules/*.md` and the lint rules that enforce them. There is one deliberate exception, the playback position (decision 3); task 6.2 adds it to `CLAUDE.md`.

### Evidence

Read in the installed source (Mopidy 4.0.5, Pykka 4.6.0, Tornado 6.6.2, Vite from `web/pnpm-lock.yaml`) and confirmed with throwaway scripts against a real `Core`, the real `HttpFrontend`, the dev Mopidy, nginx (`nginx:alpine`, default settings) and Chromium.

| # | Finding | Consequence |
| --- | --- | --- |
| E1 | `core.playback.get_time_position()` runs `backend.playback.get_time_position().get()` inside core. With the backend busy in a 2 s search it blocked core for **2.00 s**. `get_state`, `get_current_tl_track` and `get_stream_title` together took 0.0001 s | Never call it. Read the position from the audio actor |
| E2 | `PlaybackProvider.get_time_position` just returns `self.audio.get_position().get()`. `GstAudio` is a subclass of the public `mopidy.audio.Audio`; `get_position() -> DurationMs` returns 0 when the query fails | `pykka.ActorRegistry.get_by_class(mopidy.audio.Audio)` finds it |
| E3 | A worker thread that calls `send().get()`, awaited with `asyncio.wait_for(asyncio.wrap_future(f), t)`: after a timeout `f.cancel()` is `True` only if the call had not started, and the call then never reached the actor. Worst event loop stall 0.004 s while core was blocked for 2 s | This is the whole bridge |
| E4 | When an actor stops, Pykka answers the messages left in its mailbox with `ActorDeadError`; calls to a dead actor get it at once | Waits end when Mopidy shuts down |
| E5 | Every option setter sends `options_changed` **before** it assigns the new value, and the event carries no data. Core handles one message at a time, so a read sent after the event sees the new value | Events only mean "read this section again" |
| E6 | After `stop()`, `get_current_tl_track()` still returns the track | The state `stopped` can have a current track |
| E7 | `Track.artists` is a `frozenset`; `name`, `album`, `length` and `Artist.name` may be `None`; `uri` is required. Mixer `get_volume()` and `get_mute()` return `None` without a mixer | Sort artists; the title needs a fallback |
| E8 | `start_frontends` starts each registered frontend class once, in registry order. Mopidy never restarts one. `stop_frontends` stops actors by class, and `stop_remaining_actors` logs "There are actor threads still running, this is probably a bug" for any other actor | The listener must be a registered `frontend`; the web app cannot start its own |
| E9 | `HttpServer.run` sets a new asyncio loop and calls the app factories in that thread before the loop starts. `IOLoop.current()` in the factory is the loop that runs later, and callbacks added there run | The factory can hand its loop to the listener |
| E10 | `IOLoop.add_callback` is thread-safe and swallows the error when the loop is closed | A late event cannot kill the listener |
| E11 | Six open `EventSource` tabs in one Chromium made a `fetch` from a seventh tab time out. After closing one stream it answered | Hidden pages must not hold a stream |
| E12 | After a 502, `EventSource.readyState` is 2 (closed) and the browser does not retry | We need our own reconnect |
| E13 | nginx with default settings passed each event on immediately, also below a prefix (`/music/`). It replaced `Host` with the upstream's, while `Origin` stayed the browser's | SSE needs no proxy setup; the `Origin` check needs `http/allowed_origins` or a preserved `Host` |
| E14 | A client that stops reading: `await flush()` did not return, 40 queue changes left one pending set of section names, and the connection was dropped after the flush timeout. The process exits cleanly with streams still open | Memory per client is bounded without extra code |
| E15 | Queue JSON: 100 entries 21 KiB; 1,000 entries 214 KiB; 10,000 (Mopidy's default maximum) 2.1 MiB in 10 ms. Valibot parses 10,000 entries in 4 ms | Whole-section updates are affordable; encode outside the loop because a Raspberry Pi is much slower |
| E16 | On the dev Mopidy, `playback.play()` of a YouTube track took 3.4 s, all of it inside core. The audio then ran 0.4 s behind the start event | 15 s command timeout, 5 s before "busy", 1 s position tolerance |
| E17 | `HttpServer` builds each rule as `f"/{app['name']}{rule[0]}"`. A rule whose first alternative can never match is therefore absolute; on the real server it matched `/assets/x` and nothing below `/coffee`. App rules come before Mopidy's `/` redirect | See decision 1 |
| E18 | `config.String(transformer=f)`: a `ValueError` from `f` becomes a config error. Mopidy then logs `file/metadata_timeout: <text>` style messages, disables that extension and keeps running | An invalid path disables Mopidy Coffee with a clear message |
| E19 | Vite's string shorthand for proxies sets `changeOrigin: true`, so `Host` differs from `Origin`. The object form keeps them equal. With `base: "./"`, `index.html` and dynamic imports are relative | See decision 1 |
| E20 | With eight open WebSockets in one Chromium a POST still answered. A WebSocket through nginx with default settings failed | Input for decision 4 |

| E21 | `core.mixer.get_volume()` and `get_mute()` wait inside core for the mixer actor, and Mopidy's software mixer waits for the audio actor. With a mixer blocked for 1.5 s, a following `get_state()` took 1.50 s | The mixer is not part of the periodic read (decision 3) |
| E22 | Ruff's `ASYNC109` rejects an async function with a parameter named `timeout`, and `TID251` bans `pykka` outside `bridge.py` and `frontend.py`. A generic alias exported by `bridge.py` passes ruff, and ty infers the results through it | Signatures in decision 2 |

## Goals / Non-Goals

**Goals:** the smallest set of parts on which playback, mixer, queue, search and templates can build without inventing their own waiting, pushing, error or connection handling.

**Non-Goals:** a general RPC layer, a generic event bus, delta updates, message replay, offline use, and the search scheduler.

## Modules and shared helpers

Later changes MUST use these instead of writing their own.

**Python** (`src/mopidy_coffee/`)

| Module | Contents |
| --- | --- |
| `webpath.py` | `normalize_web_path(value: str) -> str`: returns `/`, or a path with a leading and no trailing slash. Raises `ValueError` |
| `bridge.py` | `ActorLane`, `MopidyTimeout`, `MopidyFuture`, `find_audio()`. The only module that waits on Pykka futures or looks up actors |
| `state.py` | Pure functions from Mopidy models to the JSON of each section; the frozen dataclass `Playback` with its position arithmetic |
| `hub.py` | `StateHub` (cached state, refresh, periodic read) and `Subscription` (one per client). Lives on the IOLoop only |
| `frontend.py` | `CoffeeFrontend(pykka.ThreadingActor, CoreListener)` |
| `api.py` | `ApiError`, `ApiHandler`, `CommandHandler`, `EventsHandler`; `VersionHandler` moves here |
| `web.py` | `make_routes(config, core)`, `absolute_rule()`, `FrontendHandler` |

**Web** (`web/src/`)

| File | Contents |
| --- | --- |
| `api/messages.ts` | Valibot schemas and the types inferred from them |
| `api/url.ts` | `apiUrl(path)`: resolves an API path against the page address |
| `api/events.ts` | `openEvents({ onVersion, onMessage, onLost }): () => void`, one `EventSource`, parsed messages, no policy |
| `api/commands.ts` | `postCommand(path, body): Promise<CommandResult>` |
| `core/store.ts` | The store, `applyMessage`, `useAppState(selector)`, `useAppStatus()`, and `selectStatus(state)` for use outside React |
| `core/connection.ts` | `startConnection({ reload }?): () => void`: reconnect, watchdog, visibility |
| `core/position.ts` | `usePosition()`, a number or `null`, `formatTime(ms)` |
| `core/commands.ts` | `runCommand(name, path, body?)`, `dismissCommand(name)`, `useCommand(name)` |

Templates import from `core/` only; the existing lint rule already forbids `api/`.

## Decisions

### 1. Web path

**Config.** `ext.conf` gets `path = /`. The schema gets `schema["path"] = config.String(transformer=normalize_web_path)`. The base class rejects an empty value ("must be set."). Splitting the stripped value at `/`, each segment must match `[A-Za-z0-9._~-]+` in full and not be `.` or `..`; the first segment must not be `mopidy`. Percent-encoding is rejected: Tornado matches the raw path, and nobody needs it here.

**Routes.** `make_routes` registers exactly these, with `base = "" if path == "/" else re.escape(path)`:

```python
STATIC = {"path": str(STATIC_DIR), "default_filename": "index.html"}

(absolute_rule(base + r"/(|assets/.*)"), FrontendHandler, STATIC)  # the page and its files
(absolute_rule(base + r"/api/version"), VersionHandler, ...)
(absolute_rule(base + r"/api/events"), EventsHandler, ...)
# Unless the path is "/" or "/coffee" (Mopidy redirects "/coffee" itself):
(absolute_rule(base), RedirectHandler, {"url": "<last segment>/", "permanent": False})
# Unless the path is "/coffee". Mopidy adds the "/coffee" prefix to this one:
(r"/", RedirectHandler, {"url": "../<segment>/<segment>/", "permanent": False})  # "../" for "/"
```

```python
def absolute_rule(pattern: str) -> str:
    """Escape the "/coffee" prefix that Mopidy puts in front of every rule.

    "/coffee(?!)" never matches, so only the second branch counts.
    """
    return rf"(?!)|{pattern}"
```

Patterns passed to it must not contain a `|` outside parentheses. The redirects are temporary, because browsers keep permanent redirects after the setting has changed. A relative `Location` also works behind a proxy that adds a prefix.

This relies on how Mopidy concatenates strings, which is not documented. It is therefore in one function, and tests start the **real** `HttpFrontend`. They get it without a private import: `entry_points(group="mopidy.ext")["http"].load()().setup(registry)`, then `registry["frontend"][0]`. With `port: 0` the port is in `proxy().server.get().sockets[0].getsockname()[1]`.

*Alternatives:* an app named `""` gives absolute rules without the trick, but Mopidy then registers its slash handler for `/` in front of ours, which answers 405, and lists a nameless client. A second HTTP server on its own port needs another setting and another open port. Adding rules to the running `Application` is not possible, because the factory does not get it.

**Side effects to document in the README.** While the path is `/`, `http/default_app` has no effect; `coffee/path = /coffee` gives `/` back. An extension named `assets` or `api` would be hidden at `/`, and a path equal to another extension's name conflicts with it. Neither can be detected when the config is read.

**Page navigation uses the URL hash** (`#/queue`). The hash is never sent to the server, so reloading works with exact routes; plain links work without a router; and relative URLs are unaffected. *Alternative:* `?page=queue` also works with exact routes, but each link must be intercepted or it reloads the page. Later pages must not use `#id` anchors; a skip link moves focus with a button instead. No router is built here.

**Frontend.** Vite gets `base: "./"`. `api/` builds every URL as ``new URL(`api/${path}`, document.baseURI)``. The page always has a trailing slash because of the redirects. The dev server serves at `/` with `proxy: { "/api": { target: devMopidyUrl } }`; the object form is required (E19). The dev Mopidy keeps the default path. Static files outside `assets/` are not served, so anything from Vite's `public/` must go to `public/assets/`.

### 2. Bridge: one lane per actor

```python
type MopidyFuture[T] = pykka.Future[T]

class ActorLane:
    def __init__(self, name: str) -> None: ...      # ThreadPoolExecutor(max_workers=1)
    async def call[T](self, send: Callable[[], MopidyFuture[T]], max_wait: float) -> T: ...
```

`api.py` and `hub.py` use `MopidyFuture` in their types, because ruff bans `pykka` there, also under `TYPE_CHECKING`. The parameter is called `max_wait` because of `ASYNC109` (E22).

`send` runs in the lane's thread, sends one message (or several, combined with `Future.join`) and the thread waits with `.get()`. The coroutine waits with `asyncio.wait(..., timeout=max_wait)`. On expiry it raises `MopidyTimeout(sent=not future.cancel())`, and on cancellation it also calls `future.cancel()`. (Changed during implementation: `asyncio.wait_for` reports its own timeout as `TimeoutError`, which a backend may raise as well.)

| Question | Guarantee |
| --- | --- |
| Timeouts | Measured from `call()` to its return, including the time spent queued. `max_wait` has no default, so each caller chooses |
| A future still running after its timeout | The lane's thread keeps waiting for it and discards the answer. The next call is sent after that |
| Threads a stuck actor can occupy | One: core, the audio actor and, later, one per backend |
| Withdrawing | Cancelling the awaiting task or timing out before the call was sent means the actor never sees it |
| Order | First in, first out within a lane; none between lanes |

The thread itself waits without a limit. That is deliberate: giving up would free the slot while the actor is still busy, which `CLAUDE.md` forbids. The wait ends when the actor answers or stops (E4).

One thread is enough because an actor handles one message at a time. It also protects users: ten impatient presses of "next" while core is blocked would all happen later if they were already in core's mailbox.

`add-search-engine` creates one `ActorLane` per backend for its scheduler. The scheduler itself is not part of this change.

*Alternatives:* one shared thread pool lets a stuck backend use up all threads, or needs its own accounting per actor. Starting a thread per call has no limit. Polling futures with `get(timeout=0)` on the IOLoop needs no threads, but it wakes the CPU all the time and breaks a binding rule. A custom future with a callback needs Pykka's private `Envelope`.

### 3. State: events mark, reads fill, whole sections are pushed

`StateHub` keeps the last known value of four sections. An event only marks sections as dirty; one refresh task reads them and pushes those that changed.

| Core event | Sections read |
| --- | --- |
| `track_playback_*`, `playback_state_changed`, `seeked`, `stream_title_changed` | playback |
| `tracklist_changed` | queue, playback |
| `options_changed` | options |
| `volume_changed`, `mute_changed` | mixer |
| `playlist*` | none |

| Section | Read with | Timeout |
| --- | --- | --- |
| playback | core lane: `playback.get_state`, `get_current_tl_track`, `get_stream_title`, joined. Unless stopped, then audio lane: `get_position` | 5 s, 1 s |
| mixer | core lane: `mixer.get_volume`, `get_mute`, joined | 5 s |
| options | core lane: `tracklist.get_repeat`, `get_random`, `get_single`, `get_consume`, joined | 5 s |
| queue | core lane: `tracklist.get_version`. If it differs from the last one read, `get_tl_tracks`, then encoding with `asyncio.to_thread` | 5 s each |

- **Refresh loop.** While sections are dirty: take one, read it, compare it, push it if it changed. A section marked again during its read is read again, so a change between two getters is always corrected: core sends its event after the change. The version is read *before* the tracks, so a change in between leads to one extra read and never to a stale queue.
- **Bursts** need no debouncing: everything that happens during one read is covered by the next.
- **Periodic read.** While at least one client is connected, playback, options and queue are marked every 5 seconds. It starts with the first client, whose arrival also marks all four sections at once: nothing was corrected while nobody was connected, and the client should not have to wait 5 seconds for it. This single mechanism corrects the position after buffering, notices that core does not answer, and replaces a stopped listener. It cannot block core: these getters only return values from core's memory, and the position is read outside core. The queue is only transferred when its version changed.
- **The mixer is not in the periodic read**, because core waits for it (E21): polling it while the audio output hangs would block core for everyone. It is read after `volume_changed` or `mute_changed`, when the listener starts, on the first load, and when the number of clients rises from zero.
- **What remains of that risk.** Those few reads can still block core while the mixer hangs. The likeliest case is a single phone that is woken at that moment. Any other Mopidy client that shows the volume does the same. To keep it from repeating, only two reads that were *sent* and timed out are allowed per reason to read; then the last values stay, or `null`. Reads that were withdrawn before they were sent do not count, so a core that is busy with something else does not use them up. The price: without the listener, volume changes made elsewhere are not seen until a client connects as the first one.
- **Busy.** When a read from core times out, the section stays dirty (for the mixer see above), `busy` becomes true and the loop tries again. The retry waits in the lane and is withdrawn if it times out too, so nothing piles up in core. The first successful read ends `busy`.
- **Other errors** in a read are logged once at `error` until a read of that section succeeds again; the section is retried with the next event or periodic read.
- **First load** starts with an IOLoop callback added in the factory. Once all four sections are known, every client gets a snapshot.
- **Position.** `Playback` stores the position and `time.monotonic()` of the sample. Messages contain the position at the moment of sending: sample plus elapsed time while playing, at most the track's length. A new sample replaces the stored one only if another field changed or it differs by more than 1 second from the expected position, and then it is pushed. Otherwise it is **discarded**. The stored sample is therefore always what clients were told, and small drifts add up until they are corrected. If the audio actor is missing or does not answer, the expected position is kept; for a new track that is 0.
- **Position 0** can also mean that the query failed (E2). When the expected position is above 1 second, a sample of 0 is ignored, unless the read was caused by a playback event or by the listener's start, or the track or the playback state changed. The hub therefore remembers with each marked section whether an event caused it. If a query fails right after an event, the next periodic read corrects it.

*Alternatives:* applying event data directly saves a read, but the options event has none (E5), and mixing event data with reads creates ordering problems. Sending queue deltas saves bandwidth for very long queues, but needs sequence numbers and repair on both sides; see E15 for the cost of not doing it. Polling core for the position is ruled out by E1. `CLAUDE.md` says playback goes through core; asking the audio actor for the position is a **deliberate exception**, for reading only. A backend that overrides `get_time_position` without using Mopidy's audio would show a wrong position. mopidy-youtube 4.0.4, mopidy-spotify 5.0.1 and mopidy-local 4.0.1 do not override it.

### 4. Transport: Server-Sent Events

Data flows one way. Commands are ordinary POST requests with status codes, and search will stream its results over HTTP.

| | Server-Sent Events (chosen) | WebSocket |
| --- | --- | --- |
| Reverse proxy | Works with nginx's defaults (E13) | Fails with nginx's defaults until `Upgrade` is forwarded (E20) |
| Phones that sleep | Connection dies silently; needs a watchdog and a reconnect on wake | The same |
| Connections per host (HTTP/1.1) | Uses 1 of 6 per visible page (E11) | Not counted among the 6 (E20) |
| Other websites | Cannot read the stream: no CORS headers are sent | Needs its own `Origin` check |
| Slow clients | `await flush()` | Awaiting `write_message` |

The connection limit is the one real disadvantage. A page therefore closes its stream as soon as it is hidden, so only visible pages count. This also lets phones say goodbye before they sleep. What remains: six windows of one browser, all visible at once. A proxy with HTTP/2 removes the limit.

Response headers: `Content-Type: text/event-stream`, `Cache-Control: no-store`, `X-Accel-Buffering: no`. The last one is not needed for prompt delivery (E13). It stops nginx from absorbing data for a client that no longer reads, which would hide that client from us.

### 5. Snapshot consistency

`GET <path>/api/events`. No parameters. 200 with the stream, 405 for other methods. There is no limit on clients. Every message is one `data:` line with JSON; `json.dumps` escapes line breaks.

```jsonc
// Always first on a connection. "state" is null until all sections were read once.
{"type": "snapshot", "version": "0.1.0", "busy": false, "state": {
  "playback": {"state": "playing", "current": ENTRY, "positionMs": 61000, "streamTitle": null},
  "mixer": {"volume": 60, "mute": false},
  "options": {"repeat": false, "random": false, "single": false, "consume": false},
  "queue": [ENTRY]
}}
// Later: "busy" and/or the sections that changed
{"type": "update", "mixer": {"volume": 65, "mute": false}}
{"type": "ping"}
// ENTRY; "current" is null when there is no current track
{"tlid": 7, "uri": "youtube:video:x", "title": "Song", "artists": ["A", "B"], "album": null, "lengthMs": 213000}
```

`playback.state` is `playing`, `paused` or `stopped`. `lengthMs` is `null` for unknown and for 0.

- **Nothing is missed between snapshot and stream**, because they are the same stream. `EventsHandler` subscribes and marks the snapshot as pending in one step on the IOLoop, where the hub also applies changes.
- **Nothing is applied twice**, because sections are replaced, not modified.
- **There is no gap to detect after reconnecting**, because nothing is resumed: each connection starts with a full snapshot that replaces everything. Within a connection TCP keeps the order. The client ignores messages from a connection it has closed.

*Alternative:* sequence numbers with `Last-Event-ID` and a replay buffer save one snapshot per reconnect (about 21 KiB for 100 songs) and need a buffer limit, a server run id and a fallback to a snapshot anyway.

### 6. Slow and dead clients

`Subscription` holds a set of pending section names, a flag for a pending snapshot, and an `asyncio.Event`. `EventsHandler.get` loops: wait for the event or 15 seconds; build one message from the **current** state (or a ping); `write`; `await asyncio.wait_for(self.flush(), 30)`. On a timeout it calls `self.request.connection.close()`. `on_connection_close` wakes the loop so that it ends, and `finally` unsubscribes.

A client therefore costs at most one message in Tornado's buffer plus a few names. The queue's JSON text is shared by all clients.

The limit is 30 seconds because a shorter one cuts off slow phones: each reconnect would start with the same large snapshot and fail again. A snapshot sent within 30 seconds arrives before the browser's 35-second watchdog, which starts when the connection is opened. An update that starts after a quiet period can still exceed it, but that costs one reconnect and not a loop. With the largest possible queue (2.1 MiB) a phone needs about 60 KiB/s.

*Alternative:* a bounded queue of messages per client needs a rule for overflow, and would send values that are already outdated.

### 7. How the web app and the listener find each other

`CoffeeFrontend` has one class attribute, `notify: ClassVar[Callable[[CoreEvent | None], None] | None] = None`. The factory sets it to a function that calls `io_loop.add_callback(hub.on_core_event, event)`. The listener calls it from `on_event`, and with `None` from `on_start`, which means "read everything".

- **Web server first:** `notify` is set. When the listener starts, `on_start` causes a full read, which covers events from before it was registered.
- **Listener first:** events are dropped while `notify` is `None`. The factory sets `notify` first and then requests the first read, so a change is either seen by that read or reported.
- **Listener stopped or failed:** the periodic read takes over (decision 3).
- **Web server started again:** the new factory call replaces `notify`. **Web server stopped:** the callback goes nowhere (E10).

`on_event` catches and logs every exception, because one would stop the actor. The attribute is the only state shared between threads: a single reference, written by the factory and read once per event. Mopidy passes data to its own `HttpFrontend.apps` the same way. `python.md` asks for messages instead of shared variables; the first contact needs one shared place, and everything after it uses `add_callback`.

*Alternatives:* the hub searches `ActorRegistry` for the listener and subscribes with a message. That needs repeated searching when the web server starts first. Letting the web app start its own listener makes Mopidy report a bug on every shutdown (E8).

### 8. Commands and their checks

```python
class CommandHandler(ApiHandler):
    def initialize(self, *, core: CoreProxy, core_lane: ActorLane, allowed_origins: frozenset[str]) -> None: ...
    def read_body(self) -> dict[str, Any]: ...
    async def run_command[T](self, send: Callable[[CoreProxy], MopidyFuture[T]], max_wait: float = 15) -> T: ...
```

A later command is a subclass with a `post` method that validates `read_body()`, awaits `run_command(...)` and calls `set_status(204)`. The hub and the handlers share one core lane.

`ApiHandler.prepare` checks, for every method except GET and HEAD, in this order:

| Check | Failure |
| --- | --- |
| `Origin`, if present: its host and port, in lower case, equal `Host` in lower case or are in `http/allowed_origins` (Mopidy already lower-cases those) | 403 `forbidden_origin` |
| Media type of `Content-Type` is `application/json` | 415 `unsupported_media_type` |
| Body of at most 1 MiB | 413 `body_too_large` |

| Later failure | Response |
| --- | --- |
| Body is not a JSON object, or a later change's own validation fails | 400 `invalid_request` |
| Core raises, or has stopped | 502 `mopidy_error`, logged with traceback |
| Timeout | 504 `mopidy_timeout`, plus `"sent": true` or `false` |
| Method not supported | 405 `method_not_allowed` |
| Anything else | 500 `internal_server_error`, logged |

The body is always `{"code": ..., "message": ...}`, written by `write_error`.

- **No `Origin`: accepted.** Browsers send it with every POST, so a request without it is a script such as `curl` or a home automation. Mopidy's own POST handler decides the same way.
- **`Origin: null`: rejected**, unlike Mopidy, which allows it for Cordova apps. A website can produce it with a sandboxed frame, and no client of ours needs it.
- **No CORS headers, ever.** `allowed_origins` helps when a reverse proxy changes `Host` (E13); it does not let another website use the API. This is a second, independent protection, because a cross-site JSON request needs a preflight that never succeeds.
- **`http/csrf_protection = false` is ignored.** `CLAUDE.md` requires the checks, and `allowed_origins` solves the case for which people turn it off. *Alternative:* honour it, and every website can control the player of anyone who has set it.
- Like Mopidy, this does not protect against DNS rebinding, where `Host` and `Origin` agree. The README already says to run it only on a trusted network.

A command whose client has left is still carried out: the user pressed the button.

### 9. Frontend store: zustand

`zustand` 5.1.1 (MIT, no runtime dependencies): `createStore` from `zustand/vanilla`, read with `useStore(store, selector)`. It works outside React, which the connection needs, and re-renders a component only when its selected value changes.

```ts
type AppState = {
  connection: "connecting" | "open" | "reconnecting";
  busy: boolean;
  player: Player | null; // null until the server has state
  commands: Record<string, CommandState>;
};
type CommandState =
  | { status: "pending" }
  | { status: "failed"; reason: "failed" | "not-done" | "uncertain" };
```

- One store per page, created in `store.ts`. Tests and the contract tests of `add-templates` use `store.setState(...)` and `store.getInitialState()`.
- Selectors must return an existing part of the state, never a new object.
- `connection` becomes `open` with the first snapshot of a connection, not when the browser reports it as open: a frozen event loop still accepts connections.
- `useAppStatus()` derives the one status: `connection` if it is not `open`; otherwise `waiting` without a player, `busy`, or `live`.

*Alternative:* about 20 lines around `useSyncExternalStore`. It would save about 1 kB, and we would have to test and maintain the subtle part ourselves, while search, undo and shortcuts will all build on it. *Alternative:* React context re-renders all its users on every change.

**Messages are parsed with `valibot`** 1.6.0 (MIT, no runtime dependencies), because `JSON.parse` returns `any` and the rules forbid casting it away. Its types come from the schemas, and only the functions used are bundled. *Alternatives:* `zod` 4.6.7 does the same, but the same small schema built to 6.3 kB gzipped with `zod/mini` and 24.5 kB with `zod`, against 2.0 kB; hand-written guards repeat each type.

**Position.** `applyMessage` stores `performance.now()` with each playback section. `usePosition()` keeps the current time in its own `useState`, updated by a 250 ms interval that exists only while playing, and returns the sample plus the elapsed time (never negative), at most `lengthMs`. It returns `null` without a current track. Only components that call it render again. *Alternative:* the position in the store runs every selector four times a second.

### 10. Frontend connection

| Constant | Value | Reason |
| --- | --- | --- |
| Pause before a retry | 1, 2, 4, 8, 10, 10 … s, times a random factor from 0.5 to 1 | Phones do not all return at once after a restart |
| No working connection for this long, on a visible page, before `reconnecting` | 2 s | Waking a phone does not flash a warning |
| Silence before replacing a connection | 35 s, starting when it is opened | Two pings and some slack |
| Command timeout in the browser | 20 s | Later than the server's 15 s, so its more precise answer wins |

- `visibilitychange` to hidden closes the stream, stops all timers and leaves `connection` as it is. Becoming visible, or `pageshow` with `persisted`, connects at once with the pause reset and starts the 2-second timer; both do nothing if a connection exists already.
- `online` on a visible page always replaces the connection, also one that seems open: after a change of network the old one is usually dead without an error, and the watchdog would take 35 seconds to notice.
- **Versions first.** `api/events.ts` parses each message in two steps. A small schema reads `type` and, for snapshots, `version`. `openEvents({ onVersion, onMessage, onLost })` calls `onVersion(version)` before it validates the rest and stops if that returns `false`. `connection.ts` returns `false` and reloads when the version is not the first one it saw. This way an old page can leave a newer server whose state it cannot read. Later versions must keep `type` and `version` as they are. What remains: a page loaded just before an upgrade that has not received any snapshot yet cannot know that it is old. It keeps showing `reconnecting` until the user reloads.
- The pause is reset by a snapshot, not by `open`, so a server that accepts and then fails is not hammered.
- `EventSource` errors: always close it and use our own pause (E12).
- `startConnection` is called once in `main.tsx`, not in an effect. `reload` is a parameter because jsdom cannot replace `location.reload`. jsdom also has no `EventSource`, so tests use one shared fake in `web/src/test/fake-event-source.ts`.

`postCommand` maps results: 2xx is success; 504 with `sent: false` is `not-done`; 504 with `sent: true`, an abort after 20 s or a network error is `uncertain`; everything else is `failed`. `runCommand` never rejects; it resolves to `true` or `false`.

### 11. What the user sees when core is blocked

| Situation | Screen |
| --- | --- |
| State is known, core gets blocked | The last state appears at once. It is also correct: while core is blocked nothing in it can change, and the position does not come from core. After at most 10 s the status is `busy` |
| Core has been blocked since the start | `waiting` until core answers, then everything at once |
| A command meanwhile | `pending`, then `not-done` or `uncertain` after 15 s |
| Another client blocks the IOLoop through `/mopidy/rpc` | We cannot send anything. The page keeps its state; commands become `uncertain` after 20 s; after 35 s the status becomes `reconnecting` |

### 12. Placeholder page

No template is shipped yet and this change has no visual design, so the Impeccable process starts with `add-templates`, which replaces this page. One column of text in Tailwind's system font stack with a `text-xl` heading and `p-4`, the same at 360 px and on desktop. Long titles wrap, also those without spaces (`wrap-anywhere`).

| Part | Content |
| --- | --- |
| Heading | "Mopidy Coffee" |
| `<p role="status">` | connecting: "Connecting to Mopidy…"; waiting: "Waiting for Mopidy to answer…"; live: "Connected"; busy: "Mopidy is busy. Changes may take a while."; reconnecting: "Connection lost. Reconnecting…" |
| Current track, when there is state | Title, then artists joined with ", " if there are any, then "1:01 / 3:33", or only "1:01" when the length is unknown. Without a track: "Nothing is playing" |
| Queue, when there is state | "The queue is empty", "1 song in the queue" or "3 songs in the queue" |

Without state, only the heading and the status are shown. While `busy` or `reconnecting`, the last state stays visible. There are no controls, so there is no pending state and nothing to focus. The position is outside the status region, so screen readers do not announce it every second.

## Where every wait on Mopidy happens

| Wait | Thread | Limit for the caller | Cannot stall |
| --- | --- | --- | --- |
| Reads of playback, options and queue | core lane | 5 s | The IOLoop, which awaits; core, because these getters only read its memory |
| Reads of the mixer | core lane | 5 s | The IOLoop. **Core does wait** for the mixer here, so these reads are rare and limited (decision 3) |
| Position | audio lane | 1 s | Core and backends, which are not involved |
| Commands | core lane | 15 s | The IOLoop; other commands wait as they would in core's mailbox |
| Queue encoding | asyncio's default thread pool | none needed: no Mopidy call | The IOLoop |
| Sending to a client | none: `await flush()` | 30 s | Other clients, which have their own handler |

## Failure modes

| Failure | Expected outcome |
| --- | --- |
| Backend slow | No state read uses a backend, so state and position keep flowing. A command that needs that backend blocks core; it is `pending`, others see `busy` |
| Backend failing | Core catches it or the command gets 502; the control shows `failed` |
| Backend missing | The queue still shows its tracks. Playing one fails inside core, and the state stays correct |
| Operation not supported (no mixer) | Volume and mute are `null` |
| Audio actor missing | The position continues from the last sample; everything else works |
| Audio actor stuck | The same, and the periodic read keeps working. A mixer read at that moment blocks core until audio answers, at most twice per reason to read; clients see `busy` |
| Position query fails | A 0 without a playback event is ignored |
| Mixer slow | A read makes core wait for that long. After 5 s clients see `busy`; after two timed-out reads volume and mute keep their last values or `null` |
| Core busy | Decision 11 |
| Core stopped | Reads fail with `ActorDeadError`, logged once. Mopidy is shutting down; clients reconnect |
| IOLoop blocked by another extension | Decision 11 |
| Client disconnects during a command | The command is carried out |
| Client disconnects during a stream | The handler ends and the subscription is removed |
| Client stops reading | One buffered message, disconnected after 30 s |
| Push connection lost | `reconnecting` after 2 s, last state visible, snapshot on return |
| Phone sleeps and wakes | The stream closes when the page is hidden; an immediate reconnect shows the last state meanwhile |
| Mopidy restarts | Retries, then a snapshot from the new process; a page reload if the version differs |
| Proxy answers 502 | Our own retry |
| Listener starts late, stops or fails | Full read on its start; otherwise playback, options and queue arrive with the periodic read, volume and mute when a client connects as the first one |
| Concurrent sessions | All get the same sections. Commands run in the order of arrival, and the last one wins |
| Many events at once | Merged into the next read |
| Empty results | Empty queue, no track: valid state |
| Partial results (missing metadata) | Fallback title, `null` for the rest |
| First load partly done | Clients get no partial state; `waiting` until all sections are known |
| Unreadable message, same version | Logged in the console, treated as a lost connection |
| Unreadable snapshot from a newer version | The page reloads |
| Invalid `coffee/path` | Mopidy logs the reason and disables the extension |
| Mopidy changes how it builds routes | The tests against the real `HttpFrontend` fail |

## Risks / Trade-offs

- [Mopidy may change the prefix concatenation] → One function, tested against the real server; `coffee/path = /coffee` could then use plain rules.
- [Taking `/` by default surprises people who use another default web client] → README names the one-line way back.
- [A very long queue is sent whole after each change] → Slow clients skip intermediate versions. Deltas can be added later without changing the store.
- [An actor that dies from `SystemExit` never answers its current message, so a lane thread could delay the exit of Mopidy] → Accepted. Pykka stops all actors in that case, and Mopidy itself waits for stuck actors in the same way.
- [A mixer read while the mixer or the audio output hangs blocks core] → Not in the periodic read, and limited to two attempts per reason to read.

## Migration Plan

Nothing is released. Old bookmarks to `/coffee/` are redirected. Dev setups need a rebuild of the dev Mopidy, whose page moves to `http://localhost:<port>/`.
