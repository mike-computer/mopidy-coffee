"""The commands of the player: what `api/playback` and `api/mixer` do.

A function here sends what a command needs, as one lane call.
"""

import random
import time
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from mopidy.core import CoreProxy
from mopidy.types import DurationMs, Percentage, PlaybackState, TracklistId

from .api import CommandHandler, invalid, not_done
from .bridge import MopidyFuture, in_turn, switched, then
from .hub import StateHub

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


def other_than(ids: Sequence[TracklistId], tlid: TracklistId) -> TracklistId | None:
    """An entry by chance that is not `tlid`, or None if there is none."""
    others = [other for other in ids if other != tlid]
    return random.choice(others) if others else None


def first_to_come(
    core: CoreProxy, heard: TracklistId | None
) -> MopidyFuture[TracklistId | None]:
    """What to play without a current song: what follows `heard`, else the first."""
    tracklist = core.tracklist

    def choose(answers: Iterable[Any]) -> TracklistId | None:
        first, random_mode, entries = answers
        ids = [entry.tlid for entry in entries]
        if random_mode or heard not in ids:
            return first
        return next(iter(ids[ids.index(heard) + 1 :]), first)

    return (
        tracklist.get_next_tlid()
        .join(tracklist.get_random(), tracklist.get_tl_tracks())
        .map(choose)
    )


def go_play(core: CoreProxy, heard: TracklistId | None = None) -> MopidyFuture[None]:
    playback = core.playback

    def follow(answers: list[TracklistId | None]) -> MopidyFuture[None] | None:
        first, current = answers
        if current is None:
            # A plain `play()` would do nothing, ever, after a late pause.
            change = playback.play(tlid=first)
            return change if first is None else switched(core, change, None)
        return make_play(core)

    reads = [lambda: first_to_come(core, heard), playback.get_current_tlid]
    return then(in_turn(reads), follow)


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


class PlayHandler(CommandHandler):
    def initialize(self, *, hub: StateHub, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._hub = hub

    async def post(self) -> None:
        self.read_body()
        heard = self._hub.heard
        await self.run_command(lambda core: go_play(core, heard))
        self.set_status(204)


class PauseHandler(CommandHandler):
    async def post(self) -> None:
        self.read_body()
        await self.run_command(lambda core: core.playback.pause())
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
