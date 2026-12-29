"""The rules for commands, tried with handlers that exist only here."""

from collections.abc import Callable, Generator
from contextlib import AbstractContextManager
from functools import partial
from pathlib import Path

import pytest

from mopidy_coffee.api import CommandHandler

from .fakes import FakeMopidy, running_mopidy
from .mopidy_http import Response, Server, running_server

type Serve = Callable[..., AbstractContextManager[Server]]

JSON = "application/json"


class RecordHandler(CommandHandler):
    """Remembers the commands that passed all checks."""

    received: list[object]

    def post(self) -> None:
        self.received.append(self.read_body())
        self.set_status(204)


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


@pytest.fixture
def received(monkeypatch: pytest.MonkeyPatch) -> list[object]:
    commands: list[object] = []
    monkeypatch.setattr(RecordHandler, "received", commands, raising=False)
    return commands


@pytest.fixture
def serve(mopidy: FakeMopidy, tmp_path: Path, received: list[object]) -> Serve:
    def make_test_routes(config, core):
        options = {"allowed_origins": frozenset(config["http"]["allowed_origins"])}
        return [(r"/record", RecordHandler, options)]

    return partial(running_server, mopidy.core, tmp_path, test_routes=make_test_routes)


@pytest.fixture
def server(serve: Serve) -> Generator[Server]:
    with serve() as running:
        yield running


def assert_error(response: Response, status: int, code: str) -> str:
    assert response.status == status
    assert response.headers["Content-Type"].startswith("application/json")
    error = response.json()
    assert error["code"] == code
    assert error["message"]
    return error["message"]


# Other websites cannot send commands


def test_a_command_from_the_same_origin_is_accepted(
    server: Server, received: list[object]
) -> None:
    assert server.post("/test/record", {"a": 1}).status == 204

    headers = {"Host": "Music.Local:6680", "Origin": "http://mUSIC.local:6680"}
    assert server.post("/test/record", {"a": 2}, headers).status == 204

    assert received == [{"a": 1}, {"a": 2}]


@pytest.mark.parametrize(
    "origin", ["http://evil.example", "http://127.0.0.1:1", "http://127.0.0.1"]
)
def test_a_command_from_another_website_is_rejected(
    serve: Serve, received: list[object], origin: str
) -> None:
    # Also when somebody has turned Mopidy's own protection off.
    for csrf_protection in (True, False):
        with serve(csrf_protection=csrf_protection) as server:
            response = server.post("/test/record", {}, {"Origin": origin})

        message = assert_error(response, 403, "forbidden_origin")
        assert "http/allowed_origins" in message
    assert received == []


def test_a_command_from_an_allowed_origin_is_accepted(
    serve: Serve, received: list[object]
) -> None:
    with serve(allowed_origins=["music.example"]) as server:
        headers = {"Origin": "https://music.example"}
        assert server.post("/test/record", {}, headers).status == 204

    assert received == [{}]


def test_a_command_without_an_origin_is_accepted(
    server: Server, received: list[object]
) -> None:
    response = server.request("POST", "/test/record", {"Content-Type": JSON}, "{}")

    assert response.status == 204
    assert received == [{}]


@pytest.mark.parametrize("origin", ["null", "file://", "", "http://[broken"])
def test_a_command_with_a_null_origin_is_rejected(
    server: Server, received: list[object], origin: str
) -> None:
    response = server.post("/test/record", {}, {"Origin": origin})

    assert_error(response, 403, "forbidden_origin")
    assert received == []


def test_a_preflight_request_grants_nothing(serve: Serve) -> None:
    with serve(allowed_origins=["music.example"]) as server:
        for origin in ("http://evil.example", "https://music.example"):
            response = server.request(
                "OPTIONS",
                "/test/record",
                {
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type",
                },
            )

            assert response.status >= 400
            assert "Access-Control-Allow-Origin" not in response.headers


def test_every_endpoint_has_the_same_protection(server: Server) -> None:
    for path in ("/api/version", "/api/events"):
        evil = server.post(path, {}, {"Origin": "http://evil.example"})
        assert_error(evil, 403, "forbidden_origin")
        assert_error(server.request("POST", path), 415, "unsupported_media_type")


# Commands are JSON objects


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Content-Type": "text/plain"},
        {"Content-Type": "application/x-www-form-urlencoded"},
        {"Content-Type": "application/jsonp"},
    ],
)
def test_a_command_that_is_not_json_is_rejected(
    server: Server, received: list[object], headers: dict[str, str]
) -> None:
    response = server.request("POST", "/test/record", headers, "{}")

    assert_error(response, 415, "unsupported_media_type")
    assert received == []


def test_a_command_with_a_charset_is_accepted(
    server: Server, received: list[object]
) -> None:
    headers = {"Content-Type": "Application/JSON; charset=utf-8"}

    assert server.post("/test/record", {"a": "ä"}, headers).status == 204
    assert received == [{"a": "ä"}]


@pytest.mark.parametrize(
    "body", ["", "{", "[]", '"text"', "null", "1", "\udcff", "[" * 100_000]
)
def test_a_command_with_a_malformed_body_is_rejected(
    server: Server, received: list[object], body: str
) -> None:
    response = server.request(
        "POST",
        "/test/record",
        {"Content-Type": JSON},
        body.encode(errors="surrogateescape"),
    )

    assert_error(response, 400, "invalid_request")
    assert received == []


def test_a_command_with_an_oversized_body_is_rejected(
    server: Server, received: list[object]
) -> None:
    padding = 1024 * 1024 - len('{"a": ""}')
    assert server.post("/test/record", {"a": "x" * padding}).status == 204
    received.clear()

    response = server.post("/test/record", {"a": "x" * (padding + 1)})

    assert_error(response, 413, "body_too_large")
    assert received == []
