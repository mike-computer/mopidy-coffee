"""The covers of songs, albums and artists. Everything here runs on the event loop.

A page names music, and gets the ID of its cover; it never names an image.
"""

import asyncio
import logging
from collections.abc import Iterable
from hashlib import sha256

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

    def __init__(self, sources: Sources) -> None:
        self._sources = sources
        # Song -> the address of its image.
        self._found: TTLCache[str, str | None] = TTLCache(KNOWN, KEPT_SECONDS)
        self._asking: dict[str, asyncio.Task[None]] = {}  # Song -> who asks.
        self._addresses: LRUCache[str, str] = LRUCache(KNOWN)  # ID -> address.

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
            self._found.update({uri: choose(images.get(Uri(uri), ())) for uri in uris})
        except Exception as error:
            logger.debug("%s could not say what covers it has: %r", source.name, error)
            self._found.update(dict.fromkeys(uris))
        finally:
            for uri in uris:
                del self._asking[uri]

    def _register(self, address: str) -> str:
        id = sha256(address.encode()).hexdigest()[:32]
        self._addresses[id] = address
        return id
