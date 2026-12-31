"""A real Core with small fake actors around it, and a guaranteed clean-up."""

import asyncio
import functools
import logging
import threading
import time
from collections.abc import Awaitable, Callable, Generator, Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory
from types import ModuleType
from typing import Any, ClassVar, cast
from unittest import mock

import pykka
from mopidy import backend
from mopidy.audio import Audio, AudioListener, AudioProxy
from mopidy.config import Config
from mopidy.core import Core, CoreProxy
from mopidy.mixer import MixerActor, MixerProxy
from mopidy.models import SearchResult, Track
from mopidy.types import (
    DurationMs,
    Percentage,
    PlaybackState,
    Uri,
    UriScheme,
)
from pykka.messages import ProxyCall

# Longer than anything may take, and shorter than pytest's own limit.
LIMIT = 10


def in_event_loop[**P](test: Callable[P, Awaitable[None]]) -> Callable[P, None]:
    """Run an async test in a fresh event loop, for at most LIMIT seconds."""

    @functools.wraps(test)
    def run(*args: P.args, **kwargs: P.kwargs) -> None:
        async def limited() -> None:
            async with asyncio.timeout(LIMIT):
                await test(*args, **kwargs)

        asyncio.run(limited())

    return run


def parsed(uri: str, **fields: object) -> Track:
    """A song as Mopidy parses it from JSON, with `__model__` in it and in its
    artist and album: what core's saved queue and mopidy-youtube's cache give.
    `Track.replace` fails for such a song.
    """
    return Track.model_validate(
        {
            "__model__": "Track",
            "uri": uri,
            "name": f"Title of {uri}",
            "artists": [{"__model__": "Artist", "name": "Ann"}],
            "album": {"__model__": "Album", "uri": "parsed:album", "name": "Blue"},
            "length": 1000,
            **fields,
        }
    )


class Gate:
    """A door in an actor's way. While it is closed, the actor stands still."""

    def __init__(self) -> None:
        self._open = threading.Event()
        self._open.set()
        self._reached = threading.Event()

    def close(self) -> None:
        self._reached.clear()
        self._open.clear()

    def open(self) -> None:
        self._open.set()

    def pass_through(self) -> None:
        self._reached.set()
        self._open.wait()

    def wait_until_reached(self) -> None:
        """Wait until an actor has come to the gate since it was closed."""
        assert self._reached.wait(LIMIT), "no actor came to the gate"


@contextmanager
def limit_in_hand(module: ModuleType, name: str) -> Generator[Callable[[], None]]:
    """Let the time limit `module.name` run out when the test says so.

    A short limit would race the call that the test means to be too slow: on a
    busy machine it runs out before the call is even sent.
    """
    never = 3600.0  # Also marks the timeouts that are meant.
    started: list[tuple[asyncio.AbstractEventLoop, asyncio.Timeout]] = []
    timeout = asyncio.timeout

    def noting(delay: float | None) -> asyncio.Timeout:
        limit = timeout(delay)
        if delay == never:
            started.append((asyncio.get_running_loop(), limit))
        return limit

    def run_out() -> None:
        assert started, "no such limit has been started"
        for loop, limit in started:
            loop.call_soon_threadsafe(limit.reschedule, 0)  # Long ago.

    with (
        mock.patch.object(module, name, never),
        mock.patch.object(asyncio, "timeout", noting),
    ):
        yield run_out


@dataclass
class Controls:
    """What a test sets and sees of the fake actors."""

    search_gate: Gate = field(default_factory=Gate)
    audio_gate: Gate = field(default_factory=Gate)
    mixer_gate: Gate = field(default_factory=Gate)
    tracks: dict[str, Track] = field(default_factory=dict)
    searches: list[str] = field(default_factory=list)
    # What the backends were asked to do, in the order in which they did it.
    backend_calls: list[str] = field(default_factory=list)
    translate_delay: float = 0
    # Set when a backend is asked to start a song.
    translating: threading.Event = field(default_factory=threading.Event)
    # A started song makes no sound until `FakeMopidy.start_held_song()`.
    holds_start: bool = False
    held_uri: str | None = None
    # Set when such a song has been started.
    held: threading.Event = field(default_factory=threading.Event)
    # Songs whose stream breaks before anything is heard.
    broken: set[str] = field(default_factory=set)
    missing: set[str] = field(default_factory=set)  # Files that are not there.
    position_ms: int = 0
    volume: int | None = 50
    mute: bool = False
    mixer_reads: int = 0
    mixer_delay: float = 0


class FakeLibrary(backend.LibraryProvider):
    def __init__(self, backend: "FakeBackend", controls: Controls) -> None:
        super().__init__(backend)
        self._controls = controls

    def lookup(self, uri: Uri) -> list[Track]:
        return [self._controls.tracks.get(uri, Track(uri=uri, name=uri))]

    def search(
        self, query: Any, uris: Iterable[Uri] | None = None, exact: bool = False
    ) -> SearchResult:
        [text] = query["any"]
        if text == "fail":
            raise LookupError(text)
        self._controls.searches.append(text)
        self._controls.backend_calls.append(text)
        if text.startswith("slow"):
            self._controls.search_gate.pass_through()
        return SearchResult(uri=Uri(f"fake:search:{text}"))


class FakePlayback(backend.PlaybackProvider):
    def __init__(
        self, audio: AudioProxy, backend: "FakeBackend", controls: Controls
    ) -> None:
        super().__init__(audio, backend)
        self._controls = controls

    def translate_uri(self, uri: Uri) -> Uri | None:
        self._controls.backend_calls.append("translate")
        self._controls.translating.set()
        time.sleep(self._controls.translate_delay)
        # A song that cannot be played.
        return None if uri == "fake:dead" else uri

    def play(self) -> bool:
        self._controls.backend_calls.append("play")
        return super().play()


class FakeBackend(backend.BackendActor):
    """Answers at once, except for searches that start with "slow" or "fail"."""

    uri_schemes: ClassVar = [UriScheme("fake")]

    def __init__(self, controls: Controls, audio: AudioProxy | None) -> None:
        super().__init__()
        self.library = FakeLibrary(self, controls)
        if audio:
            self.playback = FakePlayback(audio, self, controls)


class OtherBackend(FakeBackend):
    uri_schemes: ClassVar = [UriScheme("other")]


class LibraryBackend(backend.BackendActor):
    """A backend with a library of the test's choice, under its own scheme."""

    def __init__(self, scheme: str, library: type[backend.LibraryProvider]) -> None:
        super().__init__()
        # As mopidy-tidal does; the type says that it belongs to the class.
        vars(self)["uri_schemes"] = [UriScheme(scheme)]
        self.library = library(self)


def report_broken_stream() -> None:
    """All that Mopidy's audio does, apart from stopping without a word to core."""
    logging.getLogger("mopidy.audio.gst").error("GStreamer error: Forbidden")


class FakeAudio(pykka.ThreadingActor, Audio):
    """Reports each change to core as Mopidy's GStreamer audio does."""

    def __init__(self, controls: Controls) -> None:
        super().__init__()
        self._controls = controls
        self._pending_uri: str | None = None
        self._has_stopped = False  # By itself, because of a broken stream.

    def get_position(self) -> DurationMs:
        self._controls.audio_gate.pass_through()
        if self._controls.position_ms < 0:
            raise RuntimeError("the audio output is broken")
        return DurationMs(self._controls.position_ms)

    def set_position(self, position: DurationMs) -> bool:
        self._controls.position_ms = position
        AudioListener.send("position_changed", position=position)
        return True

    def set_source_setup_callback(self, callback: Any) -> None:
        pass

    def prepare_change(self) -> bool:
        return True

    def set_uri(self, uri: str, live_stream: bool = False, download: bool = False):
        self._pending_uri = uri

    def start_playback(self) -> bool:
        if self._pending_uri in self._controls.missing:
            # GStreamer refuses it at once, and core goes on by itself.
            self._pending_uri = None
            report_broken_stream()
            logging.getLogger("mopidy.audio._gst").warning(
                "Setting GStreamer state to %s failed", "GST_STATE_PLAYING"
            )
            return False
        if self._pending_uri in self._controls.broken:
            self._pending_uri = None
            self._has_stopped = True
            report_broken_stream()
        elif self._pending_uri and self._controls.holds_start:
            self._controls.held_uri = self._pending_uri
            self._pending_uri = None
            self._controls.held.set()
        elif self._pending_uri:
            self._controls.position_ms = 0
            self._has_stopped = False
            AudioListener.send("stream_changed", uri=self._pending_uri)
            self._pending_uri = None
        return True

    def pause_playback(self) -> bool:
        if self._pending_uri:
            # A song that was chosen while paused: GStreamer starts it, paused.
            self.start_playback()
            AudioListener.send(
                "state_changed",
                old_state=PlaybackState.PLAYING,
                new_state=PlaybackState.PAUSED,
                target_state=None,
            )
        return True

    def stop_playback(self) -> bool:
        if not self._has_stopped:
            AudioListener.send("stream_changed", uri=None)
        return True


class FakeMixer(MixerActor):
    name = "fake"

    def __init__(self, controls: Controls) -> None:
        super().__init__()
        self._controls = controls

    def get_volume(self) -> Percentage | None:
        self._controls.mixer_reads += 1
        self._controls.mixer_gate.pass_through()
        if self._controls.mixer_delay:
            time.sleep(self._controls.mixer_delay)
        volume = self._controls.volume
        return None if volume is None else Percentage(volume)

    def set_volume(self, volume: Percentage) -> bool:
        self._controls.volume = volume
        self.trigger_volume_changed(volume)
        return True

    def get_mute(self) -> bool | None:
        return self._controls.mute

    def set_mute(self, mute: bool) -> bool:
        self._controls.mute = mute
        self.trigger_mute_changed(mute)
        return True


@dataclass
class FakeMopidy:
    core: CoreProxy
    controls: Controls
    backend: backend.BackendProxy
    other_backend: backend.BackendProxy
    library_backends: dict[str, backend.BackendProxy] = field(default_factory=dict)

    def block_core(self) -> None:
        """Let another client's slow search block core, until it is unblocked."""
        self.controls.search_gate.close()
        self.core.library.search({"any": ["slow"]})
        self.controls.search_gate.wait_until_reached()

    def unblock_core(self) -> None:
        self.controls.search_gate.open()

    def add(self, *uris: str) -> list[int]:
        added = self.core.tracklist.add(uris=[Uri(uri) for uri in uris])
        return [tl_track.tlid for tl_track in added.get(timeout=LIMIT)]

    def start_held_song(self) -> None:
        """Let the song that was started last be heard, as GStreamer does."""
        uri = self.controls.held_uri
        assert uri, "no song has been started"
        self.controls.held_uri = None
        self.controls.position_ms = 0
        AudioListener.send("stream_changed", uri=Uri(uri))

    @contextmanager
    def loading_slowly(self, seconds: float = 0.2) -> Generator[None]:
        """The song that is started in here is heard only `seconds` later."""
        self.controls.holds_start = True
        self.controls.held.clear()

        def load() -> None:
            assert self.controls.held.wait(LIMIT), "no song has been started"
            time.sleep(seconds)  # How long the source takes; nothing waits for it.
            self.controls.holds_start = False
            self.start_held_song()

        with ThreadPoolExecutor(1) as source:
            loaded = source.submit(load)
            yield
            loaded.result()

    def choose_next(self) -> None:
        """What Mopidy does some seconds before the current song ends."""
        call = ProxyCall(
            attr_path=("playback", "_on_about_to_finish"), args=(), kwargs={}
        )
        self.core.actor_ref.ask(call, timeout=LIMIT)

    def end_of_queue(self) -> None:
        """The current song has ended, and nothing was chosen to follow it."""
        AudioListener.send("reached_end_of_stream")

    def play(self) -> None:
        """Play the first track, and wait until core has reported it."""
        self.core.playback.play().get(timeout=LIMIT)
        # The audio actor has told core by now, so core knows when it answers.
        assert self.core.playback.get_state().get(timeout=LIMIT) == "playing"


@contextmanager
def running_mopidy(
    *,
    audio: bool = True,
    mixer: bool = True,
    libraries: Mapping[str, type[backend.LibraryProvider]] | None = None,
) -> Generator[FakeMopidy]:
    """`libraries` maps a URI scheme to the library of one more backend for it."""
    controls = Controls()
    with TemporaryDirectory() as directory:
        config = Config(
            {"core": {"data_dir": Path(directory), "max_tracklist_length": 10_000}}
        )
        try:
            audio_proxy = (
                cast(AudioProxy, FakeAudio.start(controls).proxy()) if audio else None
            )
            mixer_proxy = (
                cast(MixerProxy, FakeMixer.start(controls).proxy()) if mixer else None
            )
            backends = [
                cast(backend.BackendProxy, actor.start(controls, audio_proxy).proxy())
                for actor in (FakeBackend, OtherBackend)
            ]
            library_backends = {
                scheme: cast(
                    backend.BackendProxy, LibraryBackend.start(scheme, library).proxy()
                )
                for scheme, library in (libraries or {}).items()
            }
            core = Core.start(
                config,
                mixer=mixer_proxy,
                backends=[*backends, *library_backends.values()],
                audio=audio_proxy,
            )
            yield FakeMopidy(
                cast(CoreProxy, core.proxy()),
                controls,
                *backends,
                library_backends=library_backends,
            )
        finally:
            for gate in (
                controls.search_gate,
                controls.audio_gate,
                controls.mixer_gate,
            ):
                gate.open()
            pykka.ActorRegistry.stop_all(timeout=LIMIT)
