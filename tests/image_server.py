"""A web server for covers, with one path for each way to answer."""

import gzip
import threading
from collections.abc import Generator
from contextlib import contextmanager, suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

JPEG = b"\xff\xd8\xff" + b"jpeg" * 100
PNG = b"\x89PNG\r\n\x1a\n" + b"png" * 100
GIF = b"GIF89a" + b"gif" * 100
WEBP = b"RIFF\x00\x00\x00\x00WEBP" + b"webp" * 100
AVIF = b"\x00\x00\x00\x1cftypavif" + b"avif" * 100
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
HTML = b"<!doctype html><title>no</title>"
BLOCK = b"x" * 65536
# How long "/slow" takes.
SLOWNESS = 0.1

BODIES = {
    "jpeg": JPEG,
    "png": PNG,
    "gif": GIF,
    "webp": WEBP,
    "avif": AVIF,
    "svg": SVG,
    "html": HTML,
    "empty": b"",
}


class ImageServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128

    def __init__(self) -> None:
        super().__init__(("127.0.0.1", 0), ImageHandler)
        self.requests: list[tuple[str, dict[str, str]]] = []
        self.requested = threading.Event()  # A request has arrived.
        self.release = threading.Event()  # Ends what waits and what never ends.
        self.gate = threading.Event()  # "/gated" answers when it is set.
        # Set when the client has closed a body before its end.
        self.closed = threading.Event()

    def url(self, path: str) -> str:
        return f"http://127.0.0.1:{self.server_port}/{path}"

    def fetched(self) -> list[str]:
        return [path for path, _ in self.requests]


class ImageHandler(BaseHTTPRequestHandler):
    server: ImageServer

    def log_message(self, format: str, *args: Any) -> None:
        pass

    def do_GET(self) -> None:
        self.server.requests.append((self.path, dict(self.headers)))
        self.server.requested.set()
        name, _, number = self.path.strip("/").partition("/")
        with suppress(ConnectionError):
            self.answer(name, number)

    def answer(self, name: str, number: str) -> None:
        server = self.server
        if name in BODIES:
            self.reply(BODIES[name])
        elif name == "width":
            self.reply(JPEG + number.encode())
        elif name == "lying":
            self.reply(JPEG, {"Content-Type": "text/html"})
        elif name == "gzip":
            self.reply(gzip.compress(JPEG), {"Content-Encoding": "gzip"})
        elif name == "error":
            self.reply(JPEG, status=500)
        elif name == "slow":
            server.release.wait(SLOWNESS)
            self.reply(JPEG)
        elif name == "gated":
            server.gate.wait()
            self.reply(JPEG)
        elif name == "hang":
            server.release.wait()
        elif name == "large":
            self.endless(JPEG, megabytes=40)
        elif name == "trickle":
            self.trickle()
        elif name == "redirect":
            left = int(number)
            target = f"/redirect/{left - 1}" if left > 1 else "/jpeg"
            self.reply(b"", {"Location": target}, status=302)
        elif name == "to-file":
            self.reply(b"", {"Location": "file:///etc/hostname"}, status=302)
        elif name == "huge-redirect":
            self.send_response(302)
            self.send_header("Location", "/jpeg")
            self.end_headers()
            self.endless(b"", megabytes=100)

    def reply(
        self, body: bytes, headers: dict[str, str] | None = None, status: int = 200
    ) -> None:
        self.send_response(status)
        for header, value in (headers or {}).items():
            self.send_header(header, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def endless(self, start: bytes, *, megabytes: int) -> None:
        """A body far larger than allowed, without saying how large."""
        if not start:
            self.write_blocks(megabytes)
            return
        self.send_response(200)
        self.end_headers()
        self.wfile.write(start)
        self.write_blocks(megabytes)

    def write_blocks(self, megabytes: int) -> None:
        try:
            for _ in range(megabytes * 16):
                self.wfile.write(BLOCK)
        except ConnectionError:
            self.server.closed.set()

    def trickle(self) -> None:
        self.send_response(200)
        self.end_headers()
        self.wfile.write(JPEG[:3])
        while not self.server.release.wait(0.02):
            self.wfile.write(b"x")


@contextmanager
def serving_images() -> Generator[ImageServer]:
    server = ImageServer()
    thread = threading.Thread(target=server.serve_forever, args=(0.05,))
    thread.start()
    try:
        yield server
    finally:
        server.release.set()
        server.gate.set()
        server.shutdown()
        server.server_close()
        thread.join()
