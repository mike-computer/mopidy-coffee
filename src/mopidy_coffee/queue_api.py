"""The commands of the queue: what `api/queue` and `api/options` do.

A function here sends what a command needs, as one lane call. Commands take
turns in the lane, so what one has read is still true when it writes, unless
another client comes between.
"""

import secrets
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial
from http import HTTPStatus
from typing import Any

from mopidy.core import CoreProxy
from mopidy.models import TlTrack, Track
from mopidy.types import PlaybackState, TracklistId

from .api import ApiError, CommandHandler, invalid
from .bookmark import Bookmark, Look, look, note_due
from .bridge import MopidyFuture, in_turn, switched, then
from .player_api import PlaceHandler, make_play, other_than, read_int

# So many steps can be undone, of all users together.
KEPT_STEPS = 100

MODES = ("repeat", "random", "single", "consume")

# The name of the step that a command has made, or None if it changed nothing.
type StepName = str | None


@dataclass
class Step:
    """What was, not what to do, so that it fits whatever the queue is by then.

    With `removed` it comes from remove or clear, with `moved` from a move, with
    `added` from adding a song again, with none of them from a shuffle.
    """

    before: list[TracklistId]
    played: int = 0  # So many entries at the start had been played.
    removed: dict[TracklistId, Track] = field(default_factory=dict)
    stopped: TracklistId | None = None  # Was playing, and nothing came after it.
    moved: TracklistId | None = None
    added: TracklistId | None = None
    heard: TracklistId | None = None  # With `removed`: how far the queue was heard.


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

    def get(self, name: str) -> Step | None:
        return self._steps.get(name)

    def finish(self, name: str, new_ids: dict[TracklistId, TracklistId]) -> None:
        """Forget an undone step, and name the songs that came back by new ids."""
        del self._steps[name]
        for step in self._steps.values():
            step.before = [new_ids.get(tlid, tlid) for tlid in step.before]
            if step.moved is not None:
                step.moved = new_ids.get(step.moved, step.moved)
            if step.added is not None:
                step.added = new_ids.get(step.added, step.added)
            if step.heard is not None:
                step.heard = new_ids.get(step.heard, step.heard)


def play(
    core: CoreProxy, bookmark: Bookmark, tlid: TracklistId, *, cuts_off: bool
) -> MopidyFuture[bool]:
    """Play an entry. False if that is not allowed.

    Without `cuts_off`, a song to come does not take the turn of the current one.
    """

    def follow(seen: Look) -> MopidyFuture[bool] | bool:
        # For an entry that is gone, Mopidy would start the current one again.
        if tlid not in seen.ids:
            return True
        if tlid == seen.current:
            return make_play(core).map(lambda _: True)

        def start(_: None = None) -> MopidyFuture[bool]:
            change = core.playback.play(tlid=tlid)
            return switched(core, change, seen.current).map(lambda _: True)

        if tlid not in seen.ids[seen.waiting :]:
            return start()
        is_on = seen.current is not None and seen.state != PlaybackState.STOPPED
        if is_on and not cuts_off:
            return False
        at = seen.ids.index(tlid)
        if seen.random or at == seen.after_current:
            return start()
        # The songs before it still wait, instead of counting as played.
        return then(core.tracklist.move(at, at + 1, seen.after_current), start)

    return then(look(core, bookmark), follow)


def add_again(
    core: CoreProxy, history: History, bookmark: Bookmark, tlid: TracklistId
) -> MopidyFuture[StepName]:
    """Put a copy of an entry at the end, and play it when the music has ended."""

    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        if tlid not in seen.ids:
            return None
        track = seen.entries[seen.ids.index(tlid)].track

        def finish(added: list[TlTrack]) -> MopidyFuture[StepName] | StepName:
            name = history.keep(Step(seen.ids, added=added[0].tlid))
            if not seen.is_finished:
                note_due(bookmark, seen, added[0].tlid)
                return name
            change = core.playback.play(tlid=added[0].tlid)
            return switched(core, change, None).map(lambda _: name)

        # `tracks` is deprecated, but `uris` would ask the source, inside core.
        return then(core.tracklist.add(tracks=[track]), finish)

    return then(look(core, bookmark), follow)


def remove(
    core: CoreProxy, history: History, bookmark: Bookmark, tlid: TracklistId
) -> MopidyFuture[StepName]:
    tracklist = core.tracklist
    playback = core.playback

    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        if tlid not in seen.ids:
            return None
        track = seen.entries[seen.ids.index(tlid)].track
        step = Step(seen.ids, seen.played, removed={tlid: track}, heard=seen.heard)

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
            # `next` keeps a pause.
            change = playback.play(tlid=target) if playing else playback.next()
            return switched(core, change, tlid)

        if tlid != seen.current:
            return take_out()
        # Leave the song first: without it, Mopidy would start the queue anew.
        leaving: MopidyFuture[None] = then(tracklist.get_next_tlid(), leave)
        return then(leaving, take_out)

    return then(look(core, bookmark), follow)


def clear(
    core: CoreProxy, history: History, bookmark: Bookmark, *, only_played: bool
) -> MopidyFuture[StepName]:
    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        removed = {
            entry.tlid: entry.track
            for entry in seen.entries[: seen.played if only_played else None]
            if entry.tlid != seen.current
        }
        if not removed:  # An empty list would remove every second song.
            return None
        step = Step(seen.ids, seen.played, removed=removed, heard=seen.heard)
        return history.kept(core.tracklist.remove({"tlid": list(removed)}), step)

    return then(look(core, bookmark), follow)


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
    bookmark: Bookmark,
    tlid: TracklistId,
    after: TracklistId | None,
) -> MopidyFuture[StepName]:
    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        change = shift(core, seen, tlid, after)
        if change is None:
            return None
        return history.kept(change, Step(seen.ids, moved=tlid))

    return then(look(core, bookmark), follow)


def shuffle(
    core: CoreProxy, history: History, bookmark: Bookmark
) -> MopidyFuture[StepName]:
    def follow(seen: Look) -> MopidyFuture[StepName] | None:
        if len(seen.entries) - seen.after_current < 2:
            return None
        change = core.tracklist.shuffle(seen.after_current, len(seen.entries))
        return history.kept(change, Step(seen.ids))

    return then(look(core, bookmark), follow)


def put_back(
    core: CoreProxy, seen: Look, step: Step
) -> MopidyFuture[dict[TracklistId, TracklistId]]:
    """Add the removed songs again, each behind the nearest earlier one still there."""
    at = {tlid: index for index, tlid in enumerate(seen.ids)}
    groups: list[tuple[int, list[TracklistId]]] = []
    behind = 0
    for index, tlid in enumerate(step.before):
        if tlid in at:
            # Not behind one that has been played since, before its turn.
            if index < step.played or at[tlid] >= seen.waiting:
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

    # `tracks` is deprecated, but `uris` would ask the source, inside core.
    adds = [
        partial(
            core.tracklist.add,
            tracks=[step.removed[tlid] for tlid in group],
            at_position=place,
        )
        for place, group in groups
    ]
    return in_turn(adds).map(
        lambda added: {
            old: new.tlid
            for (_, group), entries in zip(groups, added, strict=True)
            for old, new in zip(group, entries, strict=True)
        }
    )


def move_back(
    core: CoreProxy, seen: Look, step: Step, moved: TracklistId
) -> MopidyFuture[None] | None:
    earlier = step.before[: step.before.index(moved)]
    # Not behind one that has been played since, before its turn.
    waiting = seen.ids[seen.waiting :]
    after = next((tlid for tlid in reversed(earlier) if tlid in waiting), None)
    return shift(core, seen, moved, after)


def unshuffle(
    core: CoreProxy, seen: Look, step: Step
) -> MopidyFuture[dict[TracklistId, TracklistId]] | None:
    """Add the songs to come again in their old order, then remove them.

    Moving them back one by one would send an event for each. Add before remove:
    if the second call fails, songs are double but not lost.
    """
    old = seen.entries[seen.after_current :]
    rank = {tlid: index for index, tlid in enumerate(step.before)}
    known = iter(sorted((e for e in old if e.tlid in rank), key=lambda e: rank[e.tlid]))
    # Songs that others have added keep their places.
    new = [next(known) if entry.tlid in rank else entry for entry in old]
    if new == old:
        return None
    tracklist = core.tracklist
    adding = tracklist.add(
        tracks=[entry.track for entry in new], at_position=len(seen.entries)
    )

    def drop_old(added: list[TlTrack]) -> MopidyFuture[dict[TracklistId, TracklistId]]:
        new_ids = {was.tlid: now.tlid for was, now in zip(new, added, strict=True)}
        return tracklist.remove({"tlid": [entry.tlid for entry in old]}).map(
            lambda _: new_ids
        )

    return then(adding, drop_old)


def undo(
    core: CoreProxy, history: History, bookmark: Bookmark, name: str
) -> MopidyFuture[bool]:
    """Undo a step. The result is whether there was one of this name."""

    def follow(seen: Look) -> MopidyFuture[bool] | bool:
        step = history.get(name)
        if step is None:
            return False

        def finish(new_ids: dict[TracklistId, TracklistId] | None = None) -> bool:
            history.finish(name, new_ids or {})
            return True

        def remember(new_ids: dict[TracklistId, TracklistId]) -> MopidyFuture[bool]:
            """In a queue that has ended, what was heard is not new again."""

            def move_on(_: Look) -> bool:
                if step.heard is not None:
                    # Each of them: the last may have been removed by a later step.
                    end = step.before.index(step.heard) + 1
                    for tlid in step.before[:end]:
                        bookmark.move_on(new_ids.get(tlid, tlid))
                return True

            return look(core, bookmark).map(move_on)

        if step.removed:

            def restart(
                new_ids: dict[TracklistId, TracklistId],
            ) -> MopidyFuture[bool] | bool:
                finish(new_ids)
                if seen.current is not None:
                    return True
                if step.stopped is None:
                    return remember(new_ids)
                change = core.playback.play(tlid=new_ids[step.stopped])
                return switched(core, change, None).map(lambda _: True)

            return then(put_back(core, seen, step), restart)
        if step.moved is not None:
            moving = move_back(core, seen, step, step.moved)
            return finish() if moving is None else moving.map(lambda _: finish())
        if step.added is not None:
            # One that plays already stays: nobody wants the music cut off.
            if step.added not in seen.ids or step.added == seen.current:
                return finish()
            taking = core.tracklist.remove({"tlid": [step.added]})
            return taking.map(lambda _: finish())
        adding = unshuffle(core, seen, step)
        return finish() if adding is None else adding.map(finish)

    return then(look(core, bookmark), follow)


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


class QueuePlayHandler(PlaceHandler):
    def initialize(self, *, cuts_off: bool, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._cuts_off = cuts_off

    async def post(self) -> None:
        tlid = read_tlid(self.read_body())
        if not await self.run_command(
            lambda core: play(core, self._bookmark, tlid, cuts_off=self._cuts_off)
        ):
            raise ApiError(
                HTTPStatus.FORBIDDEN,
                "switched_off",
                "Songs wait for their turn here while another one is on.",
            )
        self.set_status(204)


class StepHandler(PlaceHandler):
    """A command that can be undone: it answers with the name of its step."""

    def initialize(  # ty: ignore[incompatible-method-override]
        self, *, history: History, **options: Any
    ) -> None:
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


class AgainHandler(StepHandler):
    async def post(self) -> None:
        tlid = read_tlid(self.read_body())
        await self.run_step(
            lambda core: add_again(core, self._history, self._bookmark, tlid)
        )


class RemoveHandler(StepHandler):
    async def post(self) -> None:
        tlid = read_tlid(self.read_body())
        await self.run_step(
            lambda core: remove(core, self._history, self._bookmark, tlid)
        )


class MoveHandler(StepHandler):
    async def post(self) -> None:
        body = self.read_body()
        tlid = read_tlid(body)
        if "after" not in body:
            raise invalid("after is needed: an entry, or null for the start.")
        after = None if body["after"] is None else read_tlid(body, "after")
        if after == tlid:
            raise invalid("after must not be the entry that is moved.")
        await self.run_step(
            lambda core: move(
                core, self._history, self._bookmark, tlid=tlid, after=after
            )
        )


class ClearHandler(StepHandler):
    async def post(self) -> None:
        body = self.read_body()
        only_played = "only" in body
        if only_played and body["only"] != "played":
            raise invalid('only must be "played", or be left out.')
        await self.run_step(
            lambda core: clear(
                core, self._history, self._bookmark, only_played=only_played
            )
        )


class ShuffleHandler(StepHandler):
    async def post(self) -> None:
        self.read_body()
        await self.run_step(lambda core: shuffle(core, self._history, self._bookmark))


class UndoHandler(StepHandler):
    async def post(self) -> None:
        name = self.read_body().get("undo")
        if not isinstance(name, str) or not name:
            raise invalid("undo must be the name of a step.")
        if not await self.run_command(
            lambda core: undo(core, self._history, self._bookmark, name)
        ):
            raise ApiError(
                HTTPStatus.NOT_FOUND,
                "unknown_undo",
                "There is no step of this name to undo.",
            )
        self.set_status(204)


class OptionsHandler(CommandHandler):
    async def post(self) -> None:
        body = self.read_body()
        if not body or any(
            name not in MODES or type(value) is not bool for name, value in body.items()
        ):
            raise invalid(f"Give some of {', '.join(MODES)}, each true or false.")
        await self.run_command(lambda core: set_modes(core, body))
        self.set_status(204)
