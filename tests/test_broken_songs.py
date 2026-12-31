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
        mopidy.controls.missing = {uri for uri in uris if "missing" in uri}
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


@pytest.mark.parametrize("mode", ["none", "consume", "repeat", "random"])
def test_a_broken_song_at_the_very_start_is_passed_over(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda _: None)
    monkeypatch.setattr(random, "choice", lambda songs: songs[0])
    modes = {} if mode == "none" else {mode: True}
    with playing(tmp_path, "fake:broken", "fake:2", "fake:3", **modes) as mopidy:
        assert becomes(mopidy, "playing", "fake:2")
        time.sleep(0.2)  # It stays, and is not taken for a removed one.
        assert now(mopidy) == ("playing", "fake:2")
        tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
        assert "fake:3" in [track.uri for track in tracks]


@pytest.mark.parametrize("command", ["next", "play"])
@pytest.mark.parametrize("mode", ["none", "consume", "repeat", "random"])
def test_a_broken_song_that_is_chosen_during_a_pause_is_passed_over(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, command: str, mode: str
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda _: None)
    modes = {} if mode == "none" else {mode: True}
    uris = ("fake:1", "fake:broken", "fake:2")
    with (
        playing(tmp_path, *uris, **modes) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        [first, broken, _] = [
            entry.tlid
            for entry in mopidy.core.tracklist.get_tl_tracks().get(timeout=LIMIT)
        ]
        mopidy.core.playback.pause().get(timeout=LIMIT)

        if command == "next":
            server.post("/api/playback/next", {"tlid": first})
        else:
            server.post("/api/queue/play", {"tlid": broken})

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


def test_a_song_is_not_left_because_of_a_pause(tmp_path: Path) -> None:
    with playing(tmp_path, "fake:1", "fake:2") as mopidy:
        mopidy.core.playback.pause().get(timeout=LIMIT)
        report_broken_stream()  # The connection was closed meanwhile.
        time.sleep(0.2)

        assert now(mopidy) == ("paused", "fake:1")


def test_a_song_that_was_left_once_is_not_left_because_of_a_pause(
    tmp_path: Path,
) -> None:
    with (
        playing(tmp_path, "fake:1", "fake:2") as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        playback = mopidy.core.playback
        first = playback.get_current_tlid().get(timeout=LIMIT)
        server.post("/api/playback/next", {"tlid": first})
        assert becomes(mopidy, "playing", "fake:2")
        playback.previous().get(timeout=LIMIT)  # By another client.
        assert becomes(mopidy, "playing", "fake:1")
        playback.pause().get(timeout=LIMIT)

        report_broken_stream()
        time.sleep(0.2)

        assert now(mopidy) == ("paused", "fake:1")


@contextmanager
def commands(mopidy: FakeMopidy, data_dir: Path) -> Generator[Callable[[str], None]]:
    """What the page sends for the current song."""
    current = mopidy.core.playback.get_current_tlid().get(timeout=LIMIT)
    with running_server(mopidy.core, data_dir) as server:

        def send(command: str) -> None:
            body = {"tlid": current} if command == "next" else {}
            assert server.post(f"/api/playback/{command}", body).status == 204

        yield send


@pytest.mark.parametrize("last", ["fake:missing", "fake:dead"])
@pytest.mark.parametrize("modes", [{}, {"random": True}])
@pytest.mark.parametrize("paused", [False, True])
def test_the_music_ends_after_a_last_song_that_is_refused(
    tmp_path: Path, last: str, modes: dict[str, bool], paused: bool
) -> None:
    with (
        playing(tmp_path, "fake:1", last, **modes) as mopidy,
        commands(mopidy, tmp_path) as send,
    ):
        if paused:
            send("pause")

        send("next")

        assert becomes(mopidy, "stopped", None)


@pytest.mark.parametrize("modes", [{}, {"random": True}, {"repeat": True}])
def test_a_slow_last_song_behind_a_missing_one_is_not_left(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, modes: dict[str, bool]
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda _: None)
    uris = ["fake:1", "fake:missing", "fake:2"]
    if modes.get("repeat"):  # The missing one is last, and the first one follows.
        uris = ["fake:2", "fake:1", "fake:missing"]
    with (
        playing(tmp_path, *uris, **modes) as mopidy,
        commands(mopidy, tmp_path) as send,
    ):
        if modes.get("repeat"):
            send("next")
            assert becomes(mopidy, "playing", "fake:1")
            tlid = mopidy.core.playback.get_current_tlid().get(timeout=LIMIT)
        mopidy.controls.backend_calls.clear()
        with mopidy.loading_slowly(0.3):  # Longer than a command waits for it.
            if modes.get("repeat"):
                with commands(mopidy, tmp_path) as send_now:
                    assert tlid
                    send_now("next")
            else:
                send("next")

        assert becomes(mopidy, "playing", "fake:2")
        time.sleep(0.2)
        assert now(mopidy) == ("playing", "fake:2")
        # Nor is it loaded again: only the missing one and this one were.
        assert mopidy.controls.backend_calls.count("translate") == 2


def test_a_song_is_heard_to_its_end_when_the_last_one_cannot_be_played(
    tmp_path: Path,
) -> None:
    with playing(tmp_path, "fake:1", "fake:dead") as mopidy:
        mopidy.choose_next()  # Some seconds before the end.
        time.sleep(0.2)

        assert now(mopidy) == ("playing", "fake:1")


def test_music_that_was_paused_while_a_song_loads_does_not_start_again(
    tmp_path: Path,
) -> None:
    with (
        playing(tmp_path, "fake:1", "fake:2", "fake:3") as mopidy,
        commands(mopidy, tmp_path) as send,
    ):
        mopidy.controls.holds_start = True
        send("next")
        send("pause")

        report_broken_stream()  # The song that loads.
        mopidy.controls.holds_start = False
        time.sleep(0.2)

        assert now(mopidy) == ("paused", "fake:1")


def test_a_song_that_was_left_for_a_slow_one_is_not_left_because_of_a_pause(
    tmp_path: Path,
) -> None:
    with (
        playing(tmp_path, "fake:1", "fake:2") as mopidy,
        commands(mopidy, tmp_path) as send,
    ):
        with mopidy.loading_slowly(0.3):  # Longer than a command waits for it.
            send("next")
        assert becomes(mopidy, "playing", "fake:2")
        time.sleep(0.1)  # The server reads that.
        mopidy.core.playback.previous().get(timeout=LIMIT)
        assert becomes(mopidy, "playing", "fake:1")
        mopidy.core.playback.pause().get(timeout=LIMIT)  # By another client.

        report_broken_stream()
        time.sleep(0.2)

        assert now(mopidy) == ("paused", "fake:1")


def test_a_slow_song_behind_a_missing_one_is_not_left(tmp_path: Path) -> None:
    with playing(tmp_path, "fake:1", "fake:missing", "fake:2", "fake:3") as mopidy:
        with mopidy.loading_slowly(0.3):  # Much longer than an error takes.
            mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "playing", "fake:2")
        time.sleep(0.2)
        assert now(mopidy) == ("playing", "fake:2")


def test_a_broken_song_behind_a_missing_one_is_left(tmp_path: Path) -> None:
    uris = ("fake:1", "fake:missing", "fake:broken", "fake:2", "fake:3")
    with playing(tmp_path, *uris) as mopidy:
        mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "playing", "fake:2")


def test_random_mode_stops_when_no_other_song_can_be_played(tmp_path: Path) -> None:
    with playing(tmp_path, "fake:1", "fake:broken", random=True) as mopidy:
        mopidy.core.playback.next().get(timeout=LIMIT)

        assert becomes(mopidy, "stopped", "fake:1")


def test_random_mode_remembers_the_broken_songs_that_it_chose(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda _: None)
    monkeypatch.setattr(random, "choice", lambda songs: songs[0])
    uris = ("fake:1", "fake:broken:1", "fake:broken:2", "fake:2")
    with playing(tmp_path, *uris, random=True) as mopidy:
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
