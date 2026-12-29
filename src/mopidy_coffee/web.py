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


class FrontendHandler(StaticFileHandler):
    """Serve the compiled frontend so that an upgrade shows on the next load."""

    def set_default_headers(self) -> None:
        # Also applies to errors: Tornado resets the headers before sending one.
        self.set_header("Cache-Control", "no-cache")

    def set_extra_headers(self, path: str) -> None:
        # Vite puts a content hash in the name of every file under assets/.
        if path.startswith("assets/"):
            self.set_header("Cache-Control", "public, max-age=31536000, immutable")


def make_routes(_config: Config, _core: CoreProxy) -> list[Route]:
    return [
        (r"/api/version", VersionHandler, {}),
        (
            r"/(.*)",
            FrontendHandler,
            {"path": str(STATIC_DIR), "default_filename": "index.html"},
        ),
    ]
