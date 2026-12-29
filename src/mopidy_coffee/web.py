from pathlib import Path
from typing import Any

from mopidy.config import Config
from mopidy.core import CoreProxy
from tornado.web import RequestHandler, StaticFileHandler

from . import __version__

# Built from web/ by `make build-web`; gitignored, but shipped in the wheel.
STATIC_DIR = Path(__file__).parent / "static"

type Route = tuple[str, type[RequestHandler], dict[str, Any]]


class VersionHandler(RequestHandler):
    def get(self) -> None:
        self.write({"version": __version__})


def make_routes(_config: Config, _core: CoreProxy) -> list[Route]:
    return [
        (r"/api/version", VersionHandler, {}),
        (
            r"/(.*)",
            StaticFileHandler,
            {"path": str(STATIC_DIR), "default_filename": "index.html"},
        ),
    ]
