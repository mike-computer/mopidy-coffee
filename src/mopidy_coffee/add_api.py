"""`<path>/api/queue/add`: put a song, album, playlist, folder or link into the queue.

A source is asked first, in its own lane. Core only gets the finished songs, so
it never waits for a lookup.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Iterable, Sequence
from functools import partial
from http import HTTPStatus
from typing import Any, Literal

from mopidy.core import CoreProxy
from mopidy.models import TlTrack, Track
from mopidy.types import TracklistId

from .api import ApiError, CommandHandler, invalid, not_done
from .bridge import MopidyFuture, switched, then
from .hub import StateHub
from .links import to_uri
from .results import Answer, make_folder_rows, make_rows
from .search import FOLDER_SONGS, Question, can_open_uri
from .search_api import read_text
from .song_memory import SongMemory
from .sources import Source, Sources, find_owner

logger = logging.getLogger(__name__)

COMMAND_LIMIT = 15.0  # For everything, below the browser's 20 s.
LOOKUP_LIMIT = 10.0

type Place = Literal["now", "next", "end"]


def add(
    core: CoreProxy,
    tracks: Sequence[Track],
    place: Place,
    *,
    ending: bool,
    heard: TracklistId | None,
) -> MopidyFuture[Any]:
    tracklist = core.tracklist
    if place == "end":
        return tracklist.add(tracks)

    def insert(seen: Iterable[Any]) -> MopidyFuture[Any]:
        # The current song's index and its ID, and the index of what was heard.
        current, playing, last = seen
        if current is not None:
            last = current
        # Where nothing was heard, the first of the queue is the next one.
        position = 0 if last is None else last + 1
        if place == "next" and current is not None and ending:
            position += 1  # Mopidy has already chosen the song after this one.
        added = tracklist.add(tracks, at_position=position)
        if place == "next":
            return added

        def start(new: list[TlTrack]) -> MopidyFuture[None]:
            # Or the next command would still act on the song that was left.
            return switched(core, core.playback.play(tlid=new[0].tlid), playing)

        return then(added, start)

    # Without arguments, `index` is that of the current song.
    return then(
        tracklist.index().join(
            core.playback.get_current_tlid(), tracklist.index(tlid=heard)
        ),
        insert,
    )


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
    """The songs that the opened page shows: duplicates are listed once."""
    tracks = {track.uri: track for track in found.tracks}
    render = make_folder_rows if folder else make_rows
    return [tracks[row["uri"]] for row in render(found)["tracks"]]


class AddHandler(CommandHandler):
    def initialize(  # ty: ignore[incompatible-method-override]
        self,
        *,
        sources: Sources,
        hub: StateHub,
        memory: SongMemory,
        places: frozenset[Place],
        **options: Any,
    ) -> None:
        super().initialize(**options)
        self._places = places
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
        ending, heard = self._hub.is_ending(), self._hub.heard
        left = COMMAND_LIMIT - (loop.time() - started)
        await self.run_command(
            lambda core: add(core, tracks, place, ending=ending, heard=heard),
            left,
        )
        self.set_status(204)
