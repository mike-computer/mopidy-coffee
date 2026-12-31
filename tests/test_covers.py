"""Covers over HTTP, with Mopidy's web server, a real Core and fake backends."""

import asyncio
import threading
import time
from collections.abc import Generator, Iterable
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any, cast
from unittest import mock
from urllib.parse import urljoin

import httpx
import pytest
from mopidy import backend
from mopidy.models import Image, SearchResult, Track
from mopidy.types import Uri

from mopidy_coffee import covers
from mopidy_coffee.sources import Sources

from .fakes import LIMIT, FakeMopidy, Gate, in_event_loop, running_mopidy
from .image_server import (
    AVIF,
    GIF,
    JPEG,
    PNG,
    WEBP,
    ImageServer,
    serving_images,
)
from .mopidy_http import Response, Server, running_server, static_files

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


@pytest.fixture
def images() -> Generator[ImageServer]:
    with serving_images() as server:
        yield server


@contextmanager
def showing(
    tmp_path: Path, addresses: Iterable[str], **server_settings: Any
) -> Generator[tuple[Server, list[str]]]:
    """A server whose songs have these images, and the addresses of the songs."""
    addresses = list(addresses)
    uris = [f"pics:{number}" for number in range(len(addresses))]
    library = pictures(
        {uri: [image(a)] for uri, a in zip(uris, addresses, strict=True)}
    )
    with (
        running_mopidy(libraries={"pics": library}) as mopidy,
        running_server(mopidy.core, tmp_path, **server_settings) as server,
    ):
        yield server, uris


def load(server: Server, id: str | None) -> Response:
    return server.get(f"/api/cover/{id}")


def load_cover(tmp_path: Path, address: str) -> Response:
    with showing(tmp_path, [address]) as (server, [uri]):
        return load(server, find(server, uri)[uri])


def test_an_image_from_another_server_is_delivered(
    tmp_path: Path, images: ImageServer
) -> None:
    response = load_cover(tmp_path, images.url("lying"))

    assert (response.status, response.body) == (200, JPEG)
    assert response.headers["Content-Type"] == "image/jpeg"
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Cross-Origin-Resource-Policy"] == "same-origin"
    assert response.headers["Cache-Control"] == "private, max-age=86400"
    [(_, asked)] = images.requests
    assert asked["Accept-Encoding"] == "identity"
    assert asked["User-Agent"].startswith("Mopidy-Coffee/")


@pytest.mark.parametrize(
    ("name", "body", "kind"),
    [
        ("png", PNG, "image/png"),
        ("gif", GIF, "image/gif"),
        ("webp", WEBP, "image/webp"),
        ("avif", AVIF, "image/avif"),
    ],
)
def test_every_known_type_of_image_is_delivered(
    tmp_path: Path, images: ImageServer, name: str, body: bytes, kind: str
) -> None:
    response = load_cover(tmp_path, images.url(name))

    assert (response.headers["Content-Type"], response.body) == (kind, body)


def test_the_cover_of_300_px_is_loaded(tmp_path: Path, images: ImageServer) -> None:
    library = pictures(
        {"pics:a": [image(images.url(f"width/{w}"), w) for w in (64, 300, 640)]}
    )
    with serving(tmp_path, pics=library) as (_, server):
        response = load(server, find(server, "pics:a")["pics:a"])

    assert response.body == JPEG + b"300"
    assert images.fetched() == ["/width/300"]


@pytest.mark.parametrize("path", ["/", "/music/coffee"])
def test_an_image_of_mopidys_web_server_is_redirected(
    tmp_path: Path, path: str
) -> None:
    base = "" if path == "/" else path
    library = pictures({"pics:a": [image("/local/a.jpg")]})
    with (
        running_mopidy(libraries={"pics": library}) as mopidy,
        running_server(mopidy.core, tmp_path, path=path) as server,
    ):
        found = server.post(f"{base}/api/covers", {"uris": ["pics:a"]})
        url = f"{base}/api/cover/{found.json()['covers']['pics:a']}"
        response = server.get(url)
        # Nothing tried to download it: it would be taken for broken by now.
        again = server.post(f"{base}/api/covers", {"uris": ["pics:a"]})

    assert again.json() == found.json()
    assert again.json()["covers"]["pics:a"]
    assert response.status == 302
    assert not response.headers["Location"].startswith("/")
    assert urljoin(url, response.headers["Location"]) == "/local/a.jpg"
    assert response.headers["Cache-Control"] == "private, max-age=86400"


def test_the_download_starts_when_the_cover_is_found(
    tmp_path: Path, images: ImageServer
) -> None:
    with showing(tmp_path, [images.url("jpeg")]) as (server, [uri]):
        find(server, uri)

        # No page has asked for the image yet.
        assert images.requested.wait(LIMIT)


def test_an_unknown_id_is_not_found(tmp_path: Path, images: ImageServer) -> None:
    with showing(tmp_path, [images.url("jpeg")]) as (server, _):
        response = load(server, "0" * 32)

    assert (response.status, response.json()["code"]) == (404, "not_found")
    assert response.headers["Cache-Control"] == "no-store"
    assert images.requests == []


@pytest.mark.parametrize(
    "name", ["svg", "html", "gzip", "empty", "error", "invalid address"]
)
def test_what_is_not_an_image_is_not_delivered(
    tmp_path: Path, images: ImageServer, name: str
) -> None:
    address = "http://h:abc/" if name == "invalid address" else images.url(name)

    response = load_cover(tmp_path, address)

    assert (response.status, response.json()["code"]) == (404, "not_found")


def test_an_image_that_is_too_large_is_given_up(
    tmp_path: Path, images: ImageServer
) -> None:
    response = load_cover(tmp_path, images.url("large"))

    assert response.status == 404
    assert images.closed.wait(LIMIT), "the rest was read"


def test_an_image_that_takes_too_long_is_given_up(
    tmp_path: Path, images: ImageServer
) -> None:
    with mock.patch.object(covers, "LOAD_LIMIT", 0.3):
        response = load_cover(tmp_path, images.url("trickle"))

    assert response.status == 404


@pytest.mark.parametrize(
    ("name", "status"),
    [("redirect/3", 200), ("redirect/4", 404), ("to-file", 404)],
)
def test_redirects_stay_on_the_web_and_are_limited(
    tmp_path: Path, images: ImageServer, name: str, status: int
) -> None:
    assert load_cover(tmp_path, images.url(name)).status == status


def test_the_body_of_a_redirect_is_not_read(
    tmp_path: Path, images: ImageServer
) -> None:
    response = load_cover(tmp_path, images.url("huge-redirect"))

    assert (response.status, response.body) == (200, JPEG)
    assert images.closed.wait(LIMIT), "the body was read to its end"


def test_scrolling_past_many_covers_breaks_none(
    tmp_path: Path, images: ImageServer
) -> None:
    addresses = [images.url(f"slow/{number}") for number in range(200)]
    with (
        mock.patch.object(covers, "LOAD_LIMIT", 0.5),
        showing(tmp_path, addresses) as (server, uris),
    ):
        batches = [uris[start : start + 10] for start in range(0, 200, 10)]
        ids: dict[str, str | None] = {}
        for batch in batches:
            ids |= find(server, *batch)
        with ThreadPoolExecutor(6) as page:
            last = list(page.map(lambda uri: load(server, ids[uri]), batches[-1]))
        fetched = len(images.fetched())
        again = [find(server, *batch) for batch in batches]

    assert [response.status for response in last] == [200] * 10
    assert fetched < 60
    assert all(id for found in again for id in found.values())


def test_waiting_for_a_slot_does_not_use_up_the_time(
    tmp_path: Path, images: ImageServer
) -> None:
    addresses = [images.url(f"slow/{number}") for number in range(8)]
    with (
        mock.patch.object(covers, "SLOTS", 1),
        mock.patch.object(covers, "LOAD_LIMIT", 0.5),
        showing(tmp_path, addresses) as (server, uris),
    ):
        ids = find(server, *uris)
        with ThreadPoolExecutor(8) as page:
            answers = list(page.map(lambda id: load(server, id), ids.values()))

    assert [response.status for response in answers] == [200] * 8


def test_covers_in_sight_do_not_wait_for_others(
    tmp_path: Path, images: ImageServer
) -> None:
    with serving_images() as other:
        hanging = [images.url(f"hang/{number}") for number in range(10)]
        with showing(tmp_path, [*hanging, other.url("jpeg")]) as (server, uris):
            find(server, *uris[:10])
            start = time.monotonic()
            response = load(server, find(server, uris[10])[uris[10]])
            took = time.monotonic() - start
            images.release.set()

    assert response.status == 200
    assert took < LIMIT / 2


def test_a_proxy_that_cannot_be_used(tmp_path: Path, images: ImageServer) -> None:
    proxy = {"scheme": "socks4", "hostname": "127.0.0.1", "port": 1}
    files = tmp_path / "static"
    files.mkdir()
    with (
        static_files(files),
        showing(tmp_path, [images.url("jpeg")], proxy=proxy) as (server, [uri]),
    ):
        page = server.get("/")
        response = load(server, find(server, uri)[uri])

    assert page.status == 200
    assert response.status == 404


def test_pages_share_one_download(tmp_path: Path, images: ImageServer) -> None:
    waiting = threading.Semaphore(0)
    original = covers.Covers.load

    async def noted(self: covers.Covers, id: str) -> Any:
        waiting.release()
        return await original(self, id)

    with (
        mock.patch.object(covers, "EARLY", 0),
        mock.patch.object(covers.Covers, "load", noted),
        showing(tmp_path, [images.url("gated")]) as (server, [uri]),
        ThreadPoolExecutor(2) as pages,
    ):
        id = find(server, uri)[uri]
        both = [pages.submit(load, server, id) for _ in range(2)]
        for _ in both:
            assert waiting.acquire(timeout=LIMIT)
        images.gate.set()
        answers = [page.result() for page in both]
        later = load(server, id)

    assert [response.body for response in [*answers, later]] == [JPEG] * 3
    assert images.fetched() == ["/gated"]


def test_a_broken_image_is_not_fetched_again(
    tmp_path: Path, images: ImageServer
) -> None:
    with showing(tmp_path, [images.url("html")]) as (server, [uri]):
        id = find(server, uri)[uri]
        assert load(server, id).status == 404
        assert find(server, uri) == {uri: None}
        assert load(server, id).status == 404

    assert images.fetched() == ["/html"]


@in_event_loop
async def test_a_page_that_leaves_does_not_cancel_the_download_of_others(
    images: ImageServer,
) -> None:
    library = pictures({"pics:a": [image(images.url("gated"))]})
    with running_mopidy(libraries={"pics": library}):
        sources = Sources()
        sources.start()
        async with httpx.AsyncClient() as client:
            shared = covers.Covers(sources, lambda: client)
            id = (await shared.find(["pics:a"]))["pics:a"]
            assert id
            leaving = asyncio.create_task(shared.load(id))
            staying = asyncio.create_task(shared.load(id))
            await asyncio.sleep(0)  # Both wait for the download.
            leaving.cancel()
            images.gate.set()

            loaded = await staying

    assert loaded
    assert loaded.data == JPEG


def test_a_cover_that_a_source_names_as_none_does_not_hide_the_others(
    tmp_path: Path,
) -> None:
    found = pictures({"pics:1": [image("https://img.example/1.jpg", 300)]})
    # As mopidy-youtube answers for a playlist that is gone.
    cast(dict[str, Any], found.images)["pics:gone"] = None
    cast(dict[str, Any], found.images)["pics:odd"] = [None]
    with (
        running_mopidy(libraries={"pics": found}) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        body = {"uris": ["pics:gone", "pics:1", "pics:odd"]}
        ids = server.post(COVERS, body).json()["covers"]

    assert ids["pics:1"]
    assert ids["pics:gone"] is ids["pics:odd"] is None
