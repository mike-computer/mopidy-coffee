"""Goes on with the music when the stream of a song has broken.

Mopidy only stops the audio then. It does not name the song: that may be the
current one, or one that it has chosen to follow and that never became current.
"""

import asyncio
import logging
import random
import time
from collections.abc import Callable, Coroutine, Iterable
from typing import Any

from mopidy.core import CoreProxy
from mopidy.types import PlaybackState, TracklistId

from .bridge import ActorLane, MopidyFuture, MopidyTimeout, is_leaving, switched, then
from .frontend import Sign

logger = logging.getLogger(__name__)

# After so many songs in a row the source or the network is to blame, and going on
# would only use up the queue.
GIVE_UP_AFTER = 5
# In a row means that the next one broke within this time.
IN_A_ROW = 60.0

CALL_LIMIT = 5.0

# An error and the refusal that belongs to it come within this time, in any order.
SETTLE = 0.3


class BrokenSongs:
    def __init__(
        self,
        core: CoreProxy,
        core_lane: ActorLane,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._core = core
        self._core_lane = core_lane
        self._clock = clock
        self._tasks: set[asyncio.Task[None]] = set()
        self._refusals: list[float] = []
        # From here on, only the core lane's thread uses it.
        self._row = 0
        self._last = 0.0
        self._tried: TracklistId | None = None  # What the last error led to.
        self._known: set[TracklistId] = set()

    def on_sign(self, sign: Sign, line: str) -> None:
        """Runs on the web server's event loop."""
        match sign:
            case "broken":
                self._start(self._go_on(self._clock()))
            case "refused":
                self._refusals.append(self._clock())
            case "unplayable":
                self._start(self._call(lambda: self._end_after(line)))

    def _start(self, work: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(work)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _go_on(self, since: float) -> None:
        await asyncio.sleep(SETTLE)
        # One refusal explains one error: the song after it may be broken as well.
        while self._refusals:
            if self._refusals.pop(0) >= since - SETTLE:
                return
        await self._call(self._leave)

    async def _call(self, send: Callable[[], MopidyFuture[None]]) -> None:
        while True:
            try:
                await self._core_lane.call(send, CALL_LIMIT)
            except MopidyTimeout as timeout:
                if not timeout.sent:
                    continue  # Core is busy, and nobody else would go on.
            except Exception:
                logger.exception("Mopidy Coffee could not leave a broken song")
            return

    def _end_after(self, line: str) -> MopidyFuture[None]:
        """End the music if this song was the last one.

        Mopidy's `next` does that, but its `play` with a song, which our commands
        send, then only gives up, and core says that the old song plays on.
        """
        tracklist = self._core.tracklist
        playback = self._core.playback
        reads = playback.get_current_tlid().join(
            tracklist.get_next_tlid(),
            tracklist.get_tl_tracks(),
            tracklist.get_random(),
            tracklist.get_repeat(),
        )

        def end(answers: Iterable[Any]) -> MopidyFuture[None] | None:
            current, target, entries, shuffled, repeat = answers
            if repeat or not is_leaving(current):
                return None
            if shuffled:
                is_last = target is None
            else:
                is_last = bool(entries) and line.endswith(f" {entries[-1].track.uri}")
            return playback.next() if is_last else None

        return then(reads, end)

    def _leave(self) -> MopidyFuture[None]:
        tracklist = self._core.tracklist
        playback = self._core.playback
        reads = playback.get_state().join(
            playback.get_current_tlid(),
            tracklist.get_next_tlid(),
            tracklist.get_tl_tracks(),
            tracklist.get_random(),
            tracklist.get_single(),
        )
        return then(reads, self._choose)

    def _choose(self, answers: Iterable[Any]) -> MopidyFuture[None] | None:
        state, current, target, entries, shuffled, single = answers
        playback = self._core.playback
        # Resuming starts a song anew whose connection was lost during a pause. But
        # core also says "paused" while a song loads that was chosen in a pause.
        if state == PlaybackState.PAUSED and not is_leaving(current):
            return None
        now = self._clock()
        in_a_row = now - self._last < IN_A_ROW
        self._row = self._row + 1 if in_a_row else 1
        self._last = now
        if in_a_row and self._tried is not None:
            self._known.add(self._tried)
        if single or self._row >= GIVE_UP_AFTER:
            self._row = 0
            return playback.stop()
        # Mopidy strikes a song off its shuffled list only when it is heard, so `next`
        # would choose the broken one for ever.
        if shuffled and target in self._known:
            others = [
                entry.tlid
                for entry in entries
                if entry.tlid not in self._known and entry.tlid != current
            ]
            if not others:
                return playback.stop()
            self._tried = random.choice(others)
            return switched(self._core, playback.play(tlid=self._tried), current)
        self._tried = target if shuffled else None

        def go(_: None) -> MopidyFuture[None]:
            # From the song that was chosen to follow, if there is one.
            change = playback.next()
            return change if target is None else switched(self._core, change, current)

        if state == PlaybackState.PLAYING:
            return go(None)
        # `next` keeps the state. In a stopped player, it would make the next song
        # current without a sound, and to play that counts as hearing it twice:
        # consume mode then removes it.
        return then(playback.set_state(PlaybackState.PLAYING), go)
