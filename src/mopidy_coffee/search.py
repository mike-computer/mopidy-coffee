"""What to ask a source for. Every call goes through `Source.ask`."""

import asyncio
import logging
import unicodedata
from collections import defaultdict
from collections.abc import AsyncGenerator, Iterable
from contextlib import suppress
from functools import partial
from itertools import batched

from mopidy.models import Album, Ref, SearchResult, Track
from mopidy.types import DistinctField, Query, SearchField, Uri

from .bridge import MopidyFuture, in_turn
from .links import is_web_address
from .results import (
    FOLDER_SONGS,
    MAX_LISTED,
    MAX_OPENED_TRACKS,
    Answer,
    Names,
    best_names,
    by_artist,
    fold,
    from_names,
    from_refs,
    from_search,
    from_tracks,
    in_album_order,
    merge,
    says_more,
    with_details,
)
from .song_memory import SongMemory
from .sources import Source, find_owner

logger = logging.getLogger(__name__)

# How many of the best matching names to search for.
NAMES_PER_FIELD: tuple[tuple[DistinctField, int], ...] = (
    ("track_name", 20),
    ("artist", 5),
    ("album", 5),
)


# A YouTube artist is a channel. Browsing one answers quickly, but then loads all
# its playlists in the background, and the next call to YouTube waits for seconds.
SEARCH_ONLY_ARTISTS = ("youtube:", "yt:")
# How many of the songs that browsing an artist lists are looked up.
BROWSED_TRACKS = 25
DETAILS_LIMIT = 5.0  # For the songs of a playlist; below the limit for adding it.


def can_open_uri(source: Source, uri: str) -> bool:
    if _is_browsed(uri) and source.can("browse"):
        return True
    return source.can("lookup", "lookup_many")


def can_open_artist(source: Source, uri: str | None) -> bool:
    return source.can("search") or _browses_artist(source, uri)


def lookup_size(source: Source) -> int:
    """How many songs to look up in one call.

    Only a source with a lookup of its own for many is quicker with them. The
    others go through the songs one by one, and a running call cannot be stopped:
    playback on that source, and with it everybody's controls, would wait.
    """
    return BROWSED_TRACKS if source.can("lookup_many") else 1


def _browses_artist(source: Source, uri: str | None) -> bool:
    if not uri or uri.startswith(SEARCH_ONLY_ARTISTS):
        return False
    return source.can("browse")


def _kind(uri: str) -> str:
    """The second part of a URI such as `local:album:1`."""
    return uri.split(":")[1] if ":" in uri else ""


def _is_browsed(uri: str) -> bool:
    """Looking up an artist or a channel may load everything that it ever made."""
    return _kind(uri) in ("artist", "channel")


def clean(text: str) -> str:
    """A text that every backend can search for, and the same for equal searches."""
    # Lower case also disarms "OR", which SQLite takes for an operator.
    text = unicodedata.normalize("NFC", text).lower()
    text = text.replace("(", " ").replace(")", " ")
    if text.count('"') % 2:
        text = text.replace('"', "")
    return " ".join(text.split())


def is_searchable(text: str) -> bool:
    """Whether a cleaned text has something to search for."""
    # Invisible characters are in none of these categories. But an accent on its
    # own is a symbol of which folding leaves nothing, and that matches everything.
    visible = any(unicodedata.category(c)[0] in "LNPS" for c in text)
    return visible and bool(fold(text))


class Question:
    """Asks one source, and keeps what it has said so far."""

    def __init__(self, source: Source) -> None:
        self.found = Answer()  # Replaced after each step, so a timeout keeps it.
        self._source = source

    async def search(self, text: str) -> None:
        """Search for a cleaned text."""
        async for answer in self._search(text):
            self.found = merge(self.found, answer)

    async def open_artist(self, name: str, uri: str | None) -> None:
        """What the artist's page lists, and what a search for the name adds."""
        source = self._source
        if uri and _browses_artist(source, uri):
            await self._browse(uri, name)
        text = clean(name)
        if text and source.can("search"):
            async for answer in self._search(text):
                self.found = merge(self.found, by_artist(answer, name, uri))

    async def open_uri(self, uri: str) -> None:
        """The songs of an album, a playlist or a link."""
        if _is_browsed(uri) and self._source.can("browse"):
            await self._browse(uri)
            return
        answer = from_tracks(await self._lookup((uri,)))
        if _kind(uri) == "album":
            answer = in_album_order(answer)
        self.found = merge(self.found, answer)

    async def list_playlists(self) -> None:
        """The stored playlists of the source, listed like albums."""
        library = self._source.library
        refs = await self._source.ask(
            ("playlists",),
            # Cut before the event loop sees it, like a folder.
            lambda: library.playlists.as_list().map(
                lambda refs: tuple(refs or ())[: MAX_LISTED + 1]
            ),
            fresh=True,
        )
        self.found = from_refs(refs)

    async def open_playlist(
        self, uri: str, sources: Iterable[Source], memory: SongMemory
    ) -> None:
        """The songs of a stored playlist, with what is known about them.

        `sources` are the owners of the songs. The playlist gives only addresses
        and titles; the rest comes from memory, else from the owners.
        """
        library = self._source.library
        tracks = await self._source.ask(
            ("playlist", uri),
            lambda: library.playlists.lookup(Uri(uri)).map(
                lambda playlist: (
                    tuple(playlist.tracks[: MAX_OPENED_TRACKS + 1]) if playlist else ()
                )
            ),
            fresh=True,
        )
        unique: dict[str, Track] = {}
        for track in tracks[:MAX_OPENED_TRACKS]:
            unique.setdefault(track.uri, track)
        self.found = Answer(
            tuple(unique.values()), more=len(tracks) > MAX_OPENED_TRACKS
        )
        remembered = await asyncio.to_thread(memory.recall, list(unique))
        self.found = with_details(self.found, remembered)
        await self._look_up_details(sources, memory)

    async def _look_up_details(
        self, sources: Iterable[Source], memory: SongMemory
    ) -> None:
        """Ask their owners about the songs of which not enough is known."""
        sources = list(sources)
        unknown: defaultdict[Source, list[str]] = defaultdict(list)
        for track in self.found.tracks:
            # A dead radio station takes 5 s, and has no length anyway.
            # A length is missing where a source could not say all at the time.
            known = says_more(track) and track.length
            if known or is_web_address(track.uri):
                continue
            if owner := find_owner(sources, track.uri):
                unknown[owner].append(track.uri)
        found: list[Track] = []

        async def ask(owner: Source, uris: list[str]) -> None:
            failed = False
            for part in batched(uris, lookup_size(owner), strict=False):
                try:
                    details = await Question(owner)._lookup(part)
                    # Of a song that is gone, `file` still gives the file's
                    # name and mopidy-youtube "Unknown": not better than the
                    # listed title.
                    details = tuple(filter(says_more, details))
                    if len(part) == 1:
                        # Some sources answer with another address than asked.
                        address = {"uri": Uri(part[0])}
                        details = tuple(d.model_copy(update=address) for d in details)
                    found.extend(details)
                    self.found = with_details(self.found, details)
                except Exception as error:
                    if not failed:  # A broken source fails for every song.
                        logger.warning(
                            "Mopidy Coffee: %s could not give details of songs: %r",
                            owner.name,
                            error,
                        )
                    failed = True

        with suppress(TimeoutError):
            async with asyncio.timeout(DETAILS_LIMIT):
                await asyncio.gather(*(ask(*owned) for owned in unknown.items()))
        await asyncio.to_thread(memory.remember, found)

    async def show_root(self) -> None:
        """The source itself, as a folder. Asks nobody."""
        library = self._source.library
        root = Ref.directory(uri=Uri(library.root or ""), name=library.name)
        self.found = Answer(folders=(root,))

    async def open_folder(self, uri: str) -> None:
        """What the folder lists, with the details of its songs if they are few."""
        refs = await self._list(uri)
        self.found = from_refs(refs)
        songs = list(dict.fromkeys(ref.uri for ref in refs if ref.type == Ref.TRACK))
        if len(songs) > FOLDER_SONGS:
            return
        # In parts, so that others can use the backend in between.
        for part in batched(songs, lookup_size(self._source), strict=False):
            self.found = with_details(self.found, await self._lookup(part))

    async def _list(self, uri: str) -> tuple[Ref, ...]:
        library = self._source.library
        # Cut before the event loop sees it. One more than is shown tells that
        # there are more.
        return await self._source.ask(
            ("browse", uri),
            lambda: library.calls.browse(Uri(uri)).map(
                lambda refs: tuple(refs)[: MAX_LISTED + 1]
            ),
        )

    async def _browse(self, uri: str, artist: str | None = None) -> None:
        refs = await self._list(uri)
        prefix = f"{artist} - " if artist else ""
        albums = tuple(
            Album(uri=ref.uri, name=(ref.name or "").removeprefix(prefix))
            for ref in refs
            if ref.type in (Ref.ALBUM, Ref.PLAYLIST)
        )
        self.found = merge(
            self.found, Answer(albums=albums, more=len(refs) > MAX_LISTED)
        )
        tracks = [ref.uri for ref in refs if ref.type == Ref.TRACK][:BROWSED_TRACKS]
        for part in batched(tracks, lookup_size(self._source), strict=False):
            self.found = merge(self.found, from_tracks(await self._lookup(part)))

    async def _lookup(self, uris: tuple[str, ...]) -> tuple[Track, ...]:
        library = self._source.library
        return await self._source.ask(
            ("lookup", uris),
            lambda: library.calls.lookup_many([Uri(uri) for uri in uris]).map(
                lambda result: tuple(
                    track for uri in uris for track in result.get(Uri(uri)) or ()
                )
            ),
        )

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
        # If this fails, the source has failed, and what was found so far is kept.
        yield await self._search_names(text)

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
        source = self._source

        def send() -> MopidyFuture[Answer]:
            sends = []
            for field, name in best:
                query: Query[SearchField] = {field: [name]}
                search = source.library.calls.search
                sends.append(partial(search, query=query, uris=None, exact=True))
            return in_turn(sends).map(_join_tracks)

        return await source.ask(("names", text), send)

    async def _read_names(self, field: DistinctField) -> Names:
        library = self._source.library
        return await self._source.ask(
            ("distinct", field),
            lambda: library.calls.get_distinct(field, None).map(from_names),
        )


def _join_tracks(results: Iterable[SearchResult | None]) -> Answer:
    return from_tracks(
        track for result in results for track in from_search(result).tracks
    )
