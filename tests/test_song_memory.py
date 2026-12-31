"""The file that remembers what `m3u` does not keep of a song."""

import gc
import sqlite3
import warnings
from contextlib import closing
from pathlib import Path

import pytest
from mopidy.config import Config
from mopidy.models import Album, Artist, Track
from mopidy.types import DurationMs, Uri

from mopidy_coffee.song_memory import SongMemory

from .mopidy_http import static_files
from .test_browse_api import shelf
from .test_playlist_api import open_playlist, serving, write_m3u

FULL = Track(
    uri=Uri("fake:full"),
    name="Full",
    artists=frozenset([Artist(name="Ann", uri=Uri("fake:artist:ann"))]),
    album=Album(name="Ålbum", uri=Uri("fake:album:1")),
    length=DurationMs(1000),
)


def memory_in(data_dir: Path) -> SongMemory:
    return SongMemory(Config({"core": {"data_dir": data_dir}}))


def song(uri: str, **fields: object) -> Track:
    return Track.model_validate({"uri": uri, **fields})


def test_a_song_comes_back_equal(tmp_path: Path) -> None:
    memory_in(tmp_path).remember([FULL])

    # A new one, as after a restart.
    assert memory_in(tmp_path).recall(["fake:full", "fake:unknown"]) == [FULL]


def test_a_song_is_remembered_as_it_was_last_seen(tmp_path: Path) -> None:
    memory = memory_in(tmp_path)

    memory.remember([FULL])
    memory.remember([FULL.replace(name="Fuller")])

    assert memory.recall(["fake:full"]) == [FULL.replace(name="Fuller")]


@pytest.mark.parametrize(
    ("fields", "kept"),
    [
        ({"name": "Only a title"}, False),
        ({"length": 1000}, True),
        ({"artists": [{"name": "Ann"}]}, True),
        # mopidy-youtube, when it finds no data on a video's page.
        ({"artists": [{}], "length": 0, "album": {"name": "YouTube Playlist"}}, False),
    ],
)
def test_one_with_only_a_title_is_not_kept(
    tmp_path: Path, fields: dict[str, object], kept: bool
) -> None:
    memory = memory_in(tmp_path)

    memory.remember([song("fake:1", **fields)])

    assert memory.recall(["fake:1"]) == ([song("fake:1", **fields)] if kept else [])


def test_one_that_cannot_be_read_hides_only_itself(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    memory = memory_in(tmp_path)
    memory.remember([FULL, FULL.replace(uri=Uri("fake:other"))])
    path = tmp_path / "coffee" / "songs.db"
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("UPDATE songs SET track = '{' WHERE uri = 'fake:full'")

    assert memory.recall(["fake:full", "fake:other"]) == [
        FULL.replace(uri=Uri("fake:other"))
    ]
    assert "cannot be read" in caplog.text


@pytest.mark.parametrize("damage", ["file", "folder"])
def test_a_damaged_memory_does_no_harm(
    tmp_path: Path, caplog: pytest.LogCaptureFixture, damage: str
) -> None:
    if damage == "file":
        (tmp_path / "coffee").mkdir()
        (tmp_path / "coffee" / "songs.db").write_bytes(b"not a database" * 100)
    else:
        # A file stands where the folder belongs, so it cannot be created.
        (tmp_path / "coffee").write_text("in the way")
    write_m3u(tmp_path, "Friday", ("Listed", "shelf:1"))
    static = tmp_path / "static"
    static.mkdir()

    with static_files(static), serving(tmp_path, libraries={"shelf": shelf()}) as parts:
        mopidy, server = parts
        mopidy.add("shelf:1")
        assert server.post("/api/playlists/save", {"name": "Saved"}).status == 204
        message = open_playlist(server, "m3u:Saved.m3u8")
        assert server.get("/").status == 200

    assert message["status"] == "done"
    assert [(row["artists"], row["lengthMs"]) for row in message["tracks"]] == [
        (["Ann"], 1000)
    ]
    assert "Mopidy Coffee: could not remember songs" in caplog.text
    assert "Mopidy Coffee: could not recall songs" in caplog.text


def test_the_file_is_closed_after_each_use(tmp_path: Path) -> None:
    memory = memory_in(tmp_path)
    with warnings.catch_warnings(record=True) as warned:
        warnings.simplefilter("always")

        memory.remember([FULL])
        memory.recall(["fake:full"])
        gc.collect()  # A connection that was left open warns when it goes.

    assert [str(w.message) for w in warned if w.category is ResourceWarning] == []


def test_a_known_length_is_not_forgotten(tmp_path: Path) -> None:
    memory = memory_in(tmp_path)
    memory.remember([FULL])

    # As mopidy-youtube answers when it could not load the details.
    memory.remember([FULL.replace(length=None)])

    assert memory.recall(["fake:full"]) == [FULL]


def test_a_song_remembered_without_a_length_is_asked_about_again(
    tmp_path: Path,
) -> None:
    write_m3u(tmp_path, "Friday", ("One", "shelf:song:1"))
    library = shelf()
    memory_in(tmp_path).remember([song("shelf:song:1", artists=[{"name": "Ann"}])])

    with serving(tmp_path, libraries={"shelf": library}) as (_, server):
        [row] = open_playlist(server, "m3u:Friday.m3u8")["tracks"]

    assert row["lengthMs"] == 1000
