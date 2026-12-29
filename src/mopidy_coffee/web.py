import re
from pathlib import Path
from typing import Any

from mopidy.config import Config
from mopidy.core import CoreProxy
from tornado.web import RedirectHandler, RequestHandler, StaticFileHandler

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


def absolute_rule(pattern: str) -> str:
    """Escape the "/coffee" prefix that Mopidy puts in front of every rule.

    "/coffee(?!)" never matches, so only the second branch counts. The pattern
    must not contain a "|" outside parentheses.
    """
    return rf"(?!)|{pattern}"


def make_routes(config: Config, _core: CoreProxy) -> list[Route]:
    path = config["coffee"]["path"]
    base = "" if path == "/" else re.escape(path)
    static = {"path": str(STATIC_DIR), "default_filename": "index.html"}
    # Never a catch-all: at "/" it would hide Mopidy and every other web client.
    routes: list[Route] = [
        (absolute_rule(base + r"/(|assets/.*)"), FrontendHandler, static),
        (absolute_rule(base + r"/api/version"), VersionHandler, {}),
    ]
    if path == "/coffee":
        return routes  # Mopidy itself redirects "/coffee" to "/coffee/".

    # Temporary, because browsers keep permanent redirects after the setting has
    # changed; relative, so that they work behind a proxy that adds a prefix.
    if path != "/":
        slash = {"url": path.rpartition("/")[2] + "/", "permanent": False}
        routes.append((absolute_rule(base), RedirectHandler, slash))
    # Mopidy's list of web clients links to "/coffee/".
    target = {"url": "../" + f"{path}/".lstrip("/"), "permanent": False}
    routes.append((r"/", RedirectHandler, target))
    return routes
