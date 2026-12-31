# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`mopidy-coffee` is a [Mopidy](https://mopidy.com) web extension: a shared jukebox UI that several people use at once from their phones. It is a from-scratch replacement for [mopidy-party](https://github.com/Lesterpig/mopidy-party). Do not copy code from it. What must be better:

- modern, good-looking, mobile-first UI (party is AngularJS 1 + Bootstrap)
- volume control, a visible and editable queue, and other everyday player controls
- **no voting**: skip is a plain action, never add vote-to-skip
- search that is fast, cancellable, and never blocks other sessions
- search by artist and by album, not only by free text

Everyone who can open the page has full control. Keep it simple: no accounts, roles or per-user limits.

The conventions here were distilled from the sibling `mopidy-mcp` repo. Do not read that repo again; this file is self-contained.

## Language

All repository content is in **English**: docs, specs, code comments, test names, commit messages. The UI is English only too, with no i18n layer. Chat with the user in the language they use.

## Stack

- **Extension**: Python >= 3.13, Mopidy >= 4 only. Based on the official template (`gh:mopidy/mopidy-ext-template`): setuptools-scm, `src/` layout, ruff with a curated set of bug-finding rules, ty, pytest. Use uv. Names: dist `mopidy-coffee`, package `mopidy_coffee`, config section `coffee`.
- **Frontend**: React 19, Vite, TypeScript (strict), Tailwind 4 in `web/`; vitest for units, Playwright for end-to-end; pnpm, Prettier, type-aware ESLint (`recommendedTypeChecked`). Keep TypeScript on 6.0.x: typescript-eslint 8.79 does not accept newer versions.
- `web/` builds into `src/mopidy_coffee/static/`, which is gitignored but must ship in the wheel, because users install with pip and have no Node. `make wheel` builds it both ways (through the sdist and directly) and fails when the frontend is missing; CI runs it.

## Commands

```bash
make setup        # install dependencies from the lockfiles, and the git hooks
make check        # THE gate: format, lint, types, unit tests and unused code for both halves
make lessons      # which checks failed most often, across all worktrees
make wheel        # compile the frontend, build the wheel, check its contents
make layout       # check layouts in a real browser without Mopidy, on port LAYOUT_PORT (6730); for UI work
uv run pytest tests/test_web_path.py::test_the_page_is_served_at_the_root_by_default # one Python test
pnpm -C web exec vitest run src/App.test.tsx -t "test name" # one frontend test
uv run ruff check --fix && uv run ruff format && pnpm -C web format # fix style
docker compose -f dev/mopidy/compose.yaml up -d --build --wait # real Mopidy 4 with this checkout, on port 6690
pnpm -C web dev   # Vite dev server, proxying /api to that Mopidy
make e2e          # journeys in Chromium and WebKit against a real Mopidy of their own, ports 6795 and 6796 (E2E_PORT, E2E_PATH_PORT, E2E_ARGS)
```

`make check` runs its parts in parallel and prints the output of those that failed; the list is in `scripts/check.py`. It also logs each failure to `check-failures.jsonl` in the shared git directory, except in CI. Coverage must stay above 75% in both halves.

## Layout

| Path | Contents |
| --- | --- |
| `src/mopidy_coffee/` | The extension: `__init__.py` registers it, `webpath.py` checks the configured path, `web.py` holds the routes |
| `src/mopidy_coffee/bridge.py` | The only code that waits on Mopidy: one `ActorLane` per actor |
| `src/mopidy_coffee/hub.py`, `state.py`, `frontend.py` | Live state: the cache and what each client still has to be told, its JSON, and the event listener |
| `src/mopidy_coffee/broken_songs.py` | Goes on when the stream of a song breaks. `frontend.py` learns it from lines in Mopidy's log, because there is no event |
| `src/mopidy_coffee/bookmark.py` | Where the queue stands, also after its last song and, with `place_file.py`, after a restart: the hub and every command that depends on the current song ask it, with `look` |
| `src/mopidy_coffee/api.py` | HTTP handlers. A command is a subclass of `CommandHandler` |
| `src/mopidy_coffee/player_api.py` | The player's commands: `api/playback/*` and `api/mixer/*` |
| `src/mopidy_coffee/queue_api.py` | The queue's commands and undo, `api/queue/*`, and the modes, `api/options` |
| `src/mopidy_coffee/add_api.py` | `api/queue/add`: play now, play next, add to the end, also for the songs of a folder or playlist. The source is asked first, and core only gets finished songs |
| `src/mopidy_coffee/sources.py` | One queue and cache per backend. Every library call goes through `Source.ask` |
| `src/mopidy_coffee/search.py`, `results.py`, `links.py`, `search_api.py` | What a source is asked, the rows made from its answers, pasted links, and `api/search` and `api/open`, which opens artists, albums and folders and lists the sources that have folders, and lists and opens playlists |
| `src/mopidy_coffee/playlist_api.py`, `song_memory.py` | `api/playlists/save` keeps the queue as a new `m3u` playlist, never over an existing one; `coffee/songs.db` remembers the artists and lengths of saved songs |
| `src/mopidy_coffee/covers.py`, `cover_api.py` | Finds, downloads and serves covers. Remote images go through `Covers`, with limits, because the browser must read their pixels |
| `tests/fakes.py`, `tests/mopidy_http.py`, `tests/image_server.py` | A real Core with fake actors, Mopidy's real web server, and a server of odd images, for tests |
| `tests/` | pytest |
| `web/src/` | Frontend with its vitest tests beside the code |
| `web/e2e/`, `dev/mopidy/compose.e2e.yaml`, `tests/slow_source/` | `make e2e`: whole journeys, `page.ts` for what a person does, `mopidy.ts` for the setup, and a Mopidy with a source that is slow to answer. They clear the queue and the playlists, so they refuse any other Mopidy |
| `web/layout/` | `make layout`: checks of every template in a real browser, with odd music and without Mopidy |
| `web/eslint.config.js` | Lint, including the import boundaries for `src/templates/<name>`, `src/core` and `src/api` |
| `web/src/api/` | Server messages and requests. Only `src/core` uses it |
| `web/src/core/` | What every template uses: store, connection, playback position, commands, the chosen template, page address, queue order. Only `player.ts` sends player commands, only `queue-actions.ts` and `undo.ts` send queue commands, and only `playlists.ts` saves playlists; `search.ts` is the search session, with the opened artists, albums, folders and playlists, `search-page.ts` its steps in the browser's history, `add.ts` adds songs; `waits.ts` holds the waiting times, `wishes.ts` slider values that the server has not shown yet; `shortcuts.ts` is the only place that knows keys; `covers.ts` loads the covers in sight over one connection, `image.ts` shrinks and crops them |
| `web/src/shared/` | UI used by every template: dialogs, messages, player and queue controls, the search popup (`SearchPopup.tsx`, its rows in `SearchRows.tsx`), dragging (`drag.ts`), the one key listener (`use-shortcuts.ts`), the ways from a song to its artists and album (`SongLinks.tsx`), `CoverPicture` (a cover over its drawing), `MusicText` (the only way to show a title or name) |
| `web/src/templates/<name>/` | One template: layout, colours, and one file per control place |
| `web/src/test/` | Test setup, sample messages, a fake `EventSource`, and `findAxeViolations` for accessibility checks of rendered UI |
| `scripts/` | Behind `make check`, `make lessons`, `make wheel` and the commit message hook; `merge-pr.sh` merges only what CI has passed |
| `.github/workflows/release.yml`, `scripts/release.py` | A pushed tag `v*` publishes to PyPI. Only the user decides on a release: never push a tag without their word |
| `CHANGELOG.md`, `docs/images/` | Notes for users, which a release takes over; the README's pictures, linked by their address on `main` because PyPI needs that |
| `dev/mopidy/` | Docker Compose dev Mopidy: YouTube, test tones in `file:///music` and in mopidy-local, no real audio output |
| `.claude/settings.json`, `.claude/hooks/` | Format edited files, and gate finishing (see "Standards and lessons") |

## Environment

- `import mopidy.core` (and `mopidy.backend` users that pull in audio) needs PyGObject and GStreamer. `uv sync` compiles PyGObject, so install these first (names from Debian 13 and Ubuntu 26.04):

  ```bash
  sudo apt-get install build-essential pkg-config libcairo2-dev libgirepository-2.0-dev gir1.2-gstreamer-1.0 gir1.2-gst-plugins-base-1.0
  ```

- `.python-version` selects Python 3.13, the oldest supported version. Let uv download it: a system Python often lacks the headers PyGObject needs.
- Also needed: Node 24, `jq` for the Claude hooks, and the pnpm version pinned in `web/package.json`. pnpm refuses releases younger than one day.
- Playwright uses `/usr/bin/chromium` when it exists (not in CI). Otherwise run `pnpm -C web exec playwright install chromium` once. `make e2e` also needs `pnpm -C web exec playwright install --with-deps webkit`.
- One dev Mopidy per git worktree: set `COMPOSE_PROJECT_NAME` and `MOPIDY_COFFEE_PORT` in the shell or in the gitignored `dev/mopidy/.env`. Use ports from 6700 up, because Chromium blocks 6697 (`ERR_UNSAFE_PORT`). The Vite proxy and Playwright follow the same port. Stop it with `docker compose -f dev/mopidy/compose.yaml down`.
- Git hooks are shared by all worktrees of a clone.

## Architecture

### Why search blocks in Mopidy (verified against 4.0.5)

These facts drive the design. Measured with a fake backend whose search takes 2 s:

1. `core.library.search` waits for every backend **inside the single-threaded core actor**. Until the slowest one answers, play, pause, volume and all other core calls wait (2 s). Three sessions searching queue up one after another (6 s). `browse`, `lookup` and `get_images` wait the same way.
2. Mopidy's JSON-RPC handlers (`/mopidy/ws`, `/mopidy/rpc`) call `future.get()` **on the Tornado IOLoop**. One slow call from any client freezes HTTP for everybody, including this extension's routes.
3. `await pykka_future` does not help: Pykka's `__await__` calls a blocking `get()`, which also freezes the loop.
4. A backend is an actor too: it handles one message at a time and a running call cannot be interrupted. Playback on that backend waits behind its search.

Calling backends directly and waiting in a worker thread left core and the loop free (0.02 s worst stall), and the fast backend answered in 0.06 s instead of waiting for the slow one.

### Resulting rules

- The web path is the `coffee/path` config value, `/` by default. Never hardcode it: the frontend uses URLs relative to the page. At `/`, register only our own routes, never a catch-all, so other web clients such as `/iris/` and `/mopidy/` stay reachable.
- The browser talks only to `<path>/api/*`. It never uses mopidy.js or `/mopidy/ws`, not even for playback or initial state.
- Never call `.get()` on, or `await`, a Pykka future on the IOLoop. All waiting goes through one bridge helper that uses a worker thread and a timeout. A call may go without a timeout only when everyone waiting for its answer has a limit of their own.
- Library reads (search, browse, lookup, images) go to backend proxies from `pykka.ActorRegistry.get_by_class(mopidy.backend.Backend)`, not through `core.library`, and always through `Source.ask`. Playback, tracklist and mixer go through `core`. One exception: the playback position is read from the audio actor, because core would wait for the track's backend.
- Search runs through a per-backend scheduler: at most one search in flight per backend, waiting ones held in **our** queue (messages in an actor's mailbox cannot be withdrawn), a newer search from a session replaces its older one, identical queries share one call, and results have a short TTL cache.
- "Cancel" means dropping queued work and ignoring late results. After a timeout the backend is still busy, so keep its slot taken until the future really resolves.
- Search results stream per backend as each one finishes. The client cancels by aborting the request, and the server reacts in `on_connection_close`.
- State reaches clients by server push (a snapshot, then updates), fed by a `CoreListener` frontend actor. Cross from the actor thread to Tornado only with `io_loop.add_callback`.
- Mopidy's CSRF protection covers only its own handlers. Mutating `<path>/api` routes must require `application/json` and check `Origin`.

Other clients (Iris, MPD, MCP servers) can still block core or the IOLoop. This extension cannot prevent that, so the UI needs pending, timeout and reconnecting states.

### Templates

Each user picks a UI template on their own device; everyone still controls the same queue. Templates differ in composition, not just colour. The reference for each is `design/concepts/<n>-<name>/`. Build only Pour (the default) and Line. Sleeves, Order rail and Deck are on hold: do not start them, or write specs or code for them, until the user asks.

- The shared core owns state, actions, requests, search and error handling. A template only renders it and never talks to the API itself.
- Templates own the player, the queue and the search popup. Other pages use one shared layout that takes the template's design tokens.
- Search logic and keyboard shortcuts live only in the shared core, so they behave the same in every template.
- A template never imports from another template, and is loaded only when chosen.
- A template is a folder whose `index.tsx` has a default export without props. Each control has its own file with the same name in every template (`Transport.tsx`, `Volume.tsx`, ...) and a place of fixed size, so a feature fills its files and never edits a layout. A new template is also listed in `web/src/core/template.ts`, `web/src/templates.ts`, `web/src/index.css`, `TEMPLATES` in `__init__.py`, `web/src/test/contract.tsx` and `web/layout/templates.spec.ts`.
- One contract test suite runs against every template. A feature is done only when every shipped template passes it.
- Layouts must survive any music. Every template, and every shared page or popup that shows music, is tested with the shared set of odd tracks and playlists ("Odd music" in `openspec/ROADMAP.md`). A new way to break a layout is added to that set first.
- There is no global dark/light mode.

### Artist and album search differs per backend

Discover backends at runtime by URI scheme, never hardcode a list, and expect these differences:

- **mopidy-local** supports `artist` and `album` query fields but returns only tracks, so artist and album results must be derived from the tracks.
- **mopidy-spotify** supports the fields and returns tracks, artists and albums. It ignores `uris`.
- **mopidy-youtube** returns nothing unless the query has `any` or `uri`, so field searches need an `any` fallback. Its "albums" are playlists.

Mopidy 4 moved most modules to private paths (`mopidy/core/_library.py`, `mopidy/_exts/http/`). Import only from public packages (`mopidy.core`, `mopidy.backend`, `mopidy.models`, `mopidy.ext`), and check APIs in the installed source: most examples online are for Mopidy 3.

## Workflow

- **Common cases first.** The user does not want rare cases handled right away. Build what happens in normal use, and let the rest end in the generic error message without logic or tests of its own. Always handle, however rare: lost data, a security hole, one session blocking others, a UI that gets stuck. Note other rare cases in one line under "Later" in `openspec/ROADMAP.md`.
- Behaviour changes go through **OpenSpec** first: propose, `openspec validate <id> --strict`, implement task by task, verify, archive. One change per capability (search, playback, queue, mixer, ...). Refactors, tooling and dependency bumps skip it.
- Each design includes a failure-mode table: backend slow, failing or missing; core busy; client disconnects mid-request; concurrent sessions; empty or partial results.
- Tests come first, are seen to fail, and are named after the spec scenario they cover. Unit tests use fake backends and never need a running Mopidy. Changes to search or the bridge need a test showing that a slow backend delays neither core calls nor other sessions.
- Done means `make check` passes, with the output shown. Never use `--no-verify`, and never skip or weaken a test, lint rule or threshold to get green.
- If specs or design turn out wrong during implementation, stop and update them. Mark unknowns `[NEEDS CLARIFICATION: ...]` instead of guessing.
- Before adding a dependency, look up its current version, maintenance and license, and justify it in the change's design.
- A change that users notice gets a line in `CHANGELOG.md`, under `[Unreleased]` once 0.1.0 is out.
- Commits follow Conventional Commits with the capability as scope: `feat(search): stream results per backend`.

## Standards and lessons

- Coding standards are in `.claude/rules/`: `python.md`, `web.md` and `testing.md`. They load by themselves for matching files; read them explicitly when you work in another worktree. Strictness is medium on purpose: add a rule only when it catches real bugs.
- `.claude/rules/lessons.md` lists mistakes already made here. When a mistake could happen again, record it in the PR that fixes it: a lint rule or test if one can catch it, otherwise a line in that file. `make lessons` shows which failures keep coming back.
- Tools enforce part of the standards: only `src/mopidy_coffee/bridge.py` may use `mopidy.backend`, and only it and `frontend.py` (the `CoreListener` actor) may use Pykka; `core.library` and private Mopidy modules are banned in all of `src/` (ruff and `tests/test_architecture.py`); ESLint checks accessibility, Tailwind classes that do not work, and tests. pytest stops with a stack dump when a test hangs for 20 s.
- Claude hooks run `make check` when the main session or an `implementer` finishes, and require a `LESSONS:` line from `implementer` and `code-reviewer`. A subagent is sent back at most once, and never when it reports `BLOCKED:`.

## Multi-agent workflow

The user fixes the features; the agent team decides technical and visual design. One **lead** session orchestrates the subagents in `.claude/agents/`, owns `openspec/ROADMAP.md`, and is the only one that merges.

| Agent | Writes | Job |
| --- | --- | --- |
| `spec-writer` | `openspec/` only | Writes one OpenSpec change from real API evidence |
| `spec-reviewer` | nothing | Challenges the change before any code |
| `implementer` | code, tests, docs | Implements it test-first and opens the PR |
| `code-reviewer` | nothing | Finds bugs in the PR diff against its specs |
| `verifier` | nothing | Runs the OpenSpec verify checklist on the PR |
| `scout` | nothing | Quick lookups |

Pipeline per change: spec-writer, spec-reviewer (at most 2 rounds), lead approval, implementer, code-reviewer and verifier in parallel, fixes, archive, CI green, squash merge by the lead with `scripts/merge-pr.sh`, retrospective.

**Retrospective: shift left.** After every merge the lead asks of each finding of a reviewer, CI or the user, and of each long wait: what is the earliest step that could have caught or avoided it? Then the lead moves the check there, in this order of preference: a tool (lint rule, test, script), the spec, the definition of the agent in `.claude/agents/`, an entry in `lessons.md`. Change only what happened twice or cost a whole round, remove steps that no longer find anything, and tell the user in a line or two what changed. These changes go in a small PR of their own (`chore(process): ...`).

- Each change lives on `change/<id>` in an isolated git worktree. Writers start from `origin/main` or `origin/change/<id>`, push, and finish with `git switch --detach` so the next agent can check the branch out. Read-only agents use `git switch --detach origin/change/<id>`.
- Never push to `main`, and never force-push a branch someone else may hold.
- Agents decide naming, internal design, UI design, dependencies, test structure and review fixes themselves.
- They escalate to the lead with a `BLOCKED:` line, the question and a recommended answer: any change to the feature list, a spec that conflicts with real Mopidy behaviour in a user-visible way, anything needing accounts, secrets or publishing, and a task that still fails after two honest attempts. The lead batches these for the user.
- UI work follows the Impeccable skill (`.claude/skills/impeccable/`). The user has picked the visual directions in `design/concepts/`: extend them, never replace them.
- OpenSpec skills live in `.agents/skills/`, symlinked into `.claude/skills/`.
