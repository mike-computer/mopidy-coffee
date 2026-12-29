---
paths:
  - "tests/**"
  - "web/**/*.test.{ts,tsx}"
  - "web/e2e/**"
  - "web/layout/**"
---

# Tests

- Test behaviour through the public surface: an HTTP request, a rendered control found by its role. Not private functions or component state.
- A bug fix starts with a test that fails because of the bug.
- Use a real `Core` with small fake backends (fast, slow, failing, empty) rather than mocking Pykka. Mocks hide threading bugs.
- Never `sleep` to wait for something. Wait on an event with a timeout, or use fake timers.
- Stop every actor, IOLoop, timer and listener that a test starts. A test that hangs ends the whole pytest run after 20 s and prints where each thread is stuck.
- Every rendered screen gets `expect(await findAxeViolations(container)).toEqual([])` from `web/src/test/axe.ts`. It cannot see colour contrast or target size, so check those in a real browser.
- Check errors and edges, not only the happy path: missing metadata, a slow or failing backend, a disconnect, two sessions at once.
- Coverage finds untested code; it is not the goal. Do not write tests that only execute lines, and do not lower a threshold to pass.
- Tests that run `git` do it in `tmp_path`. `tests/conftest.py` removes the `GIT_*` variables that git sets for hooks; other scripts that run `git` in a temporary repository must do the same.

## Music and layouts

- Every test that shows unusual music uses `web/src/test/odd-music.ts` (`oddTracks`, `oddQueues`). A new way to break a layout is added there first, with its kind in `odd-music.test.ts`.
- jsdom has no layout. Geometry, painted colours, focus, fonts and network are tested in `web/layout/` (`make layout`): the built app, with a fake Mopidy from `player.ts`. Tag a test `@edge` to run it on all eight screens.
- Use the checks in `web/layout/checks.ts`; they look at every box, so a new control is covered. A new check gets a passing and a failing page in `checks.spec.ts`.
