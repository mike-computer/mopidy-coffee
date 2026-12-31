import configparser
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from functools import partial
from pathlib import Path

import pytest
from mopidy.core import CoreProxy

from mopidy_coffee import TEMPLATES, Extension, __version__

from .fakes import running_mopidy
from .mopidy_http import Server, running_server, static_files

type Serve = Callable[..., AbstractContextManager[Server]]


@pytest.fixture(scope="module")
def core() -> Iterator[CoreProxy]:
    with running_mopidy() as mopidy:
        yield mopidy.core


@pytest.fixture
def static(tmp_path: Path) -> Iterator[Path]:
    directory = tmp_path / "static"
    directory.mkdir()
    with static_files(directory):
        yield directory


@pytest.fixture
def serve(core: CoreProxy, tmp_path: Path, static: Path) -> Serve:
    return partial(running_server, core, tmp_path)


def deserialize_template(value: str) -> dict[str, str]:
    """The errors for a configuration with this `coffee/template`."""
    extension = Extension()
    parser = configparser.RawConfigParser()
    parser.read_string(extension.get_default_config())
    values = {**parser["coffee"], "template": value}
    return extension.get_config_schema().deserialize(values)[1]


def default_of(server: Server, path: str = "/") -> bytes:
    page = server.get(path)
    assert page.status == 200
    assert page.headers["Content-Type"].startswith("text/html")
    return page.body


def test_the_default_look_is_pour(serve: Serve) -> None:
    parser = configparser.RawConfigParser()
    parser.read_string(Extension().get_default_config())
    assert parser["coffee"]["template"] == "pour"

    with serve() as server:
        assert b'data-default-template="pour"' in default_of(server)


@pytest.mark.parametrize(("path", "page"), [("/", "/"), ("/party", "/party/")])
def test_the_configured_default_reaches_the_page(
    serve: Serve, path: str, page: str
) -> None:
    with serve(path=path, template="line") as server:
        assert b'data-default-template="line"' in default_of(server, page)


@pytest.mark.parametrize("value", ["nope", ""])
def test_an_unknown_default_look_is_a_configuration_error(value: str) -> None:
    errors = deserialize_template(value)

    assert list(errors) == ["template"]
    expected = "must be one of 'pour', 'line'" if value else "must be set"
    assert expected in errors["template"]


def test_a_changed_default_is_not_hidden_by_the_browser_cache(
    serve: Serve, static: Path
) -> None:
    with serve(template="pour") as server:
        first = server.get("/")
    cached = {"If-None-Match": first.headers["Etag"]}
    assert first.headers["Cache-Control"] == "no-cache"

    with serve(template="line") as server:
        changed = server.get("/", cached)
        assert changed.status == 200
        assert b'data-default-template="line"' in changed.body

        unchanged = server.get("/", {"If-None-Match": changed.headers["Etag"]})
        assert unchanged.status == 304
        assert unchanged.headers["Cache-Control"] == "no-cache"

        head = server.request("HEAD", "/")
        assert head.status == 200
        assert head.body == b""
        assert head.headers["Content-Length"] == str(len(changed.body))

        assert server.request("POST", "/", body="").status == 405

        (static / "index.html").unlink()
        missing = server.get("/")
        assert missing.status == 404
        assert missing.headers["Cache-Control"] == "no-cache"


def test_the_configuration_knows_every_shipped_template() -> None:
    folders = Path(__file__).parent.parent / "web" / "src" / "templates"

    # Beside the folders lie the tests that run against every template.
    names = [path.name for path in folders.iterdir() if path.is_dir()]

    assert sorted(names) == sorted(TEMPLATES)


@pytest.mark.parametrize(
    ("switches", "offered"),
    [
        ({}, b'data-jumps="now next"'),
        ({"play_now": False}, b'data-jumps="next"'),
        ({"play_now": False, "play_next": False}, b'data-jumps=""'),
    ],
)
def test_the_page_knows_what_is_switched_off(
    serve: Serve, switches: dict[str, bool], offered: bytes
) -> None:
    with serve(template="line", **switches) as server:
        page = default_of(server)

    assert offered in page
    assert b'data-default-template="line"' in page
    assert page.count(b"data-jumps") == 1
    assert f'data-version="{__version__}"'.encode() in page


@pytest.mark.parametrize(
    ("setting", "told"),
    [({}, b'data-again="add"'), ({"play_again": "jump"}, b'data-again="jump"')],
)
def test_the_page_knows_what_a_played_song_does(
    serve: Serve, setting: dict[str, str], told: bytes
) -> None:
    with serve(template="line", **setting) as server:
        assert told in default_of(server)
