"""Where the queue stands: the current entry, or the one that was heard last.

Mopidy forgets the current entry when the last song ends. It can also play one
that is no longer in the queue: a song that it had chosen before it was removed.
Both the page and every command ask here, so that they agree.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from functools import cached_property
from typing import Any

from mopidy.core import CoreProxy
from mopidy.models import TlTrack
from mopidy.types import PlaybackState, TracklistId

from .bridge import MopidyFuture, switched, then
from .place_file import PlaceFile


class Bookmark:
    """The entry up to which the queue was heard.

    Only the core lane's thread uses it, where nothing comes between what was
    read and what is concluded from it.
    """

    def __init__(self, file: PlaceFile | None = None) -> None:
        self._file = file
        self._kept = self._restored = file.load() if file else None
        self._at: TracklistId | None = None
        self._order: list[TracklistId] = []
        self.looks = 0  # How often a command has looked where the queue stands.
        self.queued: TracklistId | None = None  # The last current one in the queue.
        # Added behind the last song while that was playing. If Mopidy had looked
        # for a song to follow before that, it stops there.
        self.due: TracklistId | None = None
        self._shuffled = False  # `_at` was played by chance, wherever it stands.

    def see(
        self, entries: list[TlTrack], current: TracklistId | None, *, random: bool
    ) -> TracklistId | None:
        """Learn from what was just read, and return the entry if there is one."""
        if self._restored:
            # Mopidy restores its queue, with its ids, before anything asks here.
            # Without that the ids begin anew, but the queue is still empty.
            for entry in entries:
                if (entry.tlid, entry.track.uri) == self._restored:
                    self._at = entry.tlid
            self._restored = None
        heard = self._learn([entry.tlid for entry in entries], current, random=random)
        if self._file:
            uris = {entry.tlid: str(entry.track.uri) for entry in entries}
            place = None if heard is None else (int(heard), uris[heard])
            if place != self._kept:
                self._kept = place
                self._file.save(place)
        return heard

    def _learn(
        self, ids: list[TracklistId], current: TracklistId | None, *, random: bool
    ) -> TracklistId | None:
        before, self._order = self._order, ids
        there = set(ids)
        if current in there:
            self._at, self._shuffled = current, random
            self.queued = current
            return current
        if self._shuffled and current is None:
            # Every song has had its turn. After a removal, nothing is known.
            self._shuffled = False
            before = before if self._at in there else []
            self._at = before[-1] if before else None
        at = self._at
        if at is not None and at not in there:
            # The nearest one before it takes over.
            index = before.index(at) if at in before else 0
            earlier = reversed(before[:index])
            self._at = next((tlid for tlid in earlier if tlid in there), None)
        return self._at

    def move_on(self, tlid: TracklistId) -> None:
        """What was heard goes at least up to this entry."""
        order, at = self._order, self._at
        if tlid not in order:
            return
        if at is None or order.index(at) < order.index(tlid):
            self._at = tlid


@dataclass(frozen=True)
class Look:
    """What a command reads before it writes."""

    entries: list[TlTrack]
    current: TracklistId | None  # Not always in the queue.
    random: bool
    state: PlaybackState
    heard: TracklistId | None  # The current entry, or the last; see `Bookmark`.

    @cached_property
    def ids(self) -> list[TracklistId]:
        return [entry.tlid for entry in self.entries]

    @property
    def is_current_queued(self) -> bool:
        return self.current is not None and self.current == self.heard

    @property
    def after_current(self) -> int:
        """The index after the current entry, or after what was heard."""
        if self.heard is None or (self.random and not self.is_current_queued):
            return 0
        return self.ids.index(self.heard) + 1

    @property
    def waiting(self) -> int:
        """Where the songs begin that still wait."""
        return 0 if self.random else self.after_current

    @property
    def played(self) -> int:
        """So many entries at the start have been played."""
        return 0 if self.random else self.after_current - self.is_current_queued

    @property
    def follower(self) -> TracklistId | None:
        """The entry after the current one or after what was heard."""
        return next(iter(self.ids[self.after_current :]), None)

    @property
    def is_finished(self) -> bool:
        """Nothing plays or is paused, and no song waits that nobody has heard."""
        return self.current is None and self.heard == next(reversed(self.ids), None)


def look(
    core: CoreProxy, bookmark: Bookmark, *, acts: bool = True
) -> MopidyFuture[Look]:
    """Without `acts`, it does not count as something that somebody has done."""
    tracklist = core.tracklist
    playback = core.playback
    reads = tracklist.get_tl_tracks().join(
        playback.get_current_tlid(), tracklist.get_random(), playback.get_state()
    )

    def conclude(answers: Iterable[Any]) -> Look:
        bookmark.looks += acts
        entries, current, random, state = answers
        heard = bookmark.see(entries, current, random=random)
        return Look(entries, current, random, state, heard)

    return reads.map(conclude)


def note_due(bookmark: Bookmark, seen: Look, added: TracklistId) -> None:
    is_last = seen.is_current_queued and seen.follower is None and not seen.random
    if is_last and seen.state == PlaybackState.PLAYING:
        bookmark.due = added


def start_due(core: CoreProxy, bookmark: Bookmark) -> MopidyFuture[None]:
    """Go on with a song that was added too late for Mopidy, once."""

    def start(seen: Look, *, single: bool) -> MopidyFuture[None] | None:
        due = bookmark.due
        if due is None or seen.current is not None:
            return None
        bookmark.due = None
        # Only after an end by itself: a song that was removed leaves the state.
        if seen.state != PlaybackState.STOPPED:
            return None
        if single or seen.random or seen.follower != due:
            return None
        return switched(core, core.playback.play(tlid=due), None)

    return then(
        look(core, bookmark, acts=False),
        lambda seen: then(
            core.tracklist.get_single(), lambda single: start(seen, single=single)
        ),
    )


def pass_over(
    core: CoreProxy, bookmark: Bookmark, tlid: TracklistId
) -> MopidyFuture[None]:
    """Leave a song that plays although it was removed.

    Mopidy does not find it in the queue and would start with the first song
    after it. Without a song to follow, playback ends.
    """
    playback = core.playback
    tracklist = core.tracklist

    def end(_: None) -> MopidyFuture[None]:
        # A change, even of nothing, makes Mopidy forget a song that is gone.
        return tracklist.move(0, 1, 0)

    def leave(seen: Look, *, repeat: bool) -> MopidyFuture[None] | None:
        # Consume mode takes out a song that is started again, and it plays on.
        if seen.current != tlid or tlid in (*seen.ids, bookmark.queued):
            return None
        if not seen.ids or seen.random:
            return playback.next()
        target = seen.follower or (seen.ids[0] if repeat else None)
        if target is None:
            return then(playback.stop(), end)
        return switched(core, playback.play(tlid=target), tlid)

    return then(
        look(core, bookmark),
        lambda seen: then(
            tracklist.get_repeat(), lambda repeat: leave(seen, repeat=repeat)
        ),
    )


def leave_silent(core: CoreProxy, tlid: TracklistId) -> MopidyFuture[None]:
    """Go on from an entry that Mopidy says it plays, although nothing is heard."""
    playback = core.playback

    def follow(answers: Iterable[Any]) -> MopidyFuture[None] | None:
        current, state = answers
        if current != tlid or state != PlaybackState.PLAYING:
            return None
        # It goes past a broken song that Mopidy has chosen but could not start.
        return playback.next()

    return then(playback.get_current_tlid().join(playback.get_state()), follow)
