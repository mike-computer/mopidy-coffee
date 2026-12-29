"""Mopidy's real web server, with Mopidy Coffee and a fake web client `iris`."""

import http.client
import json
from collections.abc import Generator, Mapping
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


class Response(NamedTuple):
    status: int
    headers: Message
    body: bytes

    def json(self) -> Any:
        return json.loads(self.body)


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
    (directory / "index.html").write_text("<title>Coffee</title>")
    (directory / "assets" / "app.js").write_text("export {};")
    with mock.patch.object(web, "STATIC_DIR", directory):
        yield


@contextmanager
def running_server(
    core: CoreProxy, data_dir: Path, *, path: str = "/", default_app: str = "mopidy"
) -> Generator[Server]:
    coffee, errors = (
        Extension().get_config_schema().deserialize({"enabled": "true", "path": path})
    )
    assert errors == {}
    config = Config(
        {
            "core": {"data_dir": data_dir},
            "coffee": coffee,
            "http": {
                "hostname": "127.0.0.1",
                "port": 0,
                "zeroconf": None,
                "allowed_origins": [],
                "csrf_protection": True,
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
