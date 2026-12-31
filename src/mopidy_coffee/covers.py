"""The covers of songs, albums and artists. Everything here runs on the event loop.

A page names music, and gets the ID of its cover; it never names an image.
"""

import asyncio
import logging
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from hashlib import sha256

import httpx
from cachetools import LRUCache, TTLCache
from mopidy.models import Image
from mopidy.types import Uri

from .sources import Source, Sources, find_owner

logger = logging.getLogger(__name__)

FIND_LIMIT = 2.0  # For one request; a source may take far longer.
WIDE_ENOUGH = 300  # The largest place is 180 px at two dots per px.
ADDRESSES = ("/", "http://", "https://")
KNOWN = 10_000  # Songs, and images.
KEPT_SECONDS = 600

LOAD_LIMIT = 10.0  # For one download, waiting for a slot not counted.
MAX_BYTES = 5 * 1024 * 1024
LOADED_BYTES = 32 * 1024 * 1024  # Of all images that are kept.
# Downloads that may run at once. Two more than may start early, so that a cover
# on the screen need not wait for those that nobody looks at any more.
SLOTS = 12
EARLY = 10
REDIRECTS = 3


@dataclass(frozen=True)
class Loaded:
    """An image, as it is delivered."""

    type: str
    data: bytes


def find_type(data: bytes) -> str | None:
    """By the first bytes; what a server says is not believed. No SVG."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"GIF8"):
        return "image/gif"
    if data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:12] == b"ftypavif":
        return "image/avif"
    return None


def choose(images: Iterable[Image]) -> str | None:
    """The address of the image to show, if one can be delivered."""
    usable = [image for image in images if image.uri.startswith(ADDRESSES)]
    wide = [image for image in usable if (image.width or 0) >= WIDE_ENOUGH]
    if wide:
        return min(wide, key=lambda image: image.width or 0).uri
    widest = max(usable, key=lambda image: image.width or 0, default=None)
    return widest.uri if widest else None


class Covers:
    """One for all pages."""

    def __init__(
        self, sources: Sources, make_client: Callable[[], httpx.AsyncClient]
    ) -> None:
        self._sources = sources
        self._make_client = make_client
        # Made by the first download: httpx raises for a proxy that it cannot use.
        self._client: httpx.AsyncClient | None = None
        # Song -> the address of its image.
        self._found: TTLCache[str, str | None] = TTLCache(KNOWN, KEPT_SECONDS)
        self._asking: dict[str, asyncio.Task[None]] = {}  # Song -> who asks.
        self._addresses: LRUCache[str, str] = LRUCache(KNOWN)  # ID -> address.
        # IDs that could not be loaded.
        self._broken: TTLCache[str, None] = TTLCache(KNOWN, KEPT_SECONDS)
        self._loaded: LRUCache[str, Loaded] = LRUCache(
            LOADED_BYTES, getsizeof=lambda loaded: len(loaded.data)
        )
        self._loading: dict[str, asyncio.Task[Loaded | None]] = {}
        self._slots = asyncio.Semaphore(SLOTS)

    async def find(self, uris: list[str]) -> dict[str, str | None]:
        """The ID of the cover of each song, album or artist, or None.

        Those whose source takes longer are left out, and are there later.
        """
        ids: dict[str, str | None] = {}
        batches: dict[str, tuple[Source, list[str]]] = {}
        waiting: set[asyncio.Task[None]] = set()
        sources = await self._sources.ready()
        for uri in dict.fromkeys(uris):
            if uri in self._found:
                continue
            if uri in self._asking:
                waiting.add(self._asking[uri])
                continue
            owner = find_owner(sources, uri)
            if owner and owner.can("get_images"):
                batches.setdefault(owner.id, (owner, []))[1].append(uri)
            else:
                ids[uri] = None
        for owner, batch in batches.values():
            task = asyncio.create_task(self._ask(owner, tuple(batch)))
            waiting.add(task)
            self._asking.update(dict.fromkeys(batch, task))
        if waiting:
            # Not cancelled afterwards: a slow answer is there for the next request.
            await asyncio.wait(waiting, timeout=FIND_LIMIT)
        for uri in uris:
            if uri in self._found:
                address = self._found[uri]
                ids[uri] = self._register(address) if address else None
        return ids

    async def _ask(self, source: Source, uris: tuple[str, ...]) -> None:
        def send():
            return source.library.calls.get_images([Uri(uri) for uri in uris])

        try:
            images = await source.ask(("images", uris), send, background=True)
            for uri in uris:
                self._found[uri] = self._choose(source, uri, images)
        except Exception as error:
            logger.debug("%s could not say what covers it has: %r", source.name, error)
            self._found.update(dict.fromkeys(uris))
        finally:
            for uri in uris:
                del self._asking[uri]

    def _choose(
        self, source: Source, uri: str, images: Mapping[Uri, Iterable[Image] | None]
    ) -> str | None:
        """One odd entry must not cost the others their covers."""
        try:
            # mopidy-youtube names a playlist that is gone, with None.
            return choose(images.get(Uri(uri)) or ())
        except Exception as error:
            logger.debug("%s gave odd covers of %s: %r", source.name, uri, error)
            return None

    def address(self, id: str) -> str | None:
        """The address of the image of an ID that has been given out."""
        return self._addresses.get(id)

    async def load(self, id: str) -> Loaded | None:
        """The image of another server, or None if it cannot be delivered."""
        if loaded := self._loaded.get(id):
            return loaded
        address = self._addresses.get(id)
        if not address or id in self._broken:
            return None
        # Shielded: a page that leaves does not cancel it for the others.
        return await asyncio.shield(self._start(id, address))

    def _register(self, address: str) -> str | None:
        id = sha256(address.encode()).hexdigest()[:32]
        if id in self._broken:
            return None
        self._addresses[id] = address
        # The page asks for it next. But one who scrolls fast asks for hundreds of
        # covers and looks at few, so the others start when a page loads them.
        remote = not address.startswith("/")
        if remote and id not in self._loaded and len(self._loading) < EARLY:
            self._start(id, address)
        return id

    def _start(self, id: str, address: str) -> asyncio.Task[Loaded | None]:
        if id not in self._loading:
            self._loading[id] = asyncio.create_task(self._load(id, address))
        return self._loading[id]

    async def _load(self, id: str, address: str) -> Loaded | None:
        try:
            # In this order: waiting for a slot must not use up the time.
            async with self._slots, asyncio.timeout(LOAD_LIMIT):
                data = await self._download(address)
            kind = find_type(data)
            if not kind:
                raise ValueError("not an image of a known type")
        except Exception as error:  # httpx.InvalidURL is not an HTTPError.
            logger.debug("Could not load the cover %s: %r", address, error)
            self._broken[id] = None
            return None
        finally:
            del self._loading[id]
        self._loaded[id] = loaded = Loaded(kind, data)
        return loaded

    async def _download(self, address: str) -> bytes:
        if not self._client:
            self._client = self._make_client()
        request = self._client.build_request("GET", address)
        for _ in range(REDIRECTS + 1):
            # Not `follow_redirects`: httpx would read and unpack the body of each.
            response = await self._client.send(request, stream=True)
            try:
                if not response.next_request:
                    response.raise_for_status()
                    data = bytearray()
                    # Raw: a small compressed answer could unpack to gigabytes.
                    async for part in response.aiter_raw():
                        data += part
                        if len(data) > MAX_BYTES:
                            raise ValueError("too large")
                    return bytes(data)
            finally:
                await response.aclose()
            request = response.next_request
        raise ValueError("too many redirects")
