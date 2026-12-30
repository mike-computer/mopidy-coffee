"""Covers over HTTP, with Mopidy's web server, a real Core and fake backends."""

import threading
from collections.abc import Generator, Iterable
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any, cast
from unittest import mock

import pytest
from mopidy import backend
from mopidy.models import Image, SearchResult, Track
from mopidy.types import Uri

from mopidy_coffee import covers

from .fakes import LIMIT, FakeMopidy, Gate, running_mopidy
from .mopidy_http import Server, running_server

COVERS = "/api/covers"


def image(uri: str, width: int | None = None) -> Image:
    return Image(uri=Uri(uri), width=width, height=width)


class Pictures(backend.LibraryProvider):
    """Has the images of the test's choice, and notes what it was asked for."""

    images: dict[str, list[Image]]
    calls: list[list[str]]
    gate: Gate

    def get_images(self, uris: Iterable[Uri]) -> dict[Uri, list[Image]]:
        self.calls.append(list(uris))
        self.gate.pass_through()
        return {uri: self.images[uri] for uri in uris if uri in self.images}

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [text] = query["any"]
        return SearchResult(tracks=(Track(uri=Uri("pics:track:1"), name=text),))


def pictures(images: dict[str, list[Image]] | None = None) -> type[Pictures]:
    state = {"images": images or {}, "calls": [], "gate": Gate()}
    return cast(type[Pictures], type("Pictures", (Pictures,), state))


class Broken(backend.LibraryProvider):
    calls: list[list[str]]

    def get_images(self, uris: Iterable[Uri]) -> dict[Uri, list[Image]]:
        self.calls.append(list(uris))
        raise RuntimeError("broken")


class Imageless(backend.LibraryProvider):
    def lookup(self, uri: Uri) -> list[Track]:
        return []


@contextmanager
def serving(
    tmp_path: Path, **libraries: type[backend.LibraryProvider]
) -> Generator[tuple[FakeMopidy, Server]]:
    with (
        running_mopidy(libraries=libraries) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        try:
            yield mopidy, server
        finally:
            for library in libraries.values():
                if issubclass(library, Pictures):
                    library.gate.open()


def find(server: Server, *uris: str) -> dict[str, str | None]:
    response = server.post(COVERS, {"uris": list(uris)})
    assert response.status == 200, response.body
    return response.json()["covers"]


def test_covers_of_queued_songs_are_found(tmp_path: Path) -> None:
    library = pictures({"pics:a": [image("https://example.test/a.jpg")]})
    with serving(tmp_path, pics=library) as (mopidy, server):
        mopidy.add("pics:a", "pics:b")

        found = find(server, "pics:a", "pics:b")

    assert found["pics:b"] is None
    assert len(found["pics:a"] or "") == 32
    assert library.calls == [["pics:a", "pics:b"]]


def test_a_source_that_fails_to_find_covers(tmp_path: Path) -> None:
    broken = cast(type[Broken], type("Broken", (Broken,), {"calls": []}))
    with serving(tmp_path, broken=broken, imageless=Imageless) as (_, server):
        uris = ("broken:a", "imageless:a", "nobody:a")

        assert find(server, *uris) == dict.fromkeys(uris)
        assert find(server, *uris) == dict.fromkeys(uris)

    assert broken.calls == [["broken:a"]]


@pytest.mark.parametrize(
    ("widths", "chosen"),
    [
        ((64, 300, 640), 300),
        ((640, 301, 64), 301),
        ((64, 200, None), 200),
        ((None,), None),
    ],
)
def test_the_smallest_image_that_is_wide_enough_is_chosen(
    widths: tuple[int | None, ...], chosen: int | None
) -> None:
    images = [image(f"https://example.test/{width}", width) for width in widths]

    assert covers.choose(images) == f"https://example.test/{chosen}"


def test_only_addresses_that_can_be_delivered_are_chosen() -> None:
    images = [image("file:///a.jpg", 300), image("data:image/png,x", 400)]

    assert covers.choose(images) is None
    assert covers.choose([*images, image("/local/a.jpg")]) == "/local/a.jpg"
    assert covers.choose([]) is None


def test_a_slow_source_is_asked_once(tmp_path: Path) -> None:
    slow = pictures({"slow:a": [image("https://example.test/slow.jpg")]})
    fast = pictures({"pics:a": [image("https://example.test/a.jpg")]})
    with (
        serving(tmp_path, slow=slow, pics=fast) as (_, server),
        mock.patch.object(covers, "FIND_LIMIT", 0.5),
    ):
        slow.gate.close()
        first = find(server, "slow:a", "pics:a")
        # In a batch of its own, so that only the server can know that it asks.
        assert find(server, "slow:a", "slow:b") == {}
        slow.gate.open()
        second = find(server, "slow:a", "slow:b")

    assert list(first) == ["pics:a"]
    assert first["pics:a"]
    assert second["slow:a"]
    assert slow.calls == [["slow:a"], ["slow:b"]]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"uris": "pics:a"},
        {"uris": []},
        {"uris": [f"pics:{n}" for n in range(11)]},
        {"uris": ["pics:a", 1]},
        {"uris": ["pics:a", None]},
        {"uris": [""]},
        {"uris": ["pics:" + "x" * 1996]},
    ],
)
def test_a_list_of_covers_that_is_not_valid_is_rejected(
    tmp_path: Path, body: Any
) -> None:
    with serving(tmp_path) as (_, server):
        response = server.post(COVERS, body)

    assert (response.status, response.json()["code"]) == (400, "invalid_request")


def test_covers_are_asked_for_by_the_page_only(tmp_path: Path) -> None:
    with serving(tmp_path) as (_, server):
        response = server.post(
            COVERS, {"uris": ["pics:a"]}, {"Origin": "http://elsewhere.test"}
        )

    assert response.status == 403


def test_a_slow_cover_delays_neither_commands_nor_other_sources(
    tmp_path: Path,
) -> None:
    slow = pictures()
    other = pictures()
    with (
        serving(tmp_path, slow=slow, pics=other) as (_, server),
        mock.patch.object(covers, "FIND_LIMIT", LIMIT),
        ThreadPoolExecutor(1) as page,
    ):
        slow.gate.close()
        waiting = page.submit(find, server, "slow:a")
        slow.gate.wait_until_reached()
        answered = threading.Event()

        def another_page() -> None:
            assert server.post("/api/playback/pause", {}).status == 204
            body = {"session": "a", "text": "x", "sources": ["pics"]}
            with server.stream("/api/search", body) as stream:
                assert [line["type"] for line in stream.rest()][-1] == "end"
            answered.set()

        with ThreadPoolExecutor(1) as second:
            second.submit(another_page).result(timeout=LIMIT / 2)
        assert answered.is_set()
        assert not waiting.done()

        slow.gate.open()
        assert waiting.result(timeout=LIMIT) == {"slow:a": None}


def test_an_address_is_asked_for_once_in_one_request(tmp_path: Path) -> None:
    library = pictures()
    with serving(tmp_path, pics=library) as (_, server):
        assert find(server, "pics:a", "pics:a") == {"pics:a": None}

    assert library.calls == [["pics:a"]]
