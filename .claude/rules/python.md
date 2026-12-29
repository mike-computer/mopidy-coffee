---
paths:
  - "src/**/*.py"
  - "tests/**/*.py"
  - "scripts/**/*.py"
---

# Python and Mopidy

Ruff, ty and pytest enforce the basics. These are the points that need judgement.

- **Waiting on Mopidy.** Only the bridge module may touch Pykka futures or `mopidy.backend`. Everything else awaits the bridge. Never call `.get()` on a future, `time.sleep` or blocking I/O in a Tornado handler.
- **Threads.** State belongs to one thread: Tornado state to the IOLoop, actor state to its actor. Cross over with `io_loop.add_callback` or a Pykka message, not with shared variables.
- **Actors.** An exception in an actor method can stop the actor. Listener methods catch and log their own failures.
- **Public API only.** Import from documented Mopidy packages, never from a module whose name starts with `_`.
- **Data from backends is untrusted.** `length`, `album`, `artists`, images and even `name` may be missing. Backends may return nothing, raise, or take minutes.
- **Timeouts.** Every wait has one, and says what the user sees when it expires.
- **Handlers** validate input first, return JSON errors with a stable `code`, and stay thin; logic lives in plain functions or classes that are testable without Tornado.
- **Types.** Annotate everything public. Prefer frozen dataclasses to dicts for internal data. No bare `except:`; catch `Exception` only at an actor, handler or task boundary, and log it.
- **Logging.** `logger = logging.getLogger(__name__)`. Mopidy users see `info` and above, so those messages must name Mopidy Coffee and make sense on their own. Never log at `info` per request.
