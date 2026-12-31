"""The commands of the player: what `api/playback` and `api/mixer` do.

A function here sends what a command needs, as one lane call.
"""

import asyncio
import random
import time
from collections.abc import Callable, Iterable, Sequence
from contextlib import suppress
from dataclasses import dataclass
from typing import Any

from mopidy.core import CoreProxy
from mopidy.types import DurationMs, Percentage, PlaybackState, TracklistId

from .api import ApiError, CommandHandler, invalid, not_done
from .bookmark import Bookmark, Look, look
from .bridge import MopidyFuture, forget_change, in_turn, switched, then

# So long after the answer, the next song has started or never will.
STUCK_AFTER = 5.0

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


def go_pause(core: CoreProxy) -> MopidyFuture[None]:
    # A song that still loads must not start the music again if it breaks.
    forget_change()
    return core.playback.pause()


def other_than(ids: Sequence[TracklistId], tlid: TracklistId) -> TracklistId | None:
    """An entry by chance that is not `tlid`, or None if there is none."""
    others = [other for other in ids if other != tlid]
    return random.choice(others) if others else None


def go_play(core: CoreProxy, bookmark: Bookmark) -> MopidyFuture[int | None]:
    """Play. If a song behind what was heard did not start, the number of the look."""
    playback = core.playback

    def start(target: TracklistId | None) -> MopidyFuture[None]:
        # A plain `play()` would do nothing, ever, after a late pause.
        change = playback.play(tlid=target)
        return change if target is None else switched(core, change, None)

    def follow(seen: Look) -> MopidyFuture[int | None]:
        if seen.current is not None:
            return make_play(core).map(lambda _: None)
        if seen.heard is None or seen.random or seen.follower is None:
            first = next(iter(seen.ids), None)
            return then(
                core.tracklist.get_next_tlid(),
                # With repeat and consume, Mopidy names none for a single song.
                lambda target: start(target or first),
            ).map(lambda _: None)
        number = bookmark.looks
        return then(
            start(seen.follower),
            lambda _: playback.get_current_tlid().map(
                lambda now: number if now is None else None
            ),
        )

    return then(look(core, bookmark), follow)


def start_over(core: CoreProxy, bookmark: Bookmark, number: int) -> MopidyFuture[None]:
    """Play the first song: nothing behind what was heard can be played.

    Mopidy does not tell, and would try the same song again at each "play". Not
    if somebody has done something since that look.
    """
    playback = core.playback
    first = core.tracklist.get_next_tlid()

    def follow(answers: Iterable[TracklistId | None]) -> MopidyFuture[None] | None:
        target, current = answers
        if current is not None or target is None or bookmark.looks != number:
            return None
        return switched(core, playback.play(tlid=target), None)

    return then(first.join(playback.get_current_tlid()), follow)


def go_next(core: CoreProxy, left: int, last: LastLeft) -> MopidyFuture[None]:
    playback = core.playback

    def go_to(target: TracklistId) -> MopidyFuture[None]:
        change = then(playback.play(tlid=target), lambda _: note(last, left))
        # The same song again, where there is no other: no change is to come.
        return change if target == left else switched(core, change, TracklistId(left))

    def follow(answers: list[TracklistId | None]) -> MopidyFuture[None] | None:
        target, current = answers
        if current != left:
            return None  # Somebody else has already pressed it for this song.
        stuck = last.tlid == left and time.monotonic() - last.at > STUCK_AFTER
        if target is None or stuck:
            last.tlid = None
            change = playback.next()
            # Without a target the queue ends, and no song follows.
            if target not in (None, left):
                change = switched(core, change, TracklistId(left))
            # Mopidy's `next` keeps a pause, and `last` may be from long ago.
            return then(
                change,
                lambda _: then(
                    playback.get_current_tlid(),
                    # Without a current song playback has ended, and stays so.
                    lambda now: None if now is None else make_play(core),
                ),
            )
        if target != left:
            return go_to(target)
        # Random mode shuffles after every change of the queue, this song included.
        return then(
            core.tracklist.get_tl_tracks(),
            lambda entries: go_to(
                other_than([entry.tlid for entry in entries], TracklistId(left))
                or target
            ),
        )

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
            change = playback.play(tlid=target or current)
            # Without a previous song the current one starts again.
            return change if target is None else switched(core, change, current)
        # `play` would count the song as played, and consume mode remove it.
        return then(playback.previous(), lambda _: make_play(core))

    reads = [core.tracklist.get_previous_tlid, playback.get_current_tlid]
    return then(in_turn(reads), follow)


def set_volume(core: CoreProxy, volume: Percentage) -> MopidyFuture[bool]:
    """Set the volume and unmute. The result is whether all of it was done."""
    mixer = core.mixer

    def unmute(done: bool) -> MopidyFuture[bool] | bool:
        if not done:
            return False
        return then(
            mixer.get_mute(), lambda muted: mixer.set_mute(False) if muted else True
        )

    return then(mixer.set_volume(volume), unmute)


def note(last: LastLeft, left: int) -> None:
    if last.tlid != left:
        last.tlid, last.at = left, time.monotonic()


def read_int(
    body: dict[str, Any], field: str, low: int, high: int | None = None
) -> int:
    value = body.get(field)
    # Not `isinstance`: `true` is an `int` in Python.
    if type(value) is not int or value < low or (high is not None and value > high):
        limit = f"at least {low}" if high is None else f"from {low} to {high}"
        raise invalid(f"{field} must be a whole number {limit}.")
    return value


class PlaceHandler(CommandHandler):
    """A command that depends on where the queue stands."""

    def initialize(self, *, bookmark: Bookmark, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._bookmark = bookmark


class PlayHandler(PlaceHandler):
    async def post(self) -> None:
        self.read_body()
        number = await self.run_command(lambda core: go_play(core, self._bookmark))
        self.set_status(204)
        # Before the wait, or the page would ignore "pause" until then.
        await self.finish()
        if number is None:
            return
        # Not in the lane, where all others would wait too.
        await asyncio.sleep(STUCK_AFTER)
        with suppress(ApiError):  # Logged, and nobody waits for it.
            await self.run_command(
                lambda core: start_over(core, self._bookmark, number)
            )


class PauseHandler(CommandHandler):
    async def post(self) -> None:
        self.read_body()
        await self.run_command(go_pause)
        self.set_status(204)


class VolumeHandler(CommandHandler):
    async def post(self) -> None:
        volume = Percentage(read_int(self.read_body(), "volume", 0, 100))
        if not await self.run_command(lambda core: set_volume(core, volume)):
            raise not_done()
        self.set_status(204)


class MuteHandler(CommandHandler):
    async def post(self) -> None:
        mute = self.read_body().get("mute")
        if type(mute) is not bool:
            raise invalid("mute must be true or false.")
        if not await self.run_command(lambda core: core.mixer.set_mute(mute)):
            raise not_done()
        self.set_status(204)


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


class SeekHandler(CommandHandler):
    async def post(self) -> None:
        position = DurationMs(read_int(self.read_body(), "positionMs", 0))
        if not await self.run_command(lambda core: core.playback.seek(position)):
            raise not_done()
        self.set_status(204)
