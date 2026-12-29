# Design

## Context

See proposal.md for the motivation and the split into `add-templates` and `add-covers`. `CLAUDE.md` ("Templates") and `.claude/rules/*.md` are binding. The code of `add-app-foundation` (PR #6) was read and is taken as given: `core/store.ts` (`useAppState`, `useAppStatus`, `commands`), `core/commands.ts` (`runCommand`, `dismissCommand`), `core/position.ts` (`usePosition`, `formatTime`), page navigation in the URL hash, relative URLs, and `absolute_rule` in `web.py`.

`design/concepts/1-pour` and `design/concepts/2-line` are the visual reference: colours, type, shapes, icons and wording. Take exact values from their `style.css` unless this document says otherwise. Rebuild them in React; do not port their scripts, except the geometry named below.

### Evidence

Checked with throwaway builds of `web/` and Chromium 159 at the locked versions (Vite 8.4.6, Vitest 5.1.2, Tornado 6.6.2, Mopidy 4.0.5). Times are with the CPU slowed down 6 times.

| # | Finding | Consequence |
| --- | --- | --- |
| E1 | A list of 1,000 entries: first paint 229 ms plain, 78 ms with `content-visibility: auto` on each row, 20 ms with `@tanstack/react-virtual`. With memoised rows, a new track took 3 ms. | `content-visibility` is enough (decision 7) |
| E2 | With `content-visibility`, 33 of 1,000 rows were laid out on a 844 px high screen, and scrolling to the end was exact because rows have a fixed height | Rows have fixed heights; the count is testable with `checkVisibility({ contentVisibilityAuto: true })` |
| E3 | A failed dynamic import rejects, and Chromium requests the file again on the next attempt | Choosing a look again retries it |
| E4 | CSS of both templates in one file: 3.6 kB gzipped. No font was requested until text used it; Latin text loaded one font file, Vietnamese text one more | One stylesheet, lazy code (decision 3) |
| E5 | `config.String(choices=("pour", "line"))`: `nope` gives "must be one of 'pour', 'line', not nope.", an empty value "must be set." Mopidy then disables the extension and logs the message | Same behaviour as `coffee/path` |
| E6 | A plain `RequestHandler` that writes the page sets an `Etag` by itself and answers 304; `head = get` answers HEAD without a body | `PageHandler` is a few lines (decision 4) |
| E7 | jsdom 31.3 has no `showModal`, `ResizeObserver`, `matchMedia` or WebGL, and `history.state` is `undefined` instead of `null` after a hash change | Layout, dialogs and focus are tested in a real browser. No code asks for the screen size; CSS does |
| E8 | A history entry made by a hash link can be marked in `hashchange`. The mark survives back and forward, and a page opened directly at `#/queue` has none | Closing knows whether it can go back (decision 6) |
| E9 | The draft layout checks of decision 8 ran on the concept pages in 2 ms per screen and found real faults: artist names without spaces ran out of both, scrolled Line to 2,396 px, and long titles moved the controls of both on desktop | The checks work, and the concepts' CSS must not be copied blindly |
| E10 | A title box with `overflow: hidden` cuts Vietnamese accents: up to 0.19 em in Commissioner at line height 1.12, 0.30 em in Geologica at 1.0. Without bottom padding, a `line-clamp` box still shows the hidden line's accents up to a line height of about 1.5 and 1.6 | Three text classes, checked by pixels (decision 9) |
| E11 | axe's `color-contrast` rule in Chromium judged `color-mix()` colours and text on a plate above a picture correctly | The contrast check needs no own code |
| E12 | All eight colour schemes of the Pour concept pass: lowest text contrast 5.3, lowest control contrast 4.1. The Line colours below: lowest text contrast 5.3 | Decision 10 |
| E13 | With 72 instead of 150 points per outline, a Pour drawing is 56 kB of SVG and looks the same; at 48 points details are lost. As blob URLs, 1,000 rows painted in 86 ms, as `data:` URLs in 183 ms | Drawings are computed once per scheme and shared |

## Goals / Non-Goals

**Goals:** a frame in which later changes add controls without touching each other's files; two layouts that no music can break; checks that prove it.

**Non-Goals:** user-made templates, theming options, animation between templates, a component library, server-side rendering.

## Modules and shared helpers

Later changes MUST use these instead of writing their own.

| File (`web/src/`) | Contents |
| --- | --- |
| `templates.ts` | `loaders: Record<TemplateId, () => Promise<TemplateModule>>`, the only file that imports templates |
| `core/template.ts` | `templates` (id, name, one-line description), `TemplateId`, `TemplateModule`, `startTemplates(loaders)`, `chooseTemplate(id)`, `useTemplates()` |
| `core/page.ts` | `usePage(): string` (`""` or `"queue"`), `closePage()`, `useQueueFocus(heading, opener)`, `useShowCurrent(show)`, `showCurrentAgain()` for the click of a link to `#/queue` |
| `core/dialog.ts` | `openDialog(dialog)`, `closeDialog()`, `useDialog()` with `type Dialog = { kind: "templates" } \| { kind: "song"; entry: Entry; streamTitle: string \| null } \| { kind: "search" }` |
| `core/queue.ts` | `splitQueue(queue, current, random)` (decision 7), `groupQueue(queue, current, random)` (the groups "Played", "Playing now", "Next" or "In the queue", without empty ones, each row with its state) and `sameEntry(a, b)`, which compares every field of `Entry` |
| `core/title.ts` | `useTabTitle()`: the current track in the browser's tab |
| `core/notice.ts` | `useNotice(): string \| null`, the text of the newest failed command; `dismissNotice()` forgets all failed ones |
| `shared/Dialogs.tsx` | The `<dialog>` with the look list and the song details; ignores `search`. Uses only the shared tokens |
| `shared/Messages.tsx` | The only content of the place `notice`: connection status or failed command (decision 5) |
| `shared/MusicText.tsx` | The only way to show a title, artist, album or playlist name (decision 9) |
| `shared/music.ts` | `artistsText(entry)`, `byLine(entry, streamTitle)`, `drawingIndex(entry, count)`, `titleSize(title)` |
| `shared/use-root-colours.ts` | Sets a template's colour variables and `<meta name="theme-color">` on `<html>`, removes them on unmount |
| `test/odd-music.ts` | `oddTracks` and `oddQueues`, records from a readable name to entries |
| `test/contract.tsx` | `describeTemplates(name, body)`: runs `body` for every registered template |
| `test/contrast.ts` | `contrast(a, b)`: the WCAG ratio of two hex colours |

`core/store.ts` re-exports the type `Entry` (`export type { Entry } from "../api/messages"`), because templates may not import `api/`. Its private type `Player` stays private: use `useAppState(({ player }) => player?.queue)`. Python: `TEMPLATES` in `__init__.py`, `PageHandler` in `web.py`.

## Decisions

### 1. The template contract

A template is a folder `src/templates/<id>/` whose `index.tsx` has a component without props as its default export. It fills the screen and gets everything from `core/` and `shared/`. Adding one takes the folder, one row in `core/template.ts`, one line each in `templates.ts` and `index.css`, and its name in `TEMPLATES`. TypeScript and a Python test fail if one is forgotten.

**Places.** Each control of a later change has its own file with a fixed name in every template. The layout already renders it.

| File | `data-slot` | Now shows | Filled by |
| --- | --- | --- | --- |
| `Progress.tsx` | `progress` | Elapsed time and length as text | `add-playback` |
| `Transport.tsx` | `transport` | Empty | `add-playback` |
| `Volume.tsx` | `volume` | Empty | `add-mixer` |
| `QueueTools.tsx` | `queue-tools` | Empty | `add-queue` (shuffle, clear) |
| `Modes.tsx` | `modes` | Empty | `add-queue` (repeat, random, single, consume) |
| `SearchButton.tsx` | `search` | Empty | `add-search-ui`: a button that only calls `openDialog({ kind: "search" })` |
| `Search.tsx` | none | Returns `null` | `add-search-ui`: the popup |
| `Cover.tsx` | none | The drawing, props `entry` and `size` | `add-covers` |
| `QueueRow.tsx` | none | Drawing and text | `add-queue` adds its buttons |

`index.tsx` itself has three more places: `name` (name plate or bar), `song` (title and by-line) and `notice` (`<Messages />`).

- The root element of a place has `data-slot` and a **fixed size**, which is part of the frame. A later change fills the place and does not resize it. An empty place is empty room; nothing is released before Wave 2.
- Two Wave 2 changes therefore edit different files in each template, and none edits a layout or a shared list.
- The search button may be in the document twice, because it sits elsewhere on desktop; exactly one is visible. `index.tsx` renders `Search.tsx` **once**, so there is never a second popup.
- **Shared tokens** for the dialogs and the pages of Wave 3: `--surface`, `--on-surface`, `--muted`, `--wash`, `--accent`, `--on-accent`, `--danger`, `--focus`, `--font-body`, `--radius`. Each template sets them under `[data-template="<id>"]` in its CSS file; `@theme inline` in `index.css` makes them Tailwind classes. A template's own colours are named `--pour-*` and `--line-*`.

*Alternatives:* a slot registry (`registerControl("volume", ...)`) means one file that every change edits, and the template no longer decides where things go. A typed object of all slots checks completeness at compile time; the contract test does the same without the detour.

### 2. Choosing a look

**Control.** Every template has an icon button "Change look" that calls `openDialog({ kind: "templates" })`. In Pour it is on the name plate, in Line in the bar at the top (decision 5). It carries `data-opens="templates"`.

**Dialog.** Heading "Choose a look"; one button per template, at least 56 px high, with name and description, `aria-current="true"` and "In use" on the current one; below, "Only this device changes. Everyone shares the same queue." and "Close". It is part of the app and not of a template, so it stays open while the page behind it changes, and the focus stays on the chosen button.

| State of a row | Shown |
| --- | --- |
| Loading | "Loading…" in the row. The others can still be chosen |
| Failed | A `role="alert"` line: "Line could not be loaded. Check your connection and choose it again." and a button "Reload the page" |

`chooseTemplate(id)` loads, and only then shows the look, sets `data-template` on `<html>`, and stores the choice. A counter makes sure that only the latest call has an effect. When the dialog closes and the element that opened it is gone, the focus goes to the new `[data-opens="templates"]`. The song details do the same for their own subject: the row with the same `tlid`, else the queue's heading (`[data-queue-heading]`), with `preventScroll`, so that the page stays where the user reads.

**Storage.** `localStorage["mopidy-coffee.template"]` holds the id. Reading and writing are wrapped, because browsers throw when storage is blocked. An unknown value counts as no choice and is not deleted, so it works again when a later version knows it. The storage belongs to the origin, so two Mopidys remember separately. Other open tabs follow at their next load.

*Alternatives:* a native `<select>` fires on every arrow key, gets replaced together with the template and loses the focus, and has no room for a failure. A choice stored on the server would need user identities. React's `lazy` with a transition also keeps the old look while loading, but on failure an error boundary replaces the working page.

### 3. Loading

Code is one lazy chunk per template. All CSS is in `index.css`, which imports each template's CSS file; fonts are loaded by the browser only when used (E4). This also satisfies the ESLint rule that must know every class.

At start, `startTemplates` takes the remembered id, else the default from the page, else the first template, and loads it. Until then `App` renders nothing, so the only thing that can appear before the look is an empty page. If the load fails, `App` shows a plain page: "Mopidy Coffee could not load completely." and "Reload the page". There is no automatic reload: the page itself is never cached without a check, so a reload always gets matching files.

**A template that crashes** while drawing would leave a blank page, and the remembered choice would bring it back at every visit. `App` therefore wraps the template, but not `Dialogs`, in an error boundary (a class component in `App.tsx`, `key={id}`, so another look starts fresh). It shows a plain page: "This look stopped working.", "Choose another look" (opens the look dialog; carries `data-opens="templates"`) and "Reload the page". The plain pages have colours of their own, because `body` keeps those of the look that failed.

*Alternative:* one lazy CSS file per template saves about 1 kB and adds a second file that can fail.

**An upgrade removes the files of an open page.**

| Situation | Outcome |
| --- | --- |
| Mopidy restarts with a new version while the page is visible | The push connection is lost and reconnects; the new version in the snapshot reloads the page (`add-app-foundation`). The new page has the new file names |
| The user chooses a look between the restart and that reload | The file is missing: the current look stays, the dialog says so. The reload follows by itself |
| Same version, other files (development) | The same message with "Reload the page" |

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

Sizes are CSS px. "Phone" is the default; the others are media queries. **Every box that contains music has a fixed height**, so the frame never moves. Free room goes below the text in Pour and above it in Line.

| Layout | Pour | Line |
| --- | --- | --- |
| Landscape | `(min-width: 560px) and (max-height: 559px)` | Same |
| Desktop | `(min-width: 1200px) and (min-height: 560px)` | `(min-width: 900px) and (min-height: 560px)` |
| Phone | Everything else, in Pour as a centred column of at most 600 px | Everything else |

Landscape starts at 560 px, or a phone of 320 x 568 on its side would get the portrait layout. Below 340 px of height (decision 5, "Very low screens") it also lowers its rows.

Both desktops need the minimum height: a phone of 915 x 412 is wide enough for Line's desktop layout, whose sign would leave 22 px for the queue.

**Rule: every queue view shows at least two whole entries.** Room for rows, from the sizes below: Pour 196 px at 740 x 360 and 244 px at 320 x 568; Line 225 px (169 px under a message) and 260 px; Line's desktop 170 px at 560 px height for cells of 164 px.

#### Pour

| Part | Phone | Landscape | Desktop |
| --- | --- | --- | --- |
| Background | The drawing of the current track, fixed, behind everything | Same | Same, left of the queue |
| `name` | Top 12, left 12, 48 px high, at most 200 px wide: "Mopidy Coffee" (`h1`) and "Change look" | Top 12, right 12 | Top 24, left 28, 60 px high, at most 200 px wide |
| `notice` | Top 64, left and right 12, 48 px high | Top 12, left 12, up to 8 px before the name plate | Top 96, left 28, 420 px wide, **below** the name plate |
| `search` | Last row of the slab, right half, 54 px high | Same | Top 24, left 244, 60 px high, `min(480px, 100vw - queue - 292px)` wide |
| Slab (ink) | At the bottom, 415 px high; up to 700 px of screen height 379 px | 224 px. Two columns `1fr 1fr`, gap 28, padding 24: song and volume left; progress, transport and last row right | 200 px, ends at the queue. Padding 26 40 24 36, columns `minmax(0, 1fr) 400px` (460 px from 1440 px on), gap 36 |
| Drawing on the slab's edge | 112 px, 100 px of it above. Up to 700 px high: 72 px, 60 px above | 72 px, 60 px above | 180 px, 160 px above |
| `song` | Title box 82 px (68 px up to 700 px high), then a by-line of 17/23 px | 68 px and by-line | Title box 110 px, by-line 19/26 px |
| `progress`, `transport`, `volume` | Full width x 62, 82, 48. Up to 700 px high: transport 68 | Column x 62, 68, 48 | 400 (460) x 54; 214 x 72; 170 (210) x 48 beside it |
| Queue button | Last row, left half: "Queue" and "6 next" (or "12 songs"). A link to `#/queue`. Under 190 px wide the picture goes and the count stands below the word | Same | None |
| Queue | A sheet from 60 px below the top | A sheet from 56 px below the top | Always open at the right, `clamp(380px, 31vw, 480px)` wide, full height |
| Queue heading | "Queue" and close button 52 px; `queue-tools` full width x 44; `modes` full width x 52 | **One row of 48 px:** "Queue", `queue-tools` 148 x 44, `modes` 188 x 44, close button 44 | Heading 80 px, tools as on the phone |

With the sheet open, on phone and landscape:

- The name plate is hidden, and `notice` takes its room: top 6, left and right 12 (landscape: top 4).
- The slab shrinks. Phone, 108 px: drawing 48, title and artists in one line each, `transport` 104 x 52, below it `volume` 48 high. Landscape, **one row of 60 px:** drawing 48, texts, `transport` 104 x 52, `volume` 160 x 48.
- Progress, queue button and search button are hidden.

The contour of the slab's edge is a mask made for a drawing of 112 px (`2400px 140px`). Scale it with the drawing: 72 px needs `1543px 90px`, 180 px needs `3857px 225px`.

Rows are 68 px, the current one 80 px on ink: drawing 48 px, title 16/23 px in at most two lines, below it one line "Artists · 3:48" of 14/18 px. Group headings are 36 px. On a track change the four plate colours fade over 0.9 s and the background over 0.6 s.

Refinements made while building Pour:

- In the title box the title is aligned to the **bottom**, so free room lies between the drawing and the title. Below the title it would tear the by-line away from a one-line title.
- With the sheet open on a small screen, the artists stand inside the title's button, because one line of title alone is not 44 px high. The by-line is then hidden. Parts hidden in the shrunk slab get `display: none`, which also takes them out of the tab order.
- In landscape, group headings are 24 px and the current row is 68 px, not 36 and 80. The room of 196 px was counted without the headings: two rows and their two headings need 220 px at the full sizes.
- The background shows the whole bath and the round drawing only its centre, so there are two blob URLs per recipe, made from one computation. With one drawing for both, the background is a few large bands and has lost the concept's marbling.

#### Line

| Part | Phone | Landscape | Desktop |
| --- | --- | --- | --- |
| Sign | At the top in the colour of the source; scrolls away with the page | Same, 150 px high | Fixed at the top, 324 px: columns `minmax(0, 1fr) 340px`, gap 40, padding 32 |
| `name` (bar) | 44 px: logo, "Mopidy Coffee" (`h1`), "Change look" at the right | Same | 48 px, with `notice` and `search` at the right |
| `song` | Title box 106 px. Below it drawing 76 px beside the artists (20/29 px, two lines; 27 px showed the accents of the hidden third line) and one line with badge and album (15/21 px) | One row of 76 px: drawing 76, title box `1.4fr` (every size in two lines), by-line `1fr` (artists in one line) | Drawing 180 px; right of it title box 136 px and one row with artists 26/36 px, badge and album 18/25 px |
| Dock | Fixed at the bottom, 172 px: `progress` 44, `transport` 176 x 60 beside `search` 119 x 52, `volume` 44 | **One row, 75 px:** `transport` 176 x 60, `progress`, `volume` 160 x 44, `search` 52 x 52 with an icon only | None. In the sign's right column `transport` 340 x 92 and `volume` 340 x 44; `progress` below both columns, 44 high |
| `notice` | A black strip 8 px above the dock, left and right 12, 48 px high | Same | In the bar, 48 px high, between name and search (`minmax(0, 420px)`) |
| `search` on desktop | | | At the right of the bar, 48 px high, 440 px wide, below 1200 px wide 280 px |
| Queue heading | "Queue" with "6 to come" (or "12 songs", or "Last song") below it, `queue-tools` 148 x 44 at the right; then `modes` full width x 52. 136 px together. The count is a link of 120 x 44 to `#/queue` | One row of 60 px: "Queue", the count, `queue-tools`, `modes` 188 x 44 | One row of 66 px, `queue-tools` 148 x 44; from 1200 px on 220 x 44 and `modes` 400 x 44 |
| Queue | Below the sign in the page, the route going down. Free room at the end: dock + 64 px | Same | Below the sign, scrolls by itself, the route going across |

`#/queue` focuses the queue's heading and shows the current song (decision 6), in every layout.

**The way to the current song.** Line's small layouts open at the sign, above a queue that is part of the page, and nothing there hides the queue. The count in the queue's heading is therefore a link to `#/queue` that brings the current song to the top, each time it is used: a click at that address changes nothing by itself, so it also calls `showCurrentAgain()`.

**The dock covers the page's bottom.** `html` gets `scroll-padding-bottom` of the dock and the message strip (228 px on a phone, 131 px in landscape), or a focused row would lie behind them (WCAG 2.4.11).

**The route.** Each entry draws its own piece of the line as an SVG in its row, from the previous entry's lane to its own, past the station, towards the next lane. A lane change is a 45° jog of which each row draws its half, and no jog is drawn where the lane stays; the colour changes at the row's edge. A row needs only the previous, own and next source. Where the heading "Playing now" stands between two rows going down, it draws the second half as an SVG path: it takes over the upper row's diagonal at its full width, bends with a round join inside the heading and runs straight into the current row, which draws no jog there. A straight strip instead showed a barb at both edges. Nothing is measured, and no code runs on resize.

- **Phone and landscape:** rows of 80 px (played 56 px; current 100 px, in landscape 80 px, or a message would hide the second entry) with 72 px for up to four lanes, 11 px apart. Title 16/23 px in two lines (played: one); below it one line with badge, artists and length.
- **Desktop:** a CSS grid with columns of at least 244 px, cells 164 px high: line and station in the upper 48 px, drawing, title 17/25 px in up to three lines and one more line below. **Every row reads from left to right.** The line leaves at the right edge and comes back at the left edge of the next row, like text. The concept turned back at the edge, so every second row read backwards.
- Played tracks are pale. After the last entry the line ends in a buffer with "End of the queue". The small train stands on the current entry's piece and moves with `usePosition` in a component of its own; without a known length it stands at the station.
- When the source changes, the old colour is wiped off the sign in 0.42 s.

**Colours for any number of sources.** Eight line colours exist. A few well-known URI schemes prefer the concept's colour, all others are spread over the remaining four by a hash of the scheme. The colour is the same for everybody and never changes while the queue does. Two sources may share one; the badge (first two letters, or the concept's code) with the source's name for screen readers tells them apart. The lane is the colour's number modulo 4. This is a colour preference and not a list of supported backends.

| Colour | Text on it | Pale | Schemes |
| --- | --- | --- | --- |
| `#0b50d0` | white | `#bccff3` | `local`, `file` |
| `#007a4b` | white | `#b5daca` | `spotify` |
| `#d3123f` | white | `#f5becb` | `youtube`, `yt` |
| `#ff9a00` | `#12151d` | `#ffdfae` | `soundcloud` |
| `#5b32b8`, `#00707f`, `#b0189b`, `#80461b` | white | `#d3c7ee`, `#b3d9de`, `#efc2ea`, `#e0cdbd` | All others |

Without a current track the sign is `#12151d`.

#### Very low screens

`(min-width: 560px) and (max-height: 339px)`: a phone of 320 x 568 on its side.

- **Pour:** the drawing is 56 px, 36 px above the slab, below the message. In the queue, the sheet starts at 52 px, group headings are 20 px, and all rows are 52 px with titles of one line.
- **Line:** the queue's head is 52 px. Rows other than the current one are 52 px with titles of one line. The current one stays 80 px, which its train needs.

#### Messages

The place `notice` holds one plate of up to two lines, 14/19 px, with every size in it in px: the place does not grow with the root font, so a size in rem would cut the text at large settings. in `--on-surface` with text in `--surface`. Empty, it draws nothing and lets taps through. `<Messages />` shows the first that applies:

1. **Connection status**, when it is not `live`: "Connecting…" (visible after 0.4 s, so that a normal start does not flash), "Waiting for Mopidy…", "Mopidy is busy", "Reconnecting…".
2. **The newest failed command:** `failed` "That did not work. Try again.", `not-done` "Mopidy could not do that.", `uncertain` "No answer from Mopidy. It may still happen." With a 44 px "Dismiss" button.

"Newest" is the last failed key of `commands`; `runCommand` keeps the keys in the order of their latest change, so that a command that fails again is the newest. A failure stays until it is dismissed or its command is sent again; while the connection has a problem it waits, because that problem explains it. The text is in one permanent `role="status"` element, the buttons beside it. An optional prop `action` (`{ label, run }`) adds a button for `add-queue`'s Undo.

*Alternative:* a second place for failures. At 320 x 568 there is no room for it beside the drawing without covering a control.

#### States in both templates

| State | Shown |
| --- | --- |
| Look loading | Empty page (decision 3) |
| No player state yet | The frame with an empty title box, no queue groups and no "empty" text, and the status |
| Nothing playing | "Nothing is playing" as plain text in the title box, without button and by-line; Pour's neutral recipe 0 or Line's black sign; `progress` empty. All places keep their size |
| Empty queue | "The queue is empty" |
| Live stream | `playback.streamTitle` takes the place of artists and album. Without a length only the elapsed time. The title stays the station's name, as in the queue |
| Random mode, or no current entry in the queue | One group "In the queue" without "Played" and "Next", nothing pale; the current entry is still marked. Counts say "12 songs" |
| Title missing at the source | The server already sends the end of the URI as title |
| Template crashed while drawing | Decision 3 |

*Alternative for streams:* the stream title as the big title. It answers "what is this song?" faster, but it is often an advert or a slogan, and the player and the queue would name different things.

**Keyboard and screen readers:** order in the document is name, notice, song, places, queue. The title is an `h2` with a button inside that **fills the title box**, so its size does not depend on the title. "Queue" is an `h2` with `tabindex="-1"`. The queue is one `ol`, in which each group's heading is an item of its own with an `h3`; the current entry has `aria-current="true"`, played ones the hidden word "Played". The position is no live region. Focus rings are drawn inside the rows, because `content-visibility` cuts everything outside.

### 6. The queue's address

`usePage()` reads `location.hash` with `useSyncExternalStore`. Its `hashchange` listener marks a new history entry with `history.replaceState({ inApp: true }, "")` when the page is not empty and `history.state` has no mark (test for a missing value, not for `null`; see E7). `closePage()` calls `history.back()` if the mark is there, otherwise `location.replace("#/")`. Opening is a plain link, so no router is needed.

The closed sheet, and the parts of the player hidden by the open one, get `visibility: hidden` **inside the phone and landscape media queries**. That takes them out of the tab order and the accessibility tree. Never use the `inert` attribute for it: it comes from JavaScript, which does not know the layout, and would also kill the desktop's queue that is always open.

*Alternative:* the sheet as component state. Then the phone's back button leaves the page, which guests do all the time.

**One list.** Rows and headings are keyed siblings of that `ol`, and rows are keyed by `tlid`, so a row that changes its group stays the same element, with its focus. Mopidy sends a change of the queue and of the playback in two messages; with a list per group, consume mode rebuilt every row twice.

**The queue opens at the current song** (added after the first build: after an evening, 50 played songs stand above it). `useShowCurrent(show)` in `core/page.ts` decides when: once when the player's state first arrives, also again after a time without a state, once each time the page becomes `queue`, and when `showCurrentAgain()` asks. Each template's `show` decides how, without smooth scrolling. It scrolls so that the current entry, with its "Playing now" heading where it starts that group, is at the top. The focus on the queue's heading is set with `preventScroll`, or it would scroll back.

### 7. The queue's entries

`splitQueue(queue, current, random)` returns `{ ordered: true, played, current, next }`, or `{ ordered: false, entries }` when random is on, nothing is current, or the current track is not in the queue. Entries are matched by `tlid`.

`content-visibility: auto` with `contain-intrinsic-size` equal to the fixed row height, and `memo` on `QueueRow` with a comparator: `sameEntry(a.entry, b.entry)`, the row's state (`played`, `current`, `next`, `plain`) and, in Line, the neighbours' colours. Two traps:

- Every push message creates new objects, so the default comparison renders everything again.
- Comparing only `tlid` is wrong: Mopidy counts from 1 again after a restart, and the row would keep the old title.

*Alternative:* a virtual list renders faster (E1), but takes entries out of the document: search in the page, screen readers and the drag and drop of `add-queue` would each need extra work, for a gain below 60 ms on a slow phone.

### 8. Contract tests and layout checks

| Where | What | Why there |
| --- | --- | --- |
| Vitest with jsdom, in `make check` | Content, wording, states, choosing a look, storage, history, axe without contrast, contrast of the scheme tables, which rows change (`MutationObserver`) | Fast, no browser needed |
| Playwright, `make layout`, own CI job | Everything with geometry, painted colours, focus, dialogs, fonts and network | jsdom has no layout (E7) |

`make layout` builds the frontend and runs `web/layout/` against `vite preview`, with `playwright.layout.config.ts` (used by a `package.json` script, otherwise knip reports it). The port comes from `LAYOUT_PORT`, 6730 by default, with `strictPort`. **No Mopidy is needed:** an init script replaces `EventSource` with a fake. The app sets `onmessage` and `onerror` as properties, so the fake must call those; `dispatchEvent` alone does nothing.

| Playwright project | Viewport | Runs |
| --- | --- | --- |
| `small`, `phone`, `landscape`, `desktop` | 320 x 568, 360 x 740, 740 x 360, 1280 x 800 | Everything |
| `wide-landscape`, `narrow-landscape`, `tiny-landscape`, `tablet`, `small-desktop` | 915 x 412, 620 x 360, 568 x 320, 900 x 700, 1200 x 800 | Only tests tagged `@edge`: "No odd track breaks a layout", "At least two queue entries are visible" and "The focused control is not covered" |

All use reduced motion, and all but `desktop` and `small-desktop` use `hasTouch`. Do not set `isMobile`: the browser then widens its layout to fit content that is too wide and hides the fault. Chromium only. *Alternative:* also WebKit; it doubles the job's time and cannot be reproduced in the agents' sandbox. Wave 4 can add it.

Each screen (template, size, view) is loaded once; the test then pushes one odd track or queue after another.

| Check | Exact definition |
| --- | --- |
| Visible | `checkVisibility({ visibilityProperty: true, opacityProperty: true })`, not `.sr-only` |
| Control | Visible `button`, `a[href]`, `input` |
| Box | Visible `[data-slot]`, control, or `[data-tlid]` |
| Text | For each visible text node, the rectangles of its lines from `Range.getClientRects()`, cut off at the nearest ancestor that shortens deliberately, and shrunk by 15% of their height above and below, because font boxes are taller than letters |
| No sideways scroll | `scrollWidth <= clientWidth` for the page and for each element that scrolls vertically |
| Inside | Each text and box lies between 0 and the viewport's width, and inside its nearest ancestor that is a box or a dialog, with 1 px tolerance. This covers the song box, both plates and the status |
| No overlap | In the same layer (nearest ancestor that is fixed, sticky, a dialog, or the page), no two texts of different elements, no text and a box that does not contain it, and **no two boxes of which neither contains the other** share more than 2 px in both directions. In Pour's player and Line's sign, boxes of different fixed layers are compared too. For text in a fixed layer, `elementFromPoint` at the centre of each line is in that layer |
| Tappable | After `scrollIntoView({ block: "center" })`, a control is at least 43.5 px in both directions, and `elementFromPoint` at its centre is the control or inside it |
| Stays | The rectangles of all boxes outside `[data-tlid]` equal those of the first track within 0.5 px. The title's button and "Dismiss" may be missing, but may not move anything |
| Two entries | At `#/queue`, with 20 entries and the first one current, at least two `[data-tlid]` lie completely between the queue's heading and the next fixed part, and their centres are not covered. Once `live` and once `reconnecting` |
| Shortened | `scrollWidth > clientWidth + 1` or `scrollHeight > clientHeight + 1` on an element with ellipsis or `line-clamp`. Any other element with cut-off text fails "Inside". A title of size `xl`, `l` or `m` made of real words is never shortened |
| Clean edges | Decision 9 |
| Contrast | axe with only `color-contrast`: no violations and nothing `incomplete`. The test pushes 40 tracks with different albums and schemes, runs axe whenever `theme-color` changes, and requires 8 schemes per template |
| Not covered | After each Tab, `elementFromPoint` at the middle, the upper and the lower edge of the focused control is the control or inside it |
| Laid out | Queue entries whose content passes `checkVisibility({ contentVisibilityAuto: true })` |
| Vietnamese font | After `document.fonts.load(font, letters)`, each letter is in the `unicodeRange` of a loaded face of the template's font |
| Reduced motion | No entry of `document.getAnimations()` runs longer than 10 ms after a track change and after opening the queue |

Refinements made while writing the checks (`web/layout/checks.ts`):

- "Boxes of different fixed layers are compared too" is an option of the check, a selector for the player's parts: `layoutProblems(page, { acrossLayers })`.
- A modal dialog is checked on its own; the page behind it is out of reach.
- What is scrolled out of sight in a list is compared only with the other contents of that list.
- "The next fixed part" of "Two entries" is what would take a tap: an empty `notice` with `pointer-events: none` does not count.
- "Accents" loads the concepts' font files, which are the files of the packages (decision 11), and needs the classes to win over the test page's reset, as they do in the app.

Added while building the checks of the templates:

- A shortened box under 2.5 em wide fails as "shortened to a sliver": a flex row squeezed a by-line's album to one cut letter with no ellipsis. Pour's by-line is therefore a grid of `minmax(0, max-content)` columns, which keeps the shorter text whole.
- "Contrast": axe orders boxes by `z-index` and cannot judge text next to a `::before`, half scrolled away, or with page boxes behind a modal dialog. So contours are real `aria-hidden` elements, and the dialogs are checked on a 1200 px high screen with the page behind them hidden.
- "Stays": no control sends a command before `add-playback`, so the browser test makes the plate of a failed command from the classes of the app's own message plate. `add-playback` should let a real command fail instead.

Added while running them for Line:

- "Contrast": an element with `display: contents` must not keep `position: fixed` or a `z-index` (Line's dock on desktop), because axe reads them and then misjudges what lies on what.
- A clamped box lower than the lines it is to show fails as "cut through its lines": the low sign showed a third line of a size `s` title cut in half. Line therefore clamps every title to two lines in landscape.
- "Two entries" holds for Line only because its "Playing now" heading (28 px) is shown just where played entries stand above it; the room of decision 5 did not count headings.

Screenshots of ten chosen odd tracks per screen are written to `web/layout-screenshots/`, saved as a CI artifact for review and are not compared. Later changes add their own contract test file with `describeTemplates` and their own spec file in `web/layout/`; existing checks look at all boxes and so cover new controls. `add-covers` adds the odd covers to `odd-music.ts`, `add-playlists` the playlist names, and `add-search-ui` odd results.

### 9. Text of music

`<MusicText text lines fit className />` renders `dir="auto"`, `text-left`, `wrap-anywhere` and `truncate` (one line) or `line-clamp-<lines>`, each with its class of the table below (`fit` asks for `music-fit`); without `lines`, as in the song details, nothing is shortened. `dir="auto"` puts the ellipsis at the reading end of Arabic text, while the block stays aligned with the layout. Line breaks in a title become spaces.

**Accents.** A box that shortens also cuts: capital Vietnamese letters stand up to 0.30 em above their line (E10), and in a `line-clamp` box the accents of the first *hidden* line show at the bottom edge. These styles, each an `@utility` in `index.css` so that the class lint knows them, were checked by comparing pixels with the uncut text, in both fonts, at all sizes used here. Each line height is a default of zero specificity (`:where`), so that the size's own line height wins:

| Class | For | Style |
| --- | --- | --- |
| `music-line` | One line with ellipsis | Line height at least 1.35; `padding-top: .15em; margin-top: -.15em` |
| `music-clamp` | Several lines that may be shortened: size `s` and queue rows | Line height at least 1.43; `padding-top: .25em; margin-top: -.25em`; **no bottom padding**; `clip-path: inset(0 0 .08em)`, which removes the hidden line's accents and stays below the dots of "ạ" |
| `music-fit` | Sizes `xl`, `l`, `m`, which are chosen so that nothing is hidden | Line height 1.2; `padding: .25em 0 .06em; margin: -.25em 0 -.06em` |

*Alternative:* one line height of 1.45 for everything. It needs no second class, but tears the big two-line titles apart, which are the character of both concepts.

**Check "Clean edges"** (`web/layout/`, both fonts, each class at its sizes): a box with the lines "ỖẴỂỮ" and "ỤỰẠỢgyj" is painted black on white twice, shortened and with `overflow: visible; clip-path: none`; at most 3 pixels darker than half may differ. For `music-clamp`, a second title "ỖẴỂỮ / H / ỖẴỂỮ / ỖẴỂỮ" cut to two lines may have at most one dark pixel row below the "H".

**Sizes.** `titleSize(title)` returns a step from the title's width in units: capitals count 1.3, wide East Asian characters and emoji 2, all others 1. `xl` up to 10; `l` up to 18 with no word above 10; `m` up to 34 with no word above 16; otherwise `s`. Font size / line height in px x lines:

| Where | `xl` | `l` | `m` | `s` |
| --- | --- | --- | --- | --- |
| Pour, phone | 34/41 x 2 | 34/41 x 2 | 23/28 x 2 | 24/35 x 2 |
| Pour, up to 700 px high and landscape | 28/34 x 2 | 28/34 x 2 | 22/27 x 2 | 22/32 x 2 |
| Pour, desktop, title column from 420 px | 46/55 x 2 | 46/55 x 2 | 28/34 x 3 | 28/41 x 2 |
| Pour, desktop, below 420 px | 34/41 x 2 | 34/41 x 2 | 26/31 x 3 | 24/35 x 3 |
| Line, phone | 42/51 x 2 | 38/46 x 2 | 27/32 x 3 | 24/35 x 3 |
| Line, landscape | 32/38 x 2 | 30/36 x 2 | 22/27 x 2 | 22/32 x 2 |
| Line, desktop, title column from 560 px | 84/101 x 1 | 56/67 x 2 | 36/43 x 3 | 28/41 x 3 |
| Line, desktop, 420 to 559 px | 56/67 x 2 | 56/67 x 2 | 36/43 x 3 | 28/41 x 3 |
| Line, desktop, below 420 px | 34/41 x 2 | 32/38 x 2 | 24/29 x 3 | 24/35 x 3 |

Measured with both fonts and 150 made-up titles per step at its limit, a third of them in capitals, at the narrowest column of each row (280, 272, 308, 422, 288, 282, 560, 420 and 248 px): none was too long and no word was broken. The column width is a container query on `song`.

**Reading in full.** The title in the player and the text part of a queue row are buttons that call `openDialog({ kind: "song", entry, streamTitle })`. The dialog shows title, stream title, artists, album, length and address without shortening, scrolls inside, and its text can be selected. It gets the entry itself, so it does not change with the track. The by-line needs no button: the title next to it opens the same details.

*Alternatives:* `title` tooltips do not exist on touch. Moving text cannot be read at one's own pace and must be stoppable (WCAG 2.2.2). Expanding in place moves the controls.

### 10. Drawings instead of covers

`drawingIndex` hashes the album, or the URI without one, with FNV-1a over the NFC-normalised text, modulo the number of drawings. In a sample of 20 real album names all eight drawings appeared.

- **Pour:** the eight recipes of the concept's `pool.js`, each with its inks and the four plate colours (ink, paper, tint, accent). `pour/marbling.ts` rebuilds `steps`, `coverMarkup` and `outline` as pure functions with 72 points per outline, computes a drawing when it is first needed (about 8 ms on a desktop), and keeps one blob URL per recipe. It is used for the round drawings and for the background. The recipe of the current track sets the page's colours.
- **Line:** the concept's eight pictograms as SVG components. The colours come from the source, not from the drawing.

**Contrast.** Each template exports its colour table from `schemes.ts`: `{ name, pairs: [foreground, background, minimum][] }[]`, with every pair that `index.css` or a component uses: 4.5 for text, 3 for icons, control surfaces against their background and focus rings. A button that is named by its own words, such as Pour's queue button, needs no ratio between its fill and what is behind it (WCAG 1.4.11), so the table does not list that pair. A recipe's derived colours are computed in `schemes.ts`, not with `color-mix()`, so that the test sees what is painted. A Vitest test computes each ratio with `test/contrast.ts`. The browser check of decision 8 then only has to find pairs missing from the table. Line's half-tone slider track reaches only 2.2 to 3.0, so `add-playback` must not rely on it alone.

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

Colour fades, the sign's wipe, the sheet (0.42 s in, 0.26 s out) and pressed buttons. With `prefers-reduced-motion: reduce` there are no transitions (`transition: none`), and animations take 0.01 ms. The concept's 0.01 ms transitions do not work: they apply to every property, so an inherited `visibility` is still `hidden` when a script focuses the queue's heading. Nothing moves permanently except the train, which steps with the position.

## Where every wait on Mopidy happens

Nowhere. This change sends no command and reads nothing from Mopidy; it shows the state that the push connection delivers. `PageHandler` reads one local file.

## Failure modes

| Failure | Expected outcome |
| --- | --- |
| Backend slow, failing or missing | No effect on the frame; entries show what the state has |
| Operation not supported (no mixer) | `add-mixer` |
| Core busy | "Mopidy is busy", last state visible |
| Client disconnects while a look loads | The load fails: current look, or the plain page at start |
| Push connection lost | "Reconnecting…", last state visible |
| Concurrent sessions | Each has its own look; the player is shared |
| Empty results | Empty queue and no track are designed states |
| Partial results | Missing artist, album, length and cover each have a defined replacement |
| Look not loadable, or crashes while drawing | Decisions 2 and 3 |
| Mopidy restarted, queue ids start again | Rows compare all fields (decision 7) |
| A command failed | `Messages` (decision 5) |
| Files removed by an upgrade | Decision 3 |
| Remembered look unknown, storage blocked | The configured default |
| `coffee/template` unknown | Mopidy logs the valid names and disables the extension |
| Default attribute missing in the built page | `check_wheel.py` fails; at runtime the first template is used |
| Font not loaded | The system font, same frame |
| Script without a font on the device | The device shows its replacement boxes; same frame |

## Risks / Trade-offs

- [Fixed boxes leave empty room next to short titles] → Accepted for controls that never move.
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
