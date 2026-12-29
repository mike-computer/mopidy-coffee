# Design

## Context

See proposal.md for the motivation and the split into `add-templates` and `add-covers`. `CLAUDE.md` ("Templates") and `.claude/rules/*.md` are binding. The interfaces of `add-app-foundation` are taken as given: `core/store.ts` (`useAppState`, `useAppStatus`), `core/position.ts` (`usePosition`, `formatTime`), page navigation in the URL hash, relative URLs, and `absolute_rule` in `web.py`.

`design/concepts/1-pour` and `design/concepts/2-line` are the visual reference: colours, type, shapes, icons and wording. Take exact values from their `style.css` unless this document says otherwise. Rebuild them in React; do not port their scripts, except the geometry named below.

### Evidence

Checked with throwaway builds of `web/` and Chromium 159 at the locked versions (Vite 8.4.6, Vitest 5.1.2, Tornado 6.6.2, Mopidy 4.0.5). Times are with the CPU slowed down 6 times.

| # | Finding | Consequence |
| --- | --- | --- |
| E1 | A list of 1,000 entries: first paint 229 ms plain, 78 ms with `content-visibility: auto` on each row, 20 ms with `@tanstack/react-virtual`. With memoised rows and `content-visibility`, a new track took 3 ms and removing an entry 20 ms. 10,000 entries: 1.4 s once, then at most 101 ms per change | `content-visibility` is enough (decision 7) |
| E2 | With `content-visibility`, 33 of 1,000 rows were laid out on a 844 px high screen, and scrolling to the end was exact because rows have a fixed height | Rows have fixed heights; the count is testable with `checkVisibility({ contentVisibilityAuto: true })` |
| E3 | A failed dynamic import rejects, and Chromium requests the file again on the next attempt | Choosing a look again retries it |
| E4 | CSS of both templates in one file: 3.6 kB gzipped. No font was requested until text used it; Latin text loaded one font file, Vietnamese text one more | One stylesheet, lazy code (decision 3) |
| E5 | `config.String(choices=("pour", "line"))`: `nope` gives "must be one of 'pour', 'line', not nope.", an empty value "must be set." Mopidy then disables the extension and logs the message | Same behaviour as `coffee/path` |
| E6 | A plain `RequestHandler` that writes the page sets an `Etag` by itself and answers 304; `head = get` answers HEAD without a body | `PageHandler` is a few lines (decision 4) |
| E7 | jsdom 31.3 has no `showModal`, `ResizeObserver`, `matchMedia` or WebGL, and `history.state` is `undefined` instead of `null` after a hash change | Layout, dialogs and focus are tested in a real browser. No code asks for the screen size; CSS does |
| E8 | A history entry made by a hash link can be marked in `hashchange`. The mark survives back and forward, and a page opened directly at `#/queue` has none | Closing knows whether it can go back (decision 6) |
| E9 | The draft layout checks of decision 8 ran on the concept pages in 2 ms per screen and found real faults: artist names without spaces ran out of both, scrolled Line to 2,396 px, and long titles moved the controls of both on desktop | The checks work, and the concepts' CSS must not be copied blindly |
| E10 | A title box with `overflow: hidden` cuts Vietnamese accents: up to 0.19 em in Commissioner at line height 1.12 and 0.30 em in Geologica at line height 1.0 | Shortened titles get padding (decision 9) |
| E11 | axe's `color-contrast` rule in Chromium judged `color-mix()` colours and text on a plate above a picture correctly | The contrast check needs no own code |
| E12 | All eight colour schemes of the Pour concept pass: lowest text contrast 5.3, lowest control contrast 4.1. The Line colours below: lowest text contrast 5.3 | Decision 10 |
| E13 | With 72 instead of 150 points per outline, a Pour drawing is 56 kB of SVG and looks the same; at 48 points details are lost. As blob URLs, 1,000 rows painted in 86 ms, as `data:` URLs in 183 ms | Drawings are computed once per scheme and shared |
| E14 | A trial wheel with `license-files = ["LICENSE", "licenses/*.txt"]` contained both font licences in `dist-info/licenses/` | Decision 11 |
| E15 | `playwright install --with-deps` installs Chinese, Japanese, Korean and emoji fonts on Ubuntu. This sandbox has none for Chinese | CI measures odd titles with real glyphs |

## Goals / Non-Goals

**Goals:** a frame in which later changes add controls without touching each other's files; two layouts that no music can break; checks that prove it.

**Non-Goals:** user-made templates, theming options, animation between templates, a component library, server-side rendering.

## Modules and shared helpers

Later changes MUST use these instead of writing their own.

| File (`web/src/`) | Contents |
| --- | --- |
| `templates.ts` | `loaders: Record<TemplateId, () => Promise<TemplateModule>>`, the only file that imports templates |
| `core/template.ts` | `templates` (id, name, one-line description), `TemplateId`, `TemplateModule`, `startTemplates(loaders)`, `chooseTemplate(id)`, `useTemplates()` |
| `core/page.ts` | `usePage(): string` (`""` or `"queue"`), `closePage()` |
| `core/dialog.ts` | `openDialog(dialog)`, `closeDialog()`, `useDialog()` with `type Dialog = { kind: "templates" } \| { kind: "song"; entry: Entry }` |
| `core/queue.ts` | `splitQueue(queue, current)`: `{ played, current, next }`; `current` is `null` if the track is not in the queue |
| `shared/Dialogs.tsx` | The one `<dialog>` of the page with the look list and the song details. Uses only the shared tokens |
| `shared/MusicText.tsx` | The only way to show a title, artist, album or playlist name (decision 9) |
| `shared/StatusText.tsx` | The `role="status"` region with the wording of the spec |
| `shared/music.ts` | `artistsText(entry)`, `drawingIndex(entry, count)`, `titleSize(title)` |
| `shared/use-root-colours.ts` | Sets a template's colour variables and `<meta name="theme-color">` on `<html>`, removes them on unmount |
| `test/odd-music.ts` | `oddTracks` and `oddQueues`, records from a readable name to entries |
| `test/contract.tsx` | `describeTemplates(name, body)`: runs `body` for every registered template |

`Entry` and `Player` are types of `api/messages.ts`; `core/store.ts` re-exports them, because templates may not import `api/`. Python: `TEMPLATES` in `__init__.py`, `PageHandler` in `web.py`.

## Decisions

### 1. The template contract

A template is a folder `src/templates/<id>/` whose `index.tsx` has a component without props as its default export. It fills the screen and gets everything from `core/` and `shared/`. Adding a template takes the folder, one row in `core/template.ts`, one line each in `templates.ts` and `index.css`, and its name in `TEMPLATES`. TypeScript and a Python test fail if one is forgotten. No other template changes.

**Places.** Each control of a later change has its own file with a fixed name in every template. The layout already renders it.

| File | `data-slot` | Now shows | Filled by |
| --- | --- | --- | --- |
| `Progress.tsx` | `progress` | Elapsed time and length as text | `add-playback` |
| `Transport.tsx` | `transport` | Empty | `add-playback` |
| `Volume.tsx` | `volume` | Empty | `add-mixer` |
| `QueueTools.tsx` | `queue-tools` | Empty | `add-queue` |
| `SearchButton.tsx` | `search` | Empty | `add-search-ui` |
| `QueueRow.tsx` | none | Drawing and text | `add-queue` adds its buttons |

- The root element of a place has `data-slot` and a **fixed size**. The size is part of the frame: a later change fills the place and does not resize it. If it must, that is a design change of the template.
- `add-playback` and `add-mixer` can therefore run in parallel: they edit different files in each template, and none of them edits a layout or a shared list.
- The search popup is a modal dialog in the browser's top layer, so `SearchButton.tsx` can render it itself.
- An empty place stays visible as empty room until Wave 2. Nothing is released before that.
- A place may be in the document twice when it sits elsewhere on desktop (search). Exactly one of them is visible.
- **Shared tokens** for the dialogs and the pages of Wave 3: `--surface`, `--on-surface`, `--muted`, `--wash`, `--accent`, `--on-accent`, `--danger`, `--focus`, `--font-body`, `--radius`. Each template sets them under `[data-template="<id>"]` in its CSS file; `@theme inline` in `index.css` makes them Tailwind classes. A template's own colours are named `--pour-*` and `--line-*`, declared the same way in its file.

*Alternatives:* a slot registry (`registerControl("volume", ...)`) or a list of controls in the contract means one file that every change edits, and the template can no longer decide where things go. A typed object of all slots (`{ Transport, Volume, ... }`) gives compile-time completeness, but the shell would import its own parts through an object; the contract test checks the same thing.

### 2. Choosing a look

**Control.** Every template has an icon button "Change look" that calls `openDialog({ kind: "templates" })`. In Pour it is on the name plate, in Line in the bar at the top (decision 5 has the places). It carries `data-opens="templates"`.

**Dialog.** Heading "Choose a look"; one button per template, at least 56 px high, with name and description, `aria-current="true"` and "In use" on the current one; below, "Only this device changes. Everyone shares the same queue." and "Close". It is part of the app and not of a template, so it stays open while the page behind it changes, and the focus stays on the chosen button.

| State of a row | Shown |
| --- | --- |
| Loading | "Loading…" in the row. The others can still be chosen |
| Failed | A `role="alert"` line: "Line could not be loaded. Check your connection and choose it again." and a button "Reload the page" |

`chooseTemplate(id)` loads, and only then shows the look, sets `data-template` on `<html>`, and stores the choice. A counter makes sure that only the latest call has an effect. When the dialog closes and the element that opened it is gone, the focus goes to the new `[data-opens="templates"]`.

**Storage.** `localStorage["mopidy-coffee.template"]` holds the id. Reading and writing are wrapped, because browsers throw when storage is blocked. An unknown value counts as no choice and is not deleted, so it works again when a later version knows it. The storage belongs to the origin, so two Mopidys remember separately. Other open tabs follow at their next load.

*Alternatives:* a native `<select>` fires on every arrow key, gets replaced together with the template and loses the focus, and has no room for a failure. A choice stored on the server would need user identities. React's `lazy` with a transition also keeps the old look while loading, but on failure an error boundary replaces the working page.

### 3. Loading

Code is one lazy chunk per template. All CSS is in `index.css`, which imports each template's CSS file; fonts are loaded by the browser only when used (E4). This also satisfies the ESLint rule that must know every class.

At start, `startTemplates` takes the remembered id, else the default from the page, else the first template, and loads it. Until then `App` renders nothing, so the only thing that can appear before the look is an empty page. If the load fails, `App` shows a plain page: "Mopidy Coffee could not load completely." and "Reload the page". There is no automatic reload: the page itself is never cached without a check, so a reload always gets matching files, and a loop is impossible.

*Alternative:* one lazy CSS file per template saves about 1 kB per page, and adds a second file that can fail and an exception to the lint rule.

**An upgrade removes the files of an open page.**

| Situation | Outcome |
| --- | --- |
| Mopidy restarts with a new version while the page is visible | The push connection is lost and reconnects; the new version in the snapshot reloads the page (`add-app-foundation`). The new page has the new file names |
| The user chooses a look between the restart and that reload | The file is missing: the current look stays, the dialog says so. The reload follows by itself |
| Same version, other files (development) | The same message with "Reload the page" |

*Alternative:* keeping the files of older versions in the wheel, which grows with every release.

### 4. The default from `mopidy.conf`

`ext.conf`: `template = pour`. Schema: `config.String(choices=TEMPLATES)` with `TEMPLATES = ("pour", "line")`.

`web/index.html` has `<html lang="en" data-default-template="pour">`. `PageHandler` answers `GET` and `HEAD` of the page: it reads `index.html` from the static directory, replaces that attribute's value once, and writes the result with `Cache-Control: no-cache`. The value is one of `TEMPLATES`, so nothing needs escaping. A missing file is 404, as before. `FrontendHandler` keeps `assets/`:

```python
(absolute_rule(base + "/"), PageHandler, {"index": STATIC_DIR / "index.html", "template": template}),
(absolute_rule(base + r"/(assets/.*)"), FrontendHandler, {"path": str(STATIC_DIR)}),
```

| Request | Response |
| --- | --- |
| `GET <path>/` | 200 `text/html`; 304 with a matching `If-None-Match`; 404 when the frontend was not built |
| Other methods | 405 |

It reads one local file of about 1 kB per page load on the IOLoop, as `StaticFileHandler` does. `scripts/check_wheel.py` verifies that the built page contains the attribute exactly once, because otherwise the setting would silently do nothing. In the Vite dev server the default is always `pour`.

*Alternatives:* asking an endpoint first costs a request before anything can be drawn. Putting it in the snapshot delays the page until the push connection works. Subclassing `StaticFileHandler` for a changed body needs overrides of its content, size and hash methods.

### 5. Layouts

Sizes are CSS px. "Phone" is the default; landscape and desktop are media queries. **Every box that contains music has a fixed height**, so the frame never moves. Free room goes below the text in Pour and above it in Line.

#### Pour (desktop from 1200 px)

| Part | Phone | Landscape phone (from 620 px wide, at most 520 px high) | Desktop |
| --- | --- | --- | --- |
| Background | The drawing of the current track, fixed, fills the page behind the slab | Same | Same, left of the queue |
| Name plate | Top left, 48 px high: "Mopidy Coffee" (`h1`) and the "Change look" button | Top right | Top left, 60 px high |
| Status | A plate at the right edge below the name plate, at most `100% - 160px` wide, 44 px high, two lines | Left of the name plate | Right of the search place |
| Search | In the slab's last row, right half, 54 px | Same | 480 x 60 px beside the name plate |
| Slab (ink) | At the bottom, with the concept's contour, round drawing of 112 px on its edge | Two columns: song and volume left, the rest right | 184 px high: song left, progress above transport and volume right; drawing 180 px |
| Song box | 106 px: title in 78 px, then one line "Artists · Album" of 17 px. Up to 700 px high: 92 px, title in 64 px | 92 px, as on low screens | 128 px: title in 100 px, then one 19 px line |
| `progress` / `transport` / `volume` | Full width x 62 / 82 / 48 px. At most 700 px high screens: transport 68 px | 332 x 62 / 68, volume 48 | 460 x 54, 214 x 72, 210 x 48 |
| Queue button | Last row, left half: "Queue" and, if known, "6 next". It is a link to `#/queue` | Same | Not shown |
| Queue | A sheet over the player from 60 px below the top, with a close button | Same | Always open at the right, `clamp(380px, 31vw, 480px)` wide |
| `queue-tools` | Below the heading, 104 px high (one row of buttons, one of modes) | Same | Same |

From 620 to 1199 px in portrait it is the phone layout with a 600 px column, and the drawing is aligned with that column (the concept leaves it at the page's edge). With the sheet open, the slab shrinks as in the concept: drawing 48 px, title and artists one line each, `transport` 104 x 52 px, `volume` 48 px high, no progress, no queue button. The status plate stays above the sheet.

Queue: groups "Played", "Playing now" (or "Paused", "Stopped") and "Next" with "6 songs". Rows are 64 px, the current one 76 px on ink: round drawing 48 px, title in at most two lines, below it one line "Artists · 3:48". Entries without a current track have the heading "In the queue".

Empty queue: "The queue is empty". On a track change the four plate colours fade over 0.9 s and the background cross-fades over 0.6 s.

#### Line (desktop from 900 px)

| Part | Phone | Landscape phone (same limits, below 900 px wide) | Desktop |
| --- | --- | --- | --- |
| Sign | At the top in the colour of the track's source; scrolls away with the page | Same, one row: drawing, title and artist beside each other | Fixed at the top, 324 px, two columns: song and 340 px of controls |
| Bar | 44 px: logo, "Mopidy Coffee" (`h1`), "Change look" at the right | Same | Same, with the status next to the name and the search place, 440 x 48 px, at the right |
| Title box | 92 px, text at the bottom | 84 px | 142 px |
| By-line | Drawing 76 px, artists 20 px in two lines, source badge and album in one | Same, artists in one line | Drawing 180 px, artists 26 px and badge with album 18 px, one line each |
| Dock | Fixed at the bottom, 169 px: `progress` 44, `transport` 176 x 60 beside `search` 119 x 52, `volume` 44 | **One row, 72 px:** transport, progress, volume 160 px wide, search. The concept's dock covers half of this screen | Not a dock: the controls are in the sign's right column, `progress` across its full width |
| Status | A black strip, 36 px, on top of the dock | Same | A black plate in the bar |
| Queue | Below the sign in the page, one line going down | Same | Below the sign, scrolls by itself, the line going across |
| `queue-tools` | Below "Queue" and "6 to come", 104 px | 52 px, one row | Beside the heading, 44 px |

`#/queue` scrolls to the queue's heading and focuses it.

**The route.** Each entry draws its own piece of the line as an SVG in its row, from the previous entry's lane to its own, past the station, towards the next lane. A lane change is a 45° jog of which each row draws its half, and the colour changes at the row's edge. A row therefore needs only the previous, own and next source. Nothing is measured, no code runs on resize, and rows outside the screen cost nothing.

- **Phone:** rows of 80 px (played 56 px, current 100 px) with 72 px for up to four lanes, 11 px apart. Title in two lines; below it one line with badge, artists and length. This also makes the concept's tall rows shorter.
- **Desktop:** a CSS grid with columns of at least 244 px, cells 164 px high: line and station above, drawing and text below. **Every row reads from left to right.** The line leaves at the right edge and comes back at the left edge of the next row, like text. The concept turned back at the edge, so every second row read backwards, which its README names as a weak spot.
- Played track is pale. After the last entry the line ends in a buffer with "End of the queue". The small train stands on the current entry's piece and moves along it with `usePosition` in a component of its own; without a known length it stands at the station.
- When the source changes, the old colour is wiped off the sign in 0.42 s, as in the concept.

**Colours for any number of sources.** Eight line colours exist. A few well-known URI schemes prefer the concept's colour, all others are spread over the remaining four by a hash of the scheme. The colour is thus the same for everybody and never changes while the queue does. Two sources may share a colour; the badge (first two letters, or the concept's code) with the source's name for screen readers tells them apart. The lane is the colour's number modulo 4. This is a colour preference and not a list of supported backends.

| Colour | Text on it | Pale | Schemes |
| --- | --- | --- | --- |
| `#0b50d0` | white | `#bccff3` | `local`, `file` |
| `#007a4b` | white | `#b5daca` | `spotify` |
| `#d3123f` | white | `#f5becb` | `youtube`, `yt` |
| `#ff9a00` | `#12151d` | `#ffdfae` | `soundcloud` |
| `#5b32b8`, `#00707f`, `#b0189b`, `#80461b` | white | `#d3c7ee`, `#b3d9de`, `#efc2ea`, `#e0cdbd` | All others |

Without a current track the sign is `#12151d`.

#### States in both templates

| State | Shown |
| --- | --- |
| Look loading | Empty page (decision 3) |
| No player state yet | The frame with an empty title box, no queue groups, and the status |
| `connecting` | "Connecting…", visible after 0.4 s so that a normal start does not flash |
| `waiting`, `busy`, `reconnecting` | The message; the last state stays as it is |
| Empty | "Nothing is playing" in the title box, "The queue is empty" in the queue |
| Pending and failed commands | None yet; this change sends no commands |

**Keyboard and screen readers:** order in the document is name, status, song, places, queue. The title is an `h2` with a button inside, "Queue" an `h2`. The queue is an `ol`; the current entry has `aria-current="true"`, played ones the hidden word "Played". The position is no live region. Focus rings are drawn inside the rows, because `content-visibility` cuts everything outside.

### 6. The queue's address

`usePage()` reads `location.hash` with `useSyncExternalStore`. Its `hashchange` listener marks a new history entry with `history.replaceState({ inApp: true }, "")` when the page is not empty and `history.state` has no mark (test for a missing value, not for `null`; see E7). `closePage()` calls `history.back()` if the mark is there, otherwise `location.replace("#/")`. Opening is a plain link, so no router is needed. The closed sheet is `inert`, as is the player's hidden part while the sheet is open.

*Alternative:* the sheet as component state. Then the phone's back button leaves the page, which guests do all the time.

### 7. Long queues

`content-visibility: auto` with `contain-intrinsic-size` equal to the fixed row height, and `memo` on `QueueRow` that compares `tlid`, played/current state and, in Line, the neighbours' colours. An entry with the same `tlid` never changes, but every push message creates new objects, so comparing objects would render everything again. The rows get no callbacks as props.

*Alternative:* a virtual list renders faster (E1), but takes entries out of the document: search in the page, screen readers and the drag and drop of `add-queue` would each need extra work, for a gain below 60 ms on a slow phone. Browsers without `content-visibility` lay out everything, which E1 shows is still usable.

### 8. Contract tests and layout checks

| Where | What | Why there |
| --- | --- | --- |
| Vitest with jsdom, in `make check` | Content, wording, states, choosing a look, storage, history, axe without contrast, which rows change (`MutationObserver`) | Fast, no browser needed |
| Playwright, `make layout`, own CI job | Everything with geometry, colours, focus, dialogs, fonts and network | jsdom has no layout (E7) |

`make layout` builds the frontend and runs `web/layout/` against `vite preview`, with `playwright.layout.config.ts` (used by a `package.json` script, otherwise knip reports it). The port comes from `LAYOUT_PORT`, 6730 by default, with `strictPort`. **No Mopidy is needed:** an init script replaces `EventSource` with a fake to which the test hands snapshots and updates. It is the same message format the server sends, made from the fixtures by `web/layout/player.ts`. `web/e2e/` stays the suite against the real Mopidy.

Four Playwright projects with reduced motion: `small` 320 x 568, `phone` 360 x 740, `landscape` 740 x 360 (all with `hasTouch`) and `desktop` 1280 x 800. They do not set `isMobile`, because then the browser widens its layout to fit content that is too wide and hides the fault. Chromium only. *Alternative:* also WebKit, closer to iPhones; it doubles the job's time and cannot be reproduced in the agents' sandbox. The dev smoke test and Wave 4 can add it.

Each screen (template, size, view) is loaded once; the test then pushes one odd track or queue after another.

| Check | Exact definition |
| --- | --- |
| Visible | `checkVisibility()` with visibility and opacity, not inside `[inert]`, not `.sr-only` |
| Control | Visible `button`, `a[href]`, `input`, or `[data-slot]` |
| Text | For each visible text node, the rectangles of its lines from `Range.getClientRects()`, cut off at the nearest ancestor that shortens deliberately (`text-overflow: ellipsis` or `line-clamp`), and shrunk by 15% of their height above and below, because font boxes are taller than letters |
| No sideways scroll | `scrollWidth <= clientWidth` for the page and for each element that scrolls vertically |
| Inside | Each text and control lies between 0 and the viewport's width, and inside its nearest ancestor that is a control, a place, a row or a dialog, with 1 px tolerance |
| No overlap | In the same layer (nearest ancestor that is fixed, sticky, a dialog, or the page), no two texts of different elements, and no text and a control that does not contain it, share more than 2 px in both directions. For text in a fixed layer, `elementFromPoint` at the centre of each line is in that layer |
| Tappable | After `scrollIntoView({ block: "center" })`, a control is at least 43.5 px in both directions, and `elementFromPoint` at its centre is the control or inside it |
| Stays | The rectangles of all controls and places outside `[data-tlid]` equal those of the first track within 0.5 px |
| Shortened | `scrollWidth > clientWidth + 1` or `scrollHeight > clientHeight + 1` on an element with ellipsis or `line-clamp`. Any other element with cut-off text fails "Inside" |
| Contrast | axe with only `color-contrast`: no violations and nothing `incomplete`, once per colour scheme. The test pushes 40 tracks with different albums and schemes, runs axe whenever `theme-color` changes, and requires 8 schemes per template |
| Laid out | Queue entries whose content passes `checkVisibility({ contentVisibilityAuto: true })` |
| Vietnamese font | After `document.fonts.load(font, letters)`, each letter is in the `unicodeRange` of a loaded face of the template's font |
| Reduced motion | No entry of `document.getAnimations()` runs longer than 10 ms after a track change and after opening the queue |

Screenshots of ten chosen odd tracks per screen are saved as a CI artifact for review and are not compared.

**Later changes** add their own contract test file with `describeTemplates` and their own spec file in `web/layout/` that uses `web/layout/checks.ts`. Existing tests cover their new controls without changes, because the checks look at all controls.

`odd-music.ts` holds playable-looking entries with invented names. `add-covers` adds the odd covers of the roadmap, `add-playlists` the playlist names, and `add-search-ui` odd results.

### 9. Text of music

`<MusicText text lines className />` renders the text with `dir="auto"`, `text-left`, `wrap-anywhere` and `truncate` or `line-clamp-<lines>`. `dir="auto"` puts the ellipsis at the reading end of Arabic text, while the block stays aligned with the layout. Titles above 20 px get `0.3em` of padding at the top and `0.12em` at the bottom, taken back with negative margins, so that Vietnamese accents are not cut (E10). Line breaks in a title become spaces.

`titleSize(title)` returns a size from the text's width in characters, wide East Asian characters and emoji counting twice: `xl` up to 10, `l` up to 18 with no word above 10, `m` up to 34 with no word above 16, otherwise `s`. Sizes are font size / line height in px and the number of lines:

| Where | `xl` | `l` | `m` | `s` |
| --- | --- | --- | --- | --- |
| Pour, phone | 34/39 x 2 | 34/39 x 2 | 24/29 x 2 | 24/29 x 2 |
| Pour, up to 700 px high and landscape | 28/32 x 2 | 28/32 x 2 | 22/27 x 2 | 22/27 x 2 |
| Pour, desktop | 46/50 x 2 | 46/50 x 2 | 28/33 x 3 | 28/33 x 3 |
| Line, phone | 44/46 x 2 | 44/46 x 2 | 27/30 x 3 | 24/27 x 3 |
| Line, landscape | 32/35 x 2 | 32/35 x 2 | 24/27 x 3 | 24/27 x 3 |
| Line, desktop, title column from 560 px | 92/92 x 1 | 64/70 x 2 | 42/47 x 3 | 42/47 x 3 |
| Line, desktop, 420 to 559 px | 64/70 x 2 | 64/70 x 2 | 42/47 x 3 | 42/47 x 3 |
| Line, desktop, below 420 px | 42/47 x 3 | 42/47 x 3 | 42/47 x 3 | 42/47 x 3 |

Measured with both real fonts, sample titles at the limits of `xl`, `l` and `m` fit without being shortened and without a break inside a word, at 320, 360, 420 and 1280 px. Landscape and columns below 420 px were not measured; there a title may be shortened. The column width is a container query.

**Reading in full.** The title in the player and the text part of a queue row are buttons that call `openDialog({ kind: "song", entry })`. The dialog shows title, artists, album, length and address without shortening, scrolls inside, and its text can be selected. The dialog gets the entry itself, so it does not change with the track. The player's artists and album line needs no button of its own: the title next to it opens the same details.

*Alternatives:* `title` tooltips do not exist on touch. Moving text cannot be read at one's own pace and must be stoppable (WCAG 2.2.2). Expanding in place moves the controls.

### 10. Drawings instead of covers

`drawingIndex` hashes the album, or the URI without one, with FNV-1a over the NFC-normalised text, modulo the number of drawings. In a sample of 20 real album names all eight drawings appeared.

- **Pour:** the eight recipes of the concept's `pool.js`, each with its inks and the four plate colours (ink, paper, tint, accent). `pour/marbling.ts` rebuilds `steps`, `coverMarkup` and `outline` as pure functions with 72 points per outline, computes a drawing when it is first needed (about 8 ms on a desktop), and keeps one blob URL per recipe. It is used for the round drawings and for the background. The recipe of the current track sets the page's colours.
- **Line:** the concept's eight pictograms as SVG components. The colours come from the source, not from the drawing.

*Alternatives:* drawings as WebP files are about 45 kB each and cannot be edited; `add-covers` needs the marbling maths anyway. One neutral placeholder for all tracks would make every queue without covers look the same.

### 11. Fonts

| Template | Font | Axes | Files a Western browser loads | With Vietnamese | All files in the wheel |
| --- | --- | --- | --- | --- | --- |
| Pour | Commissioner | `full` (weight, slant, `FLAR`, `VOLM`) | 100 kB | + 23 kB, + 74 kB when Latin Extended letters are used | 411 kB |
| Line | Geologica | weight | 25 kB | + 8 kB, + 21 kB | 96 kB |

The packages are `@fontsource-variable/commissioner` (its `full.css`) and `@fontsource-variable/geologica` (its `wght.css`), both 6.0.1. Their files are identical to those in the concepts. All Vietnamese letters and combining marks were found in their Latin, Latin Extended and Vietnamese files. Greek and Cyrillic are included and are only loaded when used.

- Stack: the font, then `system-ui, sans-serif`. Chinese, Japanese, Korean, Arabic, Hebrew, Thai and emoji use the device's fonts. *Alternative:* shipping Noto CJK adds several megabytes for glyphs that every phone has.
- `font-display: swap` from the packages; because boxes have fixed heights, the swap moves nothing.
- **Licences:** both are SIL OFL 1.1 without a reserved font name. Their texts go to `licenses/Commissioner-OFL.txt` and `licenses/Geologica-OFL.txt`; `pyproject.toml` gets `license = "Apache-2.0 AND OFL-1.1"` and `license-files = ["LICENSE", "licenses/*.txt"]`. `check_wheel.py` takes the font name from each `*.woff2` file name and requires the matching licence.

*Alternative:* own subsets are smaller, but need a build tool and must be redone with each font release. The headline style needs `FLAR` and `VOLM` together, which only the `full` files have.

### 12. Motion

Colour fades, the sign's wipe, the sheet (0.42 s in, 0.26 s out) and pressed buttons. With `prefers-reduced-motion: reduce`, transitions and animations take 0.01 ms, as in the concept. Nothing moves permanently except the train, which steps with the position.

## Where every wait on Mopidy happens

Nowhere. This change sends no command and reads nothing from Mopidy; it shows the state that the push connection delivers. `PageHandler` reads one local file.

## Failure modes

| Failure | Expected outcome |
| --- | --- |
| Backend slow, failing or missing | No effect on the frame; entries show what the state has |
| Operation not supported (no mixer) | Nothing to show yet; `add-mixer` |
| Core busy | "Mopidy is busy", last state visible |
| Client disconnects while a look loads | The load fails: current look, or the plain page at start |
| Push connection lost | "Reconnecting…", last state visible |
| Concurrent sessions | Each has its own look; the player is shared |
| Empty results | Empty queue and no track are designed states |
| Partial results | Missing artist, album, length and cover each have a defined replacement |
| Look not loadable, chosen or first | Decisions 2 and 3 |
| Files removed by an upgrade | Decision 3 |
| Remembered look unknown, storage blocked | The configured default |
| `coffee/template` unknown | Mopidy logs the valid names and disables the extension |
| Default attribute missing in the built page | `check_wheel.py` fails; at runtime the first template is used |
| Font not loaded | The system font, same frame |
| Script without a font on the device | The device shows its replacement boxes; same frame |

## Risks / Trade-offs

- [Fixed boxes leave empty room next to short titles] → Accepted for controls that never move. The concepts look the same with short titles.
- [Two sources can share a colour in Line] → The badge names the source.
- [Pour's background does not move yet] → `add-covers` brings the moving ink. The still drawing is needed anyway, for reduced motion and for browsers without WebGL.
- [Layout checks run only in Chromium] → Fixed sizes and few modern features; a look on real phones is part of the last task.
- [`make layout` is not part of `make check`] → It needs a browser and a build. CI runs it for every PR, and `CLAUDE.md` names it for UI work.

## Handed over to `add-covers`

Facts from the installed sources and recommended decisions, so that the next change does not start from zero. They bind nothing here.

| Topic | Fact | Recommendation |
| --- | --- | --- |
| Lookup | `core.library.get_images` waits for all backends inside core. mopidy-spotify 5.0.1 asks its web API in batches and mopidy-youtube 4.0.4 asks the network for each video; mopidy-local 4.0.1 reads SQLite and knows only `local:album` and `local:track` | Ask the backend directly, through the **same lane per backend as search**: the actor can do only one thing at a time, so an own lane would not help. Small batches, so that a search never waits for 1,000 images. *Alternative:* pause lookups while a search is queued |
| Request | | `GET <path>/api/cover?uri=<track>`. The browser never sends an image address. Only tracks of the current queue or of recent search results; anything else is 404 |
| Local images | mopidy-local returns paths such as `/local/<file>`, mopidy-youtube with its cache `/youtube/<id>.webp`; Mopidy serves both on the same origin | Redirect with a relative address. No second copy |
| Remote images | Everything else is `http(s)` | Fetch with a limit of 5 MB and 10 s and at most 3 redirects, each `http(s)`. Allow private addresses, because the address comes from a configured backend and media servers live there |
| Types | An SVG served from our origin can run scripts when opened | Only JPEG, PNG, WebP, GIF and AVIF, recognised by their first bytes; send that type with `nosniff` |
| 1,000 entries | Rows outside the screen are not laid out (E2) | `loading="lazy"`, a small memory cache on the server and a long `max-age` |
| Palettes | Pour needs ink, paper, tint, accent and four inks | In the browser, from a 32 px canvas copy. Take hue and strength from the cover, and set the lightness ourselves, so contrast holds for white, black and grey covers by construction. Check it over a grid of colours |
| Moving ink | WebGL 2 is missing in the default headless Chromium here; `--use-angle=gl-egl --ignore-gpu-blocklist` provides it | Still drawing first, ink on top when WebGL works |

## Migration Plan

Nothing is released. `add-app-foundation` must be merged first, and archived before this change is, because the `frontend-core` delta removes one of its requirements.
