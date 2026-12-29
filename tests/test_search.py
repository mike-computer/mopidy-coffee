"""What is asked of a source, against small libraries on real actors."""

import asyncio
from collections.abc import AsyncGenerator, Iterable
from contextlib import asynccontextmanager
from typing import Any, cast

from mopidy import backend
from mopidy.models import Album, Artist, SearchResult, Track
from mopidy.types import Uri

from mopidy_coffee.results import Json, make_search_rows
from mopidy_coffee.search import Question, clean
from mopidy_coffee.sources import Sources

from .fakes import Gate, in_event_loop, running_mopidy


def track(number: int, name: str, artist: str = "Somebody", album: str = "") -> Track:
    return Track(
        uri=Uri(f"lib:track:{number}"),
        name=name,
        artists=frozenset({Artist(uri=Uri(f"lib:artist:{artist}"), name=artist)}),
        album=Album(uri=Uri(f"lib:album:{album}"), name=album) if album else None,
    )


def names_in(track: Track, field: str) -> list[str]:
    album = [track.album.name] if track.album else []
    values = {
        "track_name": [track.name],
        "artist": [artist.name for artist in track.artists],
        "album": album,
    }
    if field == "any":
        return [name for names in values.values() for name in names if name]
    return [name for name in values[field] if name]


class Plain(backend.LibraryProvider):
    """Returns only tracks. Like SQLite, it cannot take every text."""

    tracks: tuple[Track, ...] = ()
    calls: list[str]

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [(field, [text])] = query.items()
        self.calls.append(f"search {field} {text}")
        # An exact search compares values, so only words go into a search query.
        unsafe = text.count('"') % 2 or "(" in text or ")" in text or " OR" in text
        if unsafe and not exact:
            raise ValueError("syntax error")

        def matches(track: Track) -> bool:
            names = names_in(track, field)
            if exact:
                return text in names
            words = " ".join(names).split()
            return all(word in words for word in text.split())

        return SearchResult(tracks=tuple(filter(matches, self.tracks))[:100])


class Listing(Plain):
    """Also lists its names, as mopidy-local does."""

    def get_distinct(self, field: Any, query: Any = None) -> set[str]:
        self.calls.append(f"distinct {field}")
        return {name for track in self.tracks for name in names_in(track, field)}


def library[T: Plain](base: type[T], *tracks: Track) -> type[T]:
    calls: list[str] = []
    created = type(base.__name__, (base,), {"tracks": tracks, "calls": calls})
    return cast(type[T], created)


@asynccontextmanager
async def question(library: type[backend.LibraryProvider]) -> AsyncGenerator[Question]:
    """A question to a backend with this library."""
    with running_mopidy(libraries={"lib": library}):
        sources = Sources()
        sources.start()
        [source] = [s for s in await sources.ready() if s.id == "lib"]
        yield Question(source)


async def search(asked: Question, text: str) -> Json:
    await asked.search(clean(text))
    return make_search_rows(asked.found, clean(text))


def column(rows: Iterable[Json], key: str) -> list[Any]:
    return [row[key] for row in rows]


def test_text_is_made_safe_for_every_source() -> None:
    assert clean("  Sturm  OR Drang ") == "sturm or drang"
    assert clean('12" (Live)') == "12 live"
    assert clean('say "no"') == 'say "no"'
    assert clean("A\u0308rger") == "ärger"


@in_event_loop
async def test_artists_and_albums_named_by_the_source_are_kept() -> None:
    class Own(Listing):
        def search(
            self, query: Any, uris: Any = None, exact: bool = False
        ) -> SearchResult:
            self.calls.append("search")
            return SearchResult(artists=(Artist(uri=Uri("lib:a"), name="Queen"),))

    own = library(Own)
    async with question(own) as asked:
        rows = await search(asked, "Queen")

    assert column(rows["artists"], "name") == ["Queen"]
    assert own.calls == ["search"]


@in_event_loop
async def test_accents_and_case_do_not_hide_a_song() -> None:
    songs = library(Listing, track(1, "Mưa Hồng"), track(2, "Nắng"))
    async with question(songs) as asked:
        rows = await search(asked, "MUA")

    assert column(rows["tracks"], "title") == ["Mưa Hồng"]
    assert songs.calls == [
        "search any mua",
        "distinct track_name",
        "distinct artist",
        "distinct album",
        "search track_name Mưa Hồng",
    ]


@in_event_loop
async def test_an_artist_is_found_among_many_other_matches() -> None:
    others = [track(n, f"queen of hearts {n}", f"Band {n}") for n in range(120)]
    theirs = [track(200 + n, f"Song {n}", "Queen", "Jazz") for n in range(3)]
    async with question(library(Listing, *others, *theirs)) as asked:
        rows = await search(asked, "queen")

    assert rows["artists"][0] == {"uri": "lib:artist:Queen", "name": "Queen"}


@in_event_loop
async def test_the_best_names_are_each_searched_for() -> None:
    songs = library(
        Listing,
        track(1, "Abba Song", "Other"),
        track(2, "Waterloo", "Abba"),
        track(3, "Gold", "Other", "Abba Gold"),
    )
    async with question(songs) as asked:
        await search(asked, "abb")

    assert songs.calls[4:] == [
        "search track_name Abba Song",
        "search artist Abba",
        "search album Abba Gold",
    ]


@in_event_loop
async def test_a_source_without_names_is_asked_once() -> None:
    songs = library(Plain, track(1, "Mưa Hồng"))
    async with question(songs) as asked:
        rows = await search(asked, "mua")

    assert rows["tracks"] == []
    assert songs.calls == ["search any mua"]


@in_event_loop
async def test_a_source_without_titles_is_not_asked_for_artists() -> None:
    songs = library(Listing)
    async with question(songs) as asked:
        await search(asked, "mua")

    assert songs.calls == ["search any mua", "distinct track_name"]


@in_event_loop
async def test_special_characters_do_not_break_a_search() -> None:
    songs = library(Listing, track(1, "Sturm OR Drang (Live)"), track(2, 'A 12" mix'))
    async with question(songs) as asked:
        for text in ('12" mix', "(Live)", "Sturm OR"):
            await asked.search(clean(text))

    titles = column(make_search_rows(asked.found, "mix")["tracks"], "title")
    assert sorted(titles) == ['A 12" mix', "Sturm OR Drang (Live)"]


@in_event_loop
async def test_a_failure_while_reading_names_keeps_the_results() -> None:
    class Broken(Listing):
        def get_distinct(self, field: Any, query: Any = None) -> set[str]:
            raise RuntimeError("broken")

    async with question(library(Broken, track(1, "mua"))) as asked:
        rows = await search(asked, "mua")

    assert column(rows["tracks"], "title") == ["mua"]


@in_event_loop
async def test_results_found_before_a_timeout_are_kept() -> None:
    gate = Gate()
    gate.close()

    class Stuck(Listing):
        def get_distinct(self, field: Any, query: Any = None) -> set[str]:
            gate.pass_through()
            return set()

    async with question(library(Stuck, track(1, "mua"))) as asked:
        searching = asyncio.create_task(asked.search("mua"))
        try:
            await asyncio.to_thread(gate.wait_until_reached)
            searching.cancel()  # As the time limit does.
            await asyncio.wait([searching])
        finally:
            gate.open()

    assert [found.name for found in asked.found.tracks] == ["mua"]
