"""`<path>/api/playlists/save`: keep the queue as a new playlist of `m3u`.

`m3u` is the one source that is named here: a playlist of the queue needs a place
that takes the songs of every source, and Mopidy says of no other that it does.
A playlist is never replaced, as looking for its name and writing it are one call
in the source's lane, so no other save comes between.
"""

import asyncio
import unicodedata
from collections.abc import Iterable, Sequence
from http import HTTPStatus
from typing import Any

from mopidy.core import CoreListener
from mopidy.models import Playlist, Ref, Track

from .api import ApiError, CommandHandler, invalid
from .bridge import Library, MopidyFuture, or_undo, then
from .search_api import read_text
from .song_memory import SongMemory
from .sources import Sources

PLACE = "m3u"
MAX_NAME = 60  # At most 240 bytes: a file name has 255, the suffix included.
SAVE_LIMIT = 15.0  # For everything, below the browser's 20 s.


class NotSaved(Exception):
    """The source could not create or write the playlist. Its log says why."""


def alike(name: str | None) -> str:
    """Equal for names that may be the same file."""
    # On macOS "party" and "Party" are one file, and `m3u` writes "/" as "|".
    return unicodedata.normalize("NFKC", name or "").casefold().replace("/", "|")


def on_one_line(track: Track) -> Track:
    """The song with a title that `m3u` can write: a line break would add one."""
    name = " ".join((track.name or "").split()) or None
    # Not `replace`, which fails for a song that was parsed from JSON.
    return track.model_copy(update={"name": name})


def save(library: Library, name: str, tracks: Sequence[Track]) -> MopidyFuture[bool]:
    """A new playlist, as one lane call. False if the name is taken."""
    playlists = library.playlists
    # Before anything is written: after `create`, little may go wrong.
    songs = tuple(on_one_line(track) for track in tracks)

    def create(refs: Iterable[Ref] | None) -> MopidyFuture[bool] | bool:
        if any(alike(ref.name) == alike(name) for ref in refs or ()):
            return False  # `create` would empty it.
        return then(playlists.create(name), fill)

    def fill(playlist: Playlist | None) -> bool:
        if playlist is None:
            raise NotSaved(f"{name!r} could not be created")
        filled = playlist.model_copy(update={"tracks": songs})
        # The empty playlist is ours, and would keep the name from being used.
        saved = or_undo(
            lambda: then(playlists.save(filled), written),
            lambda: playlists.delete(playlist.uri),
        )
        CoreListener.send("playlist_changed", playlist=saved)  # As core does.
        return True

    def written(saved: Playlist | None) -> Playlist:
        if saved is None:
            raise NotSaved(f"{name!r} could not be written")
        return saved

    return then(playlists.as_list(), create)


class SaveHandler(CommandHandler):
    def initialize(  # ty: ignore[incompatible-method-override]
        self, *, sources: Sources, memory: SongMemory, **options: Any
    ) -> None:
        super().initialize(**options)
        self._sources, self._memory = sources, memory

    async def post(self) -> None:
        loop = asyncio.get_running_loop()
        started = loop.time()
        name = " ".join(read_text(self.read_body(), "name", MAX_NAME).split())
        if not name.strip(". "):
            raise invalid("name needs more than spaces and dots.")
        try:
            # JSON allows half a character, which would be written as another.
            name.encode()
        except UnicodeEncodeError:
            raise invalid("name is not valid text.") from None
        sources = await self._sources.with_playlists()
        source = next((s for s in sources if s.id == PLACE), None)
        if not source:
            raise ApiError(
                HTTPStatus.NOT_FOUND, "not_found", "There is no place for playlists."
            )
        tracks = await self.run_command(
            lambda core: core.tracklist.get_tracks(), SAVE_LIMIT
        )
        if not tracks:
            raise invalid("The queue is empty.")
        left = SAVE_LIMIT - (loop.time() - started)
        saved = await self.carry_out(
            source.command(lambda: save(source.library, name, tracks), left)
        )
        if not saved:
            raise ApiError(
                HTTPStatus.CONFLICT, "name_taken", "A playlist has this name."
            )
        await asyncio.to_thread(self._memory.remember, tracks)
        self.set_status(204)
