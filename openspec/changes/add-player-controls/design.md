# Design

## Context

`CommandHandler`, `ActorLane`, the pushed state, `runCommand`, the message plate and the empty places `progress`, `transport` and `volume` exist. This change fills them. Everything below was tried in a throwaway prototype, on real actors with the fakes, on the dev Mopidy (4.0.5) and in Chromium.

Keep it to normal use. What is left out is listed under "Later"; do not add it.

## 1. API

All are `POST`, take a JSON object and answer 204. They share the checks of `api-requests` (403, 413, 415).

| `<path>/api/...` | Body | Calls |
| --- | --- | --- |
| `playback/play` | `{}` | `playback.play(tlid=None if current else first)`, see below |
| `playback/pause` | `{}` | `playback.pause()` |
| `playback/next` | `{"tlid": 7}` | see below |
| `playback/previous` | `{"tlid": 7}` | see below |
| `playback/seek` | `{"positionMs": 70000}`, 0 or more | `playback.seek(time_position)` |
| `mixer/volume` | `{"volume": 65}`, 0 to 100 | `mixer.set_volume(volume)`; then, if `mixer.get_mute()` is true, `mixer.set_mute(False)` |
| `mixer/mute` | `{"mute": true}` | `mixer.set_mute(mute)` |

| Failure | Answer |
| --- | --- |
| Missing or invalid value | 400 `invalid_request` |
| Mopidy raises, or `seek`, `set_volume` or `set_mute` returns `False` | 502 `mopidy_error` |
| No answer in time | 504 `mopidy_timeout` with `sent` |

**Next and previous.** The request names the entry it leaves; the server compares it once:

```python
class NextHandler(CommandHandler):
    async def post(self) -> None:
        left = read_int(self.read_body(), "tlid", 1)
        target, current = await self.run_command(
            lambda core: in_turn(
                [core.tracklist.get_next_tlid, core.playback.get_current_tlid]
            ),
            max_wait=5,
        )
        # Otherwise somebody else has already pressed it for this song.
        if current == left:
            await self.run_command(
                lambda core: (
                    core.playback.play(tlid=target) if target else core.playback.next()
                ),
                max_wait=10,
            )
        self.set_status(204)
```

- **Not `core.playback.next()` when there is a target.** Until the next song really starts, core still reports the old one as current, for seconds on a slow source. A second `next()` then skips two songs. `play(tlid=target)` names the same target twice, so one song is skipped. The target is read before the current entry: in the other order a change in between would skip one song too many.
- `target` is `None` at the last song. Then `next()` ends playback and clears the current song; the queue stays.
- `PreviousHandler` is the same with `get_previous_tlid` and `play(tlid=target or current)`: the first song starts again. Mopidy's own `previous()` would stop there.
- Both start to play, also from pause, as in the concepts.
- **Limit:** a press after the page already shows the new song means the new song. The comparison covers presses that cross, not a slow finger. *Alternative:* a time window on the server; it would also swallow somebody who skips twice on purpose.

**Play** reads `first` (`get_next_tlid`) and `current` like next does, with the same limits, and names the first song when none is current. A plain `play()` would leave the page stuck: a pause that arrives just after the last song leaves Mopidy "paused" without a song, and `play()` then does nothing, ever.

**Pitfalls.** `true` is an `int` in Python: check `type(value) is int`. Wrap values as `DurationMs(...)` and `Percentage(...)` from `mopidy.types`, or ty complains. `invalid()` moves from `search_api.py` to `api.py`, where `run_command`'s 502 becomes a small `not_done()` for the three `False` answers.

**Waiting.** Every wait is `run_command`, in the thread of the core lane, so never on the IOLoop. `make_routes` creates one `ActorLane("core")` and gives it to `StateHub` and to the commands; a second lane would queue behind the first inside core. The limits of one request add up to 15 s (5 + 10 for play, next and previous, 3 x 5 for the volume), below the browser's 20 s. `play`, `next` and `seek` make core wait for the song's backend, as in every Mopidy client. Only other core calls wait then, not the page.

The answer only says that Mopidy has done it. What the page shows comes by push, as for everybody else (1 to 12 ms after the answer on the dev Mopidy).

## 2. Shared logic in the web core

**`core/player.ts`** is the one place that sends these commands; `add-keyboard-shortcuts` will call it too.

- `playOrPause()`, `next()`, `previous()`, `toggleMute()`. Each does nothing while its own command is pending (`store.getState().commands[name]?.status`), and next and previous also without a current song. Command names: `play`, `next`, `previous`, `mute`, `volume`, `seek`.
- `setVolume(value, {held, send})`, `setPosition(ms, {held, send})`, `dropVolume()`, `dropPosition()` for the sliders.
- Hooks for the templates: `useTransport()` and `useMute()` return the props of the buttons, `useVolume()` returns `{volume, muted}`, and `useProgress()` returns `{position, lengthMs, canSeek}`. The last two put the user's wish in front of the server's value. While a volume is wished, `muted` is false, because setting it unmutes.

**Wishes.** What the user has set on a slider and the server does not show yet: `wishes: { volume: Wish | null; position: (Wish & { tlid: number }) | null }` in `AppState`, with `Wish = { value: number; held: boolean }`. `held` means under the finger. `core/wishes.ts` has one `createWish(name, { send, isReached })` with `set(wish, { send })` and `drop()`, used twice:

1. One request at a time. While one is under way only the newest value is kept, and sent next. Starts are at least 100 ms apart. Commands of one control therefore never overtake each other.
2. A wish that is not held goes when the server shows it, when its command fails, or 1 s after the last answer. While a request is under way it stays.
3. "The server shows it": the volume is equal and not muted. The position is within 1.5 s **and** arrived (`playbackReceivedAt`) after the request was sent, or another song is current. Without the second condition a one-second step counts as reached at once, and quick arrow keys lose steps.
4. In `set`, start the sending before writing the wish to the store. Otherwise the store's subscriber sees a wish that is not under way, and drops it.
5. A position belongs to the song at the start of the drag. If that is no longer current on release, drop it and send nothing.

*Alternative:* local state in the slider. The elapsed time next to it and the keyboard shortcuts need the same value.

**`core/position.ts`**: take `positionAt(playback, receivedAt, now)` out of `usePosition` for rule 3, and add `spokenTime(seconds)`: "35 seconds", "1 minute 35", "1 hour 2 minutes 5".

## 3. Shared controls: `shared/Controls.tsx`

They have behaviour and names, and take a `className`; all looks are in the templates.

**`ControlButton`** is a `button` with `aria-label`, `aria-busy` while pending and `aria-pressed` for mute. It uses `aria-disabled` instead of `disabled`, so that the focus is not lost when the last song ends.

**`SeekSlider` and `VolumeSlider`** wrap one `Slider`: a native `input type="range"`. It brings touch, mouse, keyboard (arrows one step, Page keys 10%, Home, End) and the screen reader role. *Alternative:* an own slider would have to rebuild all of that; the native one can be styled enough for both looks.

- The song position is in whole seconds: `max = floor(lengthMs / 1000)`, step 1.
- `aria-valuetext`: "1 minute 35 of 3 minutes 48", "No length"; "40", "40, muted", "Not available".
- `style={{"--f": value / max}}` (0 when `max` is 0) lets the CSS fill the track up to the middle of the thumb: `calc(var(--f) * (100% - var(--thumb)) + var(--thumb) / 2)`.
- React's `onChange` is the browser's `input`: the value while it moves, `held: true`. The end of a drag and every key step is the browser's `change`, which needs `addEventListener` in an effect: `held: false, send: true`. Only the volume also sends while it moves.
- **Scrolling:** `touch-action: pan-y`. A finger that goes down on the track fires `input` with the value there at once, so the first `input` after `pointerdown` is shown but not sent. When the page scrolls, the browser fires `pointercancel` and **then `change`**: on `pointercancel` drop the wish, and ignore everything until the next `pointerdown` or `keydown`.
- Drop the wish when the slider is unmounted.
- `disabled` when it cannot be used: the position without a length, without a current song or stopped; the volume when it is `null`.

## 4. The two looks

`Transport.tsx`, `Volume.tsx` and `Progress.tsx` keep their `data-slot` elements and only place shared controls. The icons are the symbols `i-play`, `i-pause`, `i-next`, `i-prev`, `i-vol` and `i-mute` of each concept's `index.html`, in the template's `icons.tsx`. The frame's places keep their size, except where noted.

| | Pour | Line |
| --- | --- | --- |
| Buttons, phone | 60, 80, 60 px, centred; play is the accent-coloured blob, 68 px where the place is 68 px high | 56, 60, 56 px, from the left; play is white with ink |
| Buttons, desktop | 52, 72, 52 px, from the left | 64, 92, 64 px, spread over the place |
| Open queue on small screens | no "previous", 48 x 52 px buttons | the dock stays as it is |
| Progress | slider 44 px high (38 px on desktop), times below it | time, slider, length in one row with fixed time columns (62 px, desktop 92 px) |
| Progress in landscape | the same | times **below** the slider, place 62 px high: beside it, the train would have no way to go |
| Track | 8 px, accent on ink-lift with a 1.5 px inset outline | 12 px, full tone on half tone with a 2 px inset outline in full tone |
| Thumb | 24 px dot | position: the train, 52 x 28 px, white outline around ink; volume: 28 px white knob, ink ring |
| Volume row | 48 px mute, slider, 28 px number | 44 px mute, slider, 34 px number |

- **Contrast:** the half tone of Line has only 2.2 to 3.2 against the sign, and Pour's ink-lift 1.6 to 1.8 against the ink. So the outline marks the track: in Line full tone (5.3 and more), in Pour the new variable `--pour-rail`, `mix(tint, ink, 0.5)` in `schemes.ts` (3.2 and more), with the pair `[rail, ink, 3]` in its table. Use `box-shadow: inset`: an `outline` is painted over the thumb.
- Style `::-webkit-slider-runnable-track` and `-thumb`, and `::-moz-range-track`, `-progress` and `-thumb` in separate rules. A browser drops a whole rule with a selector it does not know.
- Do not call the thumb `line-train`; the queue's train has that class. Define all classes in `@layer components`, or ESLint rejects them. A negative margin goes on the place, not on the button, or the button lies outside its place.

| State | What both looks show |
| --- | --- |
| Connecting | everything in its place, disabled; the message plate says the rest |
| Pending | the icon pulses after 0.4 s, so a quick answer shows nothing; without motion, no pulse, only `aria-busy` |
| Failed | the message plate ("No answer from Mopidy. It may still happen."); sliders return to the real value |
| Busy, reconnecting | last known values and working controls; a press that fails is explained |
| Nothing playing, empty queue | the buttons at 45%; the position without a thumb |
| Stream without a length | elapsed time, no length, the slider disabled without a thumb |
| Muted | crossed icon, "Off", the thumb stays at its volume, the track is not filled |
| No mixer | mute and slider disabled, "–" |

## 5. Failure modes

| Case | Outcome |
| --- | --- |
| Backend slow | The button pulses, more presses are ignored. Other core commands wait in our lane, the page and the state stream do not |
| Backend fails or cannot do it | 502, "That did not work. Try again."; no logic of its own |
| Core busy with another client | 504 after at most 15 s: "Mopidy could not do that." or "It may still happen." |
| Client leaves during a request | The command is still carried out (`api-requests`) |
| Push connection lost | The status says so; commands still work, and the snapshot after reconnecting shows the result |
| Two people press next | Section 1 |
| Two people move the volume | Everybody keeps their own value while dragging; the last command wins and everybody ends up with it |
| Empty or partial data | No song, no length, no mixer: section 4 |

## 6. Test support

`tests/fakes.py`: `Controls.mute` with `get_mute` and `set_mute` (which calls `trigger_mute_changed`), and `Controls.holds_start`: `FakeAudio.start_playback` then keeps the URI, and `FakeMopidy.start_held_song()` sends its `stream_changed`. `running_server` starts no listener; a test that waits for a push needs `CoffeeFrontend.start(config={}, core=mopidy.core)`, as in `test_frontend.py`.

## Later

Left out on purpose; each gets the generic message or Mopidy's own behaviour: backends that cannot seek (Mopidy may then start the next song at the wanted position), slow or refusing mixers, waiting until a slow song is heard, "previous" restarting a song after some seconds, a song that ends at the moment of a seek, and special combinations of repeat, random, single and consume.
