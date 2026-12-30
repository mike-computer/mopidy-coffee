# Design

## Context

`CommandHandler`, the core `ActorLane`, `then`, `in_turn`, `make_play`, the pushed state with `queue` and `options`, `runCommand`, `ControlButton`, the message plate and the empty places `queue-tools` and `modes` exist. This change fills them. Everything below was tried in a throwaway prototype: on the fakes, on the dev Mopidy (4.0.5) and in Chromium.

Keep it to normal use. What is left out is listed under "Later"; do not add it.

## 1. API

All are `POST`, take a JSON object and share the checks of `api-requests` (403, 413, 415). Handlers are in the new `queue_api.py`.

| `<path>/api/...` | Body | Answer |
| --- | --- | --- |
| `queue/play` | `{"tlid": 7}` | 204 |
| `queue/remove` | `{"tlid": 7}` | 200 `{"undo": "9f2c4e1ab03d5577"}`, or 204 when nothing changed |
| `queue/move` | `{"tlid": 7, "after": 5}`; `null` is the start | the same |
| `queue/clear`, `queue/shuffle` | `{}` | the same |
| `queue/undo` | `{"undo": "9f2c4e1ab03d5577"}` | 204 |
| `options` | `{"repeat": true}`, any of the four modes | 204 |

| Failure | Answer |
| --- | --- |
| Missing or invalid value, `after` missing or equal to `tlid`, unknown mode, a mode that is not `true` or `false` | 400 `invalid_request` |
| A step that is unknown or already undone | 404 `unknown_undo` |
| Mopidy raises | 502 `mopidy_error` |
| No answer in time | 504 `mopidy_timeout` with `sent` |

Read a `tlid` with `read_int(body, name, 1)` of `player_api.py`, and check modes with `type(value) is bool`.

**Waiting.** Every request is one lane call through `run_command`: it waits in the thread of the core lane, never on the IOLoop, for at most 15 s. Commands of all users take turns there, so what a command has read is still true when it writes, unless another client (MPD, Iris) comes between. No command looks anything up in a source. Only `playback.play` and `next` (play, removing the current song, one case of undo) make core wait for the song's source, as in every Mopidy client; the page and the state stream do not wait.

**Read first.** Each command begins with one look at the queue: `get_tl_tracks()`, `get_current_tlid()`, `get_random()` and `get_state()`, combined with `.join(...).map(...)` into a frozen dataclass `Look(entries, current, random, state)` with four properties:

- `ids`: the `tlid`s in order.
- `after_current`: the index after the current entry, 0 without one.
- `waiting`: where the songs begin that still wait: 0 in random mode, otherwise `after_current`.
- `played`: how many entries at the start have been played: 0 in random mode, otherwise those before the current one. A step keeps it, so that undo knows which songs go back before the current one.

**The gap after `play` and `next`.** Both answer before core names the new song: it does so when the audio has switched, 0.01 to 0.12 s later on the dev Mopidy, and as late as the source is slow. A command that waited in the lane runs exactly then, and would take the old song for the current one: Clear after Next kept the old song and removed the new one. So the lane call ends only when core has switched. `switched(core, change, left)` in `bridge.py` asks `get_current_tlid()` every 20 ms, in the lane's thread, until it names another entry than `left`, for at most 1 s; `None` does not count, because `left` may have been removed. It follows every `play(tlid=...)` and `next()` that leads to another song, in the queue's and the player's commands, and nothing else: not resuming, playing the current entry again, stopping or the end of the queue. A second press on next then finds the new song current and does nothing. A song that cannot be played may make the command wait the full second. A source slower than that leaves the gap as it was.

What Mopidy does and the commands avoid, all seen on 4.0.5:

| Trap | So |
| --- | --- |
| `play(tlid=...)` of an entry that is gone starts the **current** song again | `play` checks `ids` first. For the current entry it uses `make_play` |
| `remove({"tlid": []})` removes every second song | never send an empty list |
| Removing the playing song leaves `playing` without a song, and then starts the queue from the top | leave the song first (below) |
| With repeat on and one song in the queue, `get_next_tlid()` is that song | removing it stops playback |
| In random mode, every change of the queue shuffles again, with the current song: `get_next_tlid()` can name the song that is to be removed | choose another one with `random.choice`. While paused, it stops instead of keeping the pause |
| In the last seconds of a song, Mopidy has already chosen the next one: a song that is removed then still plays, and one that is moved to the next place is skipped | left as it is: it concerns a few seconds per song and is right again with the song after it (see "Later") |
| `move` puts an entry among the played ones | the target is at least `waiting` |
| `add(uris=...)` looks them up inside core | undo uses `add(tracks=...)`. It is deprecated without a replacement; a `DeprecationWarning` that Mopidy does not log |
| Every `move` sends an event | undo of a shuffle does not move (section 2) |

**Next in random mode.** The same trap hit the merged `go_next`: after a change of the queue, `get_next_tlid()` can name the current song, and next started it again. When it does and the queue has other entries, next plays one of those, chosen by `other_than` in `player_api.py`, which remove shares. Without random mode, the current song is only named while it is the only one.

**The commands.** Each returns the name of its step, or `None` when nothing changed. A step is kept only after its change is done: `change.map(lambda _: history.keep(step))`, below called `kept(change, step)`.

- **Remove.** `step.played` is `0 if random else max(after_current - 1, 0)`. For the current song:

  ```python
  def take_out(_: None = None) -> MopidyFuture[str | None]:
      return kept(tracklist.remove({"tlid": [tlid]}), step)

  def leave(target: TracklistId | None) -> MopidyFuture[None]:
      others = [other for other in seen.ids if other != tlid]
      playing = seen.state == PlaybackState.PLAYING
      if target == tlid and others and playing:
          target = random.choice(others)  # Only random mode names it again.
      if target is None or target == tlid:
          step.stopped = tlid if playing else None
          return playback.stop()
      if playing:
          return playback.play(tlid=target)
      return playback.next()  # Keeps a pause.

  if tlid != seen.current:
      return take_out()
  leaving: MopidyFuture[None] = then(tracklist.get_next_tlid(), leave)
  return then(leaving, take_out)
  ```

  Without a target, the queue has come to its end, in random mode when all songs have been played: it stops, as Mopidy would.

- **Clear** removes all entries but the current one in one `remove`. The music plays on, as in Line's concept. *Alternative:* Pour's concept stops it; that would be the only button that silences the room by accident.
- **Move** does nothing when `after` is gone or the entry is not in `ids[waiting:]`. With `others = ids` without the entry: `to = 0 if after is None else others.index(after) + 1`, then `to = max(to, waiting)`; nothing if `to` is its old index; `tracklist.move(at, at + 1, to)`. `move_back` below shares this as `shift(seen, tlid, after)`.
- **Shuffle:** `tracklist.shuffle(after_current, len(entries))`, nothing with fewer than two songs there.
- **Modes:** `in_turn` of `set_repeat`, `set_random`, `set_single`, `set_consume` for the names in the body.

## 2. Undo

A step says what was, not what to do, so it can be applied to whatever the queue is now. With `removed` it came from remove or clear, with `moved` from a move, with neither from a shuffle:

```python
@dataclass
class Step:
    before: list[TracklistId]
    played: int = 0  # So many entries at the start had been played.
    removed: dict[TracklistId, Track] = field(default_factory=dict)
    stopped: TracklistId | None = None  # Was playing, and nothing came after it.
    moved: TracklistId | None = None
```

`History` keeps the last 100 steps in a dict under `secrets.token_hex(8)`, not under a number: after a restart, a number could name somebody else's step. `web.py` creates one and gives it to the handlers, as `LastLeft`. Only the lane's thread uses it, so it needs no lock. Songs that come back get new `tlid`s. After a successful undo, `finish(name, new_ids)` forgets the step and replaces the old ids by the new ones in `before` and `moved` of all others; otherwise the next undo would not find its songs.

**After remove and clear.** Each song goes behind the nearest earlier one that is still there:

```python
at = {tlid: index for index, tlid in enumerate(seen.ids)}
groups: list[tuple[int, list[TracklistId]]] = []
behind = 0
for index, tlid in enumerate(step.before):
    if tlid in at:
        behind = at[tlid] + 1
    elif tlid in step.removed:
        # One that was still to come comes after the song that plays now.
        place = behind if index < step.played else max(behind, seen.waiting)
        if groups and groups[-1][0] == place:
            groups[-1][1].append(tlid)
        else:
            groups.append((place, [tlid]))
# From the back, so that no place changes; of two at one place, the later first.
groups.reverse()
groups.sort(key=lambda group: group[0], reverse=True)
```

Then one `tracklist.add(tracks=..., at_position=place)` per group with `in_turn`; it returns the new entries in the same order. If `step.stopped` is set and nothing is current now, `playback.play(tlid=<its new id>)`. A removed current song therefore comes back as the next one. *Alternative:* jumping back to it; that would interrupt the song that everybody hears by now.

**After move:** `shift` behind the nearest earlier entry of `before` that is still in the queue.

**After shuffle.** Moving 1,000 songs back takes about 1,000 events. Instead, all songs after the current one are added again in the old order behind the old ones, which then go: two changes, 18 ms for 1,000 songs on the dev Mopidy.

```python
old = seen.entries[seen.after_current :]
rank = {tlid: index for index, tlid in enumerate(step.before)}
known = iter(sorted((e for e in old if e.tlid in rank), key=lambda e: rank[e.tlid]))
new = [next(known) if entry.tlid in rank else entry for entry in old]
if new == old:
    return None
adding = tracklist.add(tracks=[e.track for e in new], at_position=len(seen.entries))
# then: tracklist.remove({"tlid": [entry.tlid for entry in old]})
```

Songs that others added keep their places. Their ids change too, so `new_ids` holds all of `new`. Add before remove: if the second call fails, songs are double but not lost.

*Alternatives:* the browser keeps the removed songs and sends them back: then a page could add any track data. The server restores a copy of the whole queue: that would delete what others added.

## 3. Shared logic in the web core

- **`api/commands.ts`**: `postCommand` returns `{ result, undo: string | null }`; `undo` is parsed from a 200. **`core/commands.ts`**: `sendCommand` returns that; `runCommand` stays as a wrapper that resolves to a boolean.
- **`core/store.ts`**: `moves: { tlid, after: number | null, state: "held" | "waiting" | "sent" }[]` and `steps: { undo, text, moved?: number }[]`. Reset both wherever tests reset the store.
- **`core/queue.ts`**: `applyMoves(queue, moves)`, which applies them in order and skips one whose entries are gone, and `useQueue()`: the queue as the user has arranged it. Both `QueueList.tsx` read it instead of `player.queue`. `sameEntry` begins with `a === b ||`: during a drag, 1,000 rows are compared per step.
- **`core/queue-actions.ts`** is the one place that sends these commands; `add-keyboard-shortcuts` will call it too: `playEntry(tlid)`, `removeEntry(tlid)`, `shuffle()`, `clear()`, `toggleMode(mode)`, `stepMove(tlid, "first" | -1 | 1)`, `setMove(tlid, after, held)`, `dropHeldMove()`, and the hooks `useQueueTools()` and `useMode(mode)`. Each does nothing while its own command is pending or its button would be disabled. Command names: `play-<tlid>`, `remove-<tlid>`, `move-<tlid>`, `shuffle`, `clear`, `undo`, and the mode. `arrangeable(app)` lists the `tlid`s that can be moved: those after the current one, or all when `splitQueue` finds no order.
- **Moving.** `moves` holds the moves that the server may not show yet, in the order in which they were made. They are sent one by one in that order, whatever song they are for, so none is lost while core is busy.
  - `setMove` removes the held move, if there is one, and adds the new one at the end. It replaces the last move when that one is still `waiting` and of the same song, unless the new one is held: a cancelled drag would take the waiting one with it. *Not* an earlier one of the same song: when 5 was put behind 4 and then 4 is moved again, replacing the first move of 4 would send 5 to a wrong place.
  - A move goes from the list: when it is `held` and the drag is cancelled or the song disappears; when its command fails, at once; 1 s after its own answer, because the push that shows it comes just before or after it; and when its song is moved back by undo (below). Others stay, and still apply.
  - One command name per song, so that the failure of one move stays visible while the next is sent.
  - `after` for the first place is the current entry, or `null` when there is no order.
- **`core/undo.ts`**: `runStep(name, path, body, text, moved?)` sends a command and puts its step on a stack; the last one is offered. Texts: "Song removed", "Queue cleared", "Song moved", "Songs shuffled", without titles, so that every offer fits. A move of the entry that the last step has moved adds no step: the first one knows where it was. One timer drops all steps 20 s after the last one; `holdOffer(true)` stops it. `undo()` first drops all `moves` of the song in `step.moved`: otherwise they would hide for up to 1 s that it goes back. It drops its step also after a failure, which is explained.
- **`core/waits.ts`**: `useWaits(queue)` returns a `Map` from `tlid` to text. It starts with the rest of the current song (`positionAt`) and adds the lengths; the first song without a length is the last with a text. `minutes = Math.max(1, Math.round(ms / 60_000))`; up to 90 "in N min", above `in ${Math.round(minutes / 60)} h`. An interval of 10 s runs only while the times are known, and ticks once at its start: after random or single mode, the last tick can be minutes old. Rows get the text as a prop and compare it in their `memo`. With 1,000 songs and the slowed-down processor, neither a tick nor a new track took 50 ms.

## 4. Shared controls: `shared/QueueControls.tsx`

Behaviour and names; classes and icons come from the templates. All are `ControlButton`s, which get an optional `title`.

- `PlayEntry`: "Play <title>", around the drawing of every row but the current one. The badge on the drawing shows that it plays. The text of the row still opens the details; mark that button `data-details`, because it is no longer the first one. `focusEntry` in `Dialogs.tsx` looks for it.
- `RowActions`: "Remove <title>" (`data-remove`) and, when the state of the row is `next` or `plain`, "Move <title>" (`data-grip`, `touch-action: none`). A press on it, but not the click that ends a drag (section 5, point 8), shows in place of both: "Move <title> to the front", "earlier", "later" and "Done moving <title>". The focus goes to "earlier", and with Done back to "Move": use `flushSync`, then `focus()`. After each step a `role="status"` for screen readers says "3 of 12", and the row scrolls into view with `block: "nearest", behavior: "instant"`.
- **A row that goes** gives its focus to the next row's `data-remove`, else the previous one's, else the queue's heading. With `preventScroll`: the user may have scrolled elsewhere. Only if the row that goes could be seen, its heir is then scrolled into view with `block: "nearest"`, in a microtask, when the row is gone. Do it in the cleanup of a layout effect: there the row is still in the document, and `row.contains(document.activeElement)` still true.
- `QueueToolButtons`, `ModeButtons`: "Shuffle", "Clear"; "Repeat", "Random", "Single", "Consume" with `aria-pressed` and the titles "Start the queue again after the last song", "Play the songs in any order", "Stop after the current song", "Remove songs from the queue once they have played". `aria-label` names them, because small screens hide the words.
- **`Messages.tsx`** shows a connection problem, else a failed command, else the offer with the button "Undo". `onPointerEnter`, `onPointerLeave`, `onFocus` and `onBlur` hold the offer. When the button goes, for whatever reason, call `holdOffer(false)`: a removed element gets neither `blur` nor `pointerleave`, and the offer would never end. If it had the focus, the focus goes to the queue's heading.

## 5. Dragging: `shared/drag.ts`

About 150 lines with pointer events. **No library:** `@dnd-kit/core` 6.3.1 (MIT) has had no release for two years; its successor `@dnd-kit/react` 0.5.4 is not 1.0; `sortablejs` 1.15.7 (MIT) moves elements that React owns; `@atlaskit/pragmatic-drag-and-drop` 4.0.2 (Apache-2.0) builds on the browser's own drag and drop, where the browser and not the look draws the dragged card; `react-aria-components` 1.23.0 (Apache-2.0) brings a list component of its own. What is hard here, a list and a grid with rows of different heights and 1,000 entries, would be ours in any case.

1. `pointerdown` on the button remembers pointer and row; one drag at a time. From 6 px on it is a drag. `pointermove`, `pointerup` and `pointercancel` are on `window`, compared by `pointerId` and removed together with an `AbortController`.
2. The `<li>` stays in the list as the free place and gets `data-lifted`; its card (`data-card`) follows the pointer with `style.translate`. So nothing is measured in advance, and the order in the page is always the real one. The card stays inside the visible part of the list, whatever the pointer does: outside it would be cut off, or lie under what covers the list's end (Pour's dock, which the list's `padding-bottom` leaves room for). Only the free place follows the pointer everywhere. Where the page scrolls, the card also stays below the list's top, unless less of the list shows than the card is high.
3. In each animation frame: scroll, find the row under the pointer, move, then set `translate` from the row's new `getBoundingClientRect()`. Do the move with `flushSync(() => moveOnto(tlid, other))`, which holds the move with `setMove`, or the card is off its place for one frame.
4. The row under the pointer is the first of `document.elementsFromPoint(x, y)` with a `closest("[data-tlid]")` that is **not** the dragged row; its own card always lies on top. Clamp `y` into the visible part of the list.
5. Change places only when the new place would lie under the pointer. Otherwise rows of two heights change places in every frame:

   ```ts
   if (other.left !== own.left) return true; // Another column of the grid.
   return other.top > own.top
     ? y > other.bottom - own.height
     : y < other.top + own.height;
   ```

6. Within 56 px of the visible edge the list scrolls, up to 900 px per second at the edge, with `scrollBy({ top, behavior: "instant" })`. The scroller is the nearest parent with `overflow-y` auto or scroll, or the page. In Line the page scrolls and the dock covers its lower part: subtract the `scroll-padding-bottom` that the page already has.
7. `pointerup` sends the move. `pointercancel` and unmounting (somebody removed the song) drop it and send nothing.
8. A drag with the mouse ends in a click, one with a finger does not. So a flag that is set when the drag begins is cleared by every `pointerdown` and every click, and a click is ignored only when the flag was set **and** `event.detail !== 0`. A click by keyboard or screen reader has `detail` 0 and always opens the buttons.

With 1,000 songs and the processor slowed down four times, half of the frames took 17 ms, 95% at most 50 ms. Two people who dragged at the same time on the dev Mopidy, one per look, ended with the same queue, and so did both undos; a finger that started on the text or the drawing scrolled.

## 6. The two looks

Icons are the symbols of each concept's `index.html`: `i-x`, `i-move`, `i-up`, `i-down`, `i-check`, `i-repeat`, `i-random`, `i-single`, `i-consume`, and Line's `i-shuffle` and `i-trash`; "to the front" is `i-up` with a bar above. The frame's places keep their size.

| | Pour | Line |
| --- | --- | --- |
| Shuffle, Clear | words, 44 px high, 15 px bold; Shuffle with the random icon | wash boxes, 44 px high, radius 8, 14 px; icons from 1200 px on |
| Modes | four equal columns, gap 6, radius 16, icon 20 px above a 13 px word, on tint; on: paper on ink | the same with radius 8, icon 26 x 22 px, on wash; on: white on ink |
| Modes in landscape | icon only, 24 px | icon only |
| Modes on desktop | as on the phone | icon only below 1200 px, then a 20 px icon beside the word |
| Row, phone | next 88 px, current 80, played and random 68 | next and random 96 px, current 100, played 56 |
| Row in landscape | next 68 px, the wait beside the text; up to 339 px high all rows 52 | next and random 80 px, the wait beside the text; others as today |
| Row on desktop | as on the phone | cell 164 px, card 112 px: drawing 48 px and title (16/23 px, two lines) above, the wait left and the buttons right below |
| Play | the 48 px drawing with a 24 px ink badge at its lower right | the 44 px drawing with a 24 px white badge, ink ring |
| Buttons of a row | 44 px, round, remove and move side by side | 44 px, radius 8, remove above move; side by side in landscape and on desktop |
| Waiting time | 14 px bold, a 20 px line under the artist | the same |
| Move buttons | four in a row; below 560 px they take the place of the drawing too | below 560 px two rows of two in its place, otherwise one row; on desktop they take the place of the wait, and the arrows point left and right |
| Dragged | the row is tint, the card accent with ink, radius 22 | the station stays, the card is wash with a 2 px ink outline |

- The room for the waiting time is kept while it is hidden, so that a pause does not move the list.
- `[data-lifted]` needs `position: relative`, a `z-index` above the other rows and `content-visibility: visible`, or the card is cut off at the row.
- In random mode rows can be moved, so they need the room for both buttons: Line's stacked buttons do not fit into less than 88 px.
- With `content-visibility: auto`, change `contain-intrinsic-size` wherever the height of a row changes.
- In Line the waiting time is beside the text button, not in it, because on a wide screen it stands below the drawing, outside the button's box.
- Line's modes need 456 px from 1200 px on, so that each word and icon has 8 px on both sides.
- Hide the words of the modes with `display: none`. Words that are only hidden from sight fail the layout checks.
- Up to 339 px wide, Line hides the source badge in the rows; the colour of the line says it too.
- All classes go into `@layer components`.

| State | What both looks show |
| --- | --- |
| Connecting | tools and modes in their places, disabled; no list; the message plate says the rest |
| Empty queue | "The queue is empty"; Shuffle and Clear disabled; the modes work |
| Pending | the icon pulses after 0.4 s, the word where a button shows no icon; without motion only `aria-busy`. A moved song is already in its new place |
| Failed | the message plate; a moved song goes back |
| Disabled | 45% |
| Busy, reconnecting | last known queue and working controls, the waiting times run on; a press that fails is explained |
| Paused, random, single | no waiting times |

## 7. Failure modes

| Case | Outcome |
| --- | --- |
| Source slow | Only playing and removing the current song wait for it: the button pulses. Other commands wait in our lane, up to 15 s; the page and the stream do not |
| Source fails, is missing or cannot do it | The song is skipped by Mopidy or stays; undo works, because it needs no source |
| Core busy with another client | 504 after at most 15 s: "Mopidy could not do that." or "It may still happen." |
| Client leaves during a request | The command is still carried out (`api-requests`); its undo is lost with the page |
| Push connection lost | The status says so; commands still work, a moved song goes back after 1 s, and the snapshot after reconnecting shows the result |
| Two people change the queue at once | Entries are named by id, commands take turns, and one for an entry that is gone does nothing |
| Undo after others have changed the queue | Section 2: nothing of theirs is lost |
| Mopidy restarted | The history is empty: 404, "That did not work. Try again.", and the offer goes |
| Remove fails half way | The next song plays and the song is still in the queue. Nothing is lost |
| Empty or partial data | Empty queue, no current song, no length: sections 1, 3 and 6 |

## 8. With `add-search-ui`

- They own the commands that add songs and their handlers, in a file of their own. They use the same core lane and `CommandHandler`. Adding has no undo here: "Remove" is one press.
- We expect that they add entries only through core, so that ours see them. Undo then keeps their songs, wherever they put them.
- They can expect: the queue in the store as today, `player.queue`, for marking songs that are already queued; `useQueue()` only for showing it; an order in which the current song and those before it never change by our commands, except by Clear and Remove; and `postCommand`, which now also returns `undo`.
- Both touch `web.py` (routes), `core/commands.ts`, `core/store.ts` and `shared/Messages.tsx`. Whoever merges second rebases:
  - `runCommand` gets their fourth parameter `turn`, and hands it to `sendCommand(name, path, body, turn?)`, which awaits it between "pending" and sending. Its result stays a boolean. Moves have their own order and need no `turn`.
  - Their popup shows `Messages` too, and with it the offer to undo. The queue's heading is inert behind it, so there the focus goes to the popup's list instead.

## 9. Test support

`FakeAudio.pause_playback` must start a song that was chosen while paused, as GStreamer does; otherwise "keeps a pause" cannot be tested. With `self._pending_uri` set: `self.start_playback()`, then `AudioListener.send("state_changed", old_state=PlaybackState.PLAYING, new_state=PlaybackState.PAUSED, target_state=None)`.

One check changed: `layoutProblems` no longer asks what covers a text whose middle is less than 1 px above the lower edge of its list. The browser hit-tests whole pixels and can name what lies below that edge.

## Later

Left out on purpose; each gets the generic message or Mopidy's own behaviour: changes in the last seconds of a song (seeking to the current position made Mopidy choose the next song again, once); two people who remove neighbouring songs and undo in the same order get them back in swapped places; a dragged song that starts to play is still dragged until release; undoing the removal of the playing song starts it from the beginning and not at its old position; no undo for a command that was answered with a timeout but still happened; undo when the queue has become full (`core/max_tracklist_length`); another client (MPD, Iris) that changes the queue between our read and write; redo; a row that starts to play while its move buttons are open.
