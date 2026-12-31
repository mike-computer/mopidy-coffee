# Lessons

Mistakes already made in this repo. Loaded in every session and by every subagent, so keep it short: at most 30 entries of one or two lines.

**When to add one:** a reviewer, CI, a hook or the user caught a mistake that another agent could repeat. Not for typos or one-off slips.

**How:**
1. First try to make a tool catch it: a lint rule, a test, or a check script. If one does, the check is the record, and no entry is needed.
2. Otherwise add `- **<what to do>.** <what went wrong, and why>` under the right heading, in the same PR as the fix.
3. Merge with an existing entry when possible. Remove entries that a tool now enforces or that no longer apply.

## Working in this sandbox

- **Kill only processes you started, by PID.** Two agents ran a broad `pkill chromium` and broke each other's screenshots.
- **Unset `GIT_*` before running `git` in a temporary repository.** Git hooks set `GIT_DIR`, so tests started by `pre-push` committed to the real branch and set `core.bare` on the shared checkout. pytest is covered by `tests/conftest.py`; scripts are not.
- **Give each headless browser its own `--user-data-dir` and debugging port.** Agents sharing a port captured each other's pages.
- **Do not run `make e2e` and `make layout` at once in one checkout.** Both write to `web/test-results`, and the one that starts empties it for the other.
- **Scroll with a finger by raw `Input.dispatchTouchEvent` events.** `Input.synthesizeScrollGesture` scrolled nothing in headless Chromium, so a slider seemed to swallow the scroll.
- **Commit before breaking code on purpose, and restore it also on SIGTERM.** A round of such checks ran out of time and left a line deleted in the work tree.

## Repository

- **Ship the license file with every font or vendored asset.** Three font folders almost reached the public repo without their OFL text.

## Code

- **An answer of a source is not yet knowledge.** A failed lookup of mopidy-youtube answers with an artist without a name, and `file` answers a missing file with its name; the first was remembered for good. Check with `results.says_more`.
- **Remove the code a test is for once, and see the test fail.** A test that passes without it proves nothing: in the hub, pending first-client reads picked up the change under test. For browser tests, check that the build succeeded, or they run the old `static/`.
- **Wait until a call's gate is reached before a test cancels or times it out.** A short timeout alone may drop the call before it is sent; use `limit_in_hand`. In the web, a playing song moves in a slow test: hold `playbackReceivedAt`, not the clock, which also paces what is sent.
- **Add a test that fails without a check whenever a comment explains why it is needed.** Several such checks had none.
- **Test every command that reads the current song with `holds_start`.** Mopidy names the new song only after `play()` has returned, so a command right after it took the old one for current.
- **Reach a state in a test the way a user does, through a control.** The queue test set `#/queue` in the address, so it passed although nothing in Line led there.
- **Test a rule about focus across a whole task (click, open, Down, act, close, key), not only right after the click.** A global flag for "focused by a press" was cleared by a step in between.
- **Set the line height of a `MusicText` with a `leading-*` utility.** One in a component class loses to `music-line` and `music-clamp`, and a row of fixed height then spills over.
- **Close on a click beside a dialog only if the press began there too.** Selecting text in the search field and releasing outside sent a `click` to the dialog, which closed it.
- **Let entrance animations end before measuring boxes or comparing screenshots.** Line's `.line-wipe` leaves only on `animationend`, also with reduced motion, and Pour's pool was still fading in: both failed one run in many.
- **In a browser test, wait until the app has noticed, not until the screen shows it.** Chromium hides a closed `<dialog>` a frame before it says `close`, so the next Esc was swallowed on a loaded machine: wait for `toHaveCount(0)`, not `toBeHidden()`. A scroll is announced a frame late too.
- **On a page of hundreds of rows, wait with `locator.waitFor()`, not with `expect(locator)`.** Each time `expect` looks in vain, Playwright describes the whole page for its report, which held a queue of 1,000 up for seconds. A test failed on CI for that, and "the machine was busy" had hidden it before.
- **Test what the server does to playback by itself in consume, repeat, single and random mode, each from a playing, paused and stopped player, with the hub running.** Passing over "a song that is not in the queue" also stopped one that consume mode had taken out and was playing again.
- **When rows of a list can be hidden, test the row that is being used at that edge: dragged, moved, removed, focused, also in random mode.** A song dragged before the current one left the shown part, which ended its drag and left the page looping.
- **Do not judge the song that loads by what Mopidy says of the current one.** Until a new song is heard, core still names the one before it as playing, with position 0. Good songs were skipped for that. Try it with `holds_start` after a song that was heard, and look for a real sign, if only a line in the log.
- **A test that nothing happens must first see that the server has read the change.** One passed without its code, because the hub still showed the old state. Start `CoffeeFrontend`, or let a command read the queue.
- **For each state that the server remembers, name what clears it, and test that with something slower than its time limit.** A mark for "our song still loads" outlived a pause and started the music again.
