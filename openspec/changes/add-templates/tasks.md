# Tasks

Start only when `add-app-foundation` is merged. "Design n" means decision n of design.md.

- **Test names** are the scenario names: `test_the_default_look_is_pour` in Python, `"the look changes without a reload"` in TypeScript. Contract and layout tests run once per template, with the template's name in front.
- Write each test first and see it fail. `make check` passes at the end of every task, `make layout` from task 3.1 on. Never wait with fixed pauses.
- Reuse `web/src/test/messages.ts` (`entry`, `state`, `snapshot`), `fake-event-source.ts`, `axe.ts`, and `enter.ts` (the `enter` record of the former `App.test.tsx`), which brings the store into each status.
- Before UI work read `reference/craft-floor.md` of the Impeccable skill, and open `design/concepts/1-pour` and `2-line` in a browser at phone and desktop width.

## 1. The default look

- [x] 1.1 The config value and the page.
  - `src/mopidy_coffee/__init__.py`: `TEMPLATES = ("pour", "line")`, `schema["template"] = config.String(choices=TEMPLATES)`. `ext.conf`: `template = pour`. `web/index.html`: `<html lang="en" data-default-template="pour">`. `web.py`: `PageHandler` and the two routes of design 4.
  - `tests/mopidy_http.py`: `static_files` writes `<html data-default-template="pour"><title>Coffee</title>`; `running_server` gets a parameter `template="pour"` and passes it to the config it reads, otherwise the schema reports an error. `tests/test_extension.py`: the expected default config gets `"template": "pour"`.
  - New `tests/test_template.py`: "The default look is Pour", "The configured default reaches the page" (at `/` and `/party`), "An unknown default look is a configuration error", "A changed default is not hidden by the browser cache" (new body after a change, 304 without one, HEAD without a body, 404 without a built page). The tests of `web-path` stay green.
- [x] 1.2 `scripts/check_wheel.py` fails unless `index.html` contains `data-default-template="pour"` exactly once. Test in `tests/test_check_wheel.py`; run `make wheel`. Document `coffee/template` in `README.md`.

## 2. Shared parts

- [x] 2.1 `web/src/test/odd-music.ts`: `oddTracks` and `oddQueues`, made with `entry()`. Test in `web/src/test/odd-music.test.ts`: "The fixtures cover every kind of odd music", one assertion per kind of the scenario, so that a later change cannot thin them out. A URI-only track has the end of its URI as title. For a live stream the record also carries `streamTitle`.
- [x] 2.2 `web/src/core/template.ts`, `web/src/templates.ts`, and two templates `src/templates/{pour,line}/index.tsx` that only show their name. `App.tsx` renders the template inside the error boundary, and `<Dialogs />` (a stub until 2.5) outside it.
  - Test in `web/src/core/template.test.tsx` with loaders controlled by the test: "The look changes without a reload" (state kept, one `EventSource`), "The last look chosen wins", "The chosen look is used on the next visit", "An unknown remembered look is ignored", "Blocked storage does not break the page", "A device with another choice never sees the default" (loader not called), "A failed change keeps the current look", "Choosing the look again retries it", "A first look that cannot be loaded is explained".
  - `App.test.tsx`: replace the placeholder tests by "A look that crashes can be replaced", with a template that throws. React logs the error; expect that call instead of silencing the console.
  - `tests/test_template.py`: "The configuration knows every shipped template" (folder names in `web/src/templates/`).
- [x] 2.3 `web/src/core/page.ts` (design 6). Test in `web/src/core/page.test.ts`: "The back button closes the queue", "Closing the queue leaves no extra history", "The queue can be opened by its address" (page name only). *Pitfall:* after a hash change, jsdom's `history.state` is `undefined`, a browser's is `null`.
- [x] 2.4 `web/src/core/queue.ts`, `core/dialog.ts`, `shared/music.ts`, `shared/use-root-colours.ts`, and `export type { Entry }` in `core/store.ts`. Tests next to each file:
  - `splitQueue` for a current entry, none, one that left the queue, repeated tracks, and random on; `sameEntry` with one changed field at a time and with equal artists in a new array;
  - `titleSize` at both sides of each limit of design 9, with capitals, wide characters and emoji; `byLine` with and without a stream title and artists;
  - `drawingIndex`: "Tracks of one album get the same drawing", "Different albums get different drawings".
- [x] 2.5 The text classes, tokens, dialogs and messages.
  - `web/src/index.css`: `@utility music-line`, `music-clamp` and `music-fit` with exactly the styles of design 9, and the shared tokens. `shared/MusicText.tsx`.
  - `core/notice.ts` and `shared/Messages.tsx` (design 5, "Messages"). Test in `shared/Messages.test.tsx`: "Each connection problem is said in words", "A failed command is explained until it is dismissed", "A connection problem is shown before a failed command", and the `action` button.
  - `shared/Dialogs.tsx`: look list (design 2) and song details (design 9). Give jsdom a minimal `showModal` and `close` in `src/test/setup.ts`. Test in `shared/Dialogs.test.tsx`: the texts for loading and failure, "The details stay open when the track changes", all fields in full, missing fields left out, nothing rendered for `search`, axe on both.

## 3. Layout checks

- [x] 3.1 `web/playwright.layout.config.ts` with the eight projects of design 8, `"layout"` in `package.json`, `make layout`, `web/layout/player.ts` (fake `EventSource`, `push(snapshot)`) and `web/layout/checks.ts` with every check of design 8.
  - `web/layout/checks.spec.ts` checks the checks on small pages made with `setContent`. One passing and one failing page each for: an artist name without spaces that overflows, two buttons on top of each other, a control covered by a fixed bar, a 40 px button, text cut off without an ellipsis, a box that moves.
  - "Accents are neither cut nor left over", in the same file with the built `index.css`, both fonts and the sizes of design 9. The fonts arrive in 4.1 and 5.1; until then run it with the system font only for the failing page (class without padding, must fail).
  - *Pitfalls:* the code inside `page.evaluate` needs the `DOM` library, which `tsconfig.node.json` does not have; give `web/layout` its own `tsconfig.layout.json` with it (and its own `tsBuildInfoFile`), referenced from `tsconfig.json`. The fake must call `onmessage`. Do not set `isMobile`.
- [x] 3.2 CI job "Layout" in `ci.yml` with the actions pinned there: `playwright install --with-deps chromium` (brings Chinese and emoji fonts), `make layout`, upload of the screenshots. Describe `make layout` under "Commands" in `CLAUDE.md`, and the fixtures and checks in `.claude/rules/testing.md`. The job is green in the PR.

## 4. Pour (`web/src/templates/pour/`)

- [x] 4.1 Drawings, colours and font.
  - `schemes.ts` (eight recipes, colours and pairs, design 10) and `marbling.ts`, from the concept's `pool.js`. Tests: `marbling.test.ts` (same input, same drawing; each recipe is computed once) and `schemes.test.ts` with `test/contrast.ts`: "Every colour pair in the tables has enough contrast".
  - The font package, `licenses/`, the licence fields of `pyproject.toml` and the font check in `check_wheel.py` (design 11). Test in `tests/test_check_wheel.py`: "The wheel contains the font licences"; run `make wheel`.
- [x] 4.2 The frame without the queue: `index.tsx`, `pour.css` and one file per place of design 1, with the sizes of design 5, table "Pour".
  - The slab is a grid; give each place its `height` and `width` in `pour.css`, one block per layout. Colours fade through `@property` as in the concept.
  - *Pitfalls:* at 1200 px the song column is only 308 px wide, so title sizes are container queries on `song`, not media queries. The status goes below the name plate on desktop, because beside the search there is no room. Below 700 px of height the drawing is 72 px, or it covers `notice`. Scale the contour mask with it.
  - New `web/src/test/contract.tsx` and `web/src/templates/now-showing.contract.test.tsx`, for Pour until 5.1: all scenarios of "The current track is shown", "The page is complete before any state is known", "Tapping a shortened title shows it in full", "Every template has a place for each shared control", "Every template passes the accessibility check".
- [x] 4.3 The queue: `QueueRow.tsx`, groups, sheet, side panel, empty queue (design 5 to 7).
  - Closing hides the sheet with `visibility: hidden` inside the media queries of phone and landscape, delayed by the 0.26 s of the movement. No `inert`.
  - *Pitfalls:* the `memo` comparator uses `sameEntry`, never `tlid` alone. `contain-intrinsic-size` is the exact row height (68 px, current 80 px). Focus rings go inside the row (`outline-offset: -3px`).
  - Extend the contract tests: all scenarios of "The queue is shown in order", "Tapping a queue entry shows its details", "A lost connection keeps the last track and queue", "A new track updates only the entries that changed", "The passing time does not touch the queue".
- [x] 4.4 `web/layout/templates.spec.ts`, for Pour until 5.3, using the checks of 3.1.
  - Layout: "No odd track breaks a layout", "No odd queue breaks a layout", "At least two queue entries are visible", "Changing the track does not move the controls", "A message does not move the controls", "Every control can be tapped", "Every shortened text is readable in full", "Every colour scheme has enough contrast", "Only visible entries are laid out", "The page requests nothing from other servers", "Vietnamese is drawn in the template's font", "Reduced motion stops all movement".
  - Navigation: "Opening and closing the queue moves the focus", "A queue that is always open works at every address", "The back button closes the queue", "Closing the queue leaves no extra history", "The queue can be opened by its address".
  - Fix Pour until all pass. Do not weaken a check; if one is wrong, change design 8 first.

- [x] 4.5 The queue opens at the current song (design 6). `useShowCurrent` in `core/page.ts`, Pour's list, and "The queue opens at the current song" in `web/layout/templates.spec.ts`. Line does the same in 5.2.

## 5. Line (`web/src/templates/line/`)

- [ ] 5.1 The frame without the queue: `sources.ts` (scheme to colour), `schemes.ts`, `index.tsx`, `line.css`, one file per place, the eight pictograms, the font and its licence (design 5, table "Line", and 11).
  - *Pitfalls:* desktop needs `min-height: 560px` as well as the width. In landscape the search button shows only its icon and needs an `aria-label`. The title column is 248 px at 900 px: container query again.
  - Run the contract tests of 4.2 for both templates. Tests: `sources.test.ts` (known schemes get their colour, unknown ones always the same, `yt` and `youtube` agree) and `schemes.test.ts` as in 4.1.
- [ ] 5.2 The queue: `QueueRow.tsx`, `route.tsx` (one row's piece of the line), `Train.tsx`, end stop, empty queue. Run the contract tests of 4.3 for both templates. Test in `route.test.tsx`: neighbouring rows meet in the same lane position, for every pair of lanes; the train stands still without a length. *Pitfall:* the comparator also needs the colours of both neighbours.
- [ ] 5.3 Run `web/layout/templates.spec.ts` for both templates until all pass. Add "The dialog works with the keyboard", which needs both looks: choose Line from Pour, press Escape, and the focus is on Line's "Change look".

## 6. Integration

- [ ] 6.1 Adapt `web/e2e/smoke.spec.ts`, which still looks for the placeholder's "Connected" and "1 song in the queue": a song added through `/mopidy/rpc` appears in the queue of two open pages with different looks, without a reload. Run `pnpm -C web e2e` against the dev Mopidy.
- [ ] 6.2 `CLAUDE.md`: new modules in the Layout table, and the template contract in one paragraph under "Templates". Then smoke-test on the dev Mopidy with your own `COMPOSE_PROJECT_NAME` and a port from 6700 up, and put the results and screenshots in the PR:
  - Both looks at 320, 360, 740 x 360, 915 x 412 and 1280 px with a playing track, an empty queue and `docker restart` (reconnecting, then new songs with old queue ids), next to the concept's screenshots.
  - Odd tracks: 200 characters, no spaces, Vietnamese capitals with stacked accents, Arabic, and a queue of 1,000 entries.
  - A container started with `-o coffee/template=line` in a fresh browser profile, and one with `-o coffee/template=nope`: the log message.
  - Choosing a look while Mopidy is stopped: the message, and success after it is back.
  - `pnpm -C web dev`: both looks work.
  - Ask the lead for a look on a real iPhone and Android phone, because the checks run only in Chromium.
