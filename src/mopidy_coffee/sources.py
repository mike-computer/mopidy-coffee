"""One queue and one cache per backend.

A backend handles one message at a time and may take minutes. So each source
sends it one call at a time and keeps the rest here, where they can still be
dropped. Everything here runs on the event loop.
"""

import asyncio
import logging
import time
from collections import OrderedDict
from collections.abc import Callable, Hashable, Iterable, Sized
from contextlib import suppress
from functools import partial
from typing import Any

from cachetools import TTLCache
from mopidy.models import Ref, Track

from .bridge import (
    PLAYLIST_METHODS,
    ActorLane,
    Library,
    MopidyFuture,
    describe_library,
    find_backends,
    let_others_finish,
)
from .results import Answer, Names

logger = logging.getLogger(__name__)

MAX_WAITING = 100  # Calls per source.
CACHE_SIZE = 5000  # Items over all sources, about 20 MB.
CACHE_SECONDS = 300  # So that a rescanned library shows up soon.
READY_LIMIT = 5.0

type Cache = TTLCache[tuple[str, Hashable], Sized]


class SourceOverloaded(Exception):
    """Too many calls are waiting for a source."""

    def __init__(self, name: str) -> None:
        super().__init__(f"{MAX_WAITING} calls are already waiting for {name}")


def weigh(answer: Sized) -> int:
    """How much room an answer takes; a name is far smaller than an item."""
    if isinstance(answer, Names):
        return 1 + len(answer) // 30
    # What a folder lists. A `Ref` takes 0.6 kB and a `Track` 4.4 kB.
    if isinstance(answer, tuple) and answer and isinstance(answer[0], Ref):
        return 1 + len(answer) // 8
    return len(answer)


class _Call:
    def __init__(self, send: Callable[[], MopidyFuture[Any]], *, keep: bool) -> None:
        self.send = send
        self.keep = keep  # Whether the answer may be cached.
        self.answer: asyncio.Future[Any] = asyncio.Future()
        self.callers = 0


class Source:
    """A backend's library and playlists.

    Every read of them must go through `ask`, every change through `command`.
    """

    def __init__(self, library: Library, lane: ActorLane, cache: Cache) -> None:
        self.library = library
        self.id: str = library.schemes[0]
        self.name = library.name
        self._lane = lane
        self._cache = cache
        self._calls: dict[Hashable, _Call] = {}  # Waiting or running.
        self._waiting: OrderedDict[Hashable, _Call] = OrderedDict()
        # Calls that can wait until nothing else does.
        self._background: OrderedDict[Hashable, _Call] = OrderedDict()
        self._worker: asyncio.Task[None] | None = None

    def find_track(self, uri: str) -> Track | None:
        """A song that an answer in the cache holds, without asking anybody."""
        # A copy of the keys: reading an entry changes the cache.
        for key in list(self._cache):
            if key[0] != self.id:
                continue
            entry: Any = self._cache.get(key)  # Perhaps it has just expired.
            found = entry.tracks if isinstance(entry, Answer) else entry
            for item in found or ():
                if isinstance(item, Track) and item.uri == uri:
                    return item
        return None

    def can(self, *methods: str) -> bool:
        """Whether the backend has at least one of these methods of its own."""
        return not self.library.methods.isdisjoint(methods)

    async def ask[T: Sized](
        self,
        key: Hashable,
        send: Callable[[], MopidyFuture[T]],
        *,
        background: bool = False,
        fresh: bool = False,
    ) -> T:
        """The cached answer, or that of one call that all who ask share.

        `send` must give something that has a length and is falsy when empty.
        Waits without a limit, so the caller needs one of its own.
        A `background` call is sent only when no other waits, and its answer is
        not cached: it would push out search results. Such calls are not limited.
        A `fresh` answer is neither taken from the cache nor kept there, for what
        others may change at any time.
        """
        cached: Any = None if fresh else self._cache.get((self.id, key))
        if cached is not None:
            return cached
        queue = self._background if background else self._waiting
        call = self._calls.get(key)
        if call is None:
            if not background and len(self._waiting) >= MAX_WAITING:
                raise SourceOverloaded(self.name)
            call = self._calls[key] = queue[key] = _Call(send, keep=not fresh)
            if self._worker is None:
                self._worker = asyncio.create_task(self._work())
        call.callers += 1
        try:
            return await asyncio.shield(call.answer)
        finally:
            call.callers -= 1
            # By identity: the key may already belong to a newer call.
            if not call.callers and queue.get(key) is call:
                del self._calls[key], queue[key]

    async def command[T](
        self, send: Callable[[], MopidyFuture[T]], max_wait: float
    ) -> T:
        """Let the backend change something.

        Never shared and never in the queue of reads: it takes the next turn in
        the lane. Raises MopidyTimeout like `ActorLane.call`.
        """
        return await self._lane.call(send, max_wait)

    async def _work(self) -> None:
        try:
            while self._waiting or self._background:
                with suppress(Exception):  # The call itself will say what is wrong.
                    await self._lane.call(
                        lambda: let_others_finish(self.library.backend), None
                    )
                # Chosen only now: callers may have left, or a search arrived.
                if self._waiting:
                    await self._run(*self._waiting.popitem(last=False), keep=True)
                elif self._background:
                    await self._run(*self._background.popitem(last=False), keep=False)
        finally:
            self._worker = None

    async def _run(self, key: Hashable, call: _Call, *, keep: bool) -> None:
        try:
            answer = await self._lane.call(call.send, None)
        except Exception as error:
            call.answer.set_exception(error)
            call.answer.exception()  # Perhaps nobody waits for it any more.
        else:
            call.answer.set_result(answer)
            if keep and call.keep and answer:
                with suppress(ValueError):  # Larger than the whole cache.
                    self._cache[self.id, key] = answer
        finally:
            del self._calls[key]


class Sources:
    """The source of each backend that has a library."""

    def __init__(self, *, timer: Callable[[], float] = time.monotonic) -> None:
        self._cache: Cache = TTLCache(
            CACHE_SIZE, CACHE_SECONDS, timer=timer, getsizeof=weigh
        )
        self._found: list[Source] = []
        self._describing: list[asyncio.Task[None]] = []
        self._deadline = 0.0

    def start(self) -> None:
        """Ask each backend about its library. Call once, on the event loop."""
        self._deadline = asyncio.get_running_loop().time() + READY_LIMIT
        for backend in find_backends():
            lane = ActorLane(backend.actor_ref.actor_class.__name__)
            describe = partial(describe_library, backend)
            self._describing.append(asyncio.create_task(self._add(lane, describe)))

    async def _add(
        self, lane: ActorLane, describe: Callable[[], MopidyFuture[Library | None]]
    ) -> None:
        try:
            library = await lane.call(describe, None)
        except Exception as error:
            logger.warning(
                "Mopidy Coffee: a backend could not say what its library can do: %r",
                error,
            )
            return
        if library:
            self._found.append(Source(library, lane, self._cache))

    async def ready(self) -> list[Source]:
        """The sources with songs, sorted by ID.

        Soon after the start some may be missing.
        """
        return [source for source in await self._all() if source.library.has_songs]

    async def with_playlists(self) -> list[Source]:
        """The sources whose playlists can be listed and read."""
        wanted = set(PLAYLIST_METHODS)
        return [
            source
            for source in await self._all()
            if source.library.playlist_methods >= wanted
        ]

    async def _all(self) -> list[Source]:
        if self._describing:
            left = self._deadline - asyncio.get_running_loop().time()
            await asyncio.wait(self._describing, timeout=max(left, 0))
        return sorted(self._found, key=lambda source: source.id)


def find_owner(sources: Iterable[Source], uri: str) -> Source | None:
    scheme = uri.partition(":")[0].lower()
    return next((s for s in sources if scheme in s.library.schemes), None)
