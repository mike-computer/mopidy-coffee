"""The last known state of Mopidy, and what each client still has to be told.

Everything here runs on the web server's event loop. An event from Mopidy only
says which sections to read again; clients get whole sections, never the events.
"""

import asyncio
import logging
import time
from collections.abc import Callable, Iterable
from typing import Literal

from mopidy.core import CoreEvent, CoreProxy
from mopidy.types import PlaybackState, TracklistId

from . import __version__
from .bridge import ActorLane, MopidyTimeout, find_audio
from .state import Json, Playback, encode, encode_queue, follow_up, make_entry

logger = logging.getLogger(__name__)

type Section = Literal["playback", "mixer", "options", "queue"]

SECTIONS: tuple[Section, ...] = ("playback", "mixer", "options", "queue")

SECTIONS_BY_EVENT: dict[CoreEvent, tuple[Section, ...]] = {
    "track_playback_paused": ("playback",),
    "track_playback_resumed": ("playback",),
    "track_playback_started": ("playback",),
    "track_playback_ended": ("playback",),
    "playback_state_changed": ("playback",),
    "seeked": ("playback",),
    "stream_title_changed": ("playback",),
    "tracklist_changed": ("queue", "playback"),
    "options_changed": ("options",),
    "volume_changed": ("mixer",),
    "mute_changed": ("mixer",),
}

# Core waits for the mixer, so a mixer that hangs may block core only this often
# for each reason to read it.
MIXER_ATTEMPTS = 2

# Mopidy chooses the song that follows some seconds before the current one ends.
ENDING = 6_000  # ms


class Subscription:
    """One client: which parts of the state it has not been told yet."""

    def __init__(self, hub: "StateHub") -> None:
        self._hub = hub
        self._snapshot = True
        self._changed: set[Section | Literal["busy"]] = set()
        self._closed = False
        self._news = asyncio.Event()
        self._news.set()

    def mark(self, name: Section | Literal["busy"]) -> None:
        self._changed.add(name)
        self._news.set()

    def mark_snapshot(self) -> None:
        self._snapshot = True
        self._news.set()

    def close(self) -> None:
        self._closed = True
        self._news.set()
        self._hub.unsubscribe(self)

    async def next_message(self, max_silence: float) -> str | None:
        """Wait for news and return it, a ping after a silence, None when closed.

        The message is made from the state of this moment, however many changes
        have been marked since the last one.
        """
        try:
            await asyncio.wait_for(self._news.wait(), max_silence)
        except TimeoutError:
            return encode({"type": "ping"})
        if self._closed:
            return None
        self._news.clear()
        changed, self._changed = self._changed, set()
        snapshot, self._snapshot = self._snapshot, False
        return self._hub.make_snapshot() if snapshot else self._hub.make_update(changed)


class StateHub:
    def __init__(
        self,
        core: CoreProxy,
        core_lane: ActorLane,
        *,
        read_timeout: float = 5,
        position_timeout: float = 1,
        period: float = 5,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._core = core
        self._core_lane = core_lane
        self._audio_lane = ActorLane("audio")
        self._read_timeout = read_timeout
        self._position_timeout = position_timeout
        self._period = period
        self._clock = clock

        self._busy = False
        self._playback: Playback | None = None
        self._mixer: Json | None = None
        self._options: Json | None = None
        # As JSON text, because it can be long and every client gets the same.
        self._queue: str | None = None
        self._queue_version: int | None = None
        self._ids: list[TracklistId] = []
        self._heard: TracklistId | None = None

        self._subscriptions: set[Subscription] = set()
        self._timer: asyncio.TimerHandle | None = None
        # The sections to read, oldest first, and whether an event is the reason.
        self._dirty: dict[Section, bool] = {}
        self._refreshing: asyncio.Task[None] | None = None
        self._mixer_attempts = 0
        self._failing: set[Section] = set()

    def start(self) -> None:
        """Read everything for the first time."""
        self._request(SECTIONS, after_event=True)

    def on_core_event(self, event: CoreEvent | None) -> None:
        """Read what the event is about; None means that anything may be new."""
        sections = SECTIONS if event is None else SECTIONS_BY_EVENT.get(event, ())
        self._request(sections, after_event=True)

    def poll(self) -> None:
        """Read what core knows without asking anybody else.

        This corrects the position after buffering, notices that core does not
        answer, and replaces a listener that has stopped. Never the mixer: core
        waits for it, and it may hang together with the audio output.
        """
        self._request(("playback", "options", "queue"), after_event=False)

    def _poll_periodically(self) -> None:
        self.poll()
        self._schedule_poll()

    def _schedule_poll(self) -> None:
        loop = asyncio.get_running_loop()
        self._timer = loop.call_later(self._period, self._poll_periodically)

    # Clients

    @property
    def client_count(self) -> int:
        return len(self._subscriptions)

    def subscribe(self) -> Subscription:
        subscription = Subscription(self)
        if not self._subscriptions:
            # Nothing was read periodically while nobody was connected.
            self._request(SECTIONS, after_event=False)
            self._schedule_poll()
        self._subscriptions.add(subscription)
        return subscription

    def unsubscribe(self, subscription: Subscription) -> None:
        self._subscriptions.discard(subscription)
        if not self._subscriptions and self._timer:
            self._timer.cancel()

    def is_ending(self) -> bool:
        """Whether the current song is in its last seconds, from what is known."""
        playback = self._playback
        if playback is None or playback.state == PlaybackState.STOPPED:
            return False
        current = playback.current
        length: int | None = current["lengthMs"] if current else None
        if not length:
            return False
        return length - playback.position_at(self._clock()) < ENDING

    @property
    def heard(self) -> TracklistId | None:
        """The entry that is current or was the last one, if it is in the queue.

        Mopidy forgets it when the last song ends. Without it, everything that
        was heard would look like new, and be played again.
        """
        return self._heard

    def make_snapshot(self) -> str:
        state = self._encode_sections(SECTIONS) if self._is_complete() else "null"
        head = {"type": "snapshot", "version": __version__, "busy": self._busy}
        return f'{encode(head)[:-1]},"state":{state}}}'

    def make_update(self, changed: Iterable[Section | Literal["busy"]]) -> str:
        head: Json = {"type": "update"}
        if "busy" in changed:
            head["busy"] = self._busy
        sections = [name for name in SECTIONS if name in changed]
        if not sections:
            return encode(head)
        return f"{encode(head)[:-1]},{self._encode_sections(sections)[1:]}"

    def _encode_sections(self, sections: Iterable[Section]) -> str:
        texts = {
            "playback": lambda: encode(
                self._playback and self._playback.to_json(self._clock())
            ),
            "mixer": lambda: encode(self._mixer),
            "options": lambda: encode(self._options),
            "queue": lambda: self._queue,
        }
        return "{" + ",".join(f'"{name}":{texts[name]()}' for name in sections) + "}"

    def _is_complete(self) -> bool:
        known = (self._playback, self._mixer, self._options, self._queue)
        return None not in known

    # Reading

    def _request(self, sections: Iterable[Section], *, after_event: bool) -> None:
        if "mixer" in sections:
            self._mixer_attempts = 0
        for section in sections:
            self._mark_dirty(section, after_event=after_event)
        if self._dirty and self._refreshing is None:
            self._refreshing = asyncio.create_task(self._refresh())

    def _mark_dirty(self, section: Section, *, after_event: bool) -> None:
        self._dirty[section] = after_event or self._dirty.get(section, False)

    async def _refresh(self) -> None:
        """Read until nothing is dirty. What changes meanwhile is read again."""
        while self._dirty:
            section = next(iter(self._dirty))
            after_event = self._dirty.pop(section)
            was_complete = self._is_complete()
            changed = False
            try:
                changed = await self._read(section, after_event=after_event)
            except MopidyTimeout as timeout:
                self._set_busy(True)
                self._retry(section, after_event=after_event, sent=timeout.sent)
            except Exception:
                if section not in self._failing:
                    self._failing.add(section)
                    logger.exception("Mopidy Coffee could not read the %s", section)
            else:
                self._failing.discard(section)
                self._set_busy(False)

            if not self._is_complete():
                continue
            for subscription in self._subscriptions:
                if not was_complete:
                    subscription.mark_snapshot()
                elif changed:
                    subscription.mark(section)
        self._refreshing = None

    def _retry(self, section: Section, *, after_event: bool, sent: bool) -> None:
        """Read a section again after a timeout, or give up on the mixer.

        The retry waits in the lane, and is withdrawn if it times out there too.
        """
        if section == "mixer":
            self._mixer_attempts += sent
            if self._mixer_attempts >= MIXER_ATTEMPTS:
                if self._mixer is None:
                    self._mixer = {"volume": None, "mute": None}
                return
        self._mark_dirty(section, after_event=after_event)

    def _set_busy(self, busy: bool) -> None:
        if busy != self._busy:
            self._busy = busy
            for subscription in self._subscriptions:
                subscription.mark("busy")

    async def _read(self, section: Section, *, after_event: bool) -> bool:
        """Read a section and return whether it is new."""
        match section:
            case "playback":
                return await self._read_playback(after_event=after_event)
            case "mixer":
                mixer = self._core.mixer
                volume, mute = await self._core_lane.call(
                    lambda: mixer.get_volume().join(mixer.get_mute()),
                    self._read_timeout,
                )
                last, self._mixer = self._mixer, {"volume": volume, "mute": mute}
                return last != self._mixer
            case "options":
                return await self._read_options()
            case "queue":
                return await self._read_queue()

    async def _read_playback(self, *, after_event: bool) -> bool:
        playback = self._core.playback
        state, tl_track, stream_title = await self._core_lane.call(
            lambda: playback.get_state().join(
                playback.get_current_tl_track(), playback.get_stream_title()
            ),
            self._read_timeout,
        )
        # Mopidy may say that it plays without a song: for good when the current
        # one was removed and the next could not be started.
        if tl_track is None:
            state = PlaybackState.STOPPED
        else:
            self._heard = tl_track.tlid
        position = (
            None if state == PlaybackState.STOPPED else await self._read_position()
        )
        read = Playback(
            state=state,
            current=tl_track and make_entry(tl_track),
            stream_title=stream_title,
            position_ms=position or 0,
            sampled_at=self._clock(),
            heard=self._heard if tl_track is None else None,
        )
        last = self._playback
        self._playback = follow_up(
            last, read, sampled=position is not None, after_event=after_event
        )
        return self._playback is not last

    async def _read_position(self) -> int | None:
        """Ask the audio output, because core would wait for the track's backend."""
        audio = find_audio()
        if audio is None:
            return None
        try:
            return await self._audio_lane.call(
                audio.get_position, self._position_timeout
            )
        except Exception:
            # Without it the position just runs on from the last one.
            logger.debug("Could not read the position", exc_info=True)
            return None

    async def _read_options(self) -> bool:
        tracklist = self._core.tracklist
        repeat, random, single, consume = await self._core_lane.call(
            lambda: tracklist.get_repeat().join(
                tracklist.get_random(), tracklist.get_single(), tracklist.get_consume()
            ),
            self._read_timeout,
        )
        last = self._options
        self._options = {
            "repeat": repeat,
            "random": random,
            "single": single,
            "consume": consume,
        }
        return last != self._options

    async def _read_queue(self) -> bool:
        tracklist = self._core.tracklist
        # The version first: a change between the two calls then leads to one
        # read too many, and never to a queue that stays outdated.
        version = await self._core_lane.call(tracklist.get_version, self._read_timeout)
        if version == self._queue_version:
            return False
        tl_tracks = await self._core_lane.call(
            tracklist.get_tl_tracks, self._read_timeout
        )
        last = self._queue
        self._queue = await asyncio.to_thread(encode_queue, tl_tracks)
        self._queue_version = version
        self._follow_heard([tl_track.tlid for tl_track in tl_tracks])
        return last != self._queue

    def _follow_heard(self, ids: list[TracklistId]) -> None:
        """If the entry heard last is gone, the nearest one before it takes over."""
        before, self._ids = self._ids, ids
        if self._heard is None or self._heard in ids:
            return
        left = set(ids)
        earlier = before[: before.index(self._heard)] if self._heard in before else []
        self._heard = next((tlid for tlid in reversed(earlier) if tlid in left), None)
        self._mark_dirty("playback", after_event=False)
