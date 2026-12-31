"""A queue that was heard to its end: Mopidy forgets where, and we must not."""

import time
from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, cast

import pytest
from mopidy.config import Config
from mopidy.types import TracklistId

from mopidy_coffee import bridge, player_api
from mopidy_coffee.frontend import CoffeeFrontend
from mopidy_coffee.place_file import PlaceFile

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import EventStream, Server, running_server


def until_current(events: EventStream, tlid: int | None) -> None:
    """Until the page shows this entry as the current one."""
    while True:
        entry = events.until("playback")["playback"]["current"]
        if (entry and entry["tlid"]) == tlid:
            return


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
        until_current(events, ids[-1])
        playback.next().get(timeout=LIMIT)
        until_current(events, None)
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
        mopidy.add("fake:9")  # By another client.
        assert heard(server) == ids[-1]

        post(server, "playback/play", {})

        assert queued(mopidy) == ["fake:1", "fake:2", "fake:9"]
        assert current(mopidy) == "fake:9"


@pytest.mark.parametrize("place", ["now", "next", "end"])
@pytest.mark.parametrize("random", [False, True])
def test_a_song_added_when_the_music_has_ended_plays(
    tmp_path: Path, place: str, random: bool
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        post(server, "options", {"random": random})

        post(server, "queue/add", {"uri": "fake:9", "at": place})

        assert len(queued(mopidy)) == 3
        assert current(mopidy) == "fake:9"


def test_a_song_added_after_the_last_one_was_removed_plays(tmp_path: Path) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        [_, last] = mopidy.add("fake:1", "fake:2")
        mopidy.core.playback.play(tlid=TracklistId(last)).get(timeout=LIMIT)
        post(server, "queue/remove", {"tlid": last})
        assert current(mopidy) is None

        post(server, "queue/add", {"uri": "fake:9", "at": "end"})

        assert current(mopidy) == "fake:9"


@pytest.mark.parametrize("place", ["now", "next"])
def test_play_now_and_play_next_go_behind_a_finished_queue(
    tmp_path: Path, place: str
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        post(server, "queue/add", {"uri": "fake:9", "at": place})

        assert queued(mopidy) == ["fake:1", "fake:2", "fake:9"]
        assert current(mopidy) == "fake:9"


def test_play_starts_a_finished_queue_again_when_nothing_was_added(
    tmp_path: Path,
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        post(server, "playback/play", {})

        assert current(mopidy) == "fake:1"


def test_removing_the_song_heard_last_keeps_the_others_heard(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2", "fake:3") as parts:
        mopidy, server, ids = parts
        mopidy.add("fake:9")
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


def test_play_starts_over_when_nothing_behind_the_end_can_be_played(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(player_api, "STUCK_AFTER", 0.05)
    monkeypatch.setattr(bridge, "SWITCH_LIMIT", 0.05)
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        mopidy.add("fake:dead")

        post(server, "playback/play", {})

        assert comes_true(lambda: current(mopidy) == "fake:1")


def test_play_does_not_start_over_after_somebody_has_acted(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(player_api, "STUCK_AFTER", 0.5)
    monkeypatch.setattr(bridge, "SWITCH_LIMIT", 0.05)
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        [slow] = mopidy.add("fake:9")
        mopidy.controls.holds_start = True

        post(server, "playback/play", {})
        post(server, "queue/play", {"tlid": slow})
        time.sleep(0.8)  # Until the first press would have started over.
        mopidy.start_held_song()

        assert current(mopidy) == "fake:9"


def test_play_right_after_a_removal_knows_what_was_heard(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2", "fake:3") as parts:
        mopidy, server, ids = parts
        mopidy.add("fake:9")
        CoffeeFrontend.notify = None  # The page's state is not read again in time.

        post(server, "queue/remove", {"tlid": ids[-1]})
        post(server, "playback/play", {})

        assert current(mopidy) == "fake:9"


@pytest.mark.parametrize("step", ["remove", "clear"])
def test_undo_brings_heard_songs_back_as_heard(tmp_path: Path, step: str) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2", "fake:3") as parts:
        mopidy, server, ids = parts
        mopidy.add("fake:9")
        body = {"tlid": ids[-1]} if step == "remove" else {}
        name = server.post(f"/api/queue/{step}", body).json()["undo"]

        post(server, "queue/undo", {"undo": name})
        post(server, "playback/play", {})

        assert queued(mopidy) == ["fake:1", "fake:2", "fake:3", "fake:9"]
        assert current(mopidy) == "fake:9"


def test_a_queue_that_ended_in_random_mode_was_heard_as_a_whole(
    tmp_path: Path,
) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        ids = mopidy.add("fake:1", "fake:2", "fake:3")
        post(server, "options", {"random": True})
        left = set(ids)
        while left:  # Until the shuffled queue has ended.
            tlid = mopidy.core.tracklist.get_next_tlid().get(timeout=LIMIT)
            assert tlid is not None
            left.discard(tlid)
            mopidy.core.playback.play(tlid=tlid).get(timeout=LIMIT)
            until_current(events, tlid)
        mopidy.core.playback.next().get(timeout=LIMIT)
        until_current(events, None)
        post(server, "options", {"random": False})
        mopidy.add("fake:9")

        assert heard(server) == ids[-1]
        post(server, "playback/play", {})

        assert current(mopidy) == "fake:9"


@contextmanager
def removed_before_it_was_heard(
    data_dir: Path, path: str = "queue/remove"
) -> Generator[tuple[FakeMopidy, Server]]:
    """Of 1, 2, 3, 4, next was pressed in 2, and 3 was removed while it loaded."""
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, data_dir) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        ids = mopidy.add("fake:1", "fake:2", "fake:3", "fake:4")
        mopidy.core.playback.play(tlid=TracklistId(ids[1])).get(timeout=LIMIT)
        until_current(events, ids[1])
        mopidy.controls.holds_start = True
        mopidy.core.playback.next().get(timeout=LIMIT)
        post(server, path, {"tlid": ids[2]} if path == "queue/remove" else {})
        mopidy.controls.holds_start = False
        mopidy.start_held_song()
        yield mopidy, server


def comes_true(check: Callable[[], bool]) -> bool:
    deadline = time.monotonic() + LIMIT
    while not check() and time.monotonic() < deadline:
        time.sleep(0.01)
    return check()


def test_a_song_removed_before_it_was_heard_is_passed_over(tmp_path: Path) -> None:
    with removed_before_it_was_heard(tmp_path) as (mopidy, _):
        assert comes_true(lambda: current(mopidy) == "fake:4")
        assert queued(mopidy) == ["fake:1", "fake:2", "fake:4"]


def test_playback_ends_when_the_cleared_queue_had_chosen_a_song(
    tmp_path: Path,
) -> None:
    with removed_before_it_was_heard(tmp_path, "queue/clear") as (mopidy, _):
        assert comes_true(lambda: current(mopidy) is None)
        state = mopidy.core.playback.get_state().get(timeout=LIMIT)
        assert (state, queued(mopidy)) == ("stopped", ["fake:2"])


def test_queue_commands_work_while_a_removed_song_plays(tmp_path: Path) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        # Without the listener, the song is not passed over.
        ids = mopidy.add("fake:1", "fake:2", "fake:3", "fake:4", "fake:5")
        post(server, "playback/play", {})
        post(server, "playback/next", {"tlid": ids[0]})
        post(server, "queue/shuffle", {})  # The place in the queue is read.
        ids = [e.tlid for e in mopidy.core.tracklist.get_tl_tracks().get(timeout=LIMIT)]
        mopidy.controls.holds_start = True
        mopidy.core.playback.next().get(timeout=LIMIT)
        post(server, "queue/remove", {"tlid": ids[2]})
        mopidy.controls.holds_start = False
        mopidy.start_held_song()

        post(server, "queue/move", {"tlid": ids[4], "after": None})
        post(server, "queue/add", {"uri": "fake:9", "at": "next"})
        post(server, "queue/remove", {"tlid": ids[3]})

        now = [e.tlid for e in mopidy.core.tracklist.get_tl_tracks().get(timeout=LIMIT)]
        assert now[:2] == ids[:2]
        assert queued(mopidy)[2] == "fake:9"
        assert now[3:] == [ids[4]]
        post(server, "queue/clear", {})
        assert queued(mopidy) == []


def test_play_is_answered_before_a_slow_song_is_given_up(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(player_api, "STUCK_AFTER", 3600)
    monkeypatch.setattr(bridge, "SWITCH_LIMIT", 0.05)
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        mopidy.add("fake:9")
        mopidy.controls.holds_start = True

        # Or the page would take "pause" for a second press, and ignore it.
        post(server, "playback/play", {})


@pytest.mark.parametrize("index", [0, 1])
def test_a_song_that_starts_again_in_consume_mode_plays_on(
    tmp_path: Path, index: int
) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        post(server, "options", {"consume": True, "repeat": True, "single": True})
        song = mopidy.add("fake:0", "fake:1")[index]
        mopidy.core.playback.play(tlid=TracklistId(song)).get(timeout=LIMIT)
        until_current(events, song)

        # Mopidy takes it out of the queue as played, and plays it again.
        mopidy.core.playback.play(tlid=TracklistId(song)).get(timeout=LIMIT)
        assert comes_true(lambda: len(queued(mopidy)) == 1)
        # Whatever the server does about it, it has done when the page knows.
        while len(events.until("queue")["queue"]) != 1:
            pass
        post(server, "options", {"repeat": False})
        events.until("options")

        assert current(mopidy) == f"fake:{index}"
        state = mopidy.core.playback.get_state().get(timeout=LIMIT)
        assert state == "playing"


def test_clearing_a_finished_queue_keeps_what_was_added_since(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, _):
        mopidy.add("fake:9")

        post(server, "queue/clear", {"only": "played"})
        assert queued(mopidy) == ["fake:9"]
        post(server, "playback/play", {})

        assert current(mopidy) == "fake:9"


def test_only_the_song_added_again_plays_after_a_finished_queue(
    tmp_path: Path,
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2", "fake:3") as parts:
        mopidy, server, ids = parts
        post(server, "queue/again", {"tlid": ids[0]})

        entry = mopidy.core.playback.get_current_tl_track().get(timeout=LIMIT)
        entries = mopidy.core.tracklist.get_tl_tracks().get(timeout=LIMIT)
        assert entry == entries[-1]
        assert entry.track.uri == "fake:1"


@pytest.mark.parametrize("command", ["end", "next", "again"])
@pytest.mark.parametrize("single", [False, True])
def test_a_song_added_in_the_last_seconds_of_the_music_plays(
    tmp_path: Path, command: str, single: bool
) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        post(server, "options", {"single": single})
        [song] = mopidy.add("fake:9")
        mopidy.play()
        until_current(events, song)
        mopidy.choose_next()  # There is none.
        if command == "again":
            post(server, "queue/again", {"tlid": song})
        else:
            post(server, "queue/add", {"uri": "fake:9", "at": command})
        post(server, "queue/add", {"uri": "fake:8", "at": "end"})

        mopidy.end_of_queue()

        if single:  # Which stops after each song.
            until_current(events, None)
            time.sleep(0.2)
            assert current(mopidy) is None
        else:
            assert comes_true(
                lambda: (
                    mopidy.core.playback.get_current_tlid().get(timeout=LIMIT)
                    not in (None, song)
                )
            )
            assert current(mopidy) == "fake:9"
        assert queued(mopidy) == ["fake:9", "fake:9", "fake:8"]


def test_a_restored_queue_is_still_heard(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, _, ids):
        mopidy.add("fake:9")

        # Only the server is new, as when Mopidy has restored its queue.
        with running_server(mopidy.core, tmp_path) as server:
            assert heard(server) == ids[-1]
            post(server, "playback/play", {})

            assert current(mopidy) == "fake:9"


def test_a_song_added_to_a_restored_queue_plays(tmp_path: Path) -> None:
    with (
        heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, _, __),
        running_server(mopidy.core, tmp_path) as server,
    ):
        post(server, "queue/add", {"uri": "fake:9", "at": "end"})

        assert current(mopidy) == "fake:9"


@pytest.mark.parametrize("song", ["fake:1", "fake:9"])
def test_a_new_queue_is_not_taken_for_the_old_one(tmp_path: Path, song: str) -> None:
    with heard_to_the_end(tmp_path, "fake:1") as (_, __, ids):
        pass

    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        assert (tmp_path / "coffee" / "heard.json").read_text() == "null"
        assert mopidy.add(song) == ids
        # This reads the queue. It would play if all before it had been heard.
        post(server, "queue/add", {"uri": "fake:9", "at": "end"})

        assert current(mopidy) is None


def test_only_one_of_two_equal_songs_was_heard(tmp_path: Path) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        [first] = mopidy.add("fake:1")
        mopidy.play()
        until_current(events, first)
        mopidy.core.playback.next().get(timeout=LIMIT)
        until_current(events, None)
        mopidy.add("fake:2", "fake:1")

        with running_server(mopidy.core, tmp_path) as restarted:
            assert heard(restarted) == first


def test_another_song_with_the_same_number_was_not_heard(tmp_path: Path) -> None:
    with heard_to_the_end(tmp_path, "fake:1") as (_, __, ids):
        pass

    # Somebody filled the queue before this server was up.
    with running_mopidy() as mopidy:
        assert mopidy.add("fake:9") == ids
        with running_server(mopidy.core, tmp_path) as server:
            assert heard(server) is None


@pytest.mark.parametrize("content", ["", "{", "[1]", '{"tlid": "1"}', None])
def test_a_damaged_file_is_as_if_nothing_was_heard(
    tmp_path: Path, content: str | None
) -> None:
    path = tmp_path / "coffee" / "heard.json"
    if content is None:
        path.mkdir(parents=True)  # It can neither be read nor written.
    else:
        path.parent.mkdir()
        path.write_text(content)

    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (_, server, ids):
        assert heard(server) == ids[-1]


@pytest.mark.parametrize("second", ["remove", "clear", "clear played"])
def test_steps_undone_in_another_order_keep_heard_songs_heard(
    tmp_path: Path, second: str
) -> None:
    with heard_to_the_end(tmp_path, "fake:1", "fake:2") as (mopidy, server, ids):
        mopidy.add("fake:9")

        def step(path: str, body: dict[str, Any]) -> str:
            return server.post(f"/api/queue/{path}", body).json()["undo"]

        first = step("remove", {"tlid": ids[0]})
        if second == "remove":
            step("remove", {"tlid": ids[1]})
        else:
            step("clear", {"only": "played"} if second == "clear played" else {})

        post(server, "queue/undo", {"undo": first})
        mopidy.add("fake:10")
        post(server, "playback/play", {})

        assert current(mopidy) == ("fake:10" if second == "clear" else "fake:9")


def test_a_single_song_plays_with_repeat_and_consume(tmp_path: Path) -> None:
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        post(server, "options", {"repeat": True, "consume": True})
        mopidy.add("fake:1")

        post(server, "playback/play", {})

        assert current(mopidy) == "fake:1"


def test_a_place_that_cannot_be_written_is_only_logged(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    (tmp_path / "coffee" / "heard.json").mkdir(parents=True)

    config = cast("Config", {"core": {"data_dir": tmp_path}})
    PlaceFile(config).save((1, "fake:1"))

    assert "could not keep what was heard" in caplog.text


@pytest.mark.parametrize(
    ("silence", "since"),
    [
        ("pause", "before"),
        ("pause", "after"),
        ("stop", "before"),
        ("stop", "after"),
        (None, "never"),
    ],
)
def test_an_added_song_does_not_end_a_silence_by_itself(
    tmp_path: Path, silence: str | None, since: str
) -> None:
    """The last song may be silenced before or after the addition; it is removed."""
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        [song] = mopidy.add("fake:1")
        mopidy.play()
        until_current(events, song)
        playback = mopidy.core.playback

        def be_silent() -> None:
            assert silence
            getattr(playback, silence)().get(timeout=LIMIT)
            while events.until("playback")["playback"]["state"] == "playing":
                pass

        if since == "before":
            be_silent()
        post(server, "queue/add", {"uri": "fake:9", "at": "end"})
        if since == "after":
            be_silent()
        # By another client.
        mopidy.core.tracklist.remove({"tlid": [TracklistId(song)]}).get(timeout=LIMIT)
        until_current(events, None)
        time.sleep(0.2)

        assert current(mopidy) is None


def test_a_due_song_that_cannot_start_is_tried_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(bridge, "SWITCH_LIMIT", 0.05)
    with (
        running_mopidy() as mopidy,
        running_server(mopidy.core, tmp_path) as server,
        server.events() as events,
    ):
        CoffeeFrontend.start(config={}, core=mopidy.core)
        events.state()
        [song] = mopidy.add("fake:1")
        mopidy.play()
        until_current(events, song)
        mopidy.choose_next()
        post(server, "queue/add", {"uri": "fake:9", "at": "end"})
        mopidy.controls.holds_start = True

        mopidy.end_of_queue()

        until_current(events, None)
        assert mopidy.controls.held.wait(LIMIT)
        mopidy.controls.held.clear()
        for repeat in (True, False):  # So that everything is read again.
            post(server, "options", {"repeat": repeat})
            assert CoffeeFrontend.notify
            CoffeeFrontend.notify(None)
        assert not mopidy.controls.held.wait(0.3)
