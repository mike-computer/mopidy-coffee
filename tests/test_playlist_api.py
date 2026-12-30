"""Stored playlists over HTTP: Mopidy's own `m3u` on a temporary folder, a real
Core and fake sources."""

from collections.abc import Generator, Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass
from importlib.metadata import entry_points
from pathlib import Path
from typing import Any, cast
from unittest import mock

import pytest
from mopidy import backend, ext
from mopidy.config import Config
from mopidy.models import Artist, Playlist, Ref, Track
from mopidy.types import DurationMs, Uri, UriScheme

from mopidy_coffee import search
from mopidy_coffee.song_memory import SongMemory

from .fakes import LIMIT, FakeMopidy, Gate, running_mopidy
from .mopidy_http import Server, running_server
from .test_browse_api import OPEN, SEARCH, Shelf, open_messages, shelf


class Stored(backend.PlaylistsProvider):
    """A source's playlists in memory, which notes what it was asked."""

    stored: dict[str, Playlist]
    calls: list[str]
    gate: Gate  # In the way of everything.
    broken: bool
    silent: bool  # Answers None, as a provider may.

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

    def lookup(self, uri: Uri) -> list[Track]:
        self.calls.append(uri)
        self.gate.pass_through()
        kind = uri.split(":")[1]
        if kind == "gone":
            return []
        if kind == "broken":
            raise RuntimeError("broken")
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
    library = tape()
    with tapes(tmp_path, yt=library) as (_, server):
        first = open_playlist(server, "m3u:Mix.m3u8")
        library.gate.close()

        again = open_playlist(server, "m3u:Mix.m3u8")

    expected = [("yt:video:1", "Tape of yt:video:1", ["Bo"], 2000)]
    assert listed(first) == listed(again) == expected
    assert library.calls == ["yt:video:1"]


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


def test_songs_of_a_stuck_source_keep_their_titles(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Known", ("A", "shelf:1"))
    write_m3u(tmp_path, "Mix", ("Slow", "tape:song:1"), ("A", "shelf:1"))
    library = tape()
    with tapes(tmp_path, tape=library, shelf=shelf()) as (_, server):
        # So that the other song is there however slow the machine is.
        open_playlist(server, "m3u:Known.m3u8")
        library.gate.close()
        with (
            mock.patch.object(search, "DETAILS_LIMIT", 1.0),
            ThreadPoolExecutor(1) as person,
        ):
            opened = person.submit(open_playlist, server, "m3u:Mix.m3u8")
            library.gate.wait_until_reached()

            message = opened.result(timeout=LIMIT)

    assert message["status"] == "done"
    assert listed(message) == [
        ("tape:song:1", "Slow", [], None),
        ("shelf:1", "Title of shelf:1", ["Ann"], 1000),
    ]


def test_songs_that_were_found_before_the_limit_are_remembered(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Mix", ("Slow", "tape:song:1"), ("A", "shelf:1"))
    library, fast = tape(), shelf()
    with tapes(tmp_path, tape=library, shelf=fast) as (_, server):
        library.gate.close()
        with mock.patch.object(search, "DETAILS_LIMIT", 2.0):
            first = open_playlist(server, "m3u:Mix.m3u8")
        fast.lookup_gate.close()

        again = open_playlist(server, "m3u:Mix.m3u8", session="b")

    assert listed(first)[1][2] == ["Ann"]
    assert listed(again)[1][2] == ["Ann"]
    assert fast.lookups == [1]


def test_songs_that_nobody_knows_are_listed_by_what_the_playlist_says(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    write_m3u(
        tmp_path,
        "Mix",
        ("Gone", "tape:gone:1"),
        ("Removed", "tape:removed:1"),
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


def test_a_stored_playlist_is_read_again_when_it_has_changed(tmp_path: Path) -> None:
    write_m3u(tmp_path, "Friday", ("Old", "nobody:1"))
    with serving(tmp_path) as (_, server):
        before = open_playlist(server, "m3u:Friday.m3u8")
        write_m3u(tmp_path, "Friday", ("New", "nobody:2"))
        after = open_playlist(server, "m3u:Friday.m3u8")

    assert [row["title"] for row in before["tracks"]] == ["Old"]
    assert [row["title"] for row in after["tracks"]] == ["New"]
