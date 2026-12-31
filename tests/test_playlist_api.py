"""Stored playlists over HTTP: Mopidy's own `m3u` on a temporary folder, a real
Core and fake sources."""

import queue
import threading
import unicodedata
from collections.abc import Generator, Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass
from importlib.metadata import entry_points
from pathlib import Path
from typing import Any, cast
from unittest import mock

import pykka
import pytest
from mopidy import backend, ext
from mopidy.config import Config
from mopidy.core import CoreListener
from mopidy.models import Artist, Playlist, Ref, SearchResult, Track
from mopidy.types import DurationMs, Uri, UriScheme

from mopidy_coffee import playlist_api, search, search_api
from mopidy_coffee.hub import StateHub
from mopidy_coffee.song_memory import SongMemory
from mopidy_coffee.sources import Source

from .fakes import LIMIT, FakeMopidy, Gate, limit_in_hand, running_mopidy
from .mopidy_http import Response, Server, running_server
from .test_browse_api import OPEN, SEARCH, Shelf, open_messages, shelf


class Stored(backend.PlaylistsProvider):
    """A source's playlists in memory, which notes what it was asked."""

    stored: dict[str, Playlist]
    calls: list[str]
    gate: Gate  # In the way of everything.
    broken: bool
    silent: bool  # Answers None, as a provider may.
    write_gate: Gate  # In the way of `save` only.
    refuses: str | None  # "create", "save", or "raise" for a save that raises.
    sticks: bool  # Its playlists cannot be deleted.

    def as_list(self) -> list[Ref]:
        self._asked("as_list")
        if self.silent:
            return cast(list[Ref], None)
        return [
            Ref.playlist(uri=playlist.uri, name=playlist.name)
            for playlist in self.stored.values()
        ]

    def lookup(self, uri: Uri) -> Playlist | None:
        self._asked(f"lookup {uri}")
        return self.stored.get(uri)

    def create(self, name: str) -> Playlist | None:
        self._asked(f"create {name}")
        if self.refuses == "create":
            return None
        created = playlist(f"m3u:{name}", name)
        self.stored[str(created.uri)] = created
        return created

    def save(self, playlist: Playlist) -> Playlist | None:
        self._asked("save")
        self.write_gate.pass_through()
        if self.refuses == "raise":
            raise RuntimeError("broken")
        if self.refuses == "save":
            return None
        self.stored[str(playlist.uri)] = playlist
        return playlist

    def delete(self, uri: Uri) -> bool:
        self._asked(f"delete {uri}")
        if self.sticks:
            raise RuntimeError("stuck")
        return self.stored.pop(str(uri), None) is not None

    def _asked(self, call: str) -> None:
        self.calls.append(call)
        self.gate.pass_through()
        if self.broken:
            raise RuntimeError("broken")


def playlist(uri: str, name: str | None = None, *tracks: Track) -> Playlist:
    return Playlist(uri=Uri(uri), name=name, tracks=tracks)


def stored(*playlists: Playlist) -> type[Stored]:
    """A new provider that has these playlists."""
    attributes = {
        "stored": {str(one.uri): one for one in playlists},
        "calls": [],
        "gate": Gate(),
        "broken": False,
        "silent": False,
        "write_gate": Gate(),
        "refuses": None,
        "sticks": False,
    }
    return cast(type[Stored], type("Stored", (Stored,), attributes))


class PlaylistBackend(backend.BackendActor):
    """A source with playlists, and with a library only if given."""

    def __init__(
        self,
        scheme: str,
        playlists: type[backend.PlaylistsProvider],
        library: type[backend.LibraryProvider] | None,
    ) -> None:
        super().__init__()
        vars(self)["uri_schemes"] = [UriScheme(scheme)]
        self.playlists = playlists(self)
        self.library = library(self) if library else None


def start_m3u(data_dir: Path) -> None:
    """Mopidy's own playlists, loaded the way Mopidy loads them."""
    registry = ext.Registry()
    entry_points(group="mopidy.ext")["m3u"].load()().setup(registry)
    config = Config(
        {
            "core": {"data_dir": data_dir},
            "m3u": {
                "playlists_dir": data_dir / "playlists",
                "base_dir": None,
                "default_encoding": "utf-8",
                "default_extension": ".m3u8",
            },
        }
    )
    (data_dir / "playlists").mkdir(exist_ok=True)
    backends: Any = registry["backend"]
    backends[0].start(config=config, audio=None)


@dataclass
class Extra:
    """A further source with playlists."""

    playlists: type[Stored]
    library: type[backend.LibraryProvider] | None = None


@contextmanager
def serving(
    data_dir: Path,
    *,
    m3u: bool = True,
    sources: Mapping[str, Extra] = {},
    libraries: Mapping[str, type[backend.LibraryProvider]] = {},
) -> Generator[tuple[FakeMopidy, Server]]:
    with running_mopidy(libraries=libraries) as mopidy:
        if m3u:
            start_m3u(data_dir)
        for scheme, extra in sources.items():
            PlaylistBackend.start(scheme, extra.playlists, extra.library)
        try:
            with running_server(mopidy.core, data_dir) as server:
                yield mopidy, server
        finally:
            for extra in sources.values():
                extra.playlists.gate.open()
                extra.playlists.write_gate.open()


def write_m3u(data_dir: Path, name: str, *songs: tuple[str, str]) -> None:
    """A playlist file as `m3u` writes it, with (title, address) of each song."""
    (data_dir / "playlists").mkdir(exist_ok=True)
    lines = ["#EXTM3U"]
    for title, uri in songs:
        lines += [f"#EXTINF:-1,{title}", uri] if title else [uri]
    path = data_dir / "playlists" / f"{name}.m3u8"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def list_playlists(server: Server, session: str = "a") -> dict[str, dict[str, Any]]:
    """The message of each source about its playlists."""
    with server.stream(OPEN, {"session": session, "type": "playlists"}) as stream:
        assert stream.response.status == 200
        _, *messages, end = stream.rest()
    assert end == {"type": "end", "reason": "complete"}
    return {message["id"]: message for message in messages}


def names(message: dict[str, Any]) -> list[str]:
    return [row["name"] for row in message["albums"]]


# The stored playlists are listed.


def test_the_playlists_of_every_source_are_listed(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Friday", ("A", "fake:1"))
    tube = Extra(
        stored(playlist("tube:b", "Beta"), playlist("tube:a", "Alpha")), shelf("tube")
    )
    with serving(tmp_path, sources={"tube": tube}) as (_, server):
        start, *results, end = open_messages(server, type="playlists")
        with server.stream(SEARCH, {"session": "a", "text": "song"}) as search:
            searched = search.next()
            search.rest()

    assert start == {
        "type": "start",
        "link": False,
        "sources": [
            {"id": "m3u", "name": "m3u", "status": "searching"},
            {"id": "tube", "name": "Tube", "status": "searching"},
        ],
    }
    assert end == {"type": "end", "reason": "complete"}
    by_source = {message["id"]: message for message in results}
    assert by_source["m3u"] == {
        "type": "source",
        "id": "m3u",
        "status": "done",
        "folders": [],
        "tracks": [],
        "artists": [],
        "albums": [
            {
                "uri": "m3u:Friday.m3u8",
                "name": "Friday",
                "artists": [],
                "trackCount": None,
            }
        ],
        "tooMany": False,
        "more": False,
    }
    assert names(by_source["tube"]) == ["Beta", "Alpha"]  # As the source has them.
    assert [source["id"] for source in searched["sources"]] == [
        "fake",
        "other",
        "tube",
    ]


def test_a_stuck_source_or_core_does_not_hold_up_the_playlists_of_others(
    tmp_path: Path,
) -> None:
    write_m3u(tmp_path, "Friday", ("A", "fake:1"))
    slow = Extra(stored(playlist("slow:a", "Late")))
    with serving(tmp_path, sources={"slow": slow}) as (mopidy, server):
        list_playlists(server)  # The sources are described by now.
        mopidy.block_core()
        slow.playlists.gate.close()
        with server.stream(OPEN, {"session": "a", "type": "playlists"}) as stream:
            stream.next()
            slow.playlists.gate.wait_until_reached()

            first = stream.next()

            assert server.get("/api/version").status == 200
            slow.playlists.gate.open()
            second, _ = stream.rest()
        mopidy.unblock_core()

    assert (first["id"], names(first)) == ("m3u", ["Friday"])
    assert (second["id"], names(second)) == ("slow", ["Late"])


def test_a_source_that_fails_to_list_is_reported(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    write_m3u(tmp_path, "Friday", ("A", "fake:1"))
    broken = Extra(stored())
    broken.playlists.broken = True
    with serving(tmp_path, sources={"bad": broken}) as (_, server):
        messages = list_playlists(server)

    assert messages["bad"]["status"] == "failed"
    assert messages["bad"]["albums"] == []
    assert messages["m3u"]["status"] == "done"
    assert names(messages["m3u"]) == ["Friday"]
    assert "Mopidy Coffee: bad could not answer" in caplog.text


def test_a_playlist_without_a_name_is_named_by_its_address(tmp_path: Path) -> None:
    tube = Extra(stored(playlist("tube:lists/Road%20trip")))
    with serving(tmp_path, m3u=False, sources={"tube": tube}) as (_, server):
        messages = list_playlists(server)

    assert names(messages["tube"]) == ["Road trip"]


class HalfStored(backend.PlaylistsProvider):
    """Lists playlists that nobody can open."""

    gate = Gate()
    write_gate = Gate()

    def as_list(self) -> list[Ref]:
        return [Ref.playlist(uri=Uri("half:1"), name="Half")]


def test_a_source_that_cannot_open_its_playlists_is_not_listed(tmp_path: Path) -> None:
    half = Extra(cast(type[Stored], HalfStored))
    with serving(tmp_path, sources={"half": half}) as (_, server):
        messages = list_playlists(server)

    assert list(messages) == ["m3u"]


def test_a_source_that_answers_nothing_has_no_playlists(tmp_path: Path) -> None:
    silent = Extra(stored())
    silent.playlists.silent = True
    with serving(tmp_path, m3u=False, sources={"void": silent}) as (_, server):
        messages = list_playlists(server)

    assert (messages["void"]["status"], messages["void"]["albums"]) == ("done", [])


def test_of_very_many_playlists_the_first_are_listed(tmp_path: Path) -> None:
    many = Extra(stored(*(playlist(f"many:{n}", str(n)) for n in range(2001))))
    with serving(tmp_path, m3u=False, sources={"many": many}) as (_, server):
        messages = list_playlists(server)

    assert len(messages["many"]["albums"]) == 2000
    assert messages["many"]["more"] is True


# A stored playlist is read anew every time.


def test_a_stored_playlist_is_read_anew_every_time(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Friday", ("A", "fake:1"))
    with serving(tmp_path) as (_, server):
        before = list_playlists(server)
        write_m3u(tmp_path, "Saturday", ("B", "fake:2"))
        after = list_playlists(server)

    assert names(before["m3u"]) == ["Friday"]
    assert names(after["m3u"]) == ["Friday", "Saturday"]


# A stored playlist can be opened.


def open_playlist(
    server: Server, uri: str, source: str = "m3u", session: str = "a"
) -> dict[str, Any]:
    """The message of the source about one stored playlist."""
    body = {"session": session, "source": source, "type": "playlist", "uri": uri}
    with server.stream(OPEN, body) as stream:
        assert stream.response.status == 200
        _, message, end = stream.rest()
    assert end == {"type": "end", "reason": "complete"}
    return message


def listed(message: dict[str, Any]) -> list[tuple[str, str, list[str], int | None]]:
    return [
        (row["uri"], row["title"], row["artists"], row["lengthMs"])
        for row in message["tracks"]
    ]


class Tape(backend.LibraryProvider):
    """A source that looks up one song at a time, under its own scheme."""

    calls: list[str]
    gate: Gate

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [text] = query["any"]
        self.calls.append(f"search {text}")
        return SearchResult()

    def lookup(self, uri: Uri) -> list[Track]:
        self.calls.append(uri)
        self.gate.pass_through()
        kind = uri.split(":")[1]
        if kind == "gone":
            return []
        if kind == "broken":
            raise RuntimeError("broken")
        if kind == "missing":  # What Mopidy's `file` answers: the file's name.
            return [Track(uri=uri, name="1.ogg")]
        if kind == "failed":  # mopidy-youtube, when it finds no data on a page.
            nobody = frozenset([Artist()])
            length = DurationMs(0)
            return [Track(uri=uri, name="?", artists=nobody, length=length)]
        if kind == "removed":  # What mopidy-youtube answers.
            return [Track(uri=Uri("youtube:video:unknown"), name="Unknown")]
        artists = frozenset([Artist(name="Bo")])
        name = None if kind == "unnamed" else f"Tape of {uri}"
        # mopidy-youtube answers with another address than it was asked for.
        answered = uri.replace("yt:video:", "youtube:video:")
        return [
            Track(
                uri=Uri(answered), name=name, artists=artists, length=DurationMs(2000)
            )
        ]


def tape() -> type[Tape]:
    return cast(type[Tape], type("Tape", (Tape,), {"calls": [], "gate": Gate()}))


@contextmanager
def tapes(
    data_dir: Path, **libraries: type[backend.LibraryProvider]
) -> Generator[tuple[FakeMopidy, Server]]:
    """`serving` with libraries whose gates it opens at the end."""
    with serving(data_dir, libraries=libraries) as parts:
        try:
            yield parts
        finally:
            for library in libraries.values():
                if issubclass(library, Tape):
                    library.gate.open()
                if issubclass(library, Shelf):
                    library.lookup_gate.open()


def test_songs_get_their_details_from_their_own_sources(tmp_path: Path) -> None:
    write_m3u(
        tmp_path,
        "Mix",
        ("One", "shelf:1"),
        ("Two", "tape:song:2"),
        ("Three", "shelf:3"),
    )
    with tapes(tmp_path, shelf=shelf(), tape=tape()) as (_, server):
        message = open_playlist(server, "m3u:Mix.m3u8")

    assert message["status"] == "done"
    assert message["more"] is False
    assert (message["artists"], message["albums"]) == ([], [])
    assert listed(message) == [
        ("shelf:1", "Title of shelf:1", ["Ann"], 1000),
        ("tape:song:2", "Tape of tape:song:2", ["Bo"], 2000),
        ("shelf:3", "Title of shelf:3", ["Ann"], 1000),
    ]


def test_songs_are_asked_for_one_by_one_without_a_lookup_of_many(
    tmp_path: Path,
) -> None:
    library, tapes_library = shelf(), tape()
    songs = [("A", f"shelf:{n}") for n in range(26)]
    write_m3u(tmp_path, "Mix", *songs, ("B", "tape:song:1"), ("C", "tape:song:2"))
    with tapes(tmp_path, shelf=library, tape=tapes_library) as (_, server):
        open_playlist(server, "m3u:Mix.m3u8")

    assert library.lookups == [25, 1]
    assert tapes_library.calls == ["tape:song:1", "tape:song:2"]


def test_a_song_keeps_the_listed_title_if_its_source_has_none(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", ("Listed", "tape:unnamed:1"))
    with tapes(tmp_path, tape=tape()) as (_, server):
        first = open_playlist(server, "m3u:Mix.m3u8")
        again = open_playlist(server, "m3u:Mix.m3u8")

    expected = [("tape:unnamed:1", "Listed", ["Bo"], 2000)]
    assert listed(first) == listed(again) == expected


def test_a_source_that_names_a_song_by_another_address_still_gives_its_details(
    tmp_path: Path,
) -> None:
    write_m3u(tmp_path, "Mix", ("Listed", "yt:video:1"))
    library, stuck = tape(), tape()
    with tapes(tmp_path, yt=library) as (_, server):
        first = open_playlist(server, "m3u:Mix.m3u8")
    # After a restart, so that no answer is in a cache any more.
    with tapes(tmp_path, yt=stuck) as (_, server):
        stuck.gate.close()

        again = open_playlist(server, "m3u:Mix.m3u8")

    expected = [("yt:video:1", "Tape of yt:video:1", ["Bo"], 2000)]
    assert listed(first) == listed(again) == expected
    assert library.calls == ["yt:video:1"]
    assert stuck.calls == []


def test_sources_are_asked_at_the_same_time(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", ("A", "tape:song:1"), ("B", "shelf:1"))
    slow, fast = tape(), shelf()
    with tapes(tmp_path, tape=slow, shelf=fast) as (_, server):
        slow.gate.close()
        fast.lookup_gate.close()
        fast.lookup_gate.open()
        body = {"session": "a", "source": "m3u", "type": "playlist"}
        with server.stream(OPEN, {**body, "uri": "m3u:Mix.m3u8"}) as stream:
            stream.next()
            slow.gate.wait_until_reached()

            fast.lookup_gate.wait_until_reached()

            slow.gate.open()
            stream.rest()


def open_mix(uri: str) -> dict[str, str]:
    """What `open_playlist` sends, for a test that reads the answer itself."""
    return {"session": "a", "source": "m3u", "type": "playlist", "uri": uri}


def test_songs_of_a_stuck_source_keep_their_titles(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Known", ("A", "shelf:1"))
    write_m3u(tmp_path, "Mix", ("Slow", "tape:song:1"), ("A", "shelf:1"))
    library = tape()
    with tapes(tmp_path, tape=library, shelf=shelf()) as (_, server):
        # So that the other song is there however slow the machine is.
        open_playlist(server, "m3u:Known.m3u8")
        library.gate.close()
        with (
            limit_in_hand(search, "DETAILS_LIMIT") as run_out,
            server.stream(OPEN, open_mix("m3u:Mix.m3u8")) as stream,
        ):
            stream.next()
            library.gate.wait_until_reached()

            run_out()

            message, _ = stream.rest()

    assert message["status"] == "done"
    assert listed(message) == [
        ("tape:song:1", "Slow", [], None),
        ("shelf:1", "Title of shelf:1", ["Ann"], 1000),
    ]


def test_songs_that_were_found_before_the_limit_are_remembered(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", ("Slow", "tape:song:1"), ("A", "shelf:1"))
    library, fast = tape(), shelf()
    # Set once the details of the quick source are with the question.
    noted = threading.Event()
    with_details = search.with_details

    def noting(found: Any, known: Iterable[Track]) -> Any:
        known = tuple(known)
        if known:
            noted.set()
        return with_details(found, known)

    with tapes(tmp_path, tape=library, shelf=fast) as (_, server):
        library.gate.close()
        with (
            limit_in_hand(search, "DETAILS_LIMIT") as run_out,
            mock.patch.object(search, "with_details", noting),
            server.stream(OPEN, open_mix("m3u:Mix.m3u8")) as stream,
        ):
            stream.next()
            library.gate.wait_until_reached()
            assert noted.wait(LIMIT)

            run_out()

            first, _ = stream.rest()
    # After a restart, so that no answer is in a cache any more.
    later = shelf()
    with tapes(tmp_path, shelf=later) as (_, server):
        later.lookup_gate.close()

        again = open_playlist(server, "m3u:Mix.m3u8")

    assert listed(first)[1][2] == ["Ann"]
    assert listed(again)[1][2] == ["Ann"]
    assert later.lookups == []


def test_songs_that_nobody_knows_are_listed_by_what_the_playlist_says(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    write_m3u(
        tmp_path,
        "Mix",
        ("Gone", "tape:gone:1"),
        ("Removed", "tape:removed:1"),
        ("Missing file", "tape:missing:1"),
        ("No data", "tape:failed:1"),
        ("Nobody's", "nobody:song:1"),
        ("Broken", "broken:broken:1"),
        ("", "nobody:song:by/A%20title"),
    )
    with tapes(tmp_path, tape=tape(), broken=tape()) as (_, server):
        message = open_playlist(server, "m3u:Mix.m3u8")

    assert message["status"] == "done"
    assert listed(message) == [
        ("tape:gone:1", "Gone", [], None),
        ("tape:removed:1", "Removed", [], None),
        ("tape:missing:1", "Missing file", [], None),
        ("tape:failed:1", "No data", [], None),
        ("nobody:song:1", "Nobody's", [], None),
        ("broken:broken:1", "Broken", [], None),
        ("nobody:song:by/A%20title", "A title", [], None),
    ]
    assert "Mopidy Coffee: broken could not give details of songs" in caplog.text


@pytest.mark.parametrize("scheme", ["http", "https"])
def test_a_web_address_is_not_looked_up(tmp_path: Path, scheme: str) -> None:
    write_m3u(tmp_path, "Radio", ("News", f"{scheme}://radio.example/live"))
    library = tape()
    with tapes(tmp_path, **{scheme: library}) as (_, server):
        message = open_playlist(server, "m3u:Radio.m3u8")

    assert listed(message) == [(f"{scheme}://radio.example/live", "News", [], None)]
    assert library.calls == []


def test_equal_songs_of_two_sources_are_both_listed(tmp_path: Path) -> None:
    same = Track(
        uri=Uri("one:1"),
        name="Same",
        artists=frozenset([Artist(name="Ann")]),
        length=DurationMs(1000),
    )
    memory = SongMemory(Config({"core": {"data_dir": tmp_path}}))
    memory.remember([same, same.replace(uri=Uri("two:1"))])
    write_m3u(tmp_path, "Mix", ("Same", "one:1"), ("Same", "two:1"), ("Again", "one:1"))
    with serving(tmp_path) as (_, server):
        message = open_playlist(server, "m3u:Mix.m3u8")

    assert listed(message) == [
        ("one:1", "Same", ["Ann"], 1000),
        ("two:1", "Same", ["Ann"], 1000),
    ]


def test_an_address_that_is_there_twice_has_its_first_title(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", ("First", "nobody:1"), ("Second", "nobody:1"))
    with serving(tmp_path) as (_, server):
        message = open_playlist(server, "m3u:Mix.m3u8")

    assert [row["title"] for row in message["tracks"]] == ["First"]


@pytest.mark.parametrize(
    "known",
    [
        {"artists": frozenset([Artist(name="Ann")]), "length": DurationMs(1000)},
        {"length": DurationMs(1000)},
    ],
)
def test_a_song_that_is_remembered_is_not_looked_up(
    tmp_path: Path, known: dict[str, Any]
) -> None:
    song = Track(uri=Uri("tape:song:1"), **known)
    SongMemory(Config({"core": {"data_dir": tmp_path}})).remember([song])
    write_m3u(tmp_path, "Mix", ("Listed", "tape:song:1"))
    library = tape()
    with tapes(tmp_path, tape=library) as (_, server):
        open_playlist(server, "m3u:Mix.m3u8")

    assert library.calls == []


def test_a_song_of_a_playlist_that_was_opened_is_still_looked_up_to_be_added(
    tmp_path: Path,
) -> None:
    # An opened playlist gives little about a song, so it must not stay in the
    # cache, where adding the song would find it.
    write_m3u(tmp_path, "Mix", ("Listed", "tape:gone:1"))
    library = tape()
    with tapes(tmp_path, tape=library) as (_, server):
        open_playlist(server, "m3u:Mix.m3u8")
        added = server.post("/api/queue/add", {"uri": "tape:gone:1", "at": "end"})

    assert added.status == 404, added.body


@pytest.mark.parametrize(("songs", "more"), [(500, False), (1000, True)])
def test_a_long_playlist_is_cut_and_says_so(
    tmp_path: Path, songs: int, more: bool
) -> None:
    write_m3u(tmp_path, "Long", *((str(n), f"nobody:{n}") for n in range(songs)))
    with serving(tmp_path) as (_, server):
        message = open_playlist(server, "m3u:Long.m3u8")

    assert [row["uri"] for row in message["tracks"]] == [
        f"nobody:{n}" for n in range(500)
    ]
    assert message["more"] is more


def test_a_playlist_that_is_gone_is_empty(tmp_path: Path) -> None:
    with serving(tmp_path) as (_, server):
        message = open_playlist(server, "m3u:Gone.m3u8")

    assert (message["status"], message["tracks"], message["more"]) == (
        "done",
        [],
        False,
    )


@pytest.mark.parametrize(
    "body",
    [
        {"source": "m3u"},
        {"source": "m3u", "uri": ""},
        {"source": "m3u", "uri": "shelf:1"},  # Of another source.
        {"source": "shelf", "uri": "shelf:1"},  # A source without playlists.
        {"source": "nobody", "uri": "nobody:1"},
    ],
)
def test_an_invalid_request_for_a_playlist_is_rejected(
    tmp_path: Path, body: dict[str, str]
) -> None:
    with serving(tmp_path, libraries={"shelf": shelf()}) as (_, server):
        response = server.post(OPEN, {"session": "a", "type": "playlist", **body})

    assert response.status == 400, response.body
    assert response.json()["code"] == "invalid_request"


def test_a_song_goes_between_the_lookups_of_a_playlist(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", *((str(n), f"shelf:{n}") for n in range(50)))
    library = shelf()
    with tapes(tmp_path, shelf=library) as (_, server):
        library.lookup_gate.close()
        body = {"session": "a", "source": "m3u", "type": "playlist"}
        with server.stream(OPEN, {**body, "uri": "m3u:Mix.m3u8"}) as opening:
            opening.next()
            library.lookup_gate.wait_until_reached()
            search_body = {"session": "b", "text": "tune", "sources": ["shelf"]}
            with server.stream(SEARCH, search_body) as searching:
                searching.next()  # The search waits in the queue by now.
                server.get("/api/version")
                library.lookup_gate.open()
                searching.rest()
            opening.rest()

    assert library.calls == ["lookup", "search tune", "lookup"]


def test_a_song_goes_between_two_songs_that_are_looked_up_one_by_one(
    tmp_path: Path,
) -> None:
    write_m3u(tmp_path, "Mix", ("A", "tape:song:1"), ("B", "tape:song:2"))
    library = tape()
    with tapes(tmp_path, tape=library) as (_, server):
        library.gate.close()
        body = {"session": "a", "source": "m3u", "type": "playlist"}
        with server.stream(OPEN, {**body, "uri": "m3u:Mix.m3u8"}) as opening:
            opening.next()
            library.gate.wait_until_reached()
            search_body = {"session": "b", "text": "tune", "sources": ["tape"]}
            with server.stream(SEARCH, search_body) as searching:
                searching.next()  # The search waits in the queue by now.
                server.get("/api/version")
                library.gate.open()
                searching.rest()
            opening.rest()

    assert library.calls == ["tape:song:1", "search tune", "tape:song:2"]


def test_a_stored_playlist_is_read_again_when_it_has_changed(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Friday", ("Old", "nobody:1"))
    with serving(tmp_path) as (_, server):
        before = open_playlist(server, "m3u:Friday.m3u8")
        write_m3u(tmp_path, "Friday", ("New", "nobody:2"))
        after = open_playlist(server, "m3u:Friday.m3u8")

    assert [row["title"] for row in before["tracks"]] == ["Old"]
    assert [row["title"] for row in after["tracks"]] == ["New"]


# The queue can be saved as a playlist.

SAVE = "/api/playlists/save"


def save(server: Server, name: object = "Friday") -> Response:
    return server.post(SAVE, {"name": name})


def files(data_dir: Path) -> dict[str, str]:
    """What the folder for playlists holds."""
    return {
        path.name: path.read_text(encoding="utf-8")
        for path in (data_dir / "playlists").iterdir()
    }


def error_of(response: Response, status: int, code: str) -> dict[str, Any]:
    assert response.status == status, response.body
    body = response.json()
    assert body["code"] == code
    return body


class Listener(pykka.ThreadingActor, CoreListener):
    """Another program that is told what core does."""

    def __init__(self, heard: "queue.Queue[Playlist]") -> None:
        super().__init__()
        self._heard = heard

    def playlist_changed(self, playlist: Playlist) -> None:
        self._heard.put(playlist)


def test_the_queue_is_saved_and_listed(tmp_path: Path) -> None:
    heard: queue.Queue[Playlist] = queue.Queue()
    with serving(tmp_path, libraries={"shelf": shelf()}) as (mopidy, server):
        Listener.start(heard)
        mopidy.add("shelf:1", "fake:2", "shelf:1")

        response = save(server)

        assert response.status == 204, response.body
        assert names(list_playlists(server)["m3u"]) == ["Friday"]
        saved = heard.get(timeout=LIMIT)

    assert (saved.uri, saved.name) == ("m3u:Friday.m3u8", "Friday")
    assert files(tmp_path) == {
        "Friday.m3u8": "#EXTM3U\n"
        "#EXTINF:-1,Title of shelf:1\nshelf:1\n"
        "#EXTINF:-1,fake:2\nfake:2\n"
        "#EXTINF:-1,Title of shelf:1\nshelf:1\n"
    }


@pytest.mark.parametrize("line_break", ["\n", "\r\n", "\u2028"])
def test_a_title_with_a_line_break_stays_one_song(
    tmp_path: Path, line_break: str
) -> None:
    with serving(tmp_path) as (mopidy, server):
        title = f"Evil{line_break}fake:other"
        mopidy.controls.tracks["fake:1"] = Track(uri=Uri("fake:1"), name=title)
        mopidy.add("fake:1", "fake:2")

        assert save(server).status == 204

        message = open_playlist(server, "m3u:Friday.m3u8")

    assert [row["uri"] for row in message["tracks"]] == ["fake:1", "fake:2"]
    assert files(tmp_path) == {
        "Friday.m3u8": "#EXTM3U\n#EXTINF:-1,Evil fake:other\nfake:1\n"
        "#EXTINF:-1,fake:2\nfake:2\n"
    }


@pytest.mark.parametrize(
    ("name", "shown"),
    [
        ("AC/DC", "AC|DC"),
        ("../../x", "..|..|x"),
        (".hidden", ".hidden"),
        ("\N{GUITAR}" * 60, "\N{GUITAR}" * 60),
        ("Nhạc buổi tối ở Huế", "Nhạc buổi tối ở Huế"),
        (" \n Road \n trip \t ", "Road trip"),
    ],
)
def test_any_name_can_be_used(tmp_path: Path, name: str, shown: str) -> None:
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    with serving(data_dir) as (mopidy, server):
        mopidy.add("fake:1")

        response = save(server, name)

        assert response.status == 204, response.body
        [row] = list_playlists(server)["m3u"]["albums"]
        message = open_playlist(server, row["uri"])

    assert row["name"] == shown
    assert [track["uri"] for track in message["tracks"]] == ["fake:1"]
    assert list(files(data_dir)) == [f"{shown}.m3u8"]
    assert [path.name for path in tmp_path.iterdir()] == ["data"]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"name": None},
        {"name": 1},
        {"name": ["Friday"]},
        {"name": ""},
        {"name": "x" * 61},
        {"name": "  \n "},
        {"name": "."},
        {"name": ". ."},
        {"name": " .. . "},
    ],
)
def test_an_unusable_name_is_rejected(tmp_path: Path, body: dict[str, Any]) -> None:
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:1")

        error_of(server.post(SAVE, body), 400, "invalid_request")

    assert files(tmp_path) == {}


@pytest.mark.parametrize("name", ["\ud800", "Mix \udc80"])
def test_a_name_that_cannot_be_written_is_rejected(tmp_path: Path, name: str) -> None:
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:1")

        error_of(save(server, name), 400, "invalid_request")

    assert files(tmp_path) == {}


def test_an_empty_queue_is_not_saved(tmp_path: Path) -> None:
    with serving(tmp_path) as (_, server):
        error_of(save(server), 400, "invalid_request")

    assert files(tmp_path) == {}


@pytest.mark.parametrize(
    ("refuses", "asked"),
    [
        ("create", ["as_list", "create Friday"]),
        ("save", ["as_list", "create Friday", "save", "delete m3u:Friday"]),
        ("raise", ["as_list", "create Friday", "save", "delete m3u:Friday"]),
    ],
)
def test_a_failed_save_says_so(
    tmp_path: Path, refuses: str, asked: list[str], caplog: pytest.LogCaptureFixture
) -> None:
    source = Extra(stored())
    source.playlists.refuses = refuses
    with serving(tmp_path, m3u=False, sources={"m3u": source}) as (mopidy, server):
        mopidy.add("fake:1")

        error_of(save(server), 502, "mopidy_error")

    assert source.playlists.calls == asked
    reason = {
        "create": "'Friday' could not be created",
        "save": "'Friday' could not be written",
        "raise": "broken",
    }[refuses]
    assert reason in caplog.text
    # Not the empty one that was made for it, or the name would be taken.
    assert source.playlists.stored == {}


def test_a_failed_save_that_cannot_be_undone_still_says_so(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    source = Extra(stored())
    source.playlists.refuses, source.playlists.sticks = "save", True
    with serving(tmp_path, m3u=False, sources={"m3u": source}) as (mopidy, server):
        mopidy.add("fake:1")

        error_of(save(server), 502, "mopidy_error")

    assert "could not undo a failed change: RuntimeError('stuck')" in caplog.text
    assert "could not be written" in caplog.text


@pytest.mark.parametrize("m3u_songs", [False, True])
def test_without_a_place_for_playlists_nothing_is_saved(
    tmp_path: Path, m3u_songs: bool
) -> None:
    other = Extra(stored())
    # A library of that scheme without playlists is no place for them either.
    libraries = {"m3u": shelf()} if m3u_songs else {}
    with serving(tmp_path, m3u=False, sources={"tube": other}, libraries=libraries) as (
        mopidy,
        server,
    ):
        mopidy.add("fake:1")

        error_of(save(server), 404, "not_found")

    assert other.playlists.calls == []


def test_a_slow_disk_holds_up_nobody(tmp_path: Path) -> None:
    disk = Extra(stored())
    with serving(tmp_path, m3u=False, sources={"m3u": disk}) as (mopidy, server):
        mopidy.add("fake:1")
        list_playlists(server)  # The sources are described by now.
        disk.playlists.write_gate.close()
        with (
            mock.patch.object(playlist_api, "SAVE_LIMIT", 2.0),
            ThreadPoolExecutor(1) as person,
        ):
            saving = person.submit(save, server)
            disk.playlists.write_gate.wait_until_reached()

            assert server.post("/api/mixer/volume", {"volume": 20}).status == 204
            with server.stream(SEARCH, {"session": "b", "text": "tune"}) as searching:
                searching.next()
                assert searching.rest()[-1]["reason"] == "complete"
            assert server.get("/api/version").status == 200

            body = error_of(saving.result(timeout=LIMIT), 504, "mopidy_timeout")

    assert body["sent"] is True


def test_reading_the_queue_and_saving_share_one_limit(tmp_path: Path) -> None:
    limits: list[float] = []
    command = Source.command

    async def noting(source: Source, send: Any, max_wait: float) -> Any:
        limits.append(max_wait)
        return await command(source, send, max_wait)

    with (
        mock.patch.object(Source, "command", noting),
        serving(tmp_path) as (mopidy, server),
    ):
        mopidy.add("fake:1")

        assert save(server).status == 204

    [left] = limits
    assert 0 < left < playlist_api.SAVE_LIMIT


def test_a_save_that_core_does_not_answer_ends(tmp_path: Path) -> None:
    with (
        mock.patch.object(StateHub, "start"),  # So core's lane is only for this.
        mock.patch.object(playlist_api, "SAVE_LIMIT", 0.5),
        serving(tmp_path) as (mopidy, server),
    ):
        mopidy.block_core()

        error_of(save(server), 504, "mopidy_timeout")

        mopidy.unblock_core()

    assert files(tmp_path) == {}


@pytest.mark.parametrize(
    ("headers", "status", "code"),
    [
        ({"Origin": "http://evil.example"}, 403, "forbidden_origin"),
        ({"Content-Type": "text/plain"}, 415, "unsupported_media_type"),
    ],
)
def test_a_save_from_elsewhere_is_rejected(
    tmp_path: Path, headers: dict[str, str], status: int, code: str
) -> None:
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:1")

        error_of(server.post(SAVE, {"name": "Friday"}, headers), status, code)

    assert files(tmp_path) == {}


def test_a_song_without_a_title_is_saved_without_one(tmp_path: Path) -> None:
    disk = Extra(stored())
    with serving(tmp_path, m3u=False, sources={"m3u": disk}) as (mopidy, server):
        mopidy.controls.tracks["fake:1"] = Track(uri=Uri("fake:1"))
        mopidy.add("fake:1")

        assert save(server).status == 204

    [saved] = disk.playlists.stored.values()
    assert [track.name for track in saved.tracks] == [None]


def test_the_queue_is_saved_to_a_source_that_answers_nothing_to_its_list(
    tmp_path: Path,
) -> None:
    silent = Extra(stored())
    silent.playlists.silent = True
    with serving(tmp_path, m3u=False, sources={"m3u": silent}) as (mopidy, server):
        mopidy.add("fake:1")

        assert save(server).status == 204


@pytest.mark.parametrize(
    ("method", "request_of"),
    [
        ("recall", "open"),
        ("remember", "open"),
        ("remember", "save"),
    ],
)
def test_a_slow_memory_holds_up_nobody(
    tmp_path: Path, method: str, request_of: str
) -> None:
    disk = Gate()
    real = getattr(SongMemory, method)

    def slow(memory: SongMemory, songs: Any) -> Any:
        disk.pass_through()
        return real(memory, songs)

    write_m3u(tmp_path, "Mix", ("A", "fake:1"))
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:1")
        disk.close()
        with (
            mock.patch.object(SongMemory, method, slow),
            ThreadPoolExecutor(1) as person,
        ):
            if request_of == "open":
                waiting = person.submit(open_playlist, server, "m3u:Mix.m3u8")
            else:
                waiting = person.submit(save, server)
            try:
                disk.wait_until_reached()

                assert server.get("/api/version").status == 200
            finally:
                disk.open()
            waiting.result(timeout=LIMIT)


# Saving never replaces a playlist.


@pytest.mark.parametrize("name", ["Friday", " friday ", "FRIDAY"])
def test_a_taken_name_is_refused(tmp_path: Path, name: str) -> None:
    write_m3u(tmp_path, "Friday", ("Old", "fake:old"))
    before = files(tmp_path)
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:new")

        error_of(save(server, name), 409, "name_taken")

    assert files(tmp_path) == before


@pytest.mark.parametrize(
    "name",
    [
        "AC/DC",
        "ac|dc",
        unicodedata.normalize("NFC", "Phố"),
        # Full-width letters are the same to NFKC.
        "\uff21\uff23|\uff24\uff23",
    ],
)
def test_a_name_that_would_be_the_same_file_is_refused(
    tmp_path: Path, name: str
) -> None:
    write_m3u(tmp_path, "AC|DC", ("Old", "fake:old"))
    write_m3u(tmp_path, unicodedata.normalize("NFD", "Phố"), ("Old", "fake:old"))
    before = files(tmp_path)
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:new")

        error_of(save(server, name), 409, "name_taken")

    assert files(tmp_path) == before


def test_a_playlist_without_a_name_takes_none(tmp_path: Path) -> None:
    nameless = Extra(stored(playlist("m3u:1")))
    with serving(tmp_path, m3u=False, sources={"m3u": nameless}) as (mopidy, server):
        mopidy.add("fake:1")

        assert save(server).status == 204


def test_two_people_save_under_one_name(tmp_path: Path) -> None:
    disk = Extra(stored())
    submitted = threading.Semaphore(0)
    command = Source.command

    async def counting(source: Source, send: Any, max_wait: float) -> Any:
        # Submitted to the source's lane before anything else happens here.
        submitted.release()
        return await command(source, send, max_wait)

    with (
        mock.patch.object(Source, "command", counting),
        serving(tmp_path, m3u=False, sources={"m3u": disk}) as (mopidy, server),
    ):
        mopidy.add("fake:1", "fake:2")
        list_playlists(server)
        disk.playlists.gate.close()
        with ThreadPoolExecutor(5) as people:
            saving = [people.submit(save, server) for _ in range(5)]
            for _ in saving:
                assert submitted.acquire(timeout=LIMIT)
            disk.playlists.gate.open()
            statuses = sorted(one.result(timeout=LIMIT).status for one in saving)

    assert statuses == [204, 409, 409, 409, 409]
    [saved] = disk.playlists.stored.values()
    assert [track.uri for track in saved.tracks] == ["fake:1", "fake:2"]


def test_five_people_save_under_one_name_with_mopidys_playlists(
    tmp_path: Path,
) -> None:
    with serving(tmp_path) as (mopidy, server):
        mopidy.add("fake:1", "fake:2")
        with ThreadPoolExecutor(5) as people:
            statuses = sorted(r.status for r in people.map(save, [server] * 5))

    assert statuses == [204, 409, 409, 409, 409]
    assert files(tmp_path) == {
        "Friday.m3u8": "#EXTM3U\n#EXTINF:-1,fake:1\nfake:1\n#EXTINF:-1,fake:2\nfake:2\n"
    }


# Details of saved songs are remembered.


def test_a_saved_playlist_has_its_details_after_a_restart(tmp_path: Path) -> None:
    with serving(tmp_path, libraries={"shelf": shelf()}) as (mopidy, server):
        mopidy.add("shelf:1", "shelf:2")
        assert save(server).status == 204
    library = shelf()
    with tapes(tmp_path, shelf=library) as (_, server):
        library.lookup_gate.close()

        message = open_playlist(server, "m3u:Friday.m3u8")

    assert listed(message) == [
        ("shelf:1", "Title of shelf:1", ["Ann"], 1000),
        ("shelf:2", "Title of shelf:2", ["Ann"], 1000),
    ]
    assert library.lookups == []


def test_a_song_that_cannot_be_looked_up_costs_only_itself(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    write_m3u(
        tmp_path,
        "Mix",
        ("A", "tape:broken:1"),
        ("B", "tape:broken:2"),
        ("C", "tape:song:3"),
    )
    with tapes(tmp_path, tape=tape()) as (_, server):
        message = open_playlist(server, "m3u:Mix.m3u8")

    assert [row["artists"] for row in message["tracks"]] == [[], [], ["Bo"]]
    # Once, however many songs a source fails for.
    assert caplog.text.count("tape could not give details of songs") == 1


def test_the_lookups_stop_when_the_page_leaves_a_playlist(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", ("A", "tape:song:1"), ("B", "tape:song:2"))
    write_m3u(tmp_path, "Next", ("C", "tape:song:3"))
    library = tape()
    left = threading.Event()
    stop = search_api.Request.stop

    def noting(request: search_api.Request) -> None:
        stop(request)
        left.set()

    with tapes(tmp_path, tape=library) as (_, server):
        library.gate.close()
        with mock.patch.object(search_api.Request, "stop", noting):
            with server.stream(OPEN, open_mix("m3u:Mix.m3u8")) as stream:
                stream.next()
                library.gate.wait_until_reached()
            assert left.wait(LIMIT), "the request was not stopped"
        library.gate.open()
        # Waits its turn behind whatever is still to be looked up.
        open_playlist(server, "m3u:Next.m3u8", session="b")

    assert library.calls == ["tape:song:1", "tape:song:3"]
