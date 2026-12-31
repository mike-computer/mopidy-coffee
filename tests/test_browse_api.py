"""Browsing over HTTP, with Mopidy's web server, a real Core and fake backends."""

import threading
from collections.abc import Generator, Iterable
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any, ClassVar, cast
from unittest import mock

import pytest
from mopidy import backend
from mopidy.models import Artist, Ref, SearchResult, Track
from mopidy.types import DurationMs, Percentage, Uri, UriScheme

from mopidy_coffee import search_api
from mopidy_coffee.sources import Source

from .fakes import LIMIT, FakeMopidy, Gate, limit_in_hand, running_mopidy
from .mopidy_http import Server, running_server

OPEN = "/api/open"
SEARCH = "/api/search"


class Shelf(backend.LibraryProvider):
    """A library with folders under its own scheme, which notes what it was asked."""

    root_directory: Ref | None = Ref.directory(uri=Uri("shelf:root"), name="Shelf")
    schemes: ClassVar[tuple[str, ...]] = ()
    folders: ClassVar[dict[str, list[Ref]]]
    calls: list[str]
    lookups: list[int]
    browse_gate: Gate
    lookup_gate: Gate
    lookup_error: bool = False
    title: str | None = None  # Every song has this one.

    def __init__(self, backend: Any) -> None:
        super().__init__(backend)
        if self.schemes:
            vars(backend)["uri_schemes"] = [UriScheme(name) for name in self.schemes]

    def browse(self, uri: Uri) -> list[Ref]:
        self.calls.append(f"browse {uri}")
        self.browse_gate.pass_through()
        return self.folders.get(uri, [])

    def lookup_many(self, uris: Iterable[Uri]) -> dict[Uri, list[Track]]:
        uris = list(uris)
        self.calls.append("lookup")
        self.lookups.append(len(uris))
        self.lookup_gate.pass_through()
        if self.lookup_error:
            raise RuntimeError("broken")
        return {
            uri: [
                Track(
                    uri=uri,
                    name=self.title or f"Title of {uri}",
                    artists=frozenset([Artist(name="Ann")]),
                    length=DurationMs(1000),
                )
            ]
            for uri in uris
        }

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [text] = query["any"]
        self.calls.append(f"search {text}")
        if text == "stuck":
            self.browse_gate.pass_through()
        return SearchResult(tracks=(Track(uri=Uri("shelf:found"), name=text),))


def shelf(name: str = "shelf", **folders: list[Ref]) -> type[Shelf]:
    """A new library with these folders, each under `<name>:<its key>`."""
    attributes = {
        "root_directory": Ref.directory(uri=Uri(f"{name}:root"), name=name.title()),
        "folders": {f"{name}:{key}": refs for key, refs in folders.items()},
        "calls": [],
        "lookups": [],
        "browse_gate": Gate(),
        "lookup_gate": Gate(),
    }
    return cast(type[Shelf], type("Shelf", (Shelf,), attributes))


class LookupOnly(backend.LibraryProvider):
    def lookup(self, uri: Uri) -> list[Track]:
        return []


def songs(count: int) -> list[Ref]:
    return [
        Ref.track(uri=Uri(f"shelf:song:{n}"), name=f"Song {n}") for n in range(count)
    ]


def folder(uri: str, name: str | None = None) -> Ref:
    return Ref.directory(uri=Uri(uri), name=name)


@contextmanager
def serving(
    tmp_path: Path, **libraries: type[backend.LibraryProvider]
) -> Generator[tuple[FakeMopidy, Server]]:
    with (
        running_mopidy(libraries=libraries) as mopidy,
        running_server(mopidy.core, tmp_path) as server,
    ):
        try:
            yield mopidy, server
        finally:
            for library in libraries.values():
                if issubclass(library, Shelf):
                    library.browse_gate.open()
                    library.lookup_gate.open()


def open_messages(server: Server, **fields: Any) -> list[dict[str, Any]]:
    with server.stream(OPEN, {"session": "a", **fields}) as stream:
        assert stream.response.status == 200
        return stream.rest()


def open_folder(
    server: Server, uri: str = "shelf:root", source: str = "shelf"
) -> dict[str, Any]:
    """The message of the source about one folder."""
    _, message, end = open_messages(server, source=source, type="folder", uri=uri)
    assert end == {"type": "end", "reason": "complete"}
    return message


def titles(message: dict[str, Any]) -> list[str]:
    return [track["title"] for track in message["tracks"]]


def test_every_source_with_folders_is_one_folder(tmp_path: Path) -> None:
    attic = shelf("attic", root=[folder("attic:top", "Top of the attic")])
    with serving(tmp_path, shelf=shelf(), lookup=LookupOnly, attic=attic) as (
        _,
        server,
    ):
        start, *results, end = open_messages(server, type="sources")
        [root] = next(m for m in results if m["id"] == "attic")["folders"]
        top = open_folder(server, root["uri"], "attic")

    assert start == {
        "type": "start",
        "link": False,
        "sources": [
            {"id": "attic", "name": "Attic", "status": "searching"},
            {"id": "shelf", "name": "Shelf", "status": "searching"},
        ],
    }
    assert end == {"type": "end", "reason": "complete"}
    assert {m["id"]: m["folders"] for m in results} == {
        "attic": [{"uri": "attic:root", "name": "Attic"}],
        "shelf": [{"uri": "shelf:root", "name": "Shelf"}],
    }
    assert top["folders"] == [{"uri": "attic:top", "name": "Top of the attic"}]


def test_the_list_of_sources_waits_for_nobody(tmp_path: Path) -> None:
    library = shelf()
    with serving(tmp_path, shelf=library, attic=shelf("attic")) as (mopidy, server):
        open_messages(server, type="sources")  # The sources are described by now.
        library.browse_gate.close()
        body = {"session": "b", "source": "shelf", "type": "folder", "uri": "shelf:x"}
        with server.stream(OPEN, body) as stuck:
            stuck.next()
            library.browse_gate.wait_until_reached()
            mopidy.block_core()
            asked = list(library.calls)

            start, *results, end = open_messages(server, type="sources")

            assert library.calls == asked
            library.browse_gate.open()
            mopidy.unblock_core()
            stuck.rest()

    assert [source["id"] for source in start["sources"]] == ["attic", "shelf"]
    assert [m["status"] for m in results] == ["done", "done"]
    assert end["reason"] == "complete"


def test_without_folders_the_list_is_empty(tmp_path: Path) -> None:
    with serving(tmp_path, lookup=LookupOnly) as (_, server):
        messages = open_messages(server, type="sources")

    assert messages == [
        {"type": "start", "link": False, "sources": []},
        {"type": "end", "reason": "complete"},
    ]


@pytest.mark.parametrize(
    "body",
    [
        {"source": "shelf", "type": "folder"},
        {"source": "shelf", "type": "folder", "uri": ""},
        {"source": "shelf", "type": "folder", "uri": "fake:x"},
        {"source": "nowhere", "type": "folder", "uri": "shelf:x"},
        {"type": "folder", "uri": "shelf:x"},
    ],
)
def test_an_invalid_request_for_a_folder_is_rejected(
    tmp_path: Path, body: dict[str, Any]
) -> None:
    library = shelf()
    with serving(tmp_path, shelf=library) as (_, server):
        response = server.post(OPEN, {"session": "a", **body})

    assert response.status == 400
    assert response.json()["code"] == "invalid_request"
    assert library.calls == []


def test_a_folder_lists_its_entries_by_kind(tmp_path: Path) -> None:
    entries = [
        folder("shelf:sub", "Sub"),
        Ref.artist(uri=Uri("shelf:artist:1"), name="An artist"),
        Ref.album(uri=Uri("shelf:album:1"), name="An album"),
        Ref.playlist(uri=Uri("shelf:playlist:1"), name="A playlist"),
        Ref.track(uri=Uri("shelf:song:1"), name="A song"),
    ]
    with serving(tmp_path, shelf=shelf(root=entries)) as (_, server):
        message = open_folder(server)

    assert message["status"] == "done"
    assert message["more"] is False
    assert message["folders"] == [{"uri": "shelf:sub", "name": "Sub"}]
    assert message["artists"] == [{"uri": "shelf:artist:1", "name": "An artist"}]
    assert titles(message) == ["Title of shelf:song:1"]
    assert [album["name"] for album in message["albums"]] == ["An album", "A playlist"]


def test_the_songs_of_a_small_folder_have_their_details(tmp_path: Path) -> None:
    library = shelf(root=songs(60))
    with serving(tmp_path, shelf=library) as (_, server):
        message = open_folder(server)

    assert titles(message) == [f"Title of shelf:song:{n}" for n in range(60)]
    assert all(track["artists"] == ["Ann"] for track in message["tracks"])
    assert all(track["lengthMs"] == 1000 for track in message["tracks"])
    assert library.lookups == [25, 25, 10]


def test_the_songs_of_a_large_folder_are_listed_by_name(tmp_path: Path) -> None:
    library = shelf(root=songs(101))
    with serving(tmp_path, shelf=library) as (_, server):
        message = open_folder(server)

    assert titles(message) == [f"Song {n}" for n in range(101)]
    assert library.lookups == []


def test_songs_that_look_alike_are_all_listed(tmp_path: Path) -> None:
    library = shelf(root=songs(3))
    library.title = "The Hobbit"  # And one artist and length: a book in parts.
    with serving(tmp_path, shelf=library) as (_, server):
        message = open_folder(server)

    assert titles(message) == ["The Hobbit"] * 3
    assert [track["uri"] for track in message["tracks"]] == [
        ref.uri for ref in songs(3)
    ]


def test_a_lookup_that_fails_leaves_the_names(tmp_path: Path) -> None:
    library = shelf(root=[folder("shelf:sub", "Sub"), *songs(2)])
    with serving(tmp_path, shelf=library) as (_, server):
        library.lookup_error = True

        message = open_folder(server)

    assert message["status"] == "failed"
    assert message["folders"] == [{"uri": "shelf:sub", "name": "Sub"}]
    assert titles(message) == ["Song 0", "Song 1"]


def test_a_lookup_that_takes_too_long_leaves_the_names(tmp_path: Path) -> None:
    library = shelf(root=[folder("shelf:sub", "Sub"), *songs(2)])
    body = {"session": "a", "source": "shelf", "type": "folder", "uri": "shelf:root"}
    with (
        limit_in_hand(search_api, "ANSWER_LIMIT") as run_out,
        serving(tmp_path, shelf=library) as (_, server),
    ):
        library.lookup_gate.close()
        with server.stream(OPEN, body) as stream:
            stream.next()
            library.lookup_gate.wait_until_reached()
            run_out()
            message = stream.next()
        library.lookup_gate.open()

    assert message["status"] == "timed_out"
    assert message["folders"] == [{"uri": "shelf:sub", "name": "Sub"}]
    assert titles(message) == ["Song 0", "Song 1"]


def test_a_huge_folder_is_cut_and_says_so(tmp_path: Path) -> None:
    entries = [folder(f"shelf:sub:{n}", f"Sub {n}") for n in range(2500)]
    with serving(tmp_path, shelf=shelf(root=entries)) as (_, server):
        message = open_folder(server)

    assert message["more"] is True
    assert [f["name"] for f in message["folders"]] == [f"Sub {n}" for n in range(2000)]


def test_an_entry_without_a_name_is_listed(tmp_path: Path) -> None:
    entries = [
        folder("shelf:dir/Some%20Folder"),
        Ref.artist(uri=Uri("shelf:artist/Somebody")),
        Ref.album(uri=Uri("shelf:album/Something")),
        Ref.track(uri=Uri("shelf:song/A%20Song.mp3")),
    ]
    library = shelf(root=entries)
    library.lookup_error = True  # So that nothing but the folder names them.
    with serving(tmp_path, shelf=library) as (_, server):
        message = open_folder(server)

    assert [f["name"] for f in message["folders"]] == ["Some Folder"]
    assert [a["name"] for a in message["artists"]] == ["Somebody"]
    assert [a["name"] for a in message["albums"]] == ["Something"]
    assert titles(message) == ["A Song.mp3"]


def test_an_empty_folder_has_no_entries(tmp_path: Path) -> None:
    with serving(tmp_path, shelf=shelf()) as (_, server):
        message = open_folder(server, "shelf:nothing")

    assert message["status"] == "done"
    for kind in ("folders", "tracks", "artists", "albums"):
        assert message[kind] == []


def test_a_slow_folder_holds_up_nobody(tmp_path: Path) -> None:
    library = shelf()
    attic = shelf("attic")
    with serving(tmp_path, shelf=library, attic=attic) as (mopidy, server):
        library.browse_gate.close()
        body = {"session": "a", "source": "shelf", "type": "folder", "uri": "shelf:x"}
        with server.stream(OPEN, body) as stuck:
            stuck.next()
            library.browse_gate.wait_until_reached()

            with server.stream(SEARCH, {"session": "b", "text": "tune"}) as search:
                search.next()
                others = {search.next()["id"] for _ in range(3)}
                volume = server.post("/api/mixer/volume", {"volume": 30})
                version = server.get("/api/version")
                library.browse_gate.open()
                search.rest()
            stuck.rest()

    assert others == {"attic", "fake", "other"}
    assert volume.status == 204, volume.body
    assert mopidy.controls.volume == Percentage(30)
    assert version.status == 200


def test_a_search_goes_between_the_lookups_of_a_folder(tmp_path: Path) -> None:
    library = shelf(root=songs(50))
    queued = threading.Event()
    ask = Source.ask

    async def noting(source: Source, key: Any, send: Any, **options: Any) -> Any:
        if key == ("search", "tune"):
            queued.set()  # It joins the queue before the loop does anything else.
        return await ask(source, key, send, **options)

    with (
        mock.patch.object(Source, "ask", noting),
        serving(tmp_path, shelf=library) as (_, server),
    ):
        library.lookup_gate.close()
        body = {
            "session": "a",
            "source": "shelf",
            "type": "folder",
            "uri": "shelf:root",
        }
        with server.stream(OPEN, body) as folder_stream:
            folder_stream.next()
            library.lookup_gate.wait_until_reached()
            search = {"session": "b", "text": "tune", "sources": ["shelf"]}
            with server.stream(SEARCH, search) as search_stream:
                search_stream.next()
                assert queued.wait(LIMIT), "the search was not asked for"
                library.lookup_gate.open()
                search_stream.rest()
            folder_stream.rest()

    assert library.calls == ["browse shelf:root", "lookup", "search tune", "lookup"]


@pytest.mark.parametrize("kind", ["artist", "album", "folder"])
def test_the_source_of_a_song_is_found_by_the_scheme_of_its_address(
    tmp_path: Path, kind: str
) -> None:
    library = shelf("youtube")
    library.schemes = ("youtube", "yt")
    with serving(tmp_path, youtube=library) as (_, server):
        start, message, _ = open_messages(
            server, source="yt", type=kind, uri=f"yt:{kind}:1", name="Q"
        )

    assert [source["id"] for source in start["sources"]] == ["youtube"]
    assert message["status"] == "done"
    assert library.calls


def test_a_folder_with_exactly_as_much_as_is_listed_is_not_cut(tmp_path: Path) -> None:
    entries = [folder(f"shelf:sub:{n}") for n in range(2000)]
    with serving(tmp_path, shelf=shelf(root=entries)) as (_, server):
        message = open_folder(server)

    assert message["more"] is False


def test_a_folder_that_is_listed_twice_is_listed_once(tmp_path: Path) -> None:
    entries = [folder("shelf:sub", "Sub"), folder("shelf:sub", "Sub")]
    with serving(tmp_path, shelf=shelf(root=entries)) as (_, server):
        message = open_folder(server)

    assert message["folders"] == [{"uri": "shelf:sub", "name": "Sub"}]


def test_a_folder_with_exactly_100_songs_has_their_details(tmp_path: Path) -> None:
    library = shelf(root=songs(100))
    with serving(tmp_path, shelf=library) as (_, server):
        message = open_folder(server)

    assert library.lookups == [25, 25, 25, 25]
    assert titles(message)[-1] == "Title of shelf:song:99"


def test_what_is_beyond_the_cut_is_not_kept(tmp_path: Path) -> None:
    """Or one huge folder would push all else out of the cache."""
    entries = [*[folder(f"shelf:sub:{n}") for n in range(2001)], *songs(1)]
    library = shelf("shelf", **{"artist:1": entries})
    with serving(tmp_path, shelf=library) as (_, server):
        open_messages(
            server, source="shelf", type="artist", uri="shelf:artist:1", name="Q"
        )

    assert library.lookups == []


class NoBrowse(backend.LibraryProvider):
    root_directory = Ref.directory(uri=Uri("rooted:root"), name="Rooted")


class NoRoot(backend.LibraryProvider):
    def browse(self, uri: Uri) -> list[Ref]:
        return []


def test_a_source_needs_a_root_and_a_way_to_browse_it(tmp_path: Path) -> None:
    with serving(tmp_path, rooted=NoBrowse, rootless=NoRoot) as (_, server):
        start, *_ = open_messages(server, type="sources")
        unsupported = open_messages(
            server, source="rooted", type="folder", uri="rooted:x"
        )

    assert start["sources"] == []
    assert [s["status"] for s in unsupported[0]["sources"]] == ["not_supported"]
    assert unsupported[1:] == [{"type": "end", "reason": "complete"}]


def test_songs_of_a_source_without_a_lookup_for_many_are_looked_up_one_by_one(
    tmp_path: Path,
) -> None:
    class OneByOne(backend.LibraryProvider):
        """Like `file`: Mopidy's own `lookup_many` calls `lookup` for each song."""

        root_directory = Ref.directory(uri=Uri("shelf:root"), name="Shelf")
        gate = Gate()

        def browse(self, uri: Uri) -> list[Ref]:
            return songs(3)

        def lookup(self, uri: Uri) -> list[Track]:
            if uri == "shelf:song:1":
                self.gate.pass_through()
            order.append(uri)
            return [Track(uri=uri, name=uri, length=DurationMs(1000))]

        def search(self, query: Any, uris: Any = None, exact: bool = False) -> Any:
            order.append("search")
            return SearchResult()

    order: list[str] = []
    OneByOne.gate.close()
    with (
        serving(tmp_path, shelf=OneByOne) as (mopidy, server),
        ThreadPoolExecutor(1) as other,
    ):
        body = {"session": "a", "source": "shelf", "type": "folder"}
        opened = other.submit(server.post, "/api/open", {**body, "uri": "shelf:root"})
        OneByOne.gate.wait_until_reached()
        # Whoever asks the source now waits for one song, not for all of them.
        backends = mopidy.library_backends
        waiting = backends["shelf"].library.search(query={"any": ["x"]})
        OneByOne.gate.open()
        waiting.get(timeout=LIMIT)
        assert opened.result(timeout=LIMIT).status == 200

    songs_and_search = ["shelf:song:0", "shelf:song:1", "search", "shelf:song:2"]
    assert order == songs_and_search
