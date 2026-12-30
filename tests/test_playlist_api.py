"""Stored playlists over HTTP: Mopidy's own `m3u` on a temporary folder, a real
Core and fake sources."""

from collections.abc import Generator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from importlib.metadata import entry_points
from pathlib import Path
from typing import Any, cast

import pytest
from mopidy import backend, ext
from mopidy.config import Config
from mopidy.models import Playlist, Ref, Track
from mopidy.types import Uri, UriScheme

from .fakes import FakeMopidy, Gate, running_mopidy
from .mopidy_http import Server, running_server
from .test_browse_api import OPEN, SEARCH, open_messages, shelf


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
