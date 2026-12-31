import re
from collections import defaultdict
from functools import partial
from pathlib import Path
from typing import Any

import httpx
from mopidy.config import Config
from mopidy.core import CoreProxy
from mopidy.httpclient import format_proxy, format_user_agent
from tornado.ioloop import IOLoop
from tornado.web import (
    HTTPError,
    RedirectHandler,
    RequestHandler,
    StaticFileHandler,
)

from . import __version__
from .add_api import AddHandler
from .api import EventsHandler, VersionHandler
from .bookmark import Bookmark
from .bridge import ActorLane
from .broken_songs import BrokenSongs
from .cover_api import CoverHandler, CoversHandler
from .covers import Covers
from .frontend import CoffeeFrontend
from .hub import StateHub
from .place_file import PlaceFile
from .player_api import (
    LastLeft,
    LeaveHandler,
    MuteHandler,
    PauseHandler,
    PlayHandler,
    SeekHandler,
    VolumeHandler,
    go_back,
    go_next,
)
from .playlist_api import SaveHandler
from .queue_api import (
    AgainHandler,
    ClearHandler,
    History,
    MoveHandler,
    OptionsHandler,
    QueuePlayHandler,
    RemoveHandler,
    ShuffleHandler,
    UndoHandler,
)
from .search_api import OpenHandler, SearchHandler
from .song_memory import SongMemory
from .sources import Sources

# Built from web/ by `make build-web`; gitignored, but shipped in the wheel.
STATIC_DIR = Path(__file__).parent / "static"

type Route = tuple[str, type[RequestHandler], dict[str, Any]]


class FrontendHandler(StaticFileHandler):
    """Serve the compiled frontend so that an upgrade shows on the next load."""

    def set_default_headers(self) -> None:
        # Also applies to errors: Tornado resets the headers before sending one.
        self.set_header("Cache-Control", "no-cache")

    def set_extra_headers(self, path: str) -> None:
        # Vite puts a content hash in the name of every file under assets/.
        if path.startswith("assets/"):
            self.set_header("Cache-Control", "public, max-age=31536000, immutable")


class PageHandler(RequestHandler):
    """Serve the page with the settings that it needs written into it."""

    def initialize(self, index: Path, attributes: dict[str, str]) -> None:
        self.index = index
        self.attributes = attributes

    def set_default_headers(self) -> None:
        self.set_header("Cache-Control", "no-cache")

    def get(self) -> None:
        try:
            page = self.index.read_bytes()
        except FileNotFoundError:
            raise HTTPError(404) from None
        # Tornado sets an Etag of the body and answers 304 by itself.
        self.set_header("Content-Type", "text/html; charset=UTF-8")
        attributes = "".join(
            f' data-{name}="{value}"' for name, value in self.attributes.items()
        )
        # The built page has the defaults, for `vite dev`.
        self.write(re.sub(rb" data-[^>]*(?=>)", attributes.encode(), page, count=1))

    head = get


def absolute_rule(pattern: str) -> str:
    """Escape the "/coffee" prefix that Mopidy puts in front of every rule.

    "/coffee(?!)" never matches, so only the second branch counts. The pattern
    must not contain a "|" outside parentheses.
    """
    return rf"(?!)|{pattern}"


def make_routes(config: Config, core: CoreProxy) -> list[Route]:
    path = config["coffee"]["path"]
    base = "" if path == "/" else re.escape(path)
    # One for reads and commands: a second lane would queue behind the first in core.
    core_lane = ActorLane("core")
    bookmark = Bookmark(PlaceFile(config))
    hub = StateHub(core, core_lane, bookmark)
    # Mopidy calls this in the web server's thread, before its loop runs.
    io_loop = IOLoop.current()
    # In this order, a change is either reported or seen by the first read.
    CoffeeFrontend.notify = partial(io_loop.add_callback, hub.on_core_event)
    broken = BrokenSongs(core, core_lane)
    CoffeeFrontend.notify_broken = partial(io_loop.add_callback, broken.on_error)
    io_loop.add_callback(hub.start)
    sources = Sources()
    io_loop.add_callback(sources.start)
    checks = {"allowed_origins": frozenset(config["http"]["allowed_origins"])}
    memory = SongMemory(config)
    settings = config["coffee"]
    # What "Play now" and "Play next" send as `at`, unless switched off.
    jumps = [at for at in ("now", "next") if settings[f"play_{at}"]]
    page = {
        "index": STATIC_DIR / "index.html",
        "attributes": {
            "default-template": settings["template"],
            "jumps": " ".join(jumps),
            "again": settings["play_again"],
            # So that a page from a cache knows that it is old.
            "version": __version__,
        },
    }
    search = {"sources": sources, "requests": defaultdict(set), **checks}
    # Called by the first download: httpx raises for a proxy that it cannot use.
    make_client = partial(
        httpx.AsyncClient,
        timeout=None,  # Each download has one limit for all of it.
        proxy=format_proxy(config["proxy"]),
        headers={
            "Accept-Encoding": "identity",
            "User-Agent": format_user_agent(f"Mopidy-Coffee/{__version__}"),
        },
    )
    covers = {"covers": Covers(sources, make_client), **checks}
    # From `api/cover/<id>` to the root of Mopidy's web server.
    up = "../" * (path.rstrip("/").count("/") + 2)
    commands = {"core": core, "core_lane": core_lane, **checks}
    leave = {"last": LastLeft(), **commands}
    place = {"bookmark": bookmark, **commands}
    steps = {"history": History(), **place}
    player = base + "/api/playback/"
    queue = base + "/api/queue/"
    # Never a catch-all: at "/" it would hide Mopidy and every other web client.
    routes: list[Route] = [
        (absolute_rule(base + "/"), PageHandler, page),
        (
            absolute_rule(base + r"/(assets/.*)"),
            FrontendHandler,
            {"path": str(STATIC_DIR)},
        ),
        (absolute_rule(base + r"/api/version"), VersionHandler, checks),
        (absolute_rule(base + r"/api/events"), EventsHandler, {"hub": hub, **checks}),
        (
            absolute_rule(base + r"/api/search"),
            SearchHandler,
            search,
        ),
        (
            absolute_rule(base + r"/api/open"),
            OpenHandler,
            {"memory": memory, **search},
        ),
        (absolute_rule(base + r"/api/covers"), CoversHandler, covers),
        (
            absolute_rule(base + r"/api/cover/([0-9a-f]{32})"),
            CoverHandler,
            {"up": up, **covers},
        ),
        (
            absolute_rule(base + r"/api/queue/add"),
            AddHandler,
            {
                "sources": sources,
                "hub": hub,
                "memory": memory,
                "places": frozenset(["end", *jumps]),
                **place,
            },
        ),
        (
            absolute_rule(base + r"/api/playlists/save"),
            SaveHandler,
            {"sources": sources, "memory": memory, **commands},
        ),
        (absolute_rule(player + "play"), PlayHandler, place),
        (absolute_rule(player + "pause"), PauseHandler, commands),
        (absolute_rule(player + "next"), LeaveHandler, {"go": go_next, **leave}),
        (absolute_rule(player + "previous"), LeaveHandler, {"go": go_back, **leave}),
        (absolute_rule(player + "seek"), SeekHandler, commands),
        (absolute_rule(base + "/api/mixer/volume"), VolumeHandler, commands),
        (absolute_rule(base + "/api/mixer/mute"), MuteHandler, commands),
        (
            absolute_rule(queue + "play"),
            QueuePlayHandler,
            {"cuts_off": settings["play_now"], **place},
        ),
        (absolute_rule(queue + "again"), AgainHandler, steps),
        (absolute_rule(queue + "remove"), RemoveHandler, steps),
        (absolute_rule(queue + "move"), MoveHandler, steps),
        (absolute_rule(queue + "clear"), ClearHandler, steps),
        (absolute_rule(queue + "shuffle"), ShuffleHandler, steps),
        (absolute_rule(queue + "undo"), UndoHandler, steps),
        (absolute_rule(base + "/api/options"), OptionsHandler, commands),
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
