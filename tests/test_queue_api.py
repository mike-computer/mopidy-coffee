"""The commands of the queue, over HTTP, against a real Core."""

import random
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from mopidy.models import Track
from mopidy.types import DurationMs, TracklistId, Uri

from mopidy_coffee.frontend import CoffeeFrontend

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import Response, Server, running_server


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


@pytest.fixture
def server(mopidy: FakeMopidy, tmp_path: Path) -> Generator[Server]:
    with running_server(mopidy.core, tmp_path) as server:
        yield server


def queue(mopidy: FakeMopidy, names: str) -> list[int]:
    """One song of 100 seconds for each letter or word."""
    uris = [f"fake:{name}" for name in names.split()]
    for uri in uris:
        mopidy.controls.tracks[uri] = Track(uri=Uri(uri), length=DurationMs(100_000))
    return mopidy.add(*uris)


def queued(mopidy: FakeMopidy) -> str:
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    return " ".join(track.uri.removeprefix("fake:") for track in tracks)


def playing(mopidy: FakeMopidy) -> tuple[str, str | None]:
    """The state and the song that is current."""
    playback = mopidy.core.playback
    state = playback.get_state().get(timeout=LIMIT)
    track = playback.get_current_track().get(timeout=LIMIT)
    return state, track.uri.removeprefix("fake:") if track else None


def start(mopidy: FakeMopidy, tlid: int) -> None:
    mopidy.core.playback.play(tlid=TracklistId(tlid)).get(timeout=LIMIT)


def pause(mopidy: FakeMopidy) -> None:
    mopidy.core.playback.pause().get(timeout=LIMIT)


def position(mopidy: FakeMopidy) -> int:
    return mopidy.core.playback.get_time_position().get(timeout=LIMIT)


def send(server: Server, name: str, body: Any = None) -> Response:
    return server.post(f"/api/queue/{name}", {} if body is None else body)


def done(server: Server, name: str, body: Any = None) -> None:
    """A command that has nothing to tell."""
    response = send(server, name, body)
    assert (response.status, response.body) == (204, b""), response.body


def step(server: Server, name: str, body: Any = None) -> str:
    """A command that changed the queue: the name of its step."""
    response = send(server, name, body)
    assert response.status == 200, response.body
    return response.json()["undo"]


def test_a_queue_entry_is_played_by_its_id(mopidy: FakeMopidy, server: Server) -> None:
    _, _, c, _ = queue(mopidy, "a b c d")
    mopidy.play()

    done(server, "play", {"tlid": c})

    assert playing(mopidy) == ("playing", "c")
    mopidy.controls.position_ms = 7_000
    pause(mopidy)
    done(server, "play", {"tlid": c})
    assert playing(mopidy) == ("playing", "c")
    assert position(mopidy) == 7_000


def test_a_command_for_an_entry_that_is_gone_does_nothing(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b, c = queue(mopidy, "a b c")
    mopidy.play()
    mopidy.controls.position_ms = 7_000
    mopidy.core.tracklist.remove({"tlid": [TracklistId(b)]}).get(timeout=LIMIT)

    done(server, "play", {"tlid": b})
    done(server, "remove", {"tlid": b})
    done(server, "move", {"tlid": b, "after": None})
    done(server, "move", {"tlid": c, "after": b})

    assert queued(mopidy) == "a c"
    assert playing(mopidy) == ("playing", "a")
    assert position(mopidy) == 7_000


def test_removing_the_current_song_plays_the_next_one(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b, _ = queue(mopidy, "a b c")
    start(mopidy, b)

    step(server, "remove", {"tlid": b})

    assert queued(mopidy) == "a c"
    assert playing(mopidy) == ("playing", "c")


def test_removing_the_current_song_keeps_a_pause(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b, _ = queue(mopidy, "a b c")
    start(mopidy, b)
    pause(mopidy)

    step(server, "remove", {"tlid": b})

    assert queued(mopidy) == "a c"
    assert playing(mopidy) == ("paused", "c")


def test_removing_the_current_song_in_random_mode_plays_another_one(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Mopidy's "new random order" is then the order of the queue.
    monkeypatch.setattr(random, "shuffle", lambda _: None)
    mopidy.core.tracklist.set_random(True).get(timeout=LIMIT)
    a, _, _ = queue(mopidy, "a b c")
    start(mopidy, a)
    queue(mopidy, "d")
    assert mopidy.core.tracklist.get_next_tlid().get(timeout=LIMIT) == a

    step(server, "remove", {"tlid": a})

    assert queued(mopidy) == "b c d"
    state, song = playing(mopidy)
    assert state == "playing"
    assert song in ("b", "c", "d")


def test_removing_the_last_song_stops_playback(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b = queue(mopidy, "a b")
    start(mopidy, b)

    step(server, "remove", {"tlid": b})

    assert queued(mopidy) == "a"
    assert playing(mopidy) == ("stopped", None)


def test_removing_the_only_song_with_repeat_on_stops_playback(
    mopidy: FakeMopidy, server: Server
) -> None:
    mopidy.core.tracklist.set_repeat(True).get(timeout=LIMIT)
    [a] = queue(mopidy, "a")
    start(mopidy, a)

    step(server, "remove", {"tlid": a})

    assert queued(mopidy) == ""
    assert playing(mopidy) == ("stopped", None)


def test_clear_keeps_the_song_that_plays(mopidy: FakeMopidy, server: Server) -> None:
    _, b, _ = queue(mopidy, "a b c")
    start(mopidy, b)
    mopidy.controls.position_ms = 7_000

    step(server, "clear")

    assert queued(mopidy) == "b"
    assert playing(mopidy) == ("playing", "b")
    assert position(mopidy) == 7_000
    done(server, "clear")
    assert queued(mopidy) == "b"

    mopidy.core.playback.stop().get(timeout=LIMIT)
    mopidy.core.tracklist.remove({"tlid": [TracklistId(b)]}).get(timeout=LIMIT)
    queue(mopidy, "d e")
    step(server, "clear")
    assert queued(mopidy) == ""


def test_an_entry_is_moved_behind_another_one(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b, c, _, e = queue(mopidy, "a b c d e")
    start(mopidy, b)

    step(server, "move", {"tlid": e, "after": c})

    assert queued(mopidy) == "a b c e d"


def test_a_song_to_come_is_never_moved_among_the_played_ones(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b, _, d = queue(mopidy, "a b c d")
    start(mopidy, b)

    step(server, "move", {"tlid": d, "after": None})

    assert queued(mopidy) == "a b d c"
    done(server, "move", {"tlid": a, "after": d})
    done(server, "move", {"tlid": b, "after": d})
    assert queued(mopidy) == "a b d c"


def test_shuffle_leaves_the_played_songs_and_the_current_one(
    mopidy: FakeMopidy, server: Server
) -> None:
    ids = queue(mopidy, " ".join(str(number) for number in range(20)))
    start(mopidy, ids[1])
    before = queued(mopidy).split()

    step(server, "shuffle")

    after = queued(mopidy).split()
    assert after[:2] == before[:2]
    assert after[2:] != before[2:]
    assert sorted(after) == sorted(before)
    assert playing(mopidy) == ("playing", "1")


def test_shuffle_with_one_song_to_come_changes_nothing(
    mopidy: FakeMopidy, server: Server
) -> None:
    queue(mopidy, "a b")
    mopidy.play()

    done(server, "shuffle")

    assert queued(mopidy) == "a b"


@pytest.mark.parametrize(
    ("name", "body"),
    [
        ("play", {}),
        ("play", {"tlid": "1"}),
        ("remove", {"tlid": True}),
        ("remove", {"tlid": 0}),
        ("move", {"after": None}),
        ("move", {"tlid": 3}),
        ("move", {"tlid": 3, "after": 3}),
        ("move", {"tlid": 3, "after": "1"}),
        ("move", {"tlid": 3, "after": 0}),
    ],
)
def test_invalid_queue_commands_are_rejected(
    mopidy: FakeMopidy, server: Server, name: str, body: Any
) -> None:
    queue(mopidy, "a b c")
    mopidy.play()

    response = send(server, name, body)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert queued(mopidy) == "a b c"
    assert playing(mopidy) == ("playing", "a")


def options(mopidy: FakeMopidy) -> list[bool]:
    tracklist = mopidy.core.tracklist
    reads = [
        tracklist.get_repeat(),
        tracklist.get_random(),
        tracklist.get_single(),
        tracklist.get_consume(),
    ]
    return [read.get(timeout=LIMIT) for read in reads]


def test_a_mode_is_set_for_everybody(mopidy: FakeMopidy, server: Server) -> None:
    CoffeeFrontend.start(config={}, core=mopidy.core)
    expected = {"repeat": True, "random": False, "single": False, "consume": False}
    with server.events() as one, server.events() as other:
        one.state()
        other.state()

        response = server.post("/api/options", {"repeat": True})

        assert (response.status, response.body) == (204, b"")
        for client in (one, other):
            while client.until("options")["options"] != expected:
                pass


def test_several_modes_are_set_at_once(mopidy: FakeMopidy, server: Server) -> None:
    body = {"random": True, "single": True, "consume": True}

    assert server.post("/api/options", body).status == 204

    assert options(mopidy) == [False, True, True, True]


@pytest.mark.parametrize(
    "body",
    [{}, {"loop": True}, {"repeat": 1}, {"repeat": "true"}, {"repeat": True, "x": 1}],
)
def test_invalid_modes_are_rejected(
    mopidy: FakeMopidy, server: Server, body: Any
) -> None:
    response = server.post("/api/options", body)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert options(mopidy) == [False, False, False, False]
