---
paths:
  - "tests/**"
  - "web/**/*.test.{ts,tsx}"
  - "web/e2e/**"
---

# Tests

- Test behaviour through the public surface: an HTTP request, a rendered control found by its role. Not private functions or component state.
- A bug fix starts with a test that fails because of the bug.
- Use a real `Core` with small fake backends (fast, slow, failing, empty) rather than mocking Pykka. Mocks hide threading bugs.
- Never `sleep` to wait for something. Wait on an event with a timeout, or use fake timers.
- Stop every actor, IOLoop, timer and listener that a test starts.
- Check errors and edges, not only the happy path: missing metadata, a slow or failing backend, a disconnect, two sessions at once.
- Coverage finds untested code; it is not the goal. Do not write tests that only execute lines, and do not lower a threshold to pass.
