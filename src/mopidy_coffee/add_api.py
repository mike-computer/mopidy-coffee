"""`<path>/api/queue/add`: put a song, album, playlist, folder or link into the queue.

A source is asked first, in its own lane. Core only gets the finished songs, so
it never waits for a lookup.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from functools import partial
from http import HTTPStatus
from typing import Any, Literal

from mopidy.core import CoreProxy
from mopidy.models import TlTrack, Track

from .api import ApiError, CommandHandler, invalid, not_done
from .bookmark import Bookmark, Look, look, note_due
from .bridge import MopidyFuture, switched, then
from .hub import StateHub
from .links import to_uri
from .results import FOLDER_SONGS, Answer, make_folder_rows, make_rows
from .search import Question, can_open_uri
from .search_api import read_text
from .song_memory import SongMemory
from .sources import Source, Sources, find_owner

logger = logging.getLogger(__name__)

COMMAND_LIMIT = 15.0  # For everything, below the browser's 20 s.
LOOKUP_LIMIT = 10.0

type Place = Literal["now", "next", "end"]


def add(
    core: CoreProxy,
    bookmark: Bookmark,
    tracks: Sequence[Track],
    place: Place,
    *,
    ending: bool,
) -> MopidyFuture[Any]:
    """Add the songs. They play at once with "now", or when the music has ended."""
    tracklist = core.tracklist

    def insert(seen: Look) -> MopidyFuture[Any]:
        position = seen.after_current
        if place == "next" and seen.is_current_queued and ending:
            position += 1  # Mopidy has already chosen the song after this one.
        added = tracklist.add(tracks, at_position=None if place == "end" else position)
        if place != "now" and not seen.is_finished:
            return added.map(lambda new: note_due(bookmark, seen, new[0].tlid))

        def start(new: list[TlTrack]) -> MopidyFuture[None]:
            # Or the next command would still act on the song that was left.
            return switched(core, core.playback.play(tlid=new[0].tlid), seen.current)

        return then(added, start)

    # A song at the end does not keep "play" from starting over.
    return then(look(core, bookmark, acts=place != "end"), insert)


async def find_tracks(
    source: Source,
    uri: str,
    *,
    folder: bool,
    playlist: Callable[[Question, str], Awaitable[None]] | None = None,
) -> Sequence[Track]:
    """The songs to add.

    With `folder`, `uri` names a folder, and with `playlist`, which opens it, a
    stored playlist; else a song or something to open.
    """
    opening = playlist
    if opening is None:
        if not folder:
            known = source.find_track(uri)
            if known:
                return [known]
        if not (source.can("browse") if folder else can_open_uri(source, uri)):
            return []
        opening = Question.open_folder if folder else Question.open_uri
    question = Question(source)
    try:
        async with asyncio.timeout(LOOKUP_LIMIT) as limit:
            await opening(question, uri)
    except Exception as error:
        if limit.expired():
            raise ApiError(
                HTTPStatus.GATEWAY_TIMEOUT,
                "mopidy_timeout",
                f"{source.name} did not answer in time. Nothing was added.",
                sent=False,
            ) from None
        logger.warning(
            "Mopidy Coffee: %s could not look up a song: %r", source.name, error
        )
        raise not_done() from error
    if playlist:
        # One for each address, as the opened playlist lists them.
        return question.found.tracks
    tracks = await asyncio.to_thread(listed_tracks, question.found, folder=folder)
    if folder and len(tracks) > FOLDER_SONGS:
        raise invalid(f"A folder with more than {FOLDER_SONGS} songs is not added.")
    return tracks


def listed_tracks(found: Answer, *, folder: bool) -> list[Track]:
    """The songs that the opened page shows: each address once."""
    tracks = {track.uri: track for track in found.tracks}
    rows = make_folder_rows(found) if folder else make_rows(found, alike=True)
    return [tracks[row["uri"]] for row in rows["tracks"]]


class AddHandler(CommandHandler):
    def initialize(  # ty: ignore[incompatible-method-override]
        self,
        *,
        sources: Sources,
        hub: StateHub,
        bookmark: Bookmark,
        memory: SongMemory,
        places: frozenset[Place],
        **options: Any,
    ) -> None:
        super().initialize(**options)
        self._places = places
        self._bookmark = bookmark
        self._sources, self._hub, self._memory = sources, hub, memory

    async def post(self) -> None:
        loop = asyncio.get_running_loop()
        started = loop.time()
        body = self.read_body()
        text = read_text(body, "uri").strip()
        place = body.get("at")
        if not text or place not in ("now", "next", "end"):
            raise invalid('uri must be a text, and at "now", "next" or "end".')
        if place not in self._places:
            raise ApiError(
                HTTPStatus.FORBIDDEN,
                "switched_off",
                f'"Play {place}" is switched off here. Add songs to the queue instead.',
            )
        # A pasted link, translated as in a search. "" is one that nobody opens.
        uri = to_uri(text)
        uri = text if uri is None else uri
        folder = body.get("folder") is True
        owners = songs = await self._sources.ready()
        playlist = None
        if body.get("playlist") is True:
            owners = await self._sources.with_playlists()
            playlist = partial(
                Question.open_playlist, sources=songs, memory=self._memory
            )
        source = find_owner(owners, uri)
        tracks = (
            await find_tracks(source, uri, folder=folder, playlist=playlist)
            if source
            else []
        )
        if not tracks:
            raise ApiError(HTTPStatus.NOT_FOUND, "not_found", "There is no such song.")
        ending = self._hub.is_ending()
        left = COMMAND_LIMIT - (loop.time() - started)
        await self.run_command(
            lambda core: add(core, self._bookmark, tracks, place, ending=ending),
            left,
        )
        self.set_status(204)
