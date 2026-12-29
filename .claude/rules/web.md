---
paths:
  - "web/**/*.{ts,tsx,css}"
---

# TypeScript, React and Tailwind

**TypeScript**
- No `any`, and no `as` to silence an error. Parse data from the server once at the API boundary; inside, trust the types.
- Model state as discriminated unions (`status: "searching" | "done" | "failed"`) instead of several booleans, and make `switch` exhaustive.

**React**
- Derive values during render; do not copy props or state into state. An effect is only for syncing with something outside React, and always cleans up (listeners, timers, `AbortController`).
- User actions belong in event handlers, not effects.
- Shared state lives in the core store. Components subscribe to the smallest slice they need; the playback position must not re-render the queue.
- Stable keys: `tlid` for queue entries, never the array index.
- No components defined inside components. Add `memo` or `useMemo` only for a measured problem.
- Every async view handles loading, empty, error and reconnecting.

**Tailwind 4**
- ESLint rejects unknown, conflicting and concatenated classes. Map values to full class strings, or set a CSS variable for truly dynamic values such as cover colours.
- Colours, type and spacing come from the template's tokens: CSS variables per template, exposed through `@theme inline`. No raw hex values in components.
- Use custom CSS only for what utilities cannot express, in `@layer components` or `@utility`, in a file imported from `src/index.css`. ESLint does not know classes defined elsewhere.

**Accessibility**
- ESLint and the axe check find missing names, roles and keyboard handlers. The rest is yours.
- Real `button`, `input` and `dialog` elements before ARIA. Icon buttons have a label, focus is always visible, targets are at least 44 px on touch, and motion respects `prefers-reduced-motion`.
