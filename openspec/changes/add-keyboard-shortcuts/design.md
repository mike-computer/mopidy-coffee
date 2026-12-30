# Design

## Context

All actions exist in `core/player.ts`, `core/queue-actions.ts`, `core/search-page.ts` and as buttons. This change adds keys to them; the server does not change. Everything below was built in a throwaway copy and driven with real key presses in Chromium 159 and in Playwright's WebKit 27.2, which is Safari's engine without macOS. Both behaved the same. The existing unit tests passed unchanged, and so did the layout checks. The help, the rows and Esc were also checked on all nine screens of `make layout`. Section 7 says what only a Mac can show.

Keep it to normal use. What is left out is listed under "Later"; do not add it.

## 1. The registry: `core/shortcuts.ts`

One record is the only place that knows keys. The listener, the help and the tooltips read it.

| Id | Group | `keys` | Words in the help | Flags |
| --- | --- | --- | --- | --- |
| `play` | everywhere | `Space` | Play or pause | always |
| `seek` | everywhere | `ArrowLeft`, `ArrowRight` | 5 seconds back or forward | always, repeats |
| `volume` | everywhere | `-`, `+` | Quieter or louder | always, repeats |
| `find` | everywhere | `/` | Search | |
| `close` | everywhere | `Escape` | Close or go back | |
| `help` | everywhere | `?` | Show or hide this help | always |
| `pickResult` | search | `ArrowDown`, `ArrowUp` | Move through the results | repeats |
| `addEnd` | search | `Enter` | Add to the end, or open an artist or album | picked |
| `addNext` | search | `Shift+Enter` | Play next | picked |
| `addNow` | search | `Mod+Enter` | Play now | picked |
| `filter` | search | `1`, `2`, `3`, `4` | All, songs, artists or albums | |
| `pickSong` | queue | `ArrowDown`, `ArrowUp` | Move through the songs | repeats |
| `playSong` | queue | `Enter` | Play the song | picked |
| `removeSong` | queue | `Delete` | Remove the song | picked |
| `moveSong` | queue | `Alt+ArrowUp`, `Alt+ArrowDown` | Move the song up or down | picked |

`always`: also in a small dialog. `repeats`: goes on while held. `picked`: only for a row that was reached with the keys (section 3).

**Reading a key.** The character decides, so `+`, `/` and `?` work wherever a layout has them. Only when the browser hides it, the place on a US keyboard decides:

```ts
/** What the keys of a US keyboard type, without and with Shift. */
const places: Record<string, string> = { Slash: "/?", Equal: "=+", Minus: "-" };

/** For a key whose character an input method or another alphabet hides. */
const fromPlace = ({ code, shiftKey }: KeyboardEvent) =>
  code === "Space"
    ? " "
    : (/^Digit(.)$/.exec(code)?.[1] ?? places[code]?.[shiftKey ? 1 : 0] ?? "");

/** The key by the name that the list uses, such as `+` or `Shift+Enter`. */
export function readKey(event: KeyboardEvent): string {
  let { key } = event;
  const letter =
    /^\p{Script=Latin}$/u.test(key) && !event.code.startsWith("Digit");
  if (/^(Process|Dead|Unidentified|[^ -~])$/.test(key) && !letter) {
    key = fromPlace(event);
  }
  if (key === " ") key = "Space";
  if (key === "=") key = "+"; // The same key, without Shift.
  if (key === "Backspace") key = "Delete"; // "Delete" on a Mac's keyboard.
  let name = key;
  // Of a sign, Shift is only the way to type it.
  if (event.shiftKey && key.length > 1) name = `Shift+${name}`;
  if (event.altKey) name = `Alt+${name}`;
  if (event.ctrlKey || event.metaKey) name = `Mod+${name}`;
  return name;
}
```

- A Latin letter outside the digit row is not looked up by place: German `ß` would lower the volume, Hungarian `ü` lower and `ó` raise it, and no shortcut is a letter (found by the verification).
- With VNI the digits are tone keys and may arrive as `Process`; the Vietnamese layout types "ă", "â", "ê", "ô" on them. Both end up as digits. `keyCode` 229 with a real `key` needs nothing. This was tried with made-up events, not with a real input method.
- Modifiers are part of the name, so Cmd `+` (zoom), Ctrl+Option+arrow (VoiceOver) or Alt+Left (back) match nothing and stay with the browser.
- `capsOf(key)` gives the words on the keys: Left, Right, Up, Down, Esc; `Mod` is "Cmd" and `Alt` is "Option" when `navigator.userAgent` matches `/Mac|iPhone|iPad/`, else "Ctrl" and "Alt". The key `+` itself must not be split at `+`.
- *Alternative:* a library such as `tinykeys` or `react-hotkeys-hook`. They match keys to functions, which is the small part; the rules of section 2, the switch and the hidden characters would still be ours. *Alternative:* `event.code` alone: wrong signs on every other layout.

**The switch** (WCAG 2.1.4, which covers signs and digits too): a shortcut with a one-character key is a sign. `findShortcut` skips signs while they are off. Kept in `localStorage` as `mopidy-coffee.sign-keys`, `on` or `off`, with `try`/`catch` as in `core/template.ts`.

## 2. The listener: `shared/use-shortcuts.ts`

`useShortcuts()` runs once, in a component of its own in `App.tsx` beside `TabTitle`. It listens for `keydown` on `window`, where also the keys of modal dialogs arrive, after their own handlers. *Alternative:* a handler in each template and dialog; keys would differ and get lost with the focus.

```ts
function handleKey(event: KeyboardEvent): void {
  const key = readKey(event);
  if (event.defaultPrevented || isOwn(event, key)) return;
  const id = findShortcut(key, ["everywhere", searchDepth() ? "search" : "queue"]);
  if (!id) return;
  const { always, picked: needsPick, repeats, keys } = shortcuts[id];
  if (currentDialog() && !always) return;
  if (needsPick && !picked()) return;
  // Dialogs and the popup close by themselves.
  if (id === "close" && (searchDepth() || !isPageOpen())) return;
  event.preventDefault();
  if (event.repeat && (!repeats || event.timeStamp - steppedAt < PACE)) return;
  steppedAt = event.timeStamp;
  run[id](keys.indexOf(key)); // Which of its keys: back or forward, 1 to 4.
}

/** Whether the control with the focus needs this key itself. */
function isOwn(event: KeyboardEvent, key: string): boolean {
  const element = event.target as Element;
  if (element.matches('input[type="range"]')) {
    return key.startsWith("Arrow") && !pressed;
  }
  if (element.matches("button")) {
    // After a click with the mouse, Space is meant for the player.
    return key.endsWith("Enter") || (key === "Space" && !pressed);
  }
  if (element.matches("a")) return key.endsWith("Enter");
  if (!element.matches("input, textarea, select")) return false;
  // Typing. Only the search field gives a key away: down to its results.
  const down = key === "ArrowDown" && element.closest(".search-popup");
  return !down || event.isComposing || event.keyCode === 229;
}
```

- **`pressed`: the focus came from a press.** In Chrome a clicked button keeps the focus, and after "Remove" the next row's "Remove" gets it. Space would then skip or remove another song instead of pausing. A clicked slider keeps the focus too, and Right would seek 1 s and Down move the song back. `:focus-visible` does not tell: both engines turn it on before the `keydown` handler runs. So keep two variables and a set of elements, all reset when the listener is mounted, or one test leaks into the next. Enter still presses a clicked button.

  | Event on `window` | Does |
  | --- | --- |
  | `pointerdown`, with `capture` | `pressing = true` |
  | `keydown` of Tab, with `capture`, also with Shift or Option | `pressing = false`, and `clicked` becomes an empty `WeakSet` |
  | `pick()`, just before its `focus()` | `pressing = false` and `pressed = false`, as the row may have the focus already and get no `focusin` |
  | `focusin` | while `pressing`, add the target to `clicked` unless it is a `[data-pick]` row; `pressed = pressing \|\| clicked.has(target)` |

  **No other key may clear `pressing`.** A dialog that closes gives the focus back to the clicked button, and so does a return to the window. Had `/`, Esc or Cmd cleared it, the next Space would press the button. Rows that other code focuses afterwards (after Delete, or back from an album) stay chosen, because `pick()` came before.

  **The press is remembered for each element** (found by the review): `pick()` clears `pressing`, and a dialog that closes after a Down or Up gives the focus back to the clicked button. With one flag, "click Next, `/`, search, Down, Enter, Esc, Space" skipped again. Rows are left out of the set, or a row that was clicked once could never be chosen again.
- `PACE` is 100 ms: some systems repeat 30 times a second, and a room should not get from quiet to full volume in half a second.
- `/`: `openSearch()`, then focus and select the popup's field if it is there already. `preventDefault` keeps the "/" out of the field.
- `?`: a new dialog kind `shortcuts`. It opens above the search popup, and Esc closes only the dialog on top.

**`core/player.ts`** gets `changeVolume(by)` and `seekBy(by)`. Both start from the wish if there is one, so quick presses add up, call `setVolume` or `setPosition` with `{ held: false, send: true }`, and return the new value, or null when they did nothing. The volume is kept within 0 and 100. `seekBy` goes from 0 to 1 s before the end, and forward does nothing when that is reached: a seek to the very end skips the song. **Round the position**: `positionAt` returns fractions and the server answers 400 to them. `playOrPause()` returns whether it sent something.

**Esc and history.** `closePage` in `core/page.ts` goes back in the history, which takes a moment. In Chromium, three quick presses left the page. So it sets `leaving = true`, returns at once when it is set or no page is open, and `popstate` and `hashchange` set it back to false. Both events, or the close button could stay dead.

## 3. Moving through rows

**The row itself gets the focus.** Queue rows (`li` in both `QueueRow.tsx`), songs, artists, albums and recent searches (`li` in `SearchPopup.tsx`) get `data-pick` and `tabIndex={-1}`. The focus works in Safari without Tab, a screen reader reads the row, and React keeps it when the row moves. *Alternative:* focus a button in the row; then Enter would press that button instead of playing the song.

- `pick(list, by, first)`: the row that contains the focus decides where Down and Up go; at the ends they stay. Without one, start in the queue at `aria-current="true"`, and in the results at the first row whose top is not above the top of `.search-list`; else at the first row. Then `pressing = false`, `pressed = false`, `focus({ preventScroll: true })` and `scrollIntoView({ block: "nearest", behavior: "instant" })`.
- **Into the queue.** Down and Up work on the page wherever the focus is, except on a slider that was reached with Tab. This replaces the browser's scrolling by arrow keys; Page Up, Page Down, Home, End and the wheel still scroll. In a small window Pour hides its queue: find it by `[data-queue-heading]`, and do nothing while its computed `visibility` is `hidden`. There it is opened by its link, which has no key. In Line's rows of a large screen, Down goes to the next song, which stands to the right.
- **`picked()`**: the focused element, if it has `data-pick` and `pressed` is false. On macOS, Safari does not focus a clicked button but the nearest element around it that can be focused, which is now the row. Without this check, Delete after a click would remove a song that is not marked.
- **Results** press the row's own button with `.click()`: `[data-place="end"]`, `next` or `now`, and `data-enter` on the button of artists, albums and recent searches. So the button shows pending and done as always. Pour hides two of the three in small windows; when `getClientRects()` is empty, say the button's `aria-label`. Filters get `data-kind`: press the one of that number and focus `.search-list`, because the row may be gone.
- **Queue rows**: `playEntry`, `removeEntry`, and `stepMove` inside `flushSync`, then say "2 of 4" by `arrangeable` and scroll the row into view.
- **After Delete** `useFocusHeir` gives the focus to the next row itself when the row itself had it, so Delete works again.
- **Back from an album**: `SearchDialog.tsx` remembers per level the place of the `[data-pick]` row that had the focus last, itself or a button inside it (`onFocus`) and focuses it in the effect that now focuses the list. That effect runs when the focus is on `body` **or on the list**: the list is the same element on every level and keeps the focus over "back" (found by the test while implementing).
- Focus ring: `outline-offset: -3px` on the rows, as everything outside a row is cut off; on Pour's current row in `--pour-accent`.

## 4. Saying what a key did

`say(text)` and `useSaid()` in `core/notice.ts` hold one text for 1.5 s. `Messages.tsx` shows: connection problem, failed command, said text, offer to undo. It is `role="status"` already, has its place in both looks and in the popup, and covers no control. The texts: "Pause", "Play", "1:05" (`formatTime`), "Volume 55", "2 of 4". They are said on every press, also when the control is in sight: one rule, and a screen reader hears it.

While a text is said, the "Undo" button gets the class `sr-only` instead of its own. Removed, it would lose the focus and give it to the queue's heading.

*Alternative:* a large symbol in the middle of the screen. It would have to lie above modal dialogs, and be announced inside them.

## 5. The help sheet and the tooltips

**Sheet:** `Shortcuts` in `Dialogs.tsx`, inside `Modal` with a new prop `wide`: width `min(52rem, 100vw - 24px)`, and the title gets `tabIndex={-1}` and the focus, or the sheet would open at its end. Three groups, "Everywhere", "In the search" and "In the queue", each a `dl` with rows of at least 36 px, words on the left and `kbd` on the right; two columns from 768 px on (`md:columns-2`, `break-inside-avoid`), one below, where the sheet scrolls. Below them, 16 px apart, a `button` with `role="switch"` and `aria-checked` in the style of the dialog's other buttons, "Use - + / ? and 1 to 4" with "On" or "Off" (`aria-hidden`) at its right end, and "Turn them off if speech input or a screen reader presses them by mistake. Only this device changes." While off, these rows say "Off" instead of their keys. Do not strike them through: `line-through` is already a class of Line and takes the rows out of the layout. *Alternative:* a checkbox; the check for 44 px targets rejects it.

**Ways to open it:** `?`, and a button "Keyboard shortcuts" at the end of the dialog "Choose a look", on every device. *Alternative:* a button of its own on the player: one more icon beside the search, for something that is needed once.

**Tooltips** are the native `title`, as on the mode buttons. `useTooltip()` returns `tooltip(id, text, nth?)`: "Pause (Space)", or undefined when `(any-hover: hover) and (any-pointer: fine)` does not match (read with `window.matchMedia` while rendering) or a sign is turned off. On: play, both sliders, search, close queue, close search, "Back" in the search and "Close" of the dialogs (both do what Esc does), the four types, the three buttons of a result (not those that add all of an album or link, where the keys do nothing), and "Play", "Remove" and "Move" of an entry. *Alternative:* own tooltips: more code and one more thing that can cover a control.

| State | What both looks show |
| --- | --- |
| Connecting, no song, no mixer | keys do nothing and say nothing, like the disabled controls |
| Pending | the control pulses as today; a second Space is ignored |
| Failed, busy, reconnecting | the message plate as today, before any said text |
| Empty queue or no results | Down does nothing |

## 6. Failure modes

No new wait on Mopidy: keys send the commands of the buttons, whose waits are in the core lane's thread (`add-player-controls`, `add-queue`, `add-search-ui`) and never on the IOLoop.

| Case | Outcome |
| --- | --- |
| Backend slow or core busy | Volume and position send one request at a time and only the newest value, so a held key queues up nothing. Space is ignored while pending |
| Backend fails, is missing or cannot do it | "That did not work. Try again." replaces the said text; the sliders return to the real value |
| Client leaves during a request, push connection lost | As for the buttons |
| Two people press Space together | Each sends what their page shows, play or pause; pressed again it is right |
| Somebody removes the entry with the focus | The next entry gets the focus; Delete then means that one, which is marked |
| Partial results | New blocks come below, so the focused row stays |

## 7. To try on a Mac, in Safari and Chrome

1. Down enters the queue and the marked row has a ring; Delete, and Option with Up and Down.
2. Cmd+Enter on a result.
3. Click "Next song" with the mouse, then Space; then `/`, Esc, Space; then switch to another program and back, and Space. It pauses or plays each time.
4. With Telex and VNI switched on: `/`, `?`, `+`, `-`, 1 to 4, and Down from the field right after typing a word.
5. VoiceOver: Control+Option+arrows still move its cursor, and the volume is announced.

## Later

- A digit on a French keyboard without Shift; Alt+Up and Alt+Down on ChromeOS, which sends Page Up and Page Down.
- A key for a whole opened album, for the filter by source, for "Show all" and for "Undo".
- Going back to the chosen result after closing and opening the popup.
- A row that was clicked with the mouse shows the ring at the next key press, but ignores Enter and Delete until Down or Up.
- `-` while muted turns the sound on.
- Said texts are dimmed and not announced while a small dialog is open.
- On some European keyboards a dead accent key stands in the place of `=` or `-`, and changes the volume.
