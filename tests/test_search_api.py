"""Search over HTTP, with Mopidy's web server, a real Core and fake backends."""

import http.client
import threading
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, cast
from unittest import mock

import pytest
from mopidy import backend
from mopidy.models import SearchResult, Track
from mopidy.types import Percentage, Uri

from mopidy_coffee import api, search_api

from .fakes import LIMIT, FakeMopidy, Gate, running_mopidy
from .mopidy_http import Server, running_server

SEARCH = "/api/search"
OPEN = "/api/open"


class Hits(backend.LibraryProvider):
    """Finds one track named like the text, and notes what it was asked."""

    calls: list[str]

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [text] = query["any"]
        self.calls.append(f"search {text}")
        return SearchResult(tracks=(Track(uri=Uri("hits:track:1"), name=text),))

    def lookup(self, uri: Uri) -> list[Track]:
        self.calls.append(f"lookup {uri}")
        return [Track(uri=uri, name="Looked up")]


def hits() -> type[Hits]:
    return cast(type[Hits], type("Hits", (Hits,), {"calls": []}))


class Raising(backend.LibraryProvider):
    def search(self, query: Any, uris: Any = None, exact: bool = False) -> None:
        raise RuntimeError("broken")


class Nonsense(backend.LibraryProvider):
    def search(self, query: Any, uris: Any = None, exact: bool = False) -> Any:
        return ["not a search result"]


class LookupOnly(backend.LibraryProvider):
    def lookup(self, uri: Uri) -> list[Track]:
        return []


@contextmanager
def serving(
    tmp_path: Path, **libraries: type[backend.LibraryProvider]
) -> Generator[tuple[FakeMopidy, Server]]:
    """Mopidy with the fake backends "fake" and "other", and these libraries."""
    with (
        running_mopidy(libraries=libraries) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        yield mopidy, server


def ask(server: Server, text: str, **fields: Any) -> list[dict[str, Any]]:
    """All messages of a search."""
    body = {"session": "a", "text": text, **fields}
    with server.stream(SEARCH, body) as stream:
        assert stream.response.status == 200
        return stream.rest()


def statuses(messages: list[dict[str, Any]]) -> dict[str, str]:
    """The last status of each source."""
    start, *results = messages
    found = {source["id"]: source["status"] for source in start["sources"]}
    return found | {m["id"]: m["status"] for m in results if m["type"] == "source"}


def results_of(messages: list[dict[str, Any]], source: str) -> dict[str, Any]:
    [message] = [m for m in messages if m.get("id") == source]
    return message


def test_the_first_message_arrives_before_any_source_has_answered(
    tmp_path: Path,
) -> None:
    with serving(tmp_path, lookup=LookupOnly) as (mopidy, server):
        mopidy.controls.search_gate.close()
        with server.stream(SEARCH, {"session": "a", "text": "slow"}) as stream:
            headers = stream.response.headers
            start = stream.next()

    assert headers["Content-Type"] == "application/x-ndjson"
    assert headers["Cache-Control"] == "no-store"
    assert headers["X-Accel-Buffering"] == "no"
    assert start == {
        "type": "start",
        "link": False,
        "sources": [
            {"id": "fake", "name": "fake", "status": "searching"},
            {"id": "lookup", "name": "lookup", "status": "not_supported"},
            {"id": "other", "name": "other", "status": "searching"},
        ],
    }


def test_results_arrive_as_soon_as_their_source_has_answered(tmp_path: Path) -> None:
    with serving(tmp_path, hits=hits()) as (mopidy, server):
        mopidy.controls.search_gate.close()
        with server.stream(SEARCH, {"session": "a", "text": "Slow"}) as stream:
            stream.next()
            first = stream.next()
            mopidy.controls.search_gate.open()
            others = stream.rest()

    assert first == {
        "type": "source",
        "id": "hits",
        "status": "done",
        "tracks": [
            {
                "uri": "hits:track:1",
                "title": "slow",
                "artists": [],
                "album": None,
                "lengthMs": None,
            }
        ],
        "artists": [],
        "albums": [],
    }
    assert sorted(m["id"] for m in others[:-1]) == ["fake", "other"]


def test_a_source_that_cannot_search_is_reported_as_not_supported(
    tmp_path: Path,
) -> None:
    with serving(tmp_path, lookup=LookupOnly) as (_, server):
        messages = ask(server, "x")

    assert statuses(messages)["lookup"] == "not_supported"
    assert "lookup" not in [m.get("id") for m in messages]


def test_a_source_that_fails_does_not_affect_the_others(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    with serving(tmp_path, raising=Raising, nonsense=Nonsense) as (mopidy, server):
        ask(server, "x")
        mopidy.other_backend.actor_ref.stop()
        messages = ask(server, "y")

    assert statuses(messages) == {
        "fake": "done",
        "nonsense": "failed",
        "other": "failed",
        "raising": "failed",
    }
    assert results_of(messages, "raising")["tracks"] == []
    assert "Mopidy Coffee: raising could not answer" in caplog.text


def test_a_source_that_is_too_slow_is_reported_as_timed_out(tmp_path: Path) -> None:
    gate = Gate()

    class Stuck(backend.LibraryProvider):
        def search(
            self, query: Any, uris: Any = None, exact: bool = False
        ) -> SearchResult:
            return SearchResult(tracks=(Track(uri=Uri("stuck:1"), name="mua"),))

        def get_distinct(self, field: Any, query: Any = None) -> set[str]:
            gate.pass_through()
            return set()

    with (
        mock.patch.object(search_api, "ANSWER_LIMIT", 0.2),
        serving(tmp_path, stuck=Stuck) as (_, server),
    ):
        gate.close()
        try:
            messages = ask(server, "mua")
        finally:
            gate.open()

    stuck = results_of(messages, "stuck")
    assert stuck["status"] == "timed_out"
    assert [track["uri"] for track in stuck["tracks"]] == ["stuck:1"]


@pytest.mark.parametrize("sources", [None, []])
def test_a_complete_stream_has_an_end_message(
    tmp_path: Path, sources: list[str] | None
) -> None:
    with serving(tmp_path) as (_, server):
        messages = ask(server, "x", sources=sources)

    assert messages[-1] == {"type": "end", "reason": "complete"}
    assert len(messages) == (2 if sources == [] else 4)


@pytest.mark.parametrize(
    "body",
    [
        {"text": "x"},
        {"session": "", "text": "x"},
        {"session": "a" * 65, "text": "x"},
        {"session": 1, "text": "x"},
        {"session": "a"},
        {"session": "a", "text": ""},
        {"session": "a", "text": "x" * 2001},
        {"session": "a", "text": ["x"]},
        {"session": "a", "text": "("},
        {"session": "a", "text": ' " '},
        {"session": "a", "text": "x", "sources": ["nowhere"]},
        {"session": "a", "text": "x", "sources": "fake"},
        {"session": "a", "text": "x", "sources": [1]},
        {"session": "a", "text": "x", "sources": [["fake"]]},
    ],
)
def test_an_invalid_search_is_rejected(tmp_path: Path, body: dict[str, Any]) -> None:
    with serving(tmp_path) as (mopidy, server):
        response = server.post(SEARCH, body)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert mopidy.controls.searches == []


def test_another_website_cannot_search(tmp_path: Path) -> None:
    with serving(tmp_path) as (mopidy, server):
        response = server.post(
            SEARCH, {"session": "a", "text": "x"}, {"Origin": "http://evil.example"}
        )

    assert response.status == 403
    assert response.json()["code"] == "forbidden_origin"
    assert mopidy.controls.searches == []


def test_a_repeated_search_is_answered_from_the_cache(tmp_path: Path) -> None:
    library = hits()
    with serving(tmp_path, hits=library) as (_, server):
        first = results_of(ask(server, "x"), "hits")
        again = results_of(ask(server, "x", session="b"), "hits")

    assert first == again
    assert library.calls == ["search x"]


def test_identical_searches_share_one_call(tmp_path: Path) -> None:
    with serving(tmp_path) as (mopidy, server):
        mopidy.controls.search_gate.close()
        with (
            server.stream(SEARCH, {"session": "a", "text": "Slow  One"}) as first,
            server.stream(SEARCH, {"session": "b", "text": "slow one"}) as second,
        ):
            first.next()
            second.next()
            mopidy.controls.search_gate.open()
            answers = [first.rest(), second.rest()]

    for messages in answers:
        assert [m["status"] for m in messages[:-1]] == ["done", "done"]
    # Once by each of the two backends.
    assert mopidy.controls.searches == ["slow one", "slow one"]


@pytest.mark.parametrize(
    "uri", ["hits:track:1", "hits:album:1", "hits:playlist:1", " hits:track:1 "]
)
def test_a_pasted_uri_is_looked_up_only_in_its_source(tmp_path: Path, uri: str) -> None:
    library = hits()
    with serving(tmp_path, hits=library) as (mopidy, server):
        start, result, end = ask(server, uri)

    assert start["link"] is True
    assert [source["id"] for source in start["sources"]] == ["hits"]
    assert [track["title"] for track in result["tracks"]] == ["Looked up"]
    assert end["reason"] == "complete"
    assert library.calls == [f"lookup {uri.strip()}"]
    assert mopidy.controls.searches == []


def test_a_web_link_reaches_its_source_as_a_uri(tmp_path: Path) -> None:
    library = hits()
    with serving(tmp_path, youtube=library) as (_, server):
        ask(server, "https://youtu.be/dQw4w9WgXcQ")

    assert library.calls == ["lookup youtube:video:dQw4w9WgXcQ"]


@pytest.mark.parametrize(
    "text",
    [
        "https://youtu.be/dQw4w9WgXcQ",
        "https://www.youtube.com/@queen",
        "http://example.org/x.mp3",
    ],
)
def test_a_link_that_no_source_can_open_finds_nothing(
    tmp_path: Path, text: str
) -> None:
    with serving(tmp_path) as (mopidy, server):
        messages = ask(server, text)

    assert messages == [
        {"type": "start", "link": True, "sources": []},
        {"type": "end", "reason": "complete"},
    ]
    assert mopidy.controls.searches == []


def test_words_with_a_colon_are_searched_in_every_source(tmp_path: Path) -> None:
    with serving(tmp_path) as (mopidy, server):
        messages = ask(server, "AC:DC")

    assert messages[0]["link"] is False
    assert mopidy.controls.searches == ["ac:dc", "ac:dc"]


@contextmanager
def busy_source(mopidy: FakeMopidy, server: Server) -> Generator[None]:
    """Keep "fake" busy with another session's search until the block ends."""
    mopidy.controls.search_gate.close()
    body = {"session": "other", "text": "slow busy", "sources": ["fake"]}
    with server.stream(SEARCH, body) as stream:
        stream.next()
        mopidy.controls.search_gate.wait_until_reached()
        yield
        mopidy.controls.search_gate.open()
        assert stream.rest()[-1]["reason"] == "complete"


def test_a_newer_search_replaces_the_older_one_and_its_retries(
    tmp_path: Path,
) -> None:
    old = {"session": "a", "text": "old", "sources": ["fake"]}
    with (
        serving(tmp_path) as (mopidy, server),
        busy_source(mopidy, server),
        server.stream(SEARCH, old) as first,
        server.stream(SEARCH, old) as retry,
    ):
        first.next()
        retry.next()
        with server.stream(SEARCH, {**old, "text": "new"}) as newer:
            newer.next()
            ends = [first.rest(), retry.rest()]
            mopidy.controls.search_gate.open()
            results = newer.rest()

    assert ends == [[{"type": "end", "reason": "replaced"}]] * 2
    assert results[-1]["reason"] == "complete"
    assert mopidy.controls.searches == ["slow busy", "new"]


def test_searches_of_other_sessions_are_not_replaced(tmp_path: Path) -> None:
    with (
        serving(tmp_path) as (mopidy, server),
        busy_source(mopidy, server),
        server.stream(SEARCH, {"session": "a", "text": "one"}) as first,
        server.stream(SEARCH, {"session": "b", "text": "two"}) as second,
    ):
        first.next()
        second.next()
        mopidy.controls.search_gate.open()
        answers = [first.rest(), second.rest()]

    for messages in answers:
        assert [m["status"] for m in messages[:-1]] == ["done", "done"]
        assert messages[-1]["reason"] == "complete"


def test_retrying_one_source_leaves_the_search_running(tmp_path: Path) -> None:
    with serving(tmp_path, raising=Raising) as (mopidy, server):
        mopidy.controls.search_gate.close()
        body = {"session": "a", "text": "slow one", "sources": ["fake", "raising"]}
        with server.stream(SEARCH, body) as first:
            first.next()
            assert first.next()["status"] == "failed"
            retry = ask(server, "  SLOW   One ", sources=["raising"])
            mopidy.controls.search_gate.open()
            rest = first.rest()

    assert [source["id"] for source in retry[0]["sources"]] == ["raising"]
    assert retry[-1]["reason"] == "complete"
    assert [m.get("status") for m in rest] == ["done", None]
    assert rest[-1]["reason"] == "complete"


def test_a_search_whose_client_has_left_is_not_sent(tmp_path: Path) -> None:
    with serving(tmp_path) as (mopidy, server), busy_source(mopidy, server):
        body = {"session": "a", "text": "dropped", "sources": ["fake"]}
        with server.stream(SEARCH, body) as leaving:
            leaving.next()
        body = {"session": "b", "text": "after", "sources": ["fake"]}
        with server.stream(SEARCH, body) as later:
            later.next()
            mopidy.controls.search_gate.open()
            later.rest()

    assert mopidy.controls.searches == ["slow busy", "after"]


class Huge(backend.LibraryProvider):
    """More than the buffers between server and client can hold."""

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        return SearchResult(
            tracks=tuple(
                Track(uri=Uri(f"huge:{n}"), name="x" * 50_000) for n in range(100)
            )
        )


def test_a_client_that_does_not_read_its_results_is_disconnected(
    tmp_path: Path,
) -> None:
    stopped = threading.Event()
    stop = search_api.Request.stop

    def noting(request: search_api.Request) -> None:
        stopped.set()
        stop(request)

    body = {"session": "a", "text": "dropped", "sources": ["fake", "huge"]}
    with (
        mock.patch.object(api, "SEND_LIMIT", 0.3),
        serving(tmp_path, huge=Huge) as (mopidy, server),
        busy_source(mopidy, server),
    ):
        with (
            mock.patch.object(search_api.Request, "stop", noting),
            server.stream(SEARCH, body, receive_buffer=4096) as stream,
        ):
            stream.next()
            assert stopped.wait(LIMIT), "the client was not disconnected"
            with pytest.raises((http.client.IncompleteRead, ConnectionError)):
                stream.response.read()
        mopidy.controls.search_gate.open()
        ask(server, "after", session="b", sources=["fake"])

    assert mopidy.controls.searches == ["slow busy", "after"]


def open_item(server: Server, **fields: Any) -> list[dict[str, Any]]:
    """All messages of an opened album or artist."""
    with server.stream(OPEN, {"session": "a", **fields}) as stream:
        assert stream.response.status == 200
        return stream.rest()


@pytest.mark.parametrize(
    "body",
    [
        {"source": "hits", "type": "album", "uri": "hits:album:1"},
        {"session": "a", "type": "album", "uri": "hits:album:1"},
        {"session": "a", "source": "nowhere", "type": "album", "uri": "hits:album:1"},
        {"session": "a", "source": "hits", "type": "playlist", "uri": "hits:1"},
        {"session": "a", "source": "hits", "uri": "hits:album:1"},
        {"session": "a", "source": "hits", "type": "album", "uri": None},
        {"session": "a", "source": "hits", "type": "album"},
        {"session": "a", "source": "hits", "type": "album", "uri": ""},
        {"session": "a", "source": "hits", "type": "album", "uri": 1},
        {"session": "a", "source": "hits", "type": "album", "uri": "fake:album:1"},
        {"session": "a", "source": "hits", "type": "artist", "uri": "hits:artist:1"},
        {"session": "a", "source": "hits", "type": "artist", "name": ""},
        {"session": "a", "source": "hits", "type": "artist", "name": ["Q"]},
        {"session": "a", "source": "hits", "type": "artist", "name": "Q" * 2001},
    ],
)
def test_an_invalid_open_request_is_rejected(
    tmp_path: Path, body: dict[str, Any]
) -> None:
    library = hits()
    with serving(tmp_path, hits=library) as (_, server):
        response = server.post(OPEN, body)

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert library.calls == []


def test_an_album_and_an_artist_are_opened(tmp_path: Path) -> None:
    library = hits()
    with serving(tmp_path, hits=library) as (_, server):
        start, album, end = open_item(
            server, source="hits", type="album", uri="hits:album:1"
        )
        artist = open_item(server, source="hits", type="artist", name="Queen")

    assert start == {
        "type": "start",
        "link": False,
        "sources": [{"id": "hits", "name": "hits", "status": "searching"}],
    }
    assert [track["title"] for track in album["tracks"]] == ["Looked up"]
    assert end == {"type": "end", "reason": "complete"}
    assert artist[1]["status"] == "done"
    assert library.calls == ["lookup hits:album:1", "search queen"]


def test_a_source_that_cannot_open_albums_is_reported_as_not_supported(
    tmp_path: Path,
) -> None:
    # The library "raising" has a search of its own, but no lookup.
    with serving(tmp_path, raising=Raising) as (_, server):
        messages = open_item(
            server, source="raising", type="album", uri="raising:album:1"
        )

    assert messages == [
        {
            "type": "start",
            "link": False,
            "sources": [
                {"id": "raising", "name": "raising", "status": "not_supported"}
            ],
        },
        {"type": "end", "reason": "complete"},
    ]


def test_opening_an_album_leaves_the_search_running(tmp_path: Path) -> None:
    with serving(tmp_path, hits=hits()) as (mopidy, server):
        mopidy.controls.search_gate.close()
        body = {"session": "a", "text": "slow one", "sources": ["fake"]}
        with server.stream(SEARCH, body) as search:
            search.next()
            opened = open_item(server, source="hits", type="album", uri="hits:album:1")
            mopidy.controls.search_gate.open()
            rest = search.rest()

    assert opened[-1]["reason"] == "complete"
    assert [m.get("status") for m in rest] == ["done", None]
    assert rest[-1]["reason"] == "complete"


@contextmanager
def stuck_source(mopidy: FakeMopidy, server: Server) -> Generator[None]:
    """Keep "fake" stuck in a search, with those of other sessions waiting for it."""
    mopidy.controls.search_gate.close()
    body = {"text": "slow 1", "sources": ["fake"]}
    with server.stream(SEARCH, {"session": "1", **body}) as first:
        first.next()
        mopidy.controls.search_gate.wait_until_reached()
        with (
            server.stream(SEARCH, {**body, "session": "2", "text": "slow 2"}) as second,
            server.stream(SEARCH, {**body, "session": "3", "text": "slow 3"}) as third,
        ):
            second.next()
            third.next()
            try:
                yield
                # Still stuck: nothing else has reached it.
                assert mopidy.controls.searches.count("slow 1") == 1
                assert "slow 2" not in mopidy.controls.searches
            finally:
                mopidy.controls.search_gate.open()


def test_a_slow_source_delays_neither_other_sources_nor_core_nor_the_web_server(
    tmp_path: Path,
) -> None:
    with (
        serving(tmp_path, hits=hits()) as (mopidy, server),
        stuck_source(mopidy, server),
        server.stream(SEARCH, {"session": "quick", "text": "quick"}) as quick,
    ):
        quick.next()
        answered = sorted(quick.next()["id"] for _ in range(2))
        mopidy.core.mixer.set_volume(Percentage(30)).get(timeout=LIMIT)
        volume = mopidy.core.mixer.get_volume().get(timeout=LIMIT)
        version = server.get("/api/version")

    assert answered == ["hits", "other"]
    assert volume == 30
    assert version.status == 200


def test_a_track_of_another_source_starts_while_a_source_is_stuck(
    tmp_path: Path,
) -> None:
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("other:1")
        with stuck_source(mopidy, server):
            mopidy.play()
