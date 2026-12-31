"""Mopidy's real web server, with Mopidy Coffee and a fake web client `iris`."""

import http.client
import json
import socket
from collections.abc import Callable, Generator, Iterable, Mapping
from contextlib import contextmanager
from email.message import Message
from importlib.metadata import entry_points
from pathlib import Path
from typing import Any, NamedTuple
from unittest import mock
from urllib.parse import urljoin

from mopidy import ext
from mopidy.config import Config
from mopidy.core import CoreProxy
from tornado.web import RequestHandler

from mopidy_coffee import Extension, web

from .fakes import LIMIT


class Response(NamedTuple):
    status: int
    headers: Message
    body: bytes

    def json(self) -> Any:
        return json.loads(self.body)


class EventStream:
    """A client of `api/events`, reading one message at a time."""

    def __init__(self, port: int, path: str, receive_buffer: int | None) -> None:
        self._socket = socket.socket()
        self._socket.settimeout(LIMIT)
        if receive_buffer:
            self._socket.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, receive_buffer)
        self._socket.connect(("127.0.0.1", port))
        connection = http.client.HTTPConnection("127.0.0.1", port)
        connection.sock = self._socket
        connection.request("GET", path)
        self.response = connection.getresponse()

    def next(self) -> dict[str, Any]:
        line = self.response.readline()
        assert line.startswith(b"data: "), f"not a message: {line[:100]!r}"
        assert self.response.readline() == b"\n"
        return json.loads(line.removeprefix(b"data: "))

    def until(self, name: str) -> dict[str, Any]:
        """The next message that contains the named section."""
        while name not in (message := self.next()):
            pass
        return message

    def state(self) -> dict[str, Any]:
        """The state of the next complete snapshot."""
        while not (state := self.until("state")["state"]):
            pass
        return state

    def close(self) -> None:
        self.response.close()
        self._socket.close()


class LineStream:
    """A client that posts JSON and reads the answer one line at a time."""

    def __init__(
        self,
        port: int,
        path: str,
        body: Any,
        headers: Mapping[str, str] | None = None,
        receive_buffer: int | None = None,
    ) -> None:
        self._socket = socket.socket()
        self._socket.settimeout(LIMIT)
        if receive_buffer:
            self._socket.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, receive_buffer)
        self._socket.connect(("127.0.0.1", port))
        self._connection = http.client.HTTPConnection("127.0.0.1", port)
        self._connection.sock = self._socket
        page = {
            "Content-Type": "application/json",
            "Origin": f"http://127.0.0.1:{port}",
        }
        self._connection.request(
            "POST", path, json.dumps(body), {**page, **(headers or {})}
        )
        self.response = self._connection.getresponse()

    def next(self) -> dict[str, Any]:
        line = self.response.readline()
        assert line.endswith(b"\n"), f"not a message: {line[:100]!r}"
        return json.loads(line)

    def rest(self) -> list[dict[str, Any]]:
        """All further messages, until the server ends the response."""
        return [json.loads(line) for line in self.response]

    def close(self) -> None:
        self.response.close()
        self._connection.close()
        self._socket.close()


class Server(NamedTuple):
    port: int

    def request(
        self,
        method: str,
        path: str,
        headers: Mapping[str, str] | None = None,
        body: str | bytes | None = None,
    ) -> Response:
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            connection.request(method, path, body, dict(headers or {}))
            response = connection.getresponse()
            return Response(response.status, response.headers, response.read())
        finally:
            connection.close()

    def get(self, path: str, headers: Mapping[str, str] | None = None) -> Response:
        return self.request("GET", path, headers)

    def post(
        self, path: str, body: Any, headers: Mapping[str, str] | None = None
    ) -> Response:
        """Send a command as the page does, with more or other headers if given."""
        page = {
            "Content-Type": "application/json",
            "Origin": f"http://127.0.0.1:{self.port}",
        }
        text = body if isinstance(body, str) else json.dumps(body)
        return self.request("POST", path, {**page, **(headers or {})}, text)

    @contextmanager
    def events(
        self, path: str = "/api/events", receive_buffer: int | None = None
    ) -> Generator[EventStream]:
        stream = EventStream(self.port, path, receive_buffer)
        try:
            yield stream
        finally:
            stream.close()

    @contextmanager
    def stream(
        self,
        path: str,
        body: Any,
        headers: Mapping[str, str] | None = None,
        receive_buffer: int | None = None,
    ) -> Generator[LineStream]:
        stream = LineStream(self.port, path, body, headers, receive_buffer)
        try:
            yield stream
        finally:
            stream.close()

    def follow(self, path: str) -> Response:
        """Get a path the way a browser does, following redirects."""
        for _ in range(5):
            response = self.get(path)
            if response.status not in (301, 302):
                return response
            path = urljoin(path, response.headers["Location"])
        raise AssertionError(f"too many redirects, the last one to {path}")


class IrisHandler(RequestHandler):
    def get(self) -> None:
        self.write("this is iris")


@contextmanager
def static_files(directory: Path) -> Generator[None]:
    """A small compiled frontend instead of the real one."""
    (directory / "assets").mkdir()
    page = '<html data-default-template="pour"><title>Coffee</title>'
    (directory / "index.html").write_text(page)
    (directory / "assets" / "app.js").write_text("export {};")
    with mock.patch.object(web, "STATIC_DIR", directory):
        yield


@contextmanager
def running_server(
    core: CoreProxy,
    data_dir: Path,
    *,
    path: str = "/",
    template: str = "pour",
    play_now: bool = True,
    play_next: bool = True,
    play_again: str = "add",
    default_app: str = "mopidy",
    allowed_origins: Iterable[str] = (),
    csrf_protection: bool = True,
    proxy: Mapping[str, Any] | None = None,
    test_routes: Callable[[Config, CoreProxy], list[Any]] | None = None,
) -> Generator[Server]:
    values = {
        "enabled": "true",
        "path": path,
        "template": template,
        "play_now": str(play_now),
        "play_next": str(play_next),
        "play_again": play_again,
    }
    coffee, errors = Extension().get_config_schema().deserialize(values)
    assert errors == {}
    config = Config(
        {
            "core": {"data_dir": data_dir},
            "coffee": coffee,
            "proxy": dict(proxy or {}),
            "http": {
                "hostname": "127.0.0.1",
                "port": 0,
                "zeroconf": None,
                "allowed_origins": allowed_origins,
                "csrf_protection": csrf_protection,
                "default_app": default_app,
            },
        }
    )
    # The public way to Mopidy's web server; its module is private.
    registry = ext.Registry()
    entry_points(group="mopidy.ext")["http"].load()().setup(registry)
    http_frontend: Any = registry["frontend"][0]
    registry.add(
        "http:app", {"name": "iris", "factory": lambda *_: [(r"/", IrisHandler)]}
    )
    Extension().setup(registry)
    if test_routes:
        registry.add("http:app", {"name": "test", "factory": test_routes})

    actor = http_frontend.start(config=config, core=core)
    thread = actor.proxy().server.get()
    server = Server(thread.sockets[0].getsockname()[1])
    try:
        # Mopidy cannot stop the server before its loop runs.
        assert server.get("/mopidy/").status == 200
        yield server
    finally:
        actor.stop()
        thread.join(timeout=10)
        thread.server.stop()
