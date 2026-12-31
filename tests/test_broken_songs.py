"""Songs whose stream breaks, with the web server and Mopidy's events."""

import random
import time
from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path
from unittest import mock

import pytest
from mopidy.types import TracklistId

from mopidy_coffee import bridge, broken_songs
from mopidy_coffee.frontend import CoffeeFrontend

from .fakes import LIMIT, FakeMopidy, report_broken_stream, running_mopidy
from .mopidy_http import running_server


@contextmanager
def playing(data_dir: Path, *uris: str, **modes: bool) -> Generator[FakeMopidy]:
    """The first of these songs is heard. No page is open."""
    with (
        # For a song that does not become the current one, and before going on.
        mock.patch.object(bridge, "SWITCH_LIMIT", 0.05),
        mock.patch.object(broken_songs, "SETTLE", 0.02),
        running_mopidy() as mopidy,
        running_server(mopidy.core, data_dir),
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        tracklist = mopidy.core.tracklist
        mopidy.controls.broken = {uri for uri in uris if "broken" in uri}
        ids = mopidy.add(*uris)
        for mode, value in modes.items():
            getattr(tracklist, f"set_{mode}")(value).get(timeout=LIMIT)
        mopidy.core.playback.play(tlid=TracklistId(ids[0])).get(timeout=LIMIT)
        yield mopidy


def now(mopidy: FakeMopidy) -> tuple[str, str | None]:
    playback = mopidy.core.playback
    track = playback.get_current_track().get(timeout=LIMIT)
    return playback.get_state().get(timeout=LIMIT), None if track is None else str(
        track.uri
    )


def becomes(mopidy: FakeMopidy, state: str, uri: str | None) -> bool:
    return comes_true(lambda: now(mopidy) == (state, uri))


def comes_true(is_so: Callable[[], bool]) -> bool:
    deadline = time.monotonic() + LIMIT / 2
    while not is_so():
        if time.monotonic() > deadline:
            return False
        time.sleep(0.01)
    return True


@pytest.mark.parametrize("mode", ["none", "consume", "repeat", "random"])
def test_a_song_that_breaks_off_is_left(tmp_path: Path, mode: str) -> None:
    modes = {} if mode == "none" else {mode: True}
    with playing(tmp_path, "fake:1", "fake:2", **modes) as mopidy:
        report_broken_stream()

        assert becomes(mopidy, "playing", "fake:2")


@pytest.mark.parametrize("mode", ["none", "consume", "repeat"])
def test_songs_that_cannot_be_heard_are_passed_over(tmp_path: Path, mode: str) -> None:
    modes = {} if mode == "none" else {mode: True}
    with playing(
        tmp_path, "fake:1", "fake:broken:1", "fake:broken:2", "fake:2", **modes
    ) as mopidy:
        mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "playing", "fake:2")


def test_a_broken_song_at_the_very_start_is_passed_over(tmp_path: Path) -> None:
    with playing(tmp_path, "fake:broken", "fake:2") as mopidy:
        assert becomes(mopidy, "playing", "fake:2")


def test_random_mode_does_not_choose_a_broken_song_for_ever(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda _: None)  # The broken one is next.
    with playing(tmp_path, "fake:1", "fake:broken", "fake:2", random=True) as mopidy:
        mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "playing", "fake:2")


@pytest.mark.parametrize("modes", [{}, {"random": True}])
def test_the_music_ends_after_a_broken_last_song(
    tmp_path: Path, modes: dict[str, bool]
) -> None:
    with playing(tmp_path, "fake:1", **modes) as mopidy:
        report_broken_stream()

        assert becomes(mopidy, "stopped", None)


def test_the_queue_does_not_begin_anew_after_songs_that_cannot_be_played(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    with playing(tmp_path, "fake:broken", "fake:dead") as mopidy:
        time.sleep(0.5)

        assert now(mopidy) == ("stopped", None)
        assert caplog.text.count("GStreamer error") == 1


def test_single_mode_stops_at_a_broken_song(tmp_path: Path) -> None:
    with playing(tmp_path, "fake:1", "fake:2", single=True) as mopidy:
        report_broken_stream()

        assert becomes(mopidy, "stopped", "fake:1")


@pytest.mark.parametrize("why", ["it loads slowly", "it is paused", "it is heard"])
def test_a_song_is_not_left_without_a_reason(tmp_path: Path, why: str) -> None:
    with playing(tmp_path, "fake:1", "fake:2", "fake:3") as mopidy:
        if why == "it is paused":
            mopidy.core.playback.pause().get(timeout=LIMIT)
            report_broken_stream()  # The connection was closed meanwhile.
            time.sleep(0.2)
            assert now(mopidy) == ("paused", "fake:1")
        elif why == "it is heard":
            # Mopidy itself has gone on from a file that is missing.
            mopidy.controls.position_ms = 200
            report_broken_stream()
            time.sleep(0.2)
            assert now(mopidy) == ("playing", "fake:1")
        else:
            with mopidy.loading_slowly(0.5):
                mopidy.core.playback.next().get(timeout=LIMIT)
            assert becomes(mopidy, "playing", "fake:2")


@pytest.mark.parametrize("modes", [{}, {"repeat": True}, {"random": True}])
def test_the_music_stops_when_many_songs_in_a_row_are_broken(
    tmp_path: Path, modes: dict[str, bool]
) -> None:
    uris = [f"fake:broken:{i}" for i in range(20)]
    with playing(tmp_path, "fake:1", *uris, **modes) as mopidy:
        mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "stopped", "fake:1")
        assert mopidy.core.tracklist.get_length().get(timeout=LIMIT) == 21


def test_broken_songs_with_music_between_them_do_not_stop_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(broken_songs, "IN_A_ROW", 0.0)  # Each comes long after.
    uris = [f"fake:broken:{i}" for i in range(6)]
    with playing(tmp_path, "fake:1", *uris, "fake:2") as mopidy:
        mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "playing", "fake:2")


def test_a_broken_song_is_left_when_core_answers_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(broken_songs, "CALL_LIMIT", 0.05)
    with playing(tmp_path, "fake:1", "fake:2") as mopidy:
        mopidy.block_core()
        assert CoffeeFrontend.notify
        CoffeeFrontend.notify(None)  # A reading that waits for core as well.
        report_broken_stream()
        time.sleep(0.3)
        mopidy.unblock_core()

        assert becomes(mopidy, "playing", "fake:2")
