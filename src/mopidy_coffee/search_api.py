"""`<path>/api/search` and `<path>/api/open`: each answers as a stream of lines.

The first line lists the sources, then each source has one line as soon as it has
answered, and the last line says that nothing more will come.
"""

import asyncio
import logging
from collections import defaultdict
from collections.abc import Awaitable, Callable, Hashable
from functools import partial
from typing import Any

from tornado.iostream import StreamClosedError

from .api import StreamHandler, invalid
from .links import is_web_address, to_uri
from .results import (
    Answer,
    make_folder_rows,
    make_playlist_rows,
    make_rows,
    make_search_rows,
)
from .search import (
    Question,
    can_open_artist,
    can_open_uri,
    clean,
    is_searchable,
)
from .song_memory import SongMemory
from .sources import Source, Sources, find_owner
from .state import Json, encode

logger = logging.getLogger(__name__)

ANSWER_LIMIT = 20.0  # For each source, waiting for its turn included.
MAX_SESSION = 64
MAX_TEXT = 2000


async def answer(
    source: Source,
    ask: Callable[[Question], Awaitable[None]],
    render: Callable[[Answer], Json],
) -> Json:
    """The final message of one source."""
    question = Question(source)
    limit = asyncio.timeout(ANSWER_LIMIT)
    status = "done"
    try:
        async with limit:
            await ask(question)
    except Exception as error:
        # A backend may raise TimeoutError itself.
        status = "timed_out" if limit.expired() else "failed"
        if status == "failed":
            logger.warning("Mopidy Coffee: %s could not answer: %r", source.name, error)
    rows = await asyncio.to_thread(render, question.found)
    return {"type": "source", "id": source.id, "status": status, **rows}


class Request:
    """A stream that is being answered."""

    def __init__(self, subject: Hashable) -> None:
        self.subject = subject  # What it asks for.
        self.replaced = False  # Its session now asks for something else.
        self.tasks: list[asyncio.Task[Json]] = []
        self.stopped: asyncio.Future[None] = asyncio.Future()

    def stop(self) -> None:
        """Send nothing more, and drop what has not reached a backend."""
        if not self.stopped.done():
            self.stopped.set_result(None)
        for task in self.tasks:
            task.cancel()


# The running requests of each session and kind, "search" or "open".
type Requests = defaultdict[tuple[str, str], set[Request]]


def read_text(body: dict[str, Any], field: str, max_length: int = MAX_TEXT) -> str:
    value = body.get(field)
    if not isinstance(value, str) or not 0 < len(value) <= max_length:
        raise invalid(f"{field} must be a text of at most {max_length} characters.")
    return value


class SourceStreamHandler(StreamHandler):
    """Base class of the requests that ask sources."""

    def initialize(
        self,
        *,
        sources: Sources,
        requests: Requests,
        allowed_origins: frozenset[str],
    ) -> None:
        self._allowed_origins = allowed_origins
        self._sources = sources
        self._requests = requests
        self._request: Request | None = None

    def on_connection_close(self) -> None:
        if self._request:
            self._request.stop()

    async def stream(
        self,
        key: tuple[str, str],
        request: Request,
        link: bool,
        listed: list[tuple[Source, bool]],
        ask: Callable[[Question], Awaitable[None]],
        render: Callable[[Answer], Json],
    ) -> None:
        """Answer for each listed source that supports the question.

        A request replaces those of the same session and kind that ask for
        something else; the rest run alongside and share the calls.
        """
        self._request = request
        running = self._requests[key]
        for other in running:
            if other.subject != request.subject:
                other.replaced = True
                other.stop()
        running.add(request)
        self.set_header("Content-Type", "application/x-ndjson")
        # Otherwise nginx holds lines back until it has more of them.
        self.set_header("X-Accel-Buffering", "no")
        described = [
            {
                "id": source.id,
                "name": source.name,
                "status": "searching" if supported else "not_supported",
            }
            for source, supported in listed
        ]
        try:
            await self._send_line({"type": "start", "link": link, "sources": described})
            if not request.stopped.done():
                await self._send_answers(request, listed, ask, render)
            if request.replaced or not request.stopped.done():
                reason = "replaced" if request.replaced else "complete"
                await self._send_line({"type": "end", "reason": reason})
        except StreamClosedError:
            pass  # The client has left, or was too slow.
        finally:
            request.stop()
            running.discard(request)
            # By identity: the key may already hold the set of later requests.
            if not running and self._requests.get(key) is running:
                del self._requests[key]

    async def _send_answers(
        self,
        request: Request,
        listed: list[tuple[Source, bool]],
        ask: Callable[[Question], Awaitable[None]],
        render: Callable[[Answer], Json],
    ) -> None:
        request.tasks = [
            asyncio.create_task(answer(source, ask, render))
            for source, supported in listed
            if supported
        ]
        pending = set(request.tasks)
        while pending and not request.stopped.done():
            done, _ = await asyncio.wait(
                {*pending, request.stopped}, return_when=asyncio.FIRST_COMPLETED
            )
            for task in pending & done:
                pending.remove(task)
                # Stopping cancels the tasks, also while a line is being sent.
                if not request.stopped.done():
                    await self._send_line(task.result())

    async def _send_line(self, message: Json) -> None:
        await self.send(encode(message) + "\n")


class SearchHandler(SourceStreamHandler):
    async def post(self) -> None:
        body = self.read_body()
        key = (read_text(body, "session", MAX_SESSION), "search")
        text = read_text(body, "text")
        cleaned = clean(text)
        if not is_searchable(cleaned):
            raise invalid("There is nothing to search for in this text.")
        sources = await self._sources.ready()
        wanted = body.get("sources")
        if wanted is not None:
            known = [source.id for source in sources]
            if not isinstance(wanted, list) or any(id not in known for id in wanted):
                raise invalid("sources must be a list of the IDs of sources.")
            sources = [source for source in sources if source.id in wanted]
        # Not the cleaned text: the case of an ID matters.
        pasted = text.strip()
        uri = to_uri(pasted)
        # "" is a link that nobody can open.
        owner = find_owner(sources, uri) if uri else None
        # A web address leads nowhere else, also after it was translated. Other
        # words with a colon, such as "AC:DC", are searched.
        link = owner is not None or (uri is not None and is_web_address(pasted))
        if link:
            listed = [(owner, can_open_uri(owner, uri or ""))] if owner else []
            ask = partial(Question.open_uri, uri=uri or "")
            render = partial(make_rows, alike=True)
            await self.stream(key, Request(uri), True, listed, ask, render)
        else:
            listed = [(source, source.can("search")) for source in sources]
            ask = partial(Question.search, text=cleaned)
            render = partial(make_search_rows, text=cleaned)
            await self.stream(key, Request(cleaned), False, listed, ask, render)


class OpenHandler(SourceStreamHandler):
    """An album, an artist, a folder, a playlist, or a list of the last two."""

    def initialize(self, *, memory: SongMemory, **options: Any) -> None:  # ty: ignore[incompatible-method-override]
        super().initialize(**options)
        self._memory = memory

    async def post(self) -> None:
        body = self.read_body()
        key = (read_text(body, "session", MAX_SESSION), "open")
        kind = body.get("type")  # Read before `source`, which some types have not.
        if kind == "sources":
            await self._list_sources(key)
            return
        if kind == "playlists":
            await self._list_playlists(key)
            return
        source_id = read_text(body, "source")
        if kind not in ("artist", "album", "folder", "playlist"):
            raise invalid(
                'type must be "artist", "album", "folder", "playlist", "sources" or'
                ' "playlists".'
            )
        # Without a URI, an artist is opened by name.
        uri = None
        if kind != "artist" or body.get("uri") is not None:
            uri = read_text(body, "uri")
        name = read_text(body, "name") if kind == "artist" else ""
        sources = await self._sources.ready()
        # A source of playlists need not have songs.
        owners = sources
        if kind == "playlist":
            owners = await self._sources.with_playlists()
        # By any scheme: a page knows only the address of a song.
        source = next((s for s in owners if source_id in s.library.schemes), None)
        if not source:
            raise invalid("There is no such source.")
        if uri and not find_owner([source], uri):
            raise invalid("The URI belongs to another source.")
        render: Callable[[Answer], Json] = make_rows
        if uri and kind == "playlist":
            supported = True
            ask = partial(
                Question.open_playlist, uri=uri, sources=sources, memory=self._memory
            )
            render = make_playlist_rows
        elif uri and kind == "folder":
            supported = source.can("browse")
            ask = partial(Question.open_folder, uri=uri)
            render = make_folder_rows
        elif uri and kind == "album":
            supported = can_open_uri(source, uri)
            ask = partial(Question.open_uri, uri=uri)
            render = partial(make_rows, alike=True)
        else:
            supported = can_open_artist(source, uri)
            ask = partial(Question.open_artist, name=name, uri=uri)
        request = Request((source.id, kind, uri, name))
        await self.stream(key, request, False, [(source, supported)], ask, render)

    async def _list_playlists(self, key: tuple[str, str]) -> None:
        listed = [(source, True) for source in await self._sources.with_playlists()]
        show = Question.list_playlists
        request = Request("playlists")
        await self.stream(key, request, False, listed, show, make_folder_rows)

    async def _list_sources(self, key: tuple[str, str]) -> None:
        """Each source that has folders, as one folder. Waits for none of them."""
        listed = [
            (source, True)
            for source in await self._sources.ready()
            if source.library.root and source.can("browse")
        ]
        show = Question.show_root
        request = Request("sources")
        await self.stream(key, request, False, listed, show, make_folder_rows)
