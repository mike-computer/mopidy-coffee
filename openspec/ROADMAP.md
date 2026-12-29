# Roadmap

Owned by the lead session (see "Multi-agent workflow" in `CLAUDE.md`). It is the single source of truth for what is built and in which order. Only the lead edits it.

**Feature list: DRAFT, waiting for the user to confirm it.** No change starts before that. Once confirmed, features change only when the user says so.

Status values: `todo`, `spec`, `approved`, `impl`, `review`, `merged`, `blocked` (see Open questions).

## Wave 1: foundation (sequential)

| Change | Scope | Status |
| --- | --- | --- |
| `bootstrap` | Extension and `web/` scaffolding, `make check`, git hooks, CI, wheel content check, Claude format and Stop hooks. Dev Mopidy with test tones and YouTube, runnable per git worktree on its own port so parallel agents do not collide | todo |
| `add-app-foundation` | Worker-thread bridge to Mopidy, server push of state with reconnect, and the shared frontend core: state, actions and hooks with no visual design | todo |
| `add-templates` | Template registry, lazy loading, switcher, choice remembered per device, default from `mopidy.conf` (`pour`). Shells for the first two templates, **Pour** and **Line**. Contract test suite that every template must pass. Covers served through the extension so the browser can read their pixels, with contrast-checked palettes derived from them and a design for missing covers | todo |

## Wave 2: core features (parallel)

Each change delivers the shared logic once and its UI in both Pour and Line.

| Change | Scope | Status |
| --- | --- | --- |
| `add-playback` | Now playing with artwork and progress; play, pause, next, previous, seek | todo |
| `add-mixer` | Volume and mute, in sync across clients | todo |
| `add-queue` | View the queue; play an entry, remove, reorder, clear, shuffle; repeat, random, single and consume modes | todo |
| `add-search` | Search tracks, artists and albums; results per backend as they arrive; cancel; filter by source; add to the end, play next or play now | todo |

## Wave 3: library (after search)

These pages use one shared layout that takes each template's colours and type.

| Change | Scope | Status |
| --- | --- | --- |
| `add-library-pages` | Artist and album pages; add a whole album to the queue; browse each source's folders | todo |
| `add-playlists` | View stored playlists, add one to the queue, save the queue as a playlist | todo |

## Wave 4: release 0.1.0

| Item | Scope | Status |
| --- | --- | --- |
| End-to-end suite | Playwright against the dev Mopidy, including several sessions searching at once | todo |
| Release | README with screenshots, changelog, PyPI publishing from CI | todo |

## Wave 5: more templates (after 0.1.0, one change each)

| Change | Scope | Status |
| --- | --- | --- |
| `add-template-sleeves` | Sleeves | todo |
| `add-template-order-rail` | Order rail | todo |
| `add-template-deck` | Deck, including dithered covers | todo |

## Not planned

Voting, accounts and roles, per-user limits, Mopidy 3, controlling several Mopidy servers, UI translations (English only), a global dark/light mode (each template has its own colours).

## Open questions for the user

1. Confirm or change the feature list above.
