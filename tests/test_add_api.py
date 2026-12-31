"""`api/queue/add` over HTTP, against a real Core and fake backends."""

import time
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any, cast
from unittest import mock

import pytest
from mopidy import backend
from mopidy.models import Artist, Ref, SearchResult, Track
from mopidy.types import DurationMs, Uri

from mopidy_coffee import add_api, search
from mopidy_coffee.hub import StateHub

from .fakes import LIMIT, FakeMopidy, Gate, limit_in_hand, running_mopidy
from .mopidy_http import Response, Server, running_server
from .test_browse_api import Shelf, folder, open_folder, shelf
from .test_playlist_api import (
    Extra,
    open_playlist,
    playlist,
    stored,
    tape,
    tapes,
    write_m3u,
)
from .test_playlist_api import serving as playlists_served

ADD = "/api/queue/add"
VIDEO = "dQw4w9WgXcQ"
# The songs of the album. The third one is listed again, as some sources do.
ALBUM = ("fake:a1", "fake:a2", "fake:a3", "fake:a2")


class Shop(backend.LibraryProvider):
    """Sells songs that the fake backend can play, under its own scheme."""

    calls: list[str]
    gate: Gate

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [text] = query["any"]
        if text == "stuck":
            self.gate.pass_through()
        return SearchResult(tracks=(Track(uri=Uri("shop:song:1"), name=text),))

    def lookup(self, uri: Uri) -> list[Track]:
        self.calls.append(uri)
        if uri == "shop:broken":
            raise RuntimeError("broken")
        if uri == "shop:nothing":
            return []
        if uri.startswith("shop:slow"):
            self.gate.pass_through()
        if uri == f"youtube:video:{VIDEO}":
            return [Track(uri=Uri("fake:video"), name="Video")]
        if ":album:" in uri:
            return [Track(uri=Uri(song), name=song) for song in ALBUM]
        return [Track(uri=Uri("fake:shop"), name=uri)]


def shop() -> type[Shop]:
    return cast(type[Shop], type("Shop", (Shop,), {"calls": [], "gate": Gate()}))


@contextmanager
def serving(
    data_dir: Path, *, scheme: str = "shop"
) -> Generator[tuple[FakeMopidy, Server, type[Shop]]]:
    library = shop()
    with (
        running_mopidy(libraries={scheme: library}) as mopidy,
        running_server(mopidy.core, data_dir) as server,
    ):
        try:
            yield mopidy, server, library
        finally:
            library.gate.open()


@pytest.fixture
def shopping(tmp_path: Path) -> Generator[tuple[FakeMopidy, Server, type[Shop]]]:
    with serving(tmp_path) as parts:
        yield parts


def add(server: Server, uri: object, at: object = "end") -> Response:
    return server.post(ADD, {"uri": uri, "at": at})


def added(server: Server, uri: str, at: str = "end") -> None:
    response = add(server, uri, at)
    assert response.status == 204, response.body


def queued(mopidy: FakeMopidy) -> list[str]:
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    return [track.uri for track in tracks]


def playing(mopidy: FakeMopidy) -> tuple[str, str | None]:
    """The state and the song that is current."""
    playback = mopidy.core.playback
    state = playback.get_state().get(timeout=LIMIT)
    track = playback.get_current_track().get(timeout=LIMIT)
    return state, None if track is None else track.uri


def play_two(mopidy: FakeMopidy) -> None:
    mopidy.add("fake:1", "fake:2")
    mopidy.play()


def error_of(response: Response, status: int, code: str) -> dict[str, Any]:
    assert response.status == status, response.body
    body = response.json()
    assert body["code"] == code
    return body


def test_a_song_is_added_to_the_end(shopping: tuple[FakeMopidy, Server, Any]) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    added(server, "fake:9", "end")

    assert queued(mopidy) == ["fake:1", "fake:2", "fake:9"]
    assert playing(mopidy) == ("playing", "fake:1")


def test_a_song_is_played_next(shopping: tuple[FakeMopidy, Server, Any]) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    added(server, "fake:9", "next")

    assert queued(mopidy) == ["fake:1", "fake:9", "fake:2"]
    assert playing(mopidy) == ("playing", "fake:1")


def test_a_song_is_played_now(shopping: tuple[FakeMopidy, Server, Any]) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    added(server, "fake:9", "now")

    assert queued(mopidy) == ["fake:1", "fake:9", "fake:2"]
    assert playing(mopidy) == ("playing", "fake:9")


@pytest.mark.parametrize(("place", "other"), [("now", "next"), ("next", "now")])
def test_what_is_switched_off_is_refused(
    tmp_path: Path, place: str, other: str
) -> None:
    now, following = place != "now", place != "next"
    with (
        running_mopidy() as mopidy,
        running_server(
            mopidy.core, tmp_path, play_now=now, play_next=following
        ) as server,
    ):
        play_two(mopidy)

        body = error_of(add(server, "fake:9", place), 403, "switched_off")

        assert body["message"].startswith(f'"Play {place}" is switched off')
        assert queued(mopidy) == ["fake:1", "fake:2"]
        assert playing(mopidy) == ("playing", "fake:1")
        added(server, "fake:9", other)
        added(server, "fake:8", "end")


@pytest.mark.parametrize("place", ["end", "next", "now"])
def test_an_album_is_added_in_its_own_order(
    shopping: tuple[FakeMopidy, Server, Any], place: str
) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    added(server, "shop:album:1", place)

    songs = ["fake:a1", "fake:a2", "fake:a3"]
    if place == "end":
        assert queued(mopidy) == ["fake:1", "fake:2", *songs]
    else:
        assert queued(mopidy) == ["fake:1", *songs, "fake:2"]
    assert playing(mopidy)[1] == ("fake:a1" if place == "now" else "fake:1")


def test_a_song_that_an_album_lists_once_is_added_once(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = shopping

    added(server, "shop:album:1")

    assert queued(mopidy) == ["fake:a1", "fake:a2", "fake:a3"]


@pytest.mark.parametrize(
    "link",
    [f"https://youtu.be/{VIDEO}", f"https://www.youtube.com/watch?v={VIDEO}"],
)
def test_a_link_is_added_like_the_songs_it_leads_to(tmp_path: Path, link: str) -> None:
    with serving(tmp_path, scheme="youtube") as (mopidy, server, _):
        added(server, link)

        assert queued(mopidy) == ["fake:video"]


def test_a_link_that_leads_to_nothing_adds_nothing(tmp_path: Path) -> None:
    """A YouTube page that no source opens is not given to another backend."""
    with serving(tmp_path, scheme="https") as (mopidy, server, library):
        response = add(server, "https://www.youtube.com/feed")

        error_of(response, 404, "not_found")
        assert library.calls == []
        assert queued(mopidy) == []


@pytest.mark.parametrize("place", ["end", "next"])
def test_a_song_added_to_an_empty_queue_plays(
    shopping: tuple[FakeMopidy, Server, Any], place: str
) -> None:
    mopidy, server, _ = shopping

    with mopidy.loading_slowly():
        added(server, "shop:album:1", place)
        added(server, "fake:9", "end")

    assert queued(mopidy) == ["fake:a1", "fake:a2", "fake:a3", "fake:9"]
    assert playing(mopidy) == ("playing", "fake:a1")


def test_several_people_fill_an_empty_queue_together(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = shopping
    songs = [f"fake:{number}" for number in range(5, 10)]

    with ThreadPoolExecutor(len(songs)) as people:
        list(people.map(lambda song: added(server, song, "end"), songs))

    assert sorted(queued(mopidy)) == songs
    assert playing(mopidy) == ("playing", queued(mopidy)[0])


@pytest.mark.parametrize("place", ["end", "next"])
@pytest.mark.parametrize("state", ["paused", "stopped"])
def test_a_song_added_during_a_pause_waits(
    shopping: tuple[FakeMopidy, Server, Any], place: str, state: str
) -> None:
    """A pause, or a stop by another client, in the last song of the queue."""
    mopidy, server, _ = shopping
    mopidy.add("fake:1")
    mopidy.play()
    playback = mopidy.core.playback
    (playback.pause() if state == "paused" else playback.stop()).get(timeout=LIMIT)

    added(server, "fake:9", place)

    assert queued(mopidy) == ["fake:1", "fake:9"]
    assert playing(mopidy) == (state, "fake:1")


@pytest.mark.parametrize("place", ["end", "next"])
def test_adding_does_not_start_playback(
    shopping: tuple[FakeMopidy, Server, Any], place: str
) -> None:
    mopidy, server, _ = shopping
    mopidy.add("fake:1", "fake:2")

    added(server, "fake:9", place)

    assert sorted(queued(mopidy)) == ["fake:1", "fake:2", "fake:9"]
    assert playing(mopidy) == ("stopped", None)


def test_the_song_pressed_last_is_next(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    added(server, "fake:8", "next")
    added(server, "fake:9", "next")

    assert queued(mopidy) == ["fake:1", "fake:9", "fake:8", "fake:2"]


def test_a_song_added_in_the_last_seconds_of_another_is_not_skipped(
    tmp_path: Path,
) -> None:
    with running_mopidy() as mopidy:
        for uri in ("fake:1", "fake:2"):
            track = Track(uri=Uri(uri), length=DurationMs(10_000))
            mopidy.controls.tracks[uri] = track
        play_two(mopidy)
        mopidy.controls.position_ms = 7_000
        with running_server(mopidy.core, tmp_path) as server:
            with server.events() as events:
                events.state()  # Now the hub knows the position.

                added(server, "fake:9", "next")

            assert queued(mopidy) == ["fake:1", "fake:2", "fake:9"]


def test_several_people_press_play_now_together(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)
    songs = [f"fake:{number}" for number in range(5, 10)]

    with ThreadPoolExecutor(len(songs)) as people:
        list(people.map(lambda song: added(server, song, "now"), songs))

    queue = queued(mopidy)
    assert sorted(queue) == sorted(["fake:1", "fake:2", *songs])
    assert [uri for uri in queue if uri in ("fake:1", "fake:2")] == ["fake:1", "fake:2"]
    state, current = playing(mopidy)
    assert state == "playing"
    assert current in songs


def test_a_slow_lookup_holds_up_nobody(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, library = shopping
    library.gate.close()
    with ThreadPoolExecutor(1) as person:
        slow = person.submit(add, server, "shop:slow:1")
        library.gate.wait_until_reached()

        assert server.post("/api/mixer/volume", {"volume": 20}).status == 204
        added(server, "fake:9")

        assert not slow.done()
        library.gate.open()
        assert slow.result(timeout=LIMIT).status == 204
    assert queued(mopidy) == ["fake:9", "fake:shop"]


def test_a_song_that_was_just_found_is_added_while_its_source_is_busy(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, library = shopping
    search = {"session": "a", "sources": ["shop"]}
    with server.stream("/api/search", {**search, "text": "mua"}) as first:
        first.next()
        first.rest()
    library.gate.close()
    with server.stream("/api/search", {**search, "text": "stuck"}) as stuck:
        stuck.next()
        library.gate.wait_until_reached()

        added(server, "shop:song:1")

        assert queued(mopidy) == ["shop:song:1"]
        assert library.calls == []
        library.gate.open()
        stuck.rest()


@pytest.mark.parametrize(
    "body",
    [
        {"at": "end"},
        {"uri": "", "at": "end"},
        {"uri": "  ", "at": "end"},
        {"uri": "shop:" + "x" * 1996, "at": "end"},
        {"uri": 1, "at": "end"},
        {"uri": "shop:song:1"},
        {"uri": "shop:song:1", "at": "soon"},
        {"uri": "shop:song:1", "at": ["end"]},
    ],
)
def test_an_invalid_addition_is_rejected(
    shopping: tuple[FakeMopidy, Server, Any], body: dict[str, Any]
) -> None:
    mopidy, server, library = shopping

    error_of(server.post(ADD, body), 400, "invalid_request")

    assert library.calls == []
    assert queued(mopidy) == []


@pytest.mark.parametrize("uri", ["nobody:song:1", "shop:nothing", "words"])
def test_a_song_that_does_not_exist_is_not_found(
    shopping: tuple[FakeMopidy, Server, Any], uri: str
) -> None:
    mopidy, server, _ = shopping
    mopidy.add("fake:1")

    error_of(add(server, uri), 404, "not_found")

    assert queued(mopidy) == ["fake:1"]


def test_a_source_that_fails_adds_nothing(
    shopping: tuple[FakeMopidy, Server, Any], caplog: pytest.LogCaptureFixture
) -> None:
    mopidy, server, _ = shopping

    error_of(add(server, "shop:broken"), 502, "mopidy_error")

    assert queued(mopidy) == []
    assert "Mopidy Coffee: shop could not look up a song" in caplog.text


def test_a_lookup_that_takes_too_long_adds_nothing(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, library = shopping
    library.gate.close()
    with (
        mock.patch.object(add_api, "LOOKUP_LIMIT", 0.5),
        ThreadPoolExecutor(1) as person,
    ):
        slow = person.submit(add, server, "shop:slow:1")
        library.gate.wait_until_reached()

        body = error_of(slow.result(timeout=LIMIT), 504, "mopidy_timeout")

    assert body["sent"] is False
    library.gate.open()
    added(server, "shop:slow:1")
    assert queued(mopidy) == ["fake:shop"]
    assert library.calls == ["shop:slow:1"]


@pytest.mark.parametrize(("place", "state"), [("next", "stopped"), ("now", "playing")])
def test_without_a_current_song_the_place_after_it_is_the_beginning(
    shopping: tuple[FakeMopidy, Server, Any], place: str, state: str
) -> None:
    mopidy, server, _ = shopping
    mopidy.add("fake:1", "fake:2")

    added(server, "fake:9", place)

    assert queued(mopidy) == ["fake:9", "fake:1", "fake:2"]
    assert playing(mopidy)[0] == state


@pytest.mark.parametrize(
    ("headers", "status", "code"),
    [
        ({"Origin": "http://evil.example"}, 403, "forbidden_origin"),
        ({"Content-Type": "text/plain"}, 415, "unsupported_media_type"),
    ],
)
def test_an_addition_from_elsewhere_is_rejected(
    shopping: tuple[FakeMopidy, Server, Any],
    headers: dict[str, str],
    status: int,
    code: str,
) -> None:
    mopidy, server, library = shopping
    body = '{"uri": "shop:song:1", "at": "end"}'
    headers = {"Content-Type": "application/json", **headers}

    error_of(server.request("POST", ADD, headers, body), status, code)

    assert library.calls == []
    assert queued(mopidy) == []


@pytest.fixture
def quiet(tmp_path: Path) -> Generator[tuple[FakeMopidy, Server, type[Shop]]]:
    """A server that reads nothing by itself, so core's lane is only for commands."""
    with mock.patch.object(StateHub, "start"), serving(tmp_path) as parts:
        yield parts


def test_an_addition_that_a_busy_core_still_works_on_may_happen(
    quiet: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = quiet
    mopidy.block_core()  # The shop is another actor, and still answers.

    with mock.patch.object(add_api, "COMMAND_LIMIT", 0.5):
        body = error_of(add(server, "shop:song:9"), 504, "mopidy_timeout")

    assert body["sent"] is True
    mopidy.unblock_core()
    while queued(mopidy) != ["fake:shop"]:  # Else the test's time runs out.
        time.sleep(0.01)


def test_an_addition_that_never_reached_a_busy_core_did_not_happen(
    quiet: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = quiet
    mopidy.block_core()  # The shop is another actor, and still answers.

    with mock.patch.object(add_api, "COMMAND_LIMIT", 0.5):
        first = add(server, "shop:album:1")  # Keeps core's lane.
        body = error_of(add(server, "shop:song:9"), 504, "mopidy_timeout")

    error_of(first, 504, "mopidy_timeout")
    assert body["sent"] is False
    mopidy.unblock_core()
    added(server, "shop:song:7")
    assert queued(mopidy) == ["fake:a1", "fake:a2", "fake:a3", "fake:shop"]


def test_play_next_right_after_play_now_comes_after_the_new_song(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    with mopidy.loading_slowly():
        added(server, "fake:8", "now")
        added(server, "fake:9", "next")

    assert queued(mopidy) == ["fake:1", "fake:8", "fake:9", "fake:2"]
    assert playing(mopidy) == ("playing", "fake:8")


def test_clear_right_after_play_now_keeps_the_new_song(
    shopping: tuple[FakeMopidy, Server, Any],
) -> None:
    mopidy, server, _ = shopping
    play_two(mopidy)

    with mopidy.loading_slowly():
        added(server, "fake:9", "now")
        assert server.post("/api/queue/clear", {}).status == 200

    assert queued(mopidy) == ["fake:9"]
    assert playing(mopidy) == ("playing", "fake:9")


@pytest.mark.parametrize("change", ["move", "shuffle"])
def test_play_next_after_a_change_of_the_queue_comes_after_the_current_song(
    shopping: tuple[FakeMopidy, Server, Any], change: str
) -> None:
    mopidy, server, _ = shopping
    ids = mopidy.add("fake:1", "fake:2", "fake:3")
    mopidy.play()
    body = {"tlid": ids[2], "after": ids[0]} if change == "move" else {}
    assert server.post(f"/api/queue/{change}", body).status in (200, 204)

    added(server, "fake:9", "next")

    assert queued(mopidy)[:2] == ["fake:1", "fake:9"]


def track_refs(*uris: str) -> list[Ref]:
    return [Ref.track(uri=Uri(uri), name=uri) for uri in uris]


def numbered(count: int) -> list[Ref]:
    return track_refs(*(f"fake:{n}" for n in range(count)))


@contextmanager
def browsing(
    data_dir: Path, entries: list[Ref]
) -> Generator[tuple[FakeMopidy, Server, type[Shelf]]]:
    """Mopidy with a source whose top folder has these entries."""
    library = shelf(root=entries)
    with (
        running_mopidy(libraries={"shelf": library}) as mopidy,
        running_server(mopidy.core, data_dir) as server,
    ):
        try:
            yield mopidy, server, library
        finally:
            library.browse_gate.open()
            library.lookup_gate.open()


def add_folder(server: Server, at: str = "end", uri: str = "shelf:root") -> Response:
    return server.post(ADD, {"uri": uri, "at": at, "folder": True})


@pytest.mark.parametrize("place", ["end", "next", "now"])
def test_a_folder_is_added_in_its_own_order(tmp_path: Path, place: str) -> None:
    songs = ["fake:c", "fake:a", "fake:b"]
    entries = [folder("shelf:sub", "Sub"), *track_refs(*songs)]
    with browsing(tmp_path, entries) as (mopidy, server, library):
        play_two(mopidy)

        response = add_folder(server, place)

        assert response.status == 204, response.body
        if place == "end":
            assert queued(mopidy) == ["fake:1", "fake:2", *songs]
        else:
            assert queued(mopidy) == ["fake:1", *songs, "fake:2"]
        assert playing(mopidy)[1] == ("fake:c" if place == "now" else "fake:1")
        added_tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    by_uri = {str(track.uri): track for track in added_tracks}
    assert [(by_uri[uri].name, by_uri[uri].length) for uri in songs] == [
        (f"Title of {uri}", 1000) for uri in songs
    ]
    assert "browse shelf:sub" not in library.calls


def test_a_folder_that_is_open_is_added_while_its_source_is_busy(
    tmp_path: Path,
) -> None:
    with browsing(tmp_path, numbered(3)) as (mopidy, server, library):
        open_folder(server)
        library.browse_gate.close()
        search = {"session": "b", "text": "stuck", "sources": ["shelf"]}
        with server.stream("/api/search", search) as stream:
            stream.next()
            library.browse_gate.wait_until_reached()

            response = add_folder(server)

            assert response.status == 204, response.body
            assert queued(mopidy) == ["fake:0", "fake:1", "fake:2"]
            library.browse_gate.open()
            stream.rest()


def test_a_folder_with_too_many_songs_is_refused(tmp_path: Path) -> None:
    with browsing(tmp_path, numbered(101)) as (mopidy, server, _):
        response = add_folder(server)

        error_of(response, 400, "invalid_request")
        assert queued(mopidy) == []


def test_a_song_that_a_folder_lists_twice_counts_once(tmp_path: Path) -> None:
    entries = [*numbered(100), *track_refs("fake:0")]
    with browsing(tmp_path, entries) as (mopidy, server, library):
        response = add_folder(server)

        assert response.status == 204, response.body
        tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
        assert len(tracks) == 100
        assert library.lookups == [25, 25, 25, 25]
        assert tracks[0].length == 1000


@pytest.mark.parametrize(
    ("entries", "uri"),
    [
        ([], "shelf:root"),
        ([Ref.directory(uri=Uri("shelf:sub"), name="Sub")], "shelf:root"),
        ([], "shop:album:1"),  # Its source has no folders.
    ],
)
def test_a_folder_without_songs_is_not_found(
    tmp_path: Path, entries: list[Ref], uri: str
) -> None:
    libraries = {"shelf": shelf(root=entries), "shop": shop()}
    with (
        running_mopidy(libraries=libraries) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        response = add_folder(server, uri=uri)

        error_of(response, 404, "not_found")
        assert queued(mopidy) == []


def test_songs_of_a_folder_that_look_alike_are_all_added(tmp_path: Path) -> None:
    with browsing(tmp_path, numbered(3)) as (mopidy, server, library):
        library.title = "The Hobbit"

        response = add_folder(server)

        assert response.status == 204, response.body
        assert queued(mopidy) == ["fake:0", "fake:1", "fake:2"]


def test_a_folder_that_fails_adds_nothing(tmp_path: Path) -> None:
    with browsing(tmp_path, numbered(3)) as (mopidy, server, library):
        library.lookup_error = True

        response = add_folder(server)

        error_of(response, 502, "mopidy_error")
        assert library.calls == ["browse shelf:root", "lookup"]
        assert queued(mopidy) == []


def test_a_folder_that_is_too_slow_adds_nothing(tmp_path: Path) -> None:
    with (
        limit_in_hand(add_api, "LOOKUP_LIMIT") as run_out,
        browsing(tmp_path, numbered(3)) as (mopidy, server, library),
        ThreadPoolExecutor(1) as person,
    ):
        library.lookup_gate.close()
        slow = person.submit(add_folder, server)
        library.lookup_gate.wait_until_reached()

        run_out()

        error_of(slow.result(timeout=LIMIT), 504, "mopidy_timeout")
        assert queued(mopidy) == []
        library.lookup_gate.open()


def test_a_folder_is_added_even_if_a_song_has_its_address(tmp_path: Path) -> None:
    library = shelf(found=numbered(2))
    with (
        running_mopidy(libraries={"shelf": library}) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        # The search finds a song under "shelf:found", which is then remembered.
        with server.stream("/api/search", {"session": "a", "text": "x"}) as stream:
            stream.rest()

        response = add_folder(server, uri="shelf:found")

        assert response.status == 204, response.body
        assert queued(mopidy) == ["fake:0", "fake:1"]


def test_only_a_folder_is_limited_to_100_songs(tmp_path: Path) -> None:
    class Long(Shop):
        def lookup(self, uri: Uri) -> list[Track]:
            return [Track(uri=Uri(f"fake:{n}"), name=str(n)) for n in range(101)]

    with (
        running_mopidy(libraries={"shop": Long}) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        added(server, "shop:album:long")

        assert len(queued(mopidy)) == 101


def test_only_true_makes_it_a_folder(shopping: tuple[FakeMopidy, Server, Any]) -> None:
    mopidy, server, _ = shopping

    response = server.post(ADD, {"uri": "fake:9", "at": "end", "folder": "false"})

    assert response.status == 204, response.body
    assert queued(mopidy) == ["fake:9"]


# A stored playlist can be added.


def add_playlist(
    server: Server, uri: str = "m3u:Mix.m3u8", at: str = "end"
) -> Response:
    return server.post(ADD, {"uri": uri, "at": at, "playlist": True})


def recording(uri: str, name: str) -> Track:
    artists = frozenset([Artist(name="Ann")])
    return Track(uri=Uri(uri), name=name, artists=artists, length=DurationMs(1000))


def in_queue(mopidy: FakeMopidy) -> list[tuple[str, str | None, list[str], int | None]]:
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    return [
        (
            str(track.uri),
            track.name,
            [artist.name or "" for artist in track.artists],
            track.length,
        )
        for track in tracks
    ]


@pytest.mark.parametrize("place", ["end", "next", "now"])
def test_a_stored_playlist_is_added_in_its_own_order(
    tmp_path: Path, place: str
) -> None:
    write_m3u(
        tmp_path,
        "Mix",
        ("Listed B", "fake:b"),
        ("Listed A", "other:a"),
        ("Again", "fake:b"),
        ("Twin", "fake:twin"),
        ("Twin", "other:twin"),
    )
    songs = [
        ("fake:b", "B", ["Ann"], 1000),
        ("other:a", "A", ["Ann"], 1000),
        # Two songs with the same title, artist and length.
        ("fake:twin", "Twin", ["Ann"], 1000),
        ("other:twin", "Twin", ["Ann"], 1000),
    ]
    with playlists_served(tmp_path) as (mopidy, server):
        for uri, name, _, _ in songs:
            mopidy.controls.tracks[uri] = recording(uri, name)
        play_two(mopidy)

        response = add_playlist(server, at=place)

        assert response.status == 204, response.body
        uris = [song[0] for song in songs]
        if place == "end":
            assert queued(mopidy) == ["fake:1", "fake:2", *uris]
            assert in_queue(mopidy)[2:] == songs
        else:
            assert queued(mopidy) == ["fake:1", *uris, "fake:2"]
            assert in_queue(mopidy)[1:5] == songs
        assert playing(mopidy)[1] == ("fake:b" if place == "now" else "fake:1")


def test_only_the_first_500_songs_of_a_playlist_are_added(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", *((str(n), f"nobody:{n}") for n in range(1000)))
    with playlists_served(tmp_path) as (mopidy, server):
        response = add_playlist(server)

        assert response.status == 204, response.body
        assert queued(mopidy) == [f"nobody:{n}" for n in range(500)]


def test_the_songs_of_a_playlist_are_waited_for_less_than_adding_may_take() -> None:
    # Or a stuck source would end the adding before it gives up on the details.
    assert search.DETAILS_LIMIT < add_api.LOOKUP_LIMIT


def test_a_playlist_is_added_although_a_source_is_stuck(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Known", ("A", "shelf:1"))
    write_m3u(tmp_path, "Mix", ("Slow", "tape:song:1"), ("A", "shelf:1"))
    library = tape()
    with tapes(tmp_path, tape=library, shelf=shelf()) as (mopidy, server):
        # So that the other song is there however slow the machine is.
        open_playlist(server, "m3u:Known.m3u8")
        library.gate.close()
        with (
            limit_in_hand(search, "DETAILS_LIMIT") as run_out,
            ThreadPoolExecutor(1) as person,
        ):
            adding = person.submit(add_playlist, server)
            library.gate.wait_until_reached()

            assert server.post("/api/mixer/volume", {"volume": 20}).status == 204
            assert not adding.done()
            run_out()
            response = adding.result(timeout=LIMIT)

        assert response.status == 204, response.body
        assert in_queue(mopidy) == [
            ("tape:song:1", "Slow", [], None),
            ("shelf:1", "Title of shelf:1", ["Ann"], 1000),
        ]


@pytest.mark.parametrize(
    "uri",
    [
        "m3u:Empty.m3u8",
        "m3u:Gone.m3u8",
        "shelf:album:1",  # Its source has no playlists.
        "nobody:1",
    ],
)
def test_a_playlist_that_is_gone_is_not_found(tmp_path: Path, uri: str) -> None:
    write_m3u(tmp_path, "Empty")
    with playlists_served(tmp_path, libraries={"shelf": shelf()}) as (mopidy, server):
        mopidy.add("fake:1")

        error_of(add_playlist(server, uri), 404, "not_found")

        assert queued(mopidy) == ["fake:1"]


@pytest.mark.parametrize("flag", ["true", 1, None])
def test_only_true_names_a_stored_playlist(tmp_path: Path, flag: object) -> None:
    write_m3u(tmp_path, "Mix", ("A", "fake:1"))
    with playlists_served(tmp_path) as (mopidy, server):
        body = {"uri": "m3u:Mix.m3u8", "at": "end", "playlist": flag}

        error_of(server.post(ADD, body), 404, "not_found")

        assert queued(mopidy) == []


@pytest.mark.parametrize(
    ("status", "code"), [(502, "mopidy_error"), (504, "mopidy_timeout")]
)
def test_a_playlist_that_cannot_be_read_adds_nothing(
    tmp_path: Path, status: int, code: str
) -> None:
    source = Extra(stored(playlist("tube:1", "One", Track(uri=Uri("fake:1")))))
    limit = 1.0 if status == 504 else add_api.LOOKUP_LIMIT
    with (
        mock.patch.object(add_api, "LOOKUP_LIMIT", limit),
        playlists_served(tmp_path, sources={"tube": source}) as (mopidy, server),
    ):
        if status == 502:
            source.playlists.broken = True
        else:
            source.playlists.gate.close()

        with ThreadPoolExecutor(1) as person:
            adding = person.submit(add_playlist, server, "tube:1")
            source.playlists.gate.wait_until_reached()

            body = error_of(adding.result(timeout=LIMIT), status, code)

        assert queued(mopidy) == []
    if status == 504:
        assert body["sent"] is False
