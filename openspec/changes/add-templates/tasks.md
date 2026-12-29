# Tasks

Start only when `add-app-foundation` is merged. Test names are the scenario names: `test_the_default_look_is_pour` in Python, `"the look changes without a reload"` in TypeScript. Contract and layout tests run once per template, with the template's name in front. Write each test first and see it fail. `make check` must pass at the end of every task, and `make layout` from task 3.1 on. Never wait with fixed pauses. Before UI work read `reference/craft-floor.md` of the Impeccable skill and look at `design/concepts/1-pour` and `2-line` in a browser at phone and desktop width.

## 1. The default look

- [ ] 1.1 Add `TEMPLATES`, `template = pour` in `ext.conf` and the schema entry. Add `data-default-template="pour"` to `web/index.html`, `PageHandler` and the changed routes in `web.py` (design 4). Verify with `tests/test_template.py`, using `tests/mopidy_http.py`: "The default look is Pour", "The configured default reaches the page" (at `/` and `/party`), "An unknown default look is a configuration error", "A changed default is not hidden by the browser cache" (new body after a change, 304 without one, HEAD, 404 without a built page). The existing tests of `web-path` must stay green. Update the default config test in `tests/test_extension.py`.
- [ ] 1.2 `scripts/check_wheel.py` fails unless `index.html` contains `data-default-template="pour"` exactly once. Verify in `tests/test_check_wheel.py` and with `make wheel`. Document `coffee/template` in `README.md`.

## 2. Shared parts

- [ ] 2.1 Add `test/odd-music.ts` (design 8). Verify with `web/src/test/odd-music.test.ts`: "The fixtures cover every kind of odd music", one assertion per kind, so that a later change cannot thin them out.
- [ ] 2.2 Add `core/template.ts` and `templates.ts` with two templates that only show their name, and use them in `App.tsx` in place of the placeholder page. Verify with `web/src/core/template.test.tsx` and loaders controlled by the test: "The look changes without a reload" (state kept, one `EventSource`), "The last look chosen wins", "The chosen look is used on the next visit", "An unknown remembered look is ignored", "Blocked storage does not break the page", "A device with another choice never sees the default" (loader not called), "A failed change keeps the current look", "Choosing the look again retries it", "A first look that cannot be loaded is explained". Remove the placeholder tests of `App.test.tsx`. Add to `tests/test_template.py`: "The configuration knows every shipped template" (folder names in `web/src/templates/`).
- [ ] 2.3 Add `core/page.ts` (design 6). Verify with `web/src/core/page.test.ts`: "The back button closes the queue", "Closing the queue leaves no extra history", "The queue can be opened by its address" (page name only; the views follow in 4.2).
- [ ] 2.4 Add `core/queue.ts`, `core/dialog.ts`, `shared/music.ts`, `shared/MusicText.tsx`, `shared/StatusText.tsx` and `shared/use-root-colours.ts`. Verify with tests next to each: `splitQueue` for a current entry, none, one that left the queue, and repeated tracks; `titleSize` at each limit of design 9, with wide characters and emoji; `drawingIndex` with "Tracks of one album get the same drawing" and "Different albums get different drawings"; "Each connection problem is said in words".
- [ ] 2.5 Add the shared tokens to `index.css` and `shared/Dialogs.tsx` with the look list and the song details (design 2 and 9), rendered by `App`. Give jsdom a minimal `showModal` and `close` in `src/test/setup.ts`. Verify with `web/src/shared/Dialogs.test.tsx`: the texts for loading and failure, "The details stay open when the track changes", all fields in full, missing fields left out, axe on both.

## 3. Layout checks

- [ ] 3.1 Add `web/playwright.layout.config.ts`, the `layout` script, `make layout`, `web/layout/player.ts` (fake `EventSource`) and `web/layout/checks.ts` with every check of design 8. Verify the checks themselves with `web/layout/checks.spec.ts` on small pages made with `setContent`: each check has one page that passes and one that fails, among them an artist name without spaces that overflows, a control covered by a fixed bar, a 40 px button, and text cut off without an ellipsis. Add `web/layout` to `tsconfig.node.json`.
- [ ] 3.2 Add the CI job "Layout" (install Chromium with `playwright install --with-deps chromium`, run `make layout`, upload the screenshots), with the pinned actions of `ci.yml`. Describe `make layout` under "Commands" in `CLAUDE.md`, and the fixtures and checks in `.claude/rules/testing.md`. Verify that the job is green in the PR.

## 4. Pour

- [ ] 4.1 Add `pour/marbling.ts` and the eight recipes, the font package, `licenses/`, the licence fields in `pyproject.toml` and the font check in `check_wheel.py` (design 10 and 11). Verify with `web/src/templates/pour/marbling.test.ts` (same input, same drawing; each recipe is computed once) and in `tests/test_check_wheel.py` "The wheel contains the font licences"; run `make wheel`.
- [ ] 4.2 Build the Pour frame: layout, places, name plate, status, song box, `Progress.tsx`, background and colours, without the queue (design 5). Add `test/contract.tsx` and `web/src/templates/now-showing.contract.test.tsx`, for Pour only until task 5.1: all scenarios of "The current track is shown", "The page is complete before any state is known", "Tapping a shortened title shows it in full", "Every template has a place for each shared control", "Every template passes the accessibility check".
- [ ] 4.3 Build Pour's queue: groups, `QueueRow.tsx`, sheet and side panel, empty queue (design 5 to 7). Extend the contract tests: all scenarios of "The queue is shown in order", "Tapping a queue entry shows its details", "A lost connection keeps the last track and queue", "A new track updates only the entries that changed", "The passing time does not touch the queue".
- [ ] 4.4 Add `web/layout/templates.spec.ts` and run it for Pour: every scenario of `layout-robustness` except those already in 2.1, 4.1 and 4.3, and from `templates` and `now-showing` "The dialog works with the keyboard", "Opening and closing the queue moves the focus", "The back button closes the queue", "Closing the queue leaves no extra history" and "The queue can be opened by its address". Fix Pour until all pass. Do not weaken a check; if one is wrong, change design 8 first.

## 5. Line

- [ ] 5.1 Build the Line frame: sources and colours, sign, dock, status, places, pictograms and font (design 5). Run the contract tests of 4.2 for both templates. Add `web/src/templates/line/sources.test.ts`: known schemes get their colour, unknown ones always the same, `yt` and `youtube` agree.
- [ ] 5.2 Build Line's queue: the route on phone and desktop, the train, the end stop, empty queue. Run the contract tests of 4.3 for both templates. Add `web/src/templates/line/route.test.tsx`: neighbouring rows meet in the same lane position, for every pair of lanes; the train stands still without a length.
- [ ] 5.3 Run `web/layout/templates.spec.ts` for both templates until all pass, including "Every colour scheme has enough contrast" with eight schemes each and "The page requests nothing from other servers".

## 6. Integration

- [ ] 6.1 Adapt `web/e2e/smoke.spec.ts` to the templates: a song added through `/mopidy/rpc` appears in the queue of two open pages with different looks, without a reload. Verify with `pnpm -C web e2e` against the dev Mopidy.
- [ ] 6.2 Update `CLAUDE.md`: new modules in the Layout table, and the template contract in one paragraph under "Templates". Then smoke-test on the dev Mopidy with your own `COMPOSE_PROJECT_NAME` and a port from 6700 up, and put the results in the PR:
  - Both looks at 320, 360, 740 x 360 and 1280 px with a playing track, an empty queue and `docker restart` (reconnecting), next to the concept's screenshots.
  - Odd tracks: 200 characters, no spaces, Vietnamese capitals with stacked accents (nothing cut), Arabic, and a queue of 1,000 entries.
  - A container started with `-o coffee/template=line` in a fresh browser profile, and one with `-o coffee/template=nope`: the log message.
  - Choosing a look while Mopidy is stopped: the message, and success after it is back.
  - `pnpm -C web dev`: both looks work.
  - Ask the lead for a look on a real iPhone and Android phone, because the checks run only in Chromium.
