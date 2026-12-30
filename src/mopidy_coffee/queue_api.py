"""The commands of the queue: what `api/queue` and `api/options` do.

A function here sends what a command needs, as one lane call. Commands take
turns in the lane, so what one has read is still true when it writes, unless
another client comes between.
"""

import secrets
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cached_property, partial
from typing import Any

from mopidy.core import CoreProxy
from mopidy.models import TlTrack, Track
from mopidy.types import PlaybackState, TracklistId

from .api import CommandHandler, invalid
from .bridge import MopidyFuture, in_turn, then
from .player_api import make_play, other_than, read_int

# So many steps can be undone, of all users together.
KEPT_STEPS = 100

MODES = ("repeat", "random", "single", "consume")

# The name of the step that a command has made, or None if it changed nothing.
type StepName = str | None


@dataclass(frozen=True)
class Look:
    """What a command reads before it writes."""

    entries: list[TlTrack]
    current: TracklistId | None
    random: bool
    state: PlaybackState

    @cached_property
    def ids(self) -> list[TracklistId]:
        return [entry.tlid for entry in self.entries]

    @property
    def after_current(self) -> int:
        """The index after the current entry, 0 without one."""
        return 0 if self.current is None else self.ids.index(self.current) + 1

    @property
    def waiting(self) -> int:
        """Where the songs begin that still wait."""
        return 0 if self.random else self.after_current

    @property
    def played(self) -> int:
        """So many entries at the start have been played."""
        return 0 if self.random else max(self.after_current - 1, 0)


@dataclass
class Step:
    """What was, not what to do, so that it fits whatever the queue is by then.

    With `removed` it comes from remove or clear, else from a move or a shuffle.
    """

    before: list[TracklistId]
    played: int = 0  # So many entries at the start had been played.
    removed: dict[TracklistId, Track] = field(default_factory=dict)
    stopped: TracklistId | None = None  # Was playing, and nothing came after it.


class History:
    """The steps that can be undone. Only the core lane's thread uses it."""

    def __init__(self) -> None:
        self._steps: dict[str, Step] = {}

    def keep(self, step: Step) -> str:
        # Not a number: after a restart it could name somebody else's step.
        name = secrets.token_hex(8)
        self._steps[name] = step
        if len(self._steps) > KEPT_STEPS:
            del self._steps[next(iter(self._steps))]
        return name

    def kept(self, change: MopidyFuture[Any], step: Step) -> MopidyFuture[StepName]:
        """Keep the step, but only when its change is done."""
        return change.map(lambda _: self.keep(step))


def look(core: CoreProxy) -> MopidyFuture[Look]:
    tracklist = core.tracklist
    playback = core.playback
    reads = tracklist.get_tl_tracks().join(
        playback.get_current_tlid(), tracklist.get_random(), playback.get_state()
    )
    return reads.map(lambda answers: Look(*answers))


def play(core: CoreProxy, tlid: TracklistId) -> MopidyFuture[None]:
    def follow(seen: Look) -> MopidyFuture[None] | None:
        # For an entry that is gone, Mopidy would start the current one again.
        if tlid not in seen.ids:
            return None
        if tlid == seen.current:
            return make_play(core)
        return core.playback.play(tlid=tlid)

    return then(look(core), follow)


def remove(
    core: CoreProxy, history: History, tlid: TracklistId
) -> MopidyFuture[StepName]:
    tracklist = core.tracklist
    playback = core.playback

    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        if tlid not in seen.ids:
            return None
        track = seen.entries[seen.ids.index(tlid)].track
        step = Step(seen.ids, seen.played, removed={tlid: track})

        def take_out(_: None = None) -> MopidyFuture[StepName]:
            return history.kept(tracklist.remove({"tlid": [tlid]}), step)

        def leave(target: TracklistId | None) -> MopidyFuture[None]:
            playing = seen.state == PlaybackState.PLAYING
            if target == tlid and playing:
                # Only random mode names it again while there are others.
                target = other_than(seen.ids, tlid) or target
            if target is None or target == tlid:
                step.stopped = tlid if playing else None
                return playback.stop()
            if playing:
                return playback.play(tlid=target)
            return playback.next()  # Keeps a pause.

        if tlid != seen.current:
            return take_out()
        # Leave the song first: without it, Mopidy would start the queue anew.
        leaving: MopidyFuture[None] = then(tracklist.get_next_tlid(), leave)
        return then(leaving, take_out)

    return then(look(core), follow)


def clear(core: CoreProxy, history: History) -> MopidyFuture[StepName]:
    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        removed = {
            entry.tlid: entry.track
            for entry in seen.entries
            if entry.tlid != seen.current
        }
        if not removed:  # An empty list would remove every second song.
            return None
        step = Step(seen.ids, seen.played, removed=removed)
        return history.kept(core.tracklist.remove({"tlid": list(removed)}), step)

    return then(look(core), follow)


def shift(
    core: CoreProxy, seen: Look, tlid: TracklistId, after: TracklistId | None
) -> MopidyFuture[None] | None:
    """Put a song to come behind `after`, or first; None if nothing changes."""
    if tlid not in seen.ids[seen.waiting :]:
        return None
    if after is not None and after not in seen.ids:
        return None
    at = seen.ids.index(tlid)
    others = [other for other in seen.ids if other != tlid]
    to = 0 if after is None else others.index(after) + 1
    to = max(to, seen.waiting)  # Never among the played ones.
    if to == at:
        return None
    return core.tracklist.move(at, at + 1, to)


def move(
    core: CoreProxy,
    history: History,
    tlid: TracklistId,
    after: TracklistId | None,
) -> MopidyFuture[StepName]:
    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        change = shift(core, seen, tlid, after)
        if change is None:
            return None
        return history.kept(change, Step(seen.ids))

    return then(look(core), follow)


def shuffle(core: CoreProxy, history: History) -> MopidyFuture[StepName]:
    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        if len(seen.entries) - seen.after_current < 2:
            return None
        change = core.tracklist.shuffle(seen.after_current, len(seen.entries))
        return history.kept(change, Step(seen.ids))

    return then(look(core), follow)


def set_modes(core: CoreProxy, modes: dict[str, bool]) -> MopidyFuture[list[None]]:
    tracklist = core.tracklist
    setters: dict[str, Callable[[bool], MopidyFuture[None]]] = {
        "repeat": tracklist.set_repeat,
        "random": tracklist.set_random,
        "single": tracklist.set_single,
        "consume": tracklist.set_consume,
    }
    return in_turn([partial(setters[name], value) for name, value in modes.items()])


def read_tlid(body: dict[str, Any], name: str = "tlid") -> TracklistId:
    return TracklistId(read_int(body, name, 1))


class QueuePlayHandler(CommandHandler):
    async def post(self) -> None:
        tlid = read_tlid(self.read_body())
        await self.run_command(lambda core: play(core, tlid))
        self.set_status(204)


class StepHandler(CommandHandler):
    """A command that can be undone: it answers with the name of its step."""

    def initialize(self, *, history: History, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._history = history

    async def run_step(
        self, send: Callable[[CoreProxy], MopidyFuture[StepName]]
    ) -> None:
        name = await self.run_command(send)
        if name is None:
            self.set_status(204)
        else:
            self.write({"undo": name})


class RemoveHandler(StepHandler):
    async def post(self) -> None:
        tlid = read_tlid(self.read_body())
        await self.run_step(lambda core: remove(core, self._history, tlid))


class MoveHandler(StepHandler):
    async def post(self) -> None:
        body = self.read_body()
        tlid = read_tlid(body)
        if "after" not in body:
            raise invalid("after is needed: an entry, or null for the start.")
        after = None if body["after"] is None else read_tlid(body, "after")
        if after == tlid:
            raise invalid("after must not be the entry that is moved.")
        await self.run_step(lambda core: move(core, self._history, tlid, after))


class ClearHandler(StepHandler):
    async def post(self) -> None:
        self.read_body()
        await self.run_step(lambda core: clear(core, self._history))


class ShuffleHandler(StepHandler):
    async def post(self) -> None:
        self.read_body()
        await self.run_step(lambda core: shuffle(core, self._history))


class OptionsHandler(CommandHandler):
    async def post(self) -> None:
        body = self.read_body()
        if not body or any(
            name not in MODES or type(value) is not bool for name, value in body.items()
        ):
            raise invalid(f"Give some of {', '.join(MODES)}, each true or false.")
        await self.run_command(lambda core: set_modes(core, body))
        self.set_status(204)
