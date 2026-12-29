"""The rules for commands, tried with handlers that exist only here."""

import http.client
import json
import logging
from collections.abc import Callable, Generator
from contextlib import AbstractContextManager
from functools import partial
from pathlib import Path
from typing import Any

import pytest
from mopidy.config import Config
from mopidy.core import CoreProxy

from mopidy_coffee.api import CommandHandler
from mopidy_coffee.bridge import ActorLane

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import Response, Server, running_server

type Serve = Callable[..., AbstractContextManager[Server]]

JSON = "application/json"


class RecordHandler(CommandHandler):
    """Remembers the commands that passed all checks."""

    received: list[object]

    def post(self) -> None:
        self.received.append(self.read_body())
        self.set_status(204)


class AddHandler(CommandHandler):
    """Adds a track, as a real command would."""

    async def post(self) -> None:
        body = self.read_body()
        uri = body["uri"]
        await self.run_command(
            lambda core: core.tracklist.add(uris=[uri]),
            max_wait=body.get("maxWait", 15),
        )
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
    def make_test_routes(config: Config, core: CoreProxy) -> list[Any]:
        options = {
            "core": core,
            "core_lane": ActorLane("commands"),
            "allowed_origins": frozenset(config["http"]["allowed_origins"]),
        }
        return [
            (r"/record", RecordHandler, options),
            (r"/add", AddHandler, options),
        ]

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


# Failures have a stable code


def queued_uris(mopidy: FakeMopidy) -> list[str]:
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    return [track.uri for track in tracks]


def send(server: Server, body: dict[str, str]) -> http.client.HTTPConnection:
    """Send a command to a blocked core, and return while it waits."""
    connection = http.client.HTTPConnection("127.0.0.1", server.port, timeout=LIMIT)
    headers = {"Content-Type": JSON}
    connection.request("POST", "/test/add", json.dumps(body), headers)
    # The server handles this one later, so it has received the command by then.
    assert server.get("/api/version").status == 200
    return connection


def test_a_successful_command_has_an_empty_response(
    mopidy: FakeMopidy, server: Server
) -> None:
    response = server.post("/test/add", {"uri": "fake:1"})

    assert response.status == 204
    assert response.body == b""
    assert queued_uris(mopidy) == ["fake:1"]


def test_a_command_that_mopidy_rejects_is_reported(
    server: Server, caplog: pytest.LogCaptureFixture
) -> None:
    response = server.post("/test/add", {"uri": "not a uri"})

    assert_error(response, 502, "mopidy_error")
    assert b"not a uri" not in response.body
    [record] = [r for r in caplog.records if r.name == "mopidy_coffee.api"]
    assert record.levelno == logging.ERROR
    assert "Mopidy Coffee" in record.getMessage()
    assert "not a uri" in caplog.text


def test_an_unexpected_error_is_reported_as_json(server: Server) -> None:
    broken = server.post("/test/add", {"no uri": "secret"})
    assert_error(broken, 500, "internal_server_error")
    assert b"uri" not in broken.body

    for method, path in (("PUT", "/test/add"), ("DELETE", "/api/version")):
        response = server.request(method, path, {"Content-Type": JSON}, "{}")
        assert_error(response, 405, "method_not_allowed")
    assert_error(server.get("/test/add"), 405, "method_not_allowed")


# A command timeout says what happened


def test_a_command_that_never_reached_mopidy_did_not_happen(
    mopidy: FakeMopidy, server: Server
) -> None:
    mopidy.block_core()
    first = send(server, {"uri": "fake:first"})

    response = server.post("/test/add", {"uri": "fake:late", "maxWait": 0.05})

    assert_error(response, 504, "mopidy_timeout")
    assert response.json()["sent"] is False
    mopidy.unblock_core()
    assert first.getresponse().status == 204
    first.close()
    assert server.post("/test/add", {"uri": "fake:last"}).status == 204
    assert queued_uris(mopidy) == ["fake:first", "fake:last"]


def test_a_command_that_mopidy_is_still_working_on_may_happen(
    mopidy: FakeMopidy, server: Server
) -> None:
    mopidy.block_core()

    response = server.post("/test/add", {"uri": "fake:1", "maxWait": 0.05})

    assert_error(response, 504, "mopidy_timeout")
    assert response.json()["sent"] is True
    mopidy.unblock_core()
    assert queued_uris(mopidy) == ["fake:1"]


def test_a_command_continues_when_its_client_leaves(
    mopidy: FakeMopidy, server: Server, caplog: pytest.LogCaptureFixture
) -> None:
    mopidy.block_core()
    send(server, {"uri": "fake:1"}).close()

    mopidy.unblock_core()
    assert server.post("/test/add", {"uri": "fake:2"}).status == 204

    assert queued_uris(mopidy) == ["fake:1", "fake:2"]
    assert [r for r in caplog.records if r.levelno >= logging.ERROR] == []


def test_the_web_server_answers_while_core_is_blocked(
    mopidy: FakeMopidy, server: Server
) -> None:
    mopidy.block_core()
    waiting = send(server, {"uri": "fake:1"})

    # Still blocked: only the next line lets core go on.
    assert server.get("/api/version").status == 200
    mopidy.unblock_core()

    assert waiting.getresponse().status == 204
    waiting.close()
    assert queued_uris(mopidy) == ["fake:1"]
