"""The commands of the queue, over HTTP, against a real Core."""

import random
import time
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from mopidy.models import Track
from mopidy.types import DurationMs, TracklistId, Uri

from mopidy_coffee import queue_api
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
        mopidy.controls.tracks[uri] = Track(
            uri=Uri(uri), name=uri, length=DurationMs(100_000)
        )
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
    assert queued(mopidy) == "a c b d"
    mopidy.controls.position_ms = 7_000
    pause(mopidy)
    done(server, "play", {"tlid": c})
    assert playing(mopidy) == ("playing", "c")
    assert position(mopidy) == 7_000


def test_the_songs_that_a_chosen_one_passes_still_wait(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, _, _, d, _ = queue(mopidy, "a b c d e")
    mopidy.play()

    done(server, "play", {"tlid": d})

    assert queued(mopidy) == "a d b c e"
    assert playing(mopidy) == ("playing", "d")
    step(server, "clear", {"only": "played"})
    assert queued(mopidy) == "d b c e"


@pytest.mark.parametrize("name", ["remove", "move"])
def test_undo_after_another_song_was_chosen_puts_nobody_first(
    mopidy: FakeMopidy, server: Server, name: str
) -> None:
    a, _, _, d, e = queue(mopidy, "a b c d e")
    mopidy.play()
    body = {"tlid": e} if name == "remove" else {"tlid": e, "after": a}
    undo = step(server, name, body)
    done(server, "play", {"tlid": d})

    done(server, "undo", {"undo": undo})

    assert queued(mopidy) == "a d b c e"


@pytest.mark.parametrize("random_mode", [False, True])
def test_going_back_to_a_played_song_moves_nothing(
    mopidy: FakeMopidy, server: Server, random_mode: bool
) -> None:
    a, _, c, d = queue(mopidy, "a b c d")
    start(mopidy, c)
    mopidy.core.tracklist.set_random(random_mode).get(timeout=LIMIT)

    done(server, "play", {"tlid": a})
    if random_mode:  # The order says nothing, so neither do later songs move.
        done(server, "play", {"tlid": d})

    assert queued(mopidy) == "a b c d"
    assert playing(mopidy) == ("playing", "d" if random_mode else "a")


@pytest.mark.parametrize("paused", [False, True])
def test_a_song_to_come_waits_where_play_now_is_switched_off(
    mopidy: FakeMopidy, tmp_path: Path, paused: bool
) -> None:
    a, b, c, d = queue(mopidy, "a b c d")
    start(mopidy, b)
    if paused:
        pause(mopidy)
    with running_server(mopidy.core, tmp_path, play_now=False) as server:
        response = send(server, "play", {"tlid": d})

        assert (response.status, response.json()["code"]) == (403, "switched_off")
        assert queued(mopidy) == "a b c d"
        assert playing(mopidy) == ("paused" if paused else "playing", "b")

        done(server, "play", {"tlid": b})  # Goes on.
        assert playing(mopidy) == ("playing", "b")
        done(server, "play", {"tlid": a})  # As `play_again` says.
        assert playing(mopidy) == ("playing", "a")

        # Nobody's song is cut off now.
        mopidy.core.playback.stop().get(timeout=LIMIT)
        done(server, "play", {"tlid": c})
        assert playing(mopidy) == ("playing", "c")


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


def next_song(server: Server, left: int) -> None:
    assert server.post("/api/playback/next", {"tlid": left}).status == 204


def test_clear_right_after_next_keeps_the_new_song(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, _, _ = queue(mopidy, "a b c")
    start(mopidy, a)

    with mopidy.loading_slowly():
        next_song(server, a)
        step(server, "clear")

    assert queued(mopidy) == "b"
    assert playing(mopidy) == ("playing", "b")


def test_shuffle_right_after_next_leaves_the_new_song_in_its_place(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda songs: songs.reverse())
    a, _, _, _ = queue(mopidy, "a b c d")
    start(mopidy, a)

    with mopidy.loading_slowly():
        next_song(server, a)
        step(server, "shuffle")

    assert queued(mopidy) == "a b d c"
    assert playing(mopidy) == ("playing", "b")


@pytest.mark.parametrize(
    ("removed", "left", "song"), [(0, "b c", "b"), (1, "a c", "c")]
)
def test_remove_right_after_next_knows_the_new_song(
    mopidy: FakeMopidy, server: Server, removed: int, left: str, song: str
) -> None:
    ids = queue(mopidy, "a b c")
    start(mopidy, ids[0])

    with mopidy.loading_slowly():
        next_song(server, ids[0])
        step(server, "remove", {"tlid": ids[removed]})

    assert queued(mopidy) == left
    assert playing(mopidy) == ("playing", song)


def test_undo_right_after_next_puts_a_song_behind_the_new_one(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b, _, _ = queue(mopidy, "a b c d")
    start(mopidy, a)
    name = step(server, "remove", {"tlid": b})

    with mopidy.loading_slowly():
        next_song(server, a)
        undo(server, name)

    assert queued(mopidy) == "a c b d"


def test_a_played_entry_is_current_when_play_is_answered(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, _, c = queue(mopidy, "a b c")
    start(mopidy, a)

    with mopidy.loading_slowly():
        done(server, "play", {"tlid": c})
        step(server, "clear")

    assert queued(mopidy) == "c"
    assert playing(mopidy) == ("playing", "c")


def test_the_song_that_undo_starts_again_is_current_at_once(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b = queue(mopidy, "a b")
    start(mopidy, b)
    name = step(server, "remove", {"tlid": b})

    with mopidy.loading_slowly():
        undo(server, name)
        step(server, "clear")

    assert queued(mopidy) == "b"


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


def undo(server: Server, name: str) -> None:
    done(server, "undo", {"undo": name})


def test_undo_brings_a_removed_song_back_to_its_place(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, _, c, _ = queue(mopidy, "a b c d")
    mopidy.play()
    name = step(server, "remove", {"tlid": c})
    queue(mopidy, "x")

    undo(server, name)

    assert queued(mopidy) == "a b c d x"


def test_undo_of_clear_keeps_what_others_have_added(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b, _, _ = queue(mopidy, "a b c d")
    start(mopidy, b)
    name = step(server, "clear")
    x, _ = queue(mopidy, "x y")
    start(mopidy, x)
    mopidy.controls.position_ms = 7_000

    undo(server, name)

    assert queued(mopidy) == "a b x c d y"
    assert playing(mopidy) == ("playing", "x")
    assert position(mopidy) == 7_000


def test_undo_of_clear_fills_every_gap(mopidy: FakeMopidy, server: Server) -> None:
    _, b, *_ = queue(mopidy, "a b c d e")
    start(mopidy, b)
    name = step(server, "clear")

    undo(server, name)

    assert queued(mopidy) == "a b c d e"
    assert playing(mopidy) == ("playing", "b")


def test_a_removed_current_song_comes_back_as_the_next_one(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, b, _ = queue(mopidy, "a b c")
    start(mopidy, b)
    name = step(server, "remove", {"tlid": b})

    undo(server, name)

    assert queued(mopidy) == "a c b"
    assert playing(mopidy) == ("playing", "c")


def test_undo_starts_the_music_that_removing_had_stopped(
    mopidy: FakeMopidy, server: Server
) -> None:
    [a] = queue(mopidy, "a")
    start(mopidy, a)
    name = step(server, "remove", {"tlid": a})
    assert playing(mopidy) == ("stopped", None)

    undo(server, name)

    assert queued(mopidy) == "a"
    assert playing(mopidy) == ("playing", "a")


def test_undo_does_not_start_music_that_was_paused(
    mopidy: FakeMopidy, server: Server
) -> None:
    [a] = queue(mopidy, "a")
    start(mopidy, a)
    pause(mopidy)
    name = step(server, "remove", {"tlid": a})

    undo(server, name)

    assert queued(mopidy) == "a"
    assert playing(mopidy)[0] == "stopped"


def test_undo_moves_an_entry_back(mopidy: FakeMopidy, server: Server) -> None:
    a, _, _, d = queue(mopidy, "a b c d")
    start(mopidy, a)
    name = step(server, "move", {"tlid": d, "after": a})
    assert queued(mopidy) == "a d b c"
    queue(mopidy, "x")

    undo(server, name)

    assert queued(mopidy) == "a b c d x"


def test_undo_of_shuffle_restores_the_order(mopidy: FakeMopidy, server: Server) -> None:
    ids = queue(mopidy, " ".join(str(number) for number in range(10)))
    start(mopidy, ids[1])
    old = queued(mopidy)
    name = step(server, "shuffle")
    queue(mopidy, "x")
    mopidy.controls.position_ms = 7_000

    undo(server, name)

    assert queued(mopidy) == f"{old} x"
    assert playing(mopidy) == ("playing", "1")
    assert position(mopidy) == 7_000


def test_steps_are_undone_one_after_the_other(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b, _, d = queue(mopidy, "a b c d")
    start(mopidy, a)
    moved = step(server, "move", {"tlid": d, "after": a})
    first = step(server, "remove", {"tlid": d})
    second = step(server, "remove", {"tlid": b})

    for name in (second, first, moved):
        undo(server, name)

    assert queued(mopidy) == "a b c d"


def test_a_step_is_undone_only_once(mopidy: FakeMopidy, server: Server) -> None:
    _, b = queue(mopidy, "a b")
    name = step(server, "remove", {"tlid": b})
    undo(server, name)

    response = send(server, "undo", {"undo": name})

    assert response.status == 404
    assert response.json()["code"] == "unknown_undo"
    assert queued(mopidy) == "a b"


def test_a_step_that_newer_ones_have_pushed_out_is_unknown(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(queue_api, "KEPT_STEPS", 2)
    a, b, c = queue(mopidy, "a b c")
    oldest, middle, newest = [
        step(server, "remove", {"tlid": tlid}) for tlid in (a, b, c)
    ]

    assert send(server, "undo", {"undo": oldest}).status == 404
    undo(server, newest)
    undo(server, middle)
    assert queued(mopidy) == "b c"


@pytest.mark.parametrize("body", [{}, {"undo": 5}, {"undo": ""}])
def test_an_undo_without_a_name_is_rejected(server: Server, body: Any) -> None:
    response = send(server, "undo", body)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"


def test_undo_does_not_ask_a_music_source(mopidy: FakeMopidy, server: Server) -> None:
    _, b = queue(mopidy, "a b")
    name = step(server, "remove", {"tlid": b})
    mopidy.controls.search_gate.close()
    mopidy.backend.library.search({"any": ["slow"]})
    mopidy.controls.search_gate.wait_until_reached()

    began = time.monotonic()
    undo(server, name)

    assert time.monotonic() - began < 1
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    assert [track.name for track in tracks] == ["fake:a", "fake:b"]
    mopidy.controls.search_gate.open()


def test_in_random_mode_any_song_can_be_moved_before_the_current_one(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, _, c, d = queue(mopidy, "a b c d")
    start(mopidy, c)
    mopidy.core.tracklist.set_random(True).get(timeout=LIMIT)

    step(server, "move", {"tlid": d, "after": None})

    assert queued(mopidy) == "d a b c"


def test_undo_does_not_interrupt_a_song_that_was_started_since(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b = queue(mopidy, "a b")
    start(mopidy, b)
    name = step(server, "remove", {"tlid": b})
    start(mopidy, a)
    mopidy.controls.position_ms = 7_000

    undo(server, name)

    assert queued(mopidy) == "a b"
    assert playing(mopidy) == ("playing", "a")
    assert position(mopidy) == 7_000


def test_undo_of_shuffle_keeps_a_song_that_others_have_put_in_between(
    mopidy: FakeMopidy, server: Server, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(random, "shuffle", lambda songs: songs.reverse())
    a, _, _, _ = queue(mopidy, "a b c d")
    start(mopidy, a)
    name = step(server, "shuffle")
    assert queued(mopidy) == "a d c b"
    mopidy.core.tracklist.add(uris=[Uri("fake:x")], at_position=2).get(timeout=LIMIT)

    undo(server, name)

    assert queued(mopidy) == "a b x c d"


def test_clearing_what_was_played_keeps_the_rest(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, _, c, _ = queue(mopidy, "a b c d")
    start(mopidy, c)
    mopidy.controls.position_ms = 7_000

    name = step(server, "clear", {"only": "played"})

    assert queued(mopidy) == "c d"
    assert playing(mopidy) == ("playing", "c")
    assert position(mopidy) == 7_000
    done(server, "clear", {"only": "played"})
    assert queued(mopidy) == "c d"

    undo(server, name)

    assert queued(mopidy) == "a b c d"
    assert playing(mopidy) == ("playing", "c")


def test_clearing_what_was_played_in_random_mode_does_nothing(
    mopidy: FakeMopidy, server: Server
) -> None:
    _, _, c, _ = queue(mopidy, "a b c d")
    start(mopidy, c)
    mopidy.core.tracklist.set_random(True).get(timeout=LIMIT)

    done(server, "clear", {"only": "played"})

    assert queued(mopidy) == "a b c d"


@pytest.mark.parametrize("only", ["next", True, None])
def test_invalid_parts_are_rejected(
    mopidy: FakeMopidy, server: Server, only: object
) -> None:
    queue(mopidy, "a b")

    response = server.post("/api/queue/clear", {"only": only})

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert queued(mopidy) == "a b"


def test_a_played_song_is_added_again_on_its_own(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, _, c, _ = queue(mopidy, "a b c d")
    start(mopidy, c)
    mopidy.controls.position_ms = 7_000

    name = step(server, "again", {"tlid": a})

    assert queued(mopidy) == "a b c d a"
    assert playing(mopidy) == ("playing", "c")
    assert position(mopidy) == 7_000

    undo(server, name)

    assert queued(mopidy) == "a b c d"
    assert playing(mopidy) == ("playing", "c")


def test_adding_again_does_not_ask_a_music_source(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b = queue(mopidy, "a b")
    start(mopidy, b)
    mopidy.controls.search_gate.close()
    mopidy.backend.library.search({"any": ["slow"]})
    mopidy.controls.search_gate.wait_until_reached()

    started = time.monotonic()
    step(server, "again", {"tlid": a})

    assert time.monotonic() - started < 1
    assert queued(mopidy) == "a b a"


def test_adding_an_entry_again_that_is_gone_does_nothing(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, _ = queue(mopidy, "a b")
    step(server, "remove", {"tlid": a})

    done(server, "again", {"tlid": a})

    assert queued(mopidy) == "b"


def test_undo_leaves_an_added_song_that_already_plays(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b = queue(mopidy, "a b")
    start(mopidy, b)
    name = step(server, "again", {"tlid": a})
    entries = mopidy.core.tracklist.get_tl_tracks().get(timeout=LIMIT)
    start(mopidy, entries[-1].tlid)

    undo(server, name)

    assert queued(mopidy) == "a b a"
    assert playing(mopidy) == ("playing", "a")


def test_an_added_song_that_was_removed_and_restored_can_be_undone(
    mopidy: FakeMopidy, server: Server
) -> None:
    a, b = queue(mopidy, "a b")
    start(mopidy, b)
    adding = step(server, "again", {"tlid": a})
    entries = mopidy.core.tracklist.get_tl_tracks().get(timeout=LIMIT)
    removing = step(server, "remove", {"tlid": entries[-1].tlid})

    undo(server, removing)
    undo(server, adding)

    assert queued(mopidy) == "a b"
