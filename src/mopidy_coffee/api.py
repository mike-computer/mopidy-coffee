"""Everything below `<path>/api/`. Handlers only translate between HTTP and the rest."""

import asyncio
from http import HTTPStatus
from typing import Any

from tornado.http1connection import HTTP1Connection
from tornado.iostream import StreamClosedError
from tornado.web import RequestHandler

from . import __version__
from .hub import StateHub, Subscription

# Proxies and the browser's watchdog take a longer silence for a dead connection.
PING_AFTER = 15.0
# Shorter would cut off slow phones: each reconnect starts with the same snapshot.
SEND_LIMIT = 30.0

ERROR_CODES = {
    HTTPStatus.BAD_REQUEST: "invalid_request",
    HTTPStatus.METHOD_NOT_ALLOWED: "method_not_allowed",
}


class ApiHandler(RequestHandler):
    """Answers failures with JSON: a `code` for programs, a `message` for people."""

    def set_default_headers(self) -> None:
        self.set_header("Cache-Control", "no-store")

    def write_error(self, status_code: int, **_kwargs: Any) -> None:
        code = ERROR_CODES.get(HTTPStatus(status_code), "internal_server_error")
        self.finish({"code": code, "message": HTTPStatus(status_code).phrase})


class VersionHandler(ApiHandler):
    def get(self) -> None:
        self.write({"version": __version__})


class EventsHandler(ApiHandler):
    """Server-sent events: a snapshot first, then what changes."""

    def initialize(self, *, hub: StateHub) -> None:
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
