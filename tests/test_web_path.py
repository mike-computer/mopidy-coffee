from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from functools import partial
from pathlib import Path

import pytest
from mopidy.core import CoreProxy

from mopidy_coffee import __version__

from .fakes import running_mopidy
from .mopidy_http import Server, running_server, static_files

IMMUTABLE = "public, max-age=31536000, immutable"

type Serve = Callable[..., AbstractContextManager[Server]]


@pytest.fixture(scope="module")
def core() -> Iterator[CoreProxy]:
    with running_mopidy() as mopidy:
        yield mopidy.core


@pytest.fixture
def serve(core: CoreProxy, tmp_path: Path) -> Iterator[Serve]:
    static = tmp_path / "static"
    static.mkdir()
    with static_files(static):
        yield partial(running_server, core, tmp_path)


def assert_serves_everything_below(server: Server, base: str) -> None:
    page = server.get(f"{base}/")
    assert page.status == 200
    assert b"<title>Coffee</title>" in page.body

    asset = server.get(f"{base}/assets/app.js")
    assert asset.status == 200
    assert "javascript" in asset.headers["Content-Type"]

    version = server.get(f"{base}/api/version")
    assert version.status == 200
    assert version.headers["Content-Type"].startswith("application/json")
    assert version.json() == {"version": __version__}


def test_the_page_is_served_at_the_root_by_default(serve: Serve) -> None:
    with serve() as server:
        assert_serves_everything_below(server, "")


def test_the_page_is_served_at_a_custom_path(serve: Serve) -> None:
    with serve(path="/party") as server:
        assert_serves_everything_below(server, "/party")


def test_the_page_is_served_at_a_nested_path(serve: Serve) -> None:
    with serve(path="/party/box") as server:
        assert_serves_everything_below(server, "/party/box")


def test_a_path_with_special_characters_is_matched_literally(serve: Serve) -> None:
    with serve(path="/p.a~r-ty") as server:
        assert_serves_everything_below(server, "/p.a~r-ty")
        assert server.get("/pXa~r-ty/").status == 404


@pytest.mark.parametrize("path", ["/party", "/party/box"])
def test_a_path_without_its_trailing_slash_redirects_to_the_page(
    serve: Serve, path: str
) -> None:
    with serve(path=path) as server:
        response = server.get(path)

        assert response.status == 302
        assert not response.headers["Location"].startswith(("/", "http"))
        assert b"<title>Coffee</title>" in server.follow(path).body


@pytest.mark.parametrize("spelling", ["party", "/party", "/party/"])
def test_equivalent_spellings_of_a_path_are_the_same_path(
    serve: Serve, spelling: str
) -> None:
    with serve(path=spelling) as server:
        assert_serves_everything_below(server, "/party")


def test_other_web_clients_stay_reachable_when_the_path_is_the_root(
    serve: Serve,
) -> None:
    with serve(path="/", default_app="iris") as server:
        assert server.get("/iris/").body == b"this is iris"
        assert b"Mopidy" in server.get("/mopidy/").body
        for path in ("/nope", "/index.html", "/api/nope", "/coffee/assets/app.js"):
            assert server.get(path).status == 404


def test_mopidy_decides_about_the_root_when_the_path_is_not_the_root(
    serve: Serve,
) -> None:
    with serve(path="/coffee", default_app="iris") as server:
        response = server.get("/")

        assert response.status == 302
        assert response.headers["Location"] == "/iris/"


@pytest.mark.parametrize("path", ["/", "/party", "/party/box", "/coffee/shop"])
def test_the_coffee_address_redirects_to_the_configured_path(
    serve: Serve, path: str
) -> None:
    with serve(path=path) as server:
        response = server.get("/coffee/")

        assert response.status == 302
        assert not response.headers["Location"].startswith(("/", "http"))
        assert b"<title>Coffee</title>" in server.follow("/coffee/").body


def test_the_coffee_address_serves_the_page_when_it_is_the_configured_path(
    serve: Serve,
) -> None:
    with serve(path="/coffee") as server:
        assert_serves_everything_below(server, "/coffee")
        assert b"<title>Coffee</title>" in server.follow("/coffee").body


@pytest.mark.parametrize(("path", "base"), [("/", ""), ("/party", "/party")])
def test_cache_rules_are_the_same_at_every_path(
    serve: Serve, path: str, base: str
) -> None:
    with serve(path=path) as server:
        missing = server.get(f"{base}/assets/missing.js")
        assert missing.status == 404
        assert missing.headers["Cache-Control"] == "no-cache"

        for url, policy in (
            (f"{base}/", "no-cache"),
            (f"{base}/assets/app.js", IMMUTABLE),
        ):
            response = server.get(url)
            assert response.headers["Cache-Control"] == policy

            unchanged = server.get(url, {"If-None-Match": response.headers["Etag"]})
            assert unchanged.status == 304
            assert unchanged.headers["Cache-Control"] == policy
