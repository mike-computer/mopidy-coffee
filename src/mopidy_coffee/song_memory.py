"""What is known about songs, kept on disk.

Mopidy's playlists keep only the address and title of a song, and some sources
need a second for each song to say more. Everything here blocks, so it runs in a
worker thread. Nothing depends on it: whatever goes wrong is logged, and the
songs are listed without what was remembered.
"""

import logging
import sqlite3
from collections.abc import Generator, Iterable
from contextlib import closing, contextmanager

from mopidy.config import Config
from mopidy.models import Track

from . import Extension
from .results import says_more

logger = logging.getLogger(__name__)


class SongMemory:
    def __init__(self, config: Config) -> None:
        self._config = config

    def remember(self, tracks: Iterable[Track]) -> None:
        """Keep the songs of which more than a title is known."""
        try:
            with self._open() as db:
                for track in tracks:
                    if says_more(track) and not self._knows_better(db, track):
                        db.execute(
                            "INSERT OR REPLACE INTO songs VALUES (?, ?)",
                            (track.uri, track.model_dump_json(exclude_defaults=True)),
                        )
        except (sqlite3.Error, OSError) as error:
            logger.warning("Mopidy Coffee: could not remember songs: %r", error)

    @staticmethod
    def _knows_better(db: sqlite3.Connection, track: Track) -> bool:
        """Whether a length would be lost. A source that fails may leave it out."""
        if track.length:
            return False
        query = "SELECT coalesce(json_extract(track, '$.length'), 0) FROM songs"
        row = db.execute(f"{query} WHERE uri = ? AND json_valid(track)", (track.uri,))
        length = row.fetchone()
        return bool(length and length[0])

    def recall(self, uris: Iterable[str]) -> list[Track]:
        """The songs of these addresses that are remembered."""
        found = []
        try:
            with self._open() as db:
                for uri in uris:
                    query = "SELECT track FROM songs WHERE uri = ?"
                    row = db.execute(query, (uri,)).fetchone()
                    if not row:
                        continue
                    try:
                        found.append(Track.model_validate_json(row[0]))
                    except ValueError as error:
                        logger.warning(
                            "Mopidy Coffee: what was remembered about %s cannot be"
                            " read: %r",
                            uri,
                            error,
                        )
        except (sqlite3.Error, OSError) as error:
            logger.warning("Mopidy Coffee: could not recall songs: %r", error)
        return found

    @contextmanager
    def _open(self) -> Generator[sqlite3.Connection]:
        """The database, in a transaction. Raises if it or its folder is unusable."""
        # Creates the folder, so it must not be called before it is needed.
        path = Extension.get_data_dir(self._config) / "songs.db"
        # `closing` alone does not commit.
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS songs (uri TEXT PRIMARY KEY, track TEXT)"
            )
            yield db
