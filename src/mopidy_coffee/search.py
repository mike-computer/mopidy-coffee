"""What to ask a source for. Every call goes through `Source.ask`."""

import asyncio
import logging
import unicodedata
from collections.abc import AsyncGenerator, Iterable
from functools import partial

from mopidy.models import SearchResult
from mopidy.types import DistinctField, Query, SearchField

from .bridge import in_turn
from .results import (
    Answer,
    Names,
    best_names,
    from_names,
    from_search,
    from_tracks,
    merge,
)
from .sources import Source

logger = logging.getLogger(__name__)

# How many of the best matching names to search for.
NAMES_PER_FIELD: tuple[tuple[DistinctField, int], ...] = (
    ("track_name", 20),
    ("artist", 5),
    ("album", 5),
)


def clean(text: str) -> str:
    """A text that every backend can search for, and the same for equal searches."""
    # Lower case also disarms "OR", which SQLite takes for an operator.
    text = unicodedata.normalize("NFC", text).lower()
    text = text.replace("(", " ").replace(")", " ")
    if text.count('"') % 2:
        text = text.replace('"', "")
    return " ".join(text.split())


class Question:
    """Asks one source, and keeps what it has said so far."""

    def __init__(self, source: Source) -> None:
        self.found = Answer()  # Replaced after each step, so a timeout keeps it.
        self._source = source

    async def search(self, text: str) -> None:
        """Search for a cleaned text."""
        async for answer in self._search(text):
            self.found = merge(self.found, answer)

    async def _search(self, text: str) -> AsyncGenerator[Answer]:
        """One answer for each step of a search."""
        source = self._source
        query: Query[SearchField] = {"any": [text]}
        first = await source.ask(
            ("search", text),
            lambda: source.library.calls.search(
                query=query, uris=None, exact=False
            ).map(from_search),
        )
        yield first
        if first.artists or first.albums or not source.can("get_distinct"):
            return
        # Such a source matches only whole words and returns only tracks, so we
        # match its names ourselves and then search for those that fit.
        try:
            named = await self._search_names(text)
        except Exception as error:
            logger.debug("%s could not search its names: %r", source.name, error)
        else:
            yield named

    async def _search_names(self, text: str) -> Answer:
        titles = await self._read_names("track_name")
        if not titles:  # Spotify loads all playlists for the other fields.
            return Answer()
        names = {
            "track_name": titles,
            "artist": await self._read_names("artist"),
            "album": await self._read_names("album"),
        }
        best = await asyncio.to_thread(
            lambda: [
                (field, name)
                for field, count in NAMES_PER_FIELD
                for name in best_names(names[field], text, count)
            ]
        )
        if not best:
            return Answer()
        calls = self._source.library.calls
        sends = []
        for field, name in best:
            query: Query[SearchField] = {field: [name]}
            sends.append(partial(calls.search, query=query, uris=None, exact=True))
        return await self._source.ask(
            ("names", text), lambda: in_turn(sends).map(_join_tracks)
        )

    async def _read_names(self, field: DistinctField) -> Names:
        calls = self._source.library.calls
        return await self._source.ask(
            ("distinct", field),
            lambda: calls.get_distinct(field, None).map(from_names),
        )


def _join_tracks(results: Iterable[SearchResult | None]) -> Answer:
    return from_tracks(
        track for result in results for track in from_search(result).tracks
    )
