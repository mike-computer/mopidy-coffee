"""Everything below `<path>/api/`. Handlers only translate between HTTP and the rest."""

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from http import HTTPStatus
from typing import Any
from urllib.parse import urlsplit

from mopidy.core import CoreProxy
from tornado.http1connection import HTTP1Connection
from tornado.iostream import StreamClosedError
from tornado.web import HTTPError, RequestHandler

from . import __version__
from .bridge import ActorLane, MopidyFuture, MopidyTimeout
from .hub import StateHub, Subscription

logger = logging.getLogger(__name__)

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

    def __init__(
        self, status: HTTPStatus, code: str, message: str, **details: Any
    ) -> None:
        super().__init__(status)
        self.body = {"code": code, "message": message, **details}


def invalid(message: str) -> ApiError:
    return ApiError(HTTPStatus.BAD_REQUEST, "invalid_request", message)


def not_done() -> ApiError:
    return ApiError(
        HTTPStatus.BAD_GATEWAY,
        "mopidy_error",
        "Mopidy could not carry out the command. Its log says why.",
    )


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
    """Base class for everything that changes something.

    A subclass validates `read_body()`, awaits `run_command()` and answers 204.
    """

    def initialize(
        self, *, core: CoreProxy, core_lane: ActorLane, allowed_origins: frozenset[str]
    ) -> None:
        self._core = core
        self._core_lane = core_lane
        self._allowed_origins = allowed_origins

    async def run_command[T](
        self, send: Callable[[CoreProxy], MopidyFuture[T]], max_wait: float = 15
    ) -> T:
        """Let core do something, also when the client leaves meanwhile."""
        return await self.carry_out(
            self._core_lane.call(lambda: send(self._core), max_wait)
        )

    async def carry_out[T](self, call: Awaitable[T]) -> T:
        """The answer of a call to Mopidy, or the error of a command."""
        try:
            return await call
        except MopidyTimeout as timeout:
            raise ApiError(
                HTTPStatus.GATEWAY_TIMEOUT,
                "mopidy_timeout",
                "Mopidy did not answer in time. The command may still take effect."
                if timeout.sent
                else "Mopidy was busy. The command was not carried out.",
                sent=timeout.sent,
            ) from None
        except Exception as error:
            logger.exception("Mopidy Coffee: Mopidy could not carry out a command")
            raise not_done() from error


class StreamHandler(ApiHandler):
    """A response that is sent piece by piece, to a client that must keep reading."""

    async def send(self, text: str) -> None:
        """Write, and wait until the client has taken it.

        So at most one message is kept for each client. One that does not take it
        in time is disconnected; then, or if it has left, StreamClosedError.
        """
        self.write(text)
        try:
            await asyncio.wait_for(self.flush(), SEND_LIMIT)
        except TimeoutError:
            connection = self.request.connection
            assert isinstance(connection, HTTP1Connection)
            connection.close()
            raise StreamClosedError from None


class EventsHandler(StreamHandler):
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
                await self.send(f"data: {message}\n\n")
        except StreamClosedError:
            pass  # The client has left, or was too slow.
        finally:
            subscription.close()

    def on_connection_close(self) -> None:
        if self._subscription:
            self._subscription.close()
