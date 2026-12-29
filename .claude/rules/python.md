---
paths:
  - "src/**/*.py"
  - "tests/**/*.py"
  - "scripts/**/*.py"
---

# Python and Mopidy

Ruff, ty and pytest enforce the basics, including the bans on `mopidy.backend` outside the bridge, on Pykka outside the bridge and `frontend.py`, and on `core.library` and private Mopidy modules everywhere. Do not work around it with `noqa`. These are the points that need judgement.

- **Waiting on Mopidy.** Only the bridge (`src/mopidy_coffee/bridge.py`) waits on Pykka futures and talks to the backends. `frontend.py` holds the `CoreListener` actor and uses Pykka only to be one. Everything else awaits the bridge. Never call `.get()` on a future, `time.sleep` or blocking I/O in a Tornado handler.
- **Threads.** State belongs to one thread: Tornado state to the IOLoop, actor state to its actor. Cross over with `io_loop.add_callback` or a Pykka message, not with shared variables.
- **Actors.** An exception in an actor method can stop the actor. Listener methods catch and log their own failures.
- **Data from backends is untrusted.** `length`, `album`, `artists`, images and even `name` may be missing. Backends may return nothing, raise, or take minutes.
- **Timeouts.** Every wait has one, and says what the user sees when it expires.
- **Handlers** validate input first, return JSON errors with a stable `code`, and stay thin; logic lives in plain functions or classes that are testable without Tornado.
- **Types.** Annotate everything public. Prefer frozen dataclasses to dicts for internal data. No bare `except:`; catch `Exception` only at an actor, handler or task boundary, and log it.
- **Logging.** `logger = logging.getLogger(__name__)`. Mopidy users see `info` and above, so those messages must name Mopidy Coffee and make sense on their own. Never log at `info` per request.
