# Tasks

Test first in every task: write the named scenarios as tests, see them fail, then implement. `make check` passes at the end of each. Sections are those of design.md. Tasks 1 and 2 do not depend on each other.

## 1. Server

- [x] 1.1 **The command that adds.** `Source.find_track`, `StateHub.is_ending`, `add_api.py` and its route (section 1).
  - Tests in the new `tests/test_add_api.py`, over HTTP with `running_server`: all scenarios of `queue-adding`, with the fakes of section 10. Patch `add_api.LOOKUP_LIMIT` for the slow lookup, and wait until its gate is reached. In `tests/test_hub.py`, `is_ending` with a fake clock: playing, paused, stopped, without a length.

## 2. Shared core

- [x] 2.1 **Stream and session.** `api/search.ts`, `core/search.ts`, `core/recent.ts`, `test/search.ts` (sections 2, 3 and 10).
  - Tests in `api/search.test.ts`: a line and a letter cut in two by the network, 400, an unreadable line, an end without `end`, 30 s of silence (fake timers). In `core/search.test.ts`: "Late results never appear", "Submitting the same text again keeps the running search", "A text of spaces is not searched", "A source that answers at the second attempt comes last", "Only the sources that failed are asked again", "A stream that breaks off keeps its results", "A search can be stopped", "A search can be stopped before its sources are known", and `noteOf` for each row of its table. In `core/recent.test.ts`: the scenarios of "Recent searches stay on the device".
- [x] 2.2 **History.** `core/search-page.ts` (section 4); remove the `search` kind from `core/dialog.ts` and `Dialogs.tsx`. Its test in `Dialogs.test.tsx` goes, and "one dialog is open at a time" in `dialog.test.ts` uses the `song` kind instead.
  - Tests in `core/search-page.test.ts`: "Pressing Escape several times does not leave the page", "An album opened from an artist leads back to the artist", "The close button closes everything", "A new search from an opened album starts at the results", "Clearing the field starts anew" with an album open, the blank text of "A text of spaces is not searched" with an album open, and closing when `history.go` does nothing (fake timers). The address stays `#/queue` in one of them.
- [x] 2.3 **Adding.** `core/add.ts`, and `turn` in `sendCommand` and `runCommand` (sections 5 and 9).
  - Tests in `core/add.test.tsx`: "Quick presses keep their order", also after a failed one; `queuedUris` for a played, a current and a coming song, and in random mode; "Play next is not offered in random mode"; a second press while pending. In `core/commands.test.ts`: a command that waits for its turn is pending and not sent.

## 3. The popup

- [x] 3.1 **Search and results, in both looks.** `SearchDialog.tsx`, `SearchPopup.tsx`, `search.css` (imported in `index.css`), and in both templates `Search.tsx`, `SearchButton.tsx`, icons and CSS (section 6): head, start page, note, blocks, rows without actions, message plate, and `heir` in `Messages.tsx` (section 9).
  - Contract tests in the new `templates/search.contract.test.tsx`, by role and name: "Typing does not search", "Every way of submitting searches", "Clearing the field starts anew" for results, the scenarios of "Every state of a search is said in words" that 2.1 does not cover, "A running search finishes while the popup is closed", "Reconnecting keeps the search", "A step can be undone while searching", and "Every state of the popup is accessible".
  - "A step can be undone while searching" is not written yet: it needs the undo of `add-queue` (design.md section 9). Neither is the `heir` of `Messages`. Both come with the merge of the two.

- [x] 3.2 **Filters, opened items and actions, in both looks.** Filters, long lists, unfolded rows, opened artists and albums, the three actions (section 6).
  - Contract tests in the same file: the scenarios of "Results can be filtered without searching again" and "Results can be added to the queue", "Another look shows the same search", "Going back returns to the same place" without the scroll position, and all accessible states again.

## 4. Real browser

- [x] 4.1 **Layout checks** in the new `web/layout/search.spec.ts` with `web/layout/search.ts` (section 10), for both looks: "The popup does not move the page", "The field is ready for typing", "Every way of closing leads back", "Esc leads back one step at a time", "Pressing Escape several times does not leave the page", "Reopening shows the last results", "Results on the screen stay where they are", "Going back returns to the same place", "Songs are added without losing the place", "No odd result breaks the popup" and "Every control of the popup can be tapped" (both `@edge`), "Every shortened text of a search result is readable in full", "Every state of the popup has enough contrast".
  - Press Esc with real keys: jsdom sends no `cancel`. For "one step at a time" open an artist and then an album, press Esc, wait a second, press it again (the results), and once more (closed); then open the search again.
  - Scroll by raw `Input.dispatchTouchEvent` events (see `lessons.md`). For the contrast use a few ordinary songs that fit on the screen: axe cannot judge one-letter texts and rows that are half scrolled away. At the end of the results, and with an offer to undo, the last row can be scrolled above the plate.
  - In `web/layout/templates.spec.ts` the lists of places reached by Tab gain `search`: the one of the closed sheet and the one of the queue that is always shown, but not the one of Pour's open queue, where the button is hidden. If `tabbed` then no longer reaches every place, let it press Tab more often. Nothing else changes there, and `make layout` passes. Look at both looks at 320, 360, 568 x 320, 740 x 360 and 1280 px.

## 5. Smoke run and docs

- [x] 5.1 **On the dev Mopidy**, on a port of its own, with two browser windows, one per look, 360 px with touch and 1280 px: search "tone" and a YouTube song; open an album and an artist and go back; a pasted YouTube playlist link; play now, play next and add to end from both windows at once, also in the last 3 seconds of a test tone; stop, retry and offline; the back button; a changed look. Screenshots of both looks on a phone, in landscape and on a desktop, with results, an unfolded song and an opened album, go to the lead, not into the PR. Say in the PR what was tried on a real phone. Correct "but not yet search" in `README.md`. Do not edit `CLAUDE.md`: report to the lead what its layout table needs. Stop the Mopidy.
