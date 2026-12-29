# Design

## Context

`CommandHandler`, `ActorLane`, the pushed state, `runCommand`, the message plate and the empty places `progress`, `transport` and `volume` exist. This change fills them. Everything below was tried in a throwaway prototype: on the fakes, on the dev Mopidy (4.0.5) and in Chromium.

Keep it to normal use. What is left out is listed under "Later"; do not add it.

## 1. API

All are `POST`, take a JSON object and answer 204. They share the checks of `api-requests` (403, 413, 415).

| `<path>/api/...` | Body | Calls |
| --- | --- | --- |
| `playback/play` | `{}` | see below |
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

**One request is one lane call** with the default limit of 15 s. A limit includes the time a call waits in the lane, so shorter limits for parts of a request would fail behind somebody's slow song. For calls that depend on an answer, `bridge.py` gets a helper beside `in_turn`:

```python
def then[T, U](
    first: MopidyFuture[T], follow: Callable[[T], MopidyFuture[U] | U]
) -> MopidyFuture[U]:
    """A call and what follows from its answer, as one lane call.

    `follow` runs in the lane's thread. It returns the next call or the result.
    """

    def run(answer: T) -> U:
        result = follow(answer)
        return result.get() if isinstance(result, pykka.Future) else result

    return first.map(run)
```

**Next and previous.** The request names the entry it leaves, and the server compares it with the current one. `player_api.py`:

```python
STUCK_AFTER = 5.0  # So long after the answer, the next song has started or never will.

type Go = Callable[[CoreProxy, int, LastLeft], MopidyFuture[None]]

@dataclass
class LastLeft:
    """The entry that was left last, and when Mopidy had answered."""

    tlid: int | None = None
    at: float = 0.0

def make_play(core: CoreProxy) -> MopidyFuture[None]:
    """Play the current song, unless it plays: Mopidy would start it again."""
    playback = core.playback
    return then(
        playback.get_state(),
        lambda state: None if state == PlaybackState.PLAYING else playback.play(),
    )


def go_next(core: CoreProxy, left: int, last: LastLeft) -> MopidyFuture[None]:
    playback = core.playback

    def follow(answers: list[TracklistId | None]) -> MopidyFuture[None] | None:
        target, current = answers
        if current != left:
            return None  # Somebody else has already pressed it for this song.
        stuck = last.tlid == left and time.monotonic() - last.at > STUCK_AFTER
        if target is None or stuck:
            last.tlid = None
            # Mopidy's `next` keeps a pause, and `last` may be from long ago.
            return then(
                playback.next(),
                lambda _: then(
                    playback.get_current_tlid(),
                    # Without a current song playback has ended, and stays so.
                    lambda now: None if now is None else make_play(core),
                ),
            )
        return then(playback.play(tlid=target), lambda _: note(last, left))

    # The target first: a change in between must not skip one song more.
    reads = [core.tracklist.get_next_tlid, playback.get_current_tlid]
    return then(in_turn(reads), follow)


def go_back(core: CoreProxy, left: int, last: LastLeft) -> MopidyFuture[None]:
    playback = core.playback

    def follow(answers: list[TracklistId | None]) -> MopidyFuture[None] | None:
        target, current = answers
        if current != left:
            return None
        last.tlid = None
        if target != current:
            return playback.play(tlid=target or current)
        # `play` would count the song as played, and consume mode remove it.
        return then(playback.previous(), lambda _: make_play(core))

    reads = [core.tracklist.get_previous_tlid, playback.get_current_tlid]
    return then(in_turn(reads), follow)


def note(last: LastLeft, left: int) -> None:
    if last.tlid != left:
        last.tlid, last.at = left, time.monotonic()

class LeaveHandler(CommandHandler):
    """Next and previous: `go` leaves the entry that the request names."""

    def initialize(self, *, go: Go, last: LastLeft, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._go = go
        self._last = last

    async def post(self) -> None:
        left = read_int(self.read_body(), "tlid", 1)
        await self.run_command(lambda core: self._go(core, left, self._last))
        self.set_status(204)
```

`web.py` creates one `LastLeft()` and gives it to both routes, with `go_next` and `go_back` as `go`. Only the lane's thread uses it, so it needs no lock.

- **Why `play(target)` and not `next()`:** `next()` starts from the song that is already pending. While a slow song has not started, and in the last seconds of every song, it therefore skips two. `play(target)` names the same song twice.
- **`next()` when stuck:** if the last song cannot be played, Mopidy reports the old song as playing, without sound, and `target` stays the dead song on every press. The first press on the same entry more than 5 s after the answer then ends playback. The note of that entry can be old (the same entry is current again with repeat, or because of another client), and `next()` keeps a pause, so a song that is current afterwards is started. If a song needs longer than that to start, this press skips one more song.
- `target` is `None` at the last song: `next()` ends playback, no song is current and the queue stays. At the first song, previous starts it again.
- With consume, random or repeat on, the previous song is the current one. `previous()` starts it again and keeps it in the queue, but stays paused, hence `make_play`.
- Both start to play, also from pause, as in the concepts.
- **Limit:** a press after the page already shows the new song means the new song. The comparison covers presses that cross, not a slow finger. *Alternative:* a time window on the server; it would also swallow somebody who skips twice on purpose.

**Play** reads `first` (`get_next_tlid`) and `current` the same way. Without a current song: `play(tlid=first)`; a plain `play()` would do nothing, ever, after a pause that arrived just after the last song. With one: nothing if `get_state()` is `playing`, because Mopidy would start the song again when two people press play; otherwise `play()`.

**Volume:** `then(set_volume(volume), ...)`: if done, `get_mute()`, and if muted `set_mute(False)`. The result is whether all of it was done.

**Pitfalls.** `true` is an `int` in Python: check `type(value) is int`. `LeaveHandler.initialize` needs the ignore comment, as Tornado passes route options that way. Wrap values as `DurationMs(...)` and `Percentage(...)` from `mopidy.types`, or ty complains. `invalid()` moves from `search_api.py` to `api.py`, where `run_command`'s 502 becomes a small `not_done()` for the three `False` answers.

**Waiting.** Every wait is `run_command`, in the thread of the core lane, so never on the IOLoop. `make_routes` creates one `ActorLane("core")` and gives it to `StateHub` and to the commands; a second lane would queue behind the first inside core. The 15 s are below the browser's 20 s. `play`, `next` and `seek` make core wait for the song's backend, as in every Mopidy client. Only other core calls wait then, not the page.

The answer only says that Mopidy has done it. What the page shows comes by push, as for everybody else. **One change there:** `follow_up` in `state.py` drops position changes of up to 1000 ms, so one arrow key step would be undone on the page. With `after_event` it pushes any difference: a step on a paused song from 10.8 s to 11 s moves it by only 200 ms.

## 2. Shared logic in the web core

**`core/player.ts`** is the one place that sends these commands; `add-keyboard-shortcuts` will call it too.

- `playOrPause()`, `next()`, `previous()`, `toggleMute()`. Each does nothing while its own command is pending (`store.getState().commands[name]?.status === "pending"`; a failed command has a status too), and next and previous also without a current song. Command names: `play`, `next`, `previous`, `mute`, `volume`, `seek`.
- `setVolume(value, {held, send})`, `setPosition(ms, {held, send})`, `dropVolume()`, `dropPosition()` for the sliders.
- Hooks for the templates: `useTransport()` and `useMute()` return the props of the buttons, `useVolume()` returns `{volume, muted}`, and `useProgress()` returns `{position, lengthMs, canSeek}`. The last two put the user's wish in front of the server's value. While a volume is wished, `muted` is false, because setting it unmutes.

**Wishes.** What the user has set on a slider and the server does not show yet: `wishes: { volume: Wish | null; position: (Wish & { tlid: number }) | null }` in `AppState`, with `Wish = { value: number; held: boolean }`. `held` means under the finger. `core/wishes.ts` has one `createWish(name, { send, isReached })` with `set(wish, { send })` and `drop()`, used twice:

1. One request at a time. While one is under way only the newest value is kept, and sent next. Starts are at least 100 ms apart. Commands of one control therefore never overtake each other.
2. A wish that is not held goes when the server shows it, when its command fails, or 1 s after the last answer. While a request is under way it stays.
3. "The server shows it": the volume is equal and not muted. The position is within 1.5 s **and** arrived (`playbackReceivedAt`) after the request was sent, or another song is current. Without the second condition a one-second step counts as reached at once, and quick arrow keys lose steps.
4. In `set`, start the sending before writing the wish to the store. Otherwise the store's subscriber sees a wish that is not under way, and drops it.
5. A position belongs to the song at the start of the drag, and counts only while that song is current: `useProgress` ignores it otherwise, and on release it is dropped and not sent.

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
- **A drag that ends where it began** fires no `change`, only `pointerdown`, `input`, `pointerup`, and would hold the slider for ever. So listen for `pointerup` on `window`, wait one task (`setTimeout`), and if `change` has not ended the drag by then, release it with the last `input` value. A press without any `input` sends nothing.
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
| Volume row on desktop | 208 px wide, from 1440 px on 238 px, gaps of 4 px: the slider is 124 or 154 px | the 340 px column of the transport |
| Dock in landscape | - | the position gets at least 120 px and shares the rest with the volume; below 640 px the buttons are 48, 56, 48 px and the position is 120 px |
| Focus ring of the position | inwards, so that it leaves the times free | the same |
| Nothing is playing | - | the words start at the logo's edge, without the cover's column |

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
| Backend slow | The button pulses, more presses are ignored. Other commands wait in our lane, up to 15 s; the page and the state stream do not |
| Backend fails or cannot do it | 502, "That did not work. Try again."; no logic of its own |
| Core busy with another client | 504 after at most 15 s: "Mopidy could not do that." or "It may still happen." |
| Client leaves during a request | The command is still carried out (`api-requests`) |
| Push connection lost | The status says so; commands still work, and the snapshot after reconnecting shows the result |
| Two people press next or play | One song is skipped; the song is not started again (section 1) |
| The last song cannot be played | Pressing next again after 5 s ends playback (section 1) |
| Two people move the volume | Everybody keeps their own value while dragging; the last command wins and everybody ends up with it |
| Empty or partial data | No song, no length, no mixer: section 4 |

## 6. Test support

`tests/fakes.py`: `Controls.mute` with `get_mute` and `set_mute` (which calls `trigger_mute_changed`), and `Controls.holds_start`: `FakeAudio.start_playback` then keeps the URI, and `FakeMopidy.start_held_song()` sends its `stream_changed`. `FakePlayback.translate_uri` returns `None` for `fake:dead`, a song that cannot be played. `running_server` starts no listener; a test that waits for a push needs `CoffeeFrontend.start(config={}, core=mopidy.core)`, as in `test_frontend.py`.

## Later

Left out on purpose; each gets the generic message or Mopidy's own behaviour: backends that cannot seek (Mopidy may then start the next song at the wanted position), slow or refusing mixers, waiting until a slow song is heard, "previous" restarting a song after some seconds, "previous" past a song that cannot be played (it cannot go back beyond it), a song that ends at the moment of a seek, and other special combinations of repeat, random, single and consume.
