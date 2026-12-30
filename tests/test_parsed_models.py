"""Songs that were parsed from JSON, wherever the extension touches them."""

from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from mopidy import backend
from mopidy.models import Ref, SearchResult, Track
from mopidy.types import Uri

from .fakes import LIMIT, FakeMopidy, parsed
from .mopidy_http import Server
from .test_browse_api import SEARCH, open_folder, open_messages
from .test_playlist_api import (
    files,
    open_playlist,
    save,
    serving,
    write_m3u,
)


class Cached(backend.LibraryProvider):
    """A source whose every song was parsed from JSON."""

    root_directory = Ref.directory(uri=Uri("cached:root"), name="Cached")

    def browse(self, uri: Uri) -> list[Ref]:
        return [Ref.track(uri=Uri("cached:1"), name="Listed")]

    def lookup(self, uri: Uri) -> list[Track]:
        return [parsed(uri)]

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        return SearchResult(tracks=(parsed("cached:1"),))


@contextmanager
def cached(data_dir: Path) -> Generator[tuple[FakeMopidy, Server]]:
    write_m3u(data_dir, "Mix", ("Listed", "cached:1"))
    with serving(data_dir, libraries={"cached": Cached}) as parts:
        yield parts


def queued(mopidy: FakeMopidy) -> list[tuple[str, str | None]]:
    tracks = mopidy.core.tracklist.get_tracks().get(timeout=LIMIT)
    return [(track.uri, track.name) for track in tracks]


def test_a_queue_of_parsed_songs_is_saved(tmp_path: Path) -> None:
    with serving(tmp_path) as (mopidy, server):
        song = parsed("fake:1", name="Two\nlines")
        mopidy.core.tracklist.add(tracks=[song]).get(timeout=LIMIT)

        response = save(server)

    assert response.status == 204, response.body
    assert files(tmp_path) == {"Friday.m3u8": "#EXTM3U\n#EXTINF:-1,Two lines\nfake:1\n"}


def test_an_opened_playlist_has_the_details_of_parsed_songs(tmp_path: Path) -> None:
    with cached(tmp_path) as (_, server):
        message = open_playlist(server, "m3u:Mix.m3u8")

    [row] = message["tracks"]
    assert (row["title"], row["artists"], row["lengthMs"]) == (
        "Title of cached:1",
        ["Ann"],
        1000,
    )


def test_an_opened_folder_has_the_details_of_parsed_songs(tmp_path: Path) -> None:
    with cached(tmp_path) as (_, server):
        message = open_folder(server, "cached:root", "cached")

    assert [row["artists"] for row in message["tracks"]] == [["Ann"]]


def test_the_albums_of_parsed_songs_are_derived(tmp_path: Path) -> None:
    body = {"session": "a", "text": "blue"}
    with cached(tmp_path) as (_, server), server.stream(SEARCH, body) as stream:
        messages = stream.rest()

    [message] = [each for each in messages if each.get("id") == "cached"]
    assert message["status"] == "done"
    assert [(row["name"], row["artists"]) for row in message["albums"]] == [
        ("Blue", ["Ann"])
    ]


def test_the_page_of_an_artist_holds_parsed_songs(tmp_path: Path) -> None:
    with cached(tmp_path) as (_, server):
        _, message, _ = open_messages(
            server, source="cached", type="artist", name="Ann"
        )

    assert message["status"] == "done"
    assert [row["name"] for row in message["albums"]] == ["Blue"]


@pytest.mark.parametrize(
    "body",
    [
        {"uri": "m3u:Mix.m3u8", "playlist": True},
        {"uri": "cached:root", "folder": True},
    ],
)
def test_parsed_songs_are_added(tmp_path: Path, body: dict[str, object]) -> None:
    with cached(tmp_path) as (mopidy, server):
        response = server.post("/api/queue/add", {**body, "at": "end"})

        assert response.status == 204, response.body
        assert queued(mopidy) == [("cached:1", "Title of cached:1")]
