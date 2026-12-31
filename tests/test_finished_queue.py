"""A queue that was heard to its end: Mopidy forgets where, and we must not."""

from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from mopidy.types import TracklistId

from mopidy_coffee.frontend import CoffeeFrontend

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import Server, running_server


@contextmanager
def heard_to_the_end(
    data_dir: Path, *uris: str, change: Callable[[FakeMopidy], None] = lambda _: None
) -> Generator[tuple[FakeMopidy, Server, list[int]]]:
    """All songs were played, and no command knows it from the client."""
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, data_dir) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        ids = mopidy.add(*uris)
        playback = mopidy.core.playback
        playback.play(tlid=TracklistId(ids[-1])).get(timeout=LIMIT)
        while (events.until("playback")["playback"]["current"] or {}).get(
            "tlid"
        ) != ids[-1]:
            pass
        playback.next().get(timeout=LIMIT)
        while events.until("playback")["playback"]["current"]:
            pass
        yield mopidy, server, ids


def post(server: Server, path: str, body: dict[str, Any]) -> None:
    response = server.post(f"/api/{path}", body)
    assert response.status in (200, 204), response.body


def queued(mopidy: FakeMopidy) -> list[str]:
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    return [track.uri for track in tracks]


def current(mopidy: FakeMopidy) -> str | None:
    track = mopidy.core.playback.get_current_track().get(timeout=LIMIT)
    return None if track is None else track.uri


def heard(server: Server) -> int | None:
    with server.events() as events:
        playback = events.state()["playback"]
    assert playback["current"] is None
    return playback.get("heard")


def test_a_song_added_to_a_finished_queue_is_the_one_that_plays(
    tmp_path: Path,
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, ids):
        assert heard(server) == ids[-1]
        post(server, "queue/add", {"uri": "fake:9", "at": "end"})
        assert heard(server) == ids[-1]

        post(server, "playback/play", {})

        assert queued(mopidy) == ["fake:1", "fake:2", "fake:9"]
        assert current(mopidy) == "fake:9"


@pytest.mark.parametrize("place", ["now", "next"])
def test_play_now_and_play_next_go_behind_a_finished_queue(
    tmp_path: Path, place: str
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        post(server, "queue/add", {"uri": "fake:9", "at": place})

        assert queued(mopidy) == ["fake:1", "fake:2", "fake:9"]
        assert current(mopidy) == ("fake:9" if place == "now" else None)


def test_play_starts_a_finished_queue_again_when_nothing_was_added(
    tmp_path: Path,
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        post(server, "playback/play", {})

        assert current(mopidy) == "fake:1"


def test_removing_the_song_heard_last_keeps_the_others_heard(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2", "fake:3") as parts:
        mopidy, server, ids = parts
        post(server, "queue/add", {"uri": "fake:9", "at": "end"})
        with server.events() as events:
            events.state()
            post(server, "queue/remove", {"tlid": ids[-1]})
            assert events.until("playback")["playback"]["heard"] == ids[1]

        post(server, "playback/play", {})

        assert current(mopidy) == "fake:9"


def test_only_the_songs_behind_a_finished_queue_are_shuffled(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        added = [f"fake:{n}" for n in range(10, 30)]
        mopidy.add(*added)

        post(server, "queue/shuffle", {})

        assert queued(mopidy)[:2] == ["fake:1", "fake:2"]
        assert queued(mopidy)[2:] != added


def test_a_cleared_queue_was_not_heard(tmp_path: Path) -> None:
    with (
        heard_to_the_end(tmp_path, "fake:1", "fake:2") as (_, server, __),
        server.events() as events,
    ):
        events.state()
        post(server, "queue/clear", {})
        assert "heard" not in events.until("playback")["playback"]


def test_random_mode_starts_a_finished_queue_with_any_song(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        post(server, "options", {"random": True})

        post(server, "playback/play", {})

        assert current(mopidy) in ("fake:1", "fake:2")
