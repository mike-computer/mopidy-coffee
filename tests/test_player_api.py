"""The commands of the player, over HTTP, against a real Core."""

import random
import time
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from mopidy.models import Track
from mopidy.types import DurationMs, TracklistId, Uri

from mopidy_coffee import bridge, player_api
from mopidy_coffee.frontend import CoffeeFrontend

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import Response, Server, running_server

SONGS = ("fake:1", "fake:2", "fake:3")


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


@pytest.fixture
def server(mopidy: FakeMopidy, tmp_path: Path) -> Generator[Server]:
    with running_server(mopidy.core, tmp_path) as server:
        yield server


def queue(mopidy: FakeMopidy, *uris: str) -> list[int]:
    """Songs of 100 seconds; without a length, Mopidy cannot seek."""
    for uri in uris:
        mopidy.controls.tracks[uri] = Track(uri=Uri(uri), length=DurationMs(100_000))
    return mopidy.add(*uris)


def command(server: Server, name: str, body: Any = None) -> Response:
    return server.post(f"/api/playback/{name}", {} if body is None else body)


def done(server: Server, name: str, body: Any = None) -> None:
    response = command(server, name, body)
    assert response.status == 204, response.body


def playing(mopidy: FakeMopidy) -> tuple[str, int | None]:
    """The state and the queue entry that is current."""
    playback = mopidy.core.playback
    state = playback.get_state().get(timeout=LIMIT)
    return state, playback.get_current_tlid().get(timeout=LIMIT)


def start(mopidy: FakeMopidy, tlid: int) -> None:
    """Play an entry, without the commands that are tested here."""
    mopidy.core.playback.play(tlid=TracklistId(tlid)).get(timeout=LIMIT)


def position(mopidy: FakeMopidy) -> int:
    return mopidy.core.playback.get_time_position().get(timeout=LIMIT)


def test_play_and_pause(mopidy: FakeMopidy, server: Server) -> None:
    first, *_ = queue(mopidy, *SONGS)

    done(server, "play")
    assert playing(mopidy) == ("playing", first)
    mopidy.controls.position_ms = 7_000
    done(server, "pause")
    assert playing(mopidy) == ("paused", first)
    done(server, "play")
    assert playing(mopidy) == ("playing", first)
    assert position(mopidy) == 7_000


def test_two_people_press_play_together(mopidy: FakeMopidy, server: Server) -> None:
    first, *_ = queue(mopidy, *SONGS)
    done(server, "play")
    mopidy.controls.position_ms = 7_000

    done(server, "play")

    assert playing(mopidy) == ("playing", first)
    assert position(mopidy) == 7_000


def test_play_works_after_a_pause_without_a_song(
    mopidy: FakeMopidy, server: Server
) -> None:
    first, *_ = queue(mopidy, *SONGS)
    done(server, "pause")
    assert playing(mopidy) == ("paused", None)

    done(server, "play")

    assert playing(mopidy) == ("playing", first)


def test_next_and_previous_play_the_neighbouring_song(
    mopidy: FakeMopidy, server: Server
) -> None:
    first, second, third = queue(mopidy, *SONGS)
    start(mopidy, second)
    done(server, "pause")

    done(server, "next", {"tlid": second})
    assert playing(mopidy) == ("playing", third)
    done(server, "previous", {"tlid": third})
    assert playing(mopidy) == ("playing", second)
    done(server, "previous", {"tlid": second})
    assert playing(mopidy) == ("playing", first)


def test_next_at_the_last_song_ends_playback(
    mopidy: FakeMopidy, server: Server
) -> None:
    first, _, third = queue(mopidy, *SONGS)
    start(mopidy, third)

    done(server, "next", {"tlid": third})

    assert playing(mopidy) == ("stopped", None)
    assert mopidy.core.tracklist.get_length().get(timeout=LIMIT) == 3
    done(server, "play")
    assert playing(mopidy) == ("playing", first)


def test_previous_at_the_first_song_starts_it_again(
    mopidy: FakeMopidy, server: Server
) -> None:
    first, *_ = queue(mopidy, *SONGS)
    done(server, "play")
    mopidy.controls.position_ms = 9_000

    done(server, "previous", {"tlid": first})

    assert playing(mopidy) == ("playing", first)
    assert position(mopidy) == 0


def test_previous_keeps_the_song_when_consume_is_on(
    mopidy: FakeMopidy, server: Server
) -> None:
    mopidy.core.tracklist.set_consume(True)
    first, *_ = queue(mopidy, *SONGS)
    done(server, "play")
    mopidy.controls.position_ms = 9_000
    done(server, "pause")

    done(server, "previous", {"tlid": first})

    assert playing(mopidy) == ("playing", first)
    assert position(mopidy) == 0
    assert mopidy.core.tracklist.get_length().get(timeout=LIMIT) == 3


def test_next_ends_playback_when_the_last_song_cannot_be_played(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(player_api, "STUCK_AFTER", 0)
    first, second, _ = queue(mopidy, "fake:1", "fake:2", "fake:dead")
    start(mopidy, second)
    done(server, "next", {"tlid": second})
    assert playing(mopidy) == ("playing", second)

    done(server, "next", {"tlid": second})

    assert playing(mopidy) == ("stopped", None)
    done(server, "play")
    assert playing(mopidy) == ("playing", first)


def test_next_plays_after_a_pause_on_an_entry_that_was_left_before(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(player_api, "STUCK_AFTER", 0)
    first, second, _ = queue(mopidy, *SONGS)
    start(mopidy, first)
    done(server, "next", {"tlid": first})
    # Current again in another way, as with repeat or another client.
    start(mopidy, first)
    done(server, "pause")

    done(server, "next", {"tlid": first})

    assert playing(mopidy) == ("playing", second)


def test_pressing_next_again_does_not_put_off_the_way_out(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = [0.0]
    monkeypatch.setattr(player_api, "time", SimpleNamespace(monotonic=lambda: now[0]))
    _, second, _ = queue(mopidy, "fake:1", "fake:2", "fake:dead")
    start(mopidy, second)
    done(server, "next", {"tlid": second})
    now[0] = player_api.STUCK_AFTER - 1
    done(server, "next", {"tlid": second})
    assert playing(mopidy) == ("playing", second)
    now[0] = player_api.STUCK_AFTER + 1

    done(server, "next", {"tlid": second})

    assert playing(mopidy) == ("stopped", None)


def test_next_in_random_mode_goes_to_another_song(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Mopidy's "new random order" is then the order of the queue.
    monkeypatch.setattr(random, "shuffle", lambda _: None)
    mopidy.core.tracklist.set_random(True).get(timeout=LIMIT)
    first, *_ = queue(mopidy, *SONGS)
    start(mopidy, first)
    queue(mopidy, "fake:4")
    assert mopidy.core.tracklist.get_next_tlid().get(timeout=LIMIT) == first
    mopidy.controls.position_ms = 9_000

    done(server, "next", {"tlid": first})

    state, current = playing(mopidy)
    assert state == "playing"
    assert current != first


def test_two_people_press_next_together(mopidy: FakeMopidy, server: Server) -> None:
    first, second, _ = queue(mopidy, *SONGS)
    done(server, "play")
    with mopidy.loading_slowly():
        done(server, "next", {"tlid": first})
        done(server, "next", {"tlid": first})

    assert playing(mopidy) == ("playing", second)


@pytest.mark.parametrize(
    ("name", "entry"),
    [("next", 0), ("previous", 2), ("play", None)],
)
def test_a_command_is_answered_when_mopidy_names_the_new_song(
    mopidy: FakeMopidy, server: Server, name: str, entry: int | None
) -> None:
    ids = queue(mopidy, *SONGS)
    body = {}
    if entry is not None:
        start(mopidy, ids[entry])
        body = {"tlid": ids[entry]}

    with mopidy.loading_slowly():
        done(server, name, body)
        answered = playing(mopidy)

    new = {"next": ids[1], "previous": ids[1], "play": ids[0]}[name]
    assert answered == ("playing", new)


@pytest.mark.parametrize(
    ("name", "repeat", "songs"),
    [
        ("next", False, 1),  # The end of the queue.
        ("next", True, 1),  # The same song again.
        ("previous", False, 1),
        ("play", False, 1),
    ],
)
def test_no_new_song_is_waited_for_when_none_is_to_come(
    mopidy: FakeMopidy, server: Server, name: str, repeat: bool, songs: int
) -> None:
    mopidy.core.tracklist.set_repeat(repeat).get(timeout=LIMIT)
    first, *_ = queue(mopidy, *SONGS[:songs])
    start(mopidy, first)
    mopidy.controls.holds_start = True
    began = time.monotonic()

    done(server, name, {} if name == "play" else {"tlid": first})

    assert time.monotonic() - began < bridge.SWITCH_LIMIT / 2


def test_a_late_next_does_nothing(mopidy: FakeMopidy, server: Server) -> None:
    first, second, _ = queue(mopidy, *SONGS)
    start(mopidy, second)
    mopidy.controls.position_ms = 9_000

    done(server, "next", {"tlid": first})
    done(server, "previous", {"tlid": first})

    assert playing(mopidy) == ("playing", second)
    assert position(mopidy) == 9_000


def test_a_song_that_changes_while_next_reads_is_not_skipped(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    first, second, _ = queue(mopidy, *SONGS)
    done(server, "play")
    in_turn = player_api.in_turn

    def change_after_the_first_read(sends: Any) -> Any:
        read, *rest = sends

        def change(answer: Any) -> Any:  # Runs in the lane's thread.
            start(mopidy, second)
            return answer

        return in_turn([lambda: read().map(change), *rest])

    monkeypatch.setattr(player_api, "in_turn", change_after_the_first_read)

    done(server, "next", {"tlid": first})

    assert playing(mopidy) == ("playing", second)


def test_commands_wait_for_a_slow_song(mopidy: FakeMopidy, server: Server) -> None:
    first, second, _ = queue(mopidy, *SONGS)
    done(server, "play")
    mopidy.controls.translate_delay = 0.3
    mopidy.controls.translating.clear()

    with ThreadPoolExecutor() as clients:
        waiting = clients.submit(command, server, "next", {"tlid": first})
        assert mopidy.controls.translating.wait(LIMIT)
        meanwhile = clients.submit(command, server, "next", {"tlid": first})
        volume = clients.submit(server.post, "/api/mixer/volume", {"volume": 30})
        answers = [waiting.result(), meanwhile.result(), volume.result()]

    assert [answer.status for answer in answers] == [204, 204, 204]
    assert mopidy.controls.volume == 30
    assert playing(mopidy) == ("playing", second)


def test_seeking_moves_the_position(mopidy: FakeMopidy, server: Server) -> None:
    first, *_ = queue(mopidy, *SONGS)
    done(server, "play")

    done(server, "seek", {"positionMs": 70_000})

    assert playing(mopidy) == ("playing", first)
    assert position(mopidy) == 70_000


def test_a_refused_command_is_answered_502(mopidy: FakeMopidy, server: Server) -> None:
    mopidy.add("fake:stream")  # Without a length.
    done(server, "play")

    response = command(server, "seek", {"positionMs": 70_000})

    assert response.status == 502
    assert response.json()["code"] == "mopidy_error"


@pytest.mark.parametrize(
    ("name", "body"),
    [
        ("next", {}),
        ("next", {"tlid": True}),
        ("previous", {"tlid": 0}),
        ("seek", {"positionMs": -1}),
        ("seek", {"positionMs": "5"}),
        ("seek", {"positionMs": True}),
    ],
)
def test_invalid_playback_commands_are_rejected(
    mopidy: FakeMopidy, server: Server, name: str, body: Any
) -> None:
    first, *_ = queue(mopidy, *SONGS)
    done(server, "play")
    mopidy.controls.position_ms = 9_000

    response = command(server, name, body)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert playing(mopidy) == ("playing", first)
    assert position(mopidy) == 9_000


def mixer(server: Server, name: str, value: object) -> Response:
    return server.post(f"/api/mixer/{name}", {name: value})


def test_the_volume_reaches_every_client(mopidy: FakeMopidy, server: Server) -> None:
    CoffeeFrontend.start(config={}, core=mopidy.core)
    with server.events() as one, server.events() as other:
        assert one.state()["mixer"]["volume"] == 50
        assert other.state()["mixer"]["volume"] == 50

        assert mixer(server, "volume", 30).status == 204

        for client in (one, other):
            while client.until("mixer")["mixer"]["volume"] != 30:
                pass


def test_setting_the_volume_unmutes(mopidy: FakeMopidy, server: Server) -> None:
    mopidy.controls.mute = True

    assert mixer(server, "volume", 30).status == 204

    assert (mopidy.controls.volume, mopidy.controls.mute) == (30, False)


def test_muting_keeps_the_volume(mopidy: FakeMopidy, server: Server) -> None:
    mopidy.controls.volume = 40

    assert mixer(server, "mute", True).status == 204
    assert (mopidy.controls.volume, mopidy.controls.mute) == (40, True)
    assert mixer(server, "mute", False).status == 204
    assert (mopidy.controls.volume, mopidy.controls.mute) == (40, False)


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("volume", 101),
        ("volume", -1),
        ("volume", 2.5),
        ("volume", "5"),
        ("volume", True),
        ("mute", 1),
    ],
)
def test_invalid_volume_commands_are_rejected(
    mopidy: FakeMopidy, server: Server, name: str, value: object
) -> None:
    response = mixer(server, name, value)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert (mopidy.controls.volume, mopidy.controls.mute) == (50, False)


@pytest.mark.parametrize(("name", "value"), [("volume", 30), ("mute", True)])
def test_without_a_mixer_volume_commands_are_answered_502(
    tmp_path: Path, name: str, value: object
) -> None:
    with (
        running_mopidy(mixer=False) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        response = mixer(server, name, value)

    assert response.status == 502
    assert response.json()["code"] == "mopidy_error"


def test_play_on_an_empty_queue_is_answered_at_once(server: Server) -> None:
    began = time.monotonic()

    done(server, "play")

    assert time.monotonic() - began < bridge.SWITCH_LIMIT / 2
