"""Everything below `<path>/api/`. Handlers only translate between HTTP and the rest."""

import asyncio
import json
from http import HTTPStatus
from typing import Any
from urllib.parse import urlsplit

from tornado.http1connection import HTTP1Connection
from tornado.iostream import StreamClosedError
from tornado.web import HTTPError, RequestHandler

from . import __version__
from .hub import StateHub, Subscription

# Proxies and the browser's watchdog take a longer silence for a dead connection.
PING_AFTER = 15.0
# Shorter would cut off slow phones: each reconnect starts with the same snapshot.
SEND_LIMIT = 30.0

MAX_BODY_BYTES = 1024 * 1024

ERROR_CODES = {
    HTTPStatus.BAD_REQUEST: "invalid_request",
    HTTPStatus.METHOD_NOT_ALLOWED: "method_not_allowed",
}


class ApiError(HTTPError):
    """A failure with its own code and message."""

    def __init__(self, status: HTTPStatus, code: str, message: str) -> None:
        super().__init__(status)
        self.body = {"code": code, "message": message}


class ApiHandler(RequestHandler):
    """Rejects requests from other websites, and answers failures with JSON.

    An error has a `code` for programs and a `message` for people.
    """

    # Set by each subclass in `initialize`.
    _allowed_origins: frozenset[str]

    def set_default_headers(self) -> None:
        self.set_header("Cache-Control", "no-store")

    def prepare(self) -> None:
        """Check every request that may change something before looking at it."""
        if self.request.method in ("GET", "HEAD"):
            return
        if not self._is_origin_allowed():
            raise ApiError(
                HTTPStatus.FORBIDDEN,
                "forbidden_origin",
                "Commands are only accepted from Mopidy Coffee's own page. Behind a"
                " reverse proxy, keep the Host header or add the public host name to"
                " http/allowed_origins in Mopidy's configuration.",
            )
        content_type = self.request.headers.get("Content-Type", "")
        if content_type.partition(";")[0].strip().lower() != "application/json":
            raise ApiError(
                HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                "unsupported_media_type",
                "The content type must be application/json.",
            )
        if len(self.request.body) > MAX_BODY_BYTES:
            raise ApiError(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                "body_too_large",
                f"The body must not be larger than {MAX_BODY_BYTES} bytes.",
            )

    def _is_origin_allowed(self) -> bool:
        origin = self.request.headers.get("Origin")
        if origin is None:
            return True  # Browsers always send it, so this is a script.
        try:
            host = urlsplit(origin).netloc.lower()
        except ValueError:
            return False
        own_host = self.request.headers.get("Host", "").lower()
        return bool(host) and (host == own_host or host in self._allowed_origins)

    def write_error(self, status_code: int, **kwargs: Any) -> None:
        error = kwargs.get("exc_info", (None, None))[1]
        if isinstance(error, ApiError):
            self.finish(error.body)
            return
        code = ERROR_CODES.get(HTTPStatus(status_code), "internal_server_error")
        self.finish({"code": code, "message": HTTPStatus(status_code).phrase})


class VersionHandler(ApiHandler):
    def initialize(self, *, allowed_origins: frozenset[str]) -> None:
        self._allowed_origins = allowed_origins

    def get(self) -> None:
        self.write({"version": __version__})


class CommandHandler(ApiHandler):
    """Base class for everything that changes something."""

    def initialize(self, *, allowed_origins: frozenset[str]) -> None:
        self._allowed_origins = allowed_origins

    def read_body(self) -> dict[str, Any]:
        try:
            body = json.loads(self.request.body)
        except (ValueError, RecursionError):
            body = None
        if not isinstance(body, dict):
            raise ApiError(
                HTTPStatus.BAD_REQUEST,
                "invalid_request",
                "The body must be a JSON object.",
            )
        return body


class EventsHandler(ApiHandler):
    """Server-sent events: a snapshot first, then what changes."""

    def initialize(self, *, hub: StateHub, allowed_origins: frozenset[str]) -> None:
        self._allowed_origins = allowed_origins
        self._hub = hub
        self._subscription: Subscription | None = None

    async def get(self) -> None:
        self.set_header("Content-Type", "text/event-stream")
        # Otherwise nginx reads on for a client that no longer does.
        self.set_header("X-Accel-Buffering", "no")
        self._subscription = subscription = self._hub.subscribe()
        try:
            while message := await subscription.next_message(PING_AFTER):
                self.write(f"data: {message}\n\n")
                # Waits until the client has taken the message, so that at most
                # one is kept for it.
                await asyncio.wait_for(self.flush(), SEND_LIMIT)
        except TimeoutError:
            connection = self.request.connection
            assert isinstance(connection, HTTP1Connection)
            connection.close()
        except StreamClosedError:
            pass  # The client has left.
        finally:
            subscription.close()

    def on_connection_close(self) -> None:
        if self._subscription:
            self._subscription.close()
