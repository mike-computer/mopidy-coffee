"""Goes on with the music when the stream of a song has broken.

Mopidy only stops the audio then. It does not name the song: that may be the
current one, or one that it has chosen to follow and that never became current.
"""

import asyncio
import logging
import random
import time
from collections.abc import Callable, Iterable
from typing import Any

from mopidy.core import CoreProxy
from mopidy.types import PlaybackState, TracklistId

from .bridge import ActorLane, MopidyFuture, MopidyTimeout, find_audio, switched, then
from .player_api import make_play

logger = logging.getLogger(__name__)

# After so many songs in a row the source or the network is to blame, and going on
# would only use up the queue.
GIVE_UP_AFTER = 5
# In a row means that the next one broke within this time.
IN_A_ROW = 60.0

CALL_LIMIT = 5.0

# A file that is missing is refused at once, and Mopidy goes on by itself. The next
# song is then heard within this time.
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
        self._audio_lane = ActorLane("audio-errors")
        self._clock = clock
        self._tasks: set[asyncio.Task[None]] = set()
        # From here on, only the core lane's thread uses it.
        self._row = 0
        self._last = 0.0
        self._tried: TracklistId | None = None  # What the last error led to.
        self._known: set[TracklistId] = set()

    def on_error(self) -> None:
        """Runs on the web server's event loop."""
        task = asyncio.create_task(self._go_on())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _go_on(self) -> None:
        await asyncio.sleep(SETTLE)
        if await self._is_heard():
            return
        while True:
            try:
                await self._core_lane.call(self._leave, CALL_LIMIT)
            except MopidyTimeout as timeout:
                if not timeout.sent:
                    continue  # Core is busy, and nobody else would go on.
            except Exception:
                logger.exception("Mopidy Coffee could not leave a broken song")
            return

    async def _is_heard(self) -> bool:
        audio = find_audio()
        if audio is None:
            return False
        try:
            return await self._audio_lane.call(audio.get_position, CALL_LIMIT) > 0
        except Exception:
            return False  # Then core is asked, which knows whether it plays.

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
        # Resuming starts a song anew whose connection was lost during a pause.
        # A song that breaks at its very start leaves the player stopped.
        if state == PlaybackState.PAUSED:
            return None
        now = self._clock()
        self._row = self._row + 1 if now - self._last < IN_A_ROW else 1
        self._last = now
        if single or self._row >= GIVE_UP_AFTER:
            self._row = 0
            return playback.stop()
        if shuffled and target is not None:
            # Mopidy strikes a song off its shuffled list only when it is heard, so
            # `next` would choose the broken one for ever.
            if target == self._tried:
                self._known.add(target)
            ids = {entry.tlid for entry in entries}
            self._known &= ids
            if target in self._known:
                others = sorted(ids - self._known - {current})
                if not others:
                    return playback.stop()
                self._tried = random.choice(others)
                change = playback.play(tlid=self._tried)
                return switched(self._core, change, current)
        self._tried = target
        # From the song that was chosen to follow, if there is one.
        change = playback.next()
        if target is None:
            return change
        return then(
            switched(self._core, change, current),
            # `next` leaves a stopped player stopped. Without a current song,
            # `play` would begin the queue anew.
            lambda _: then(
                playback.get_current_tlid(),
                lambda now: None if now is None else make_play(self._core),
            ),
        )
