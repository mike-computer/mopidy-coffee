"""What is asked of a source, against small libraries on real actors."""

import asyncio
from collections.abc import AsyncGenerator, Iterable
from contextlib import asynccontextmanager
from functools import partial
from typing import Any, cast

import pytest
from mopidy import backend
from mopidy.models import Album, Artist, Ref, SearchResult, Track
from mopidy.types import Uri

from mopidy_coffee.results import Json, make_rows, make_search_rows
from mopidy_coffee.search import Question, clean
from mopidy_coffee.search_api import answer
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
async def question(
    library: type[backend.LibraryProvider], scheme: str = "lib"
) -> AsyncGenerator[Question]:
    """A question to a backend with this library."""
    with running_mopidy(libraries={scheme: library}):
        sources = Sources()
        sources.start()
        [source] = [s for s in await sources.ready() if s.id == scheme]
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
        with pytest.raises(RuntimeError, match="broken"):
            await asked.search("mua")

    rows = make_search_rows(asked.found, "mua")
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


class Shelf(backend.LibraryProvider):
    """Answers from fixed lists, and notes what it was asked."""

    root_directory = Ref.directory(uri=Uri("lib:root"), name="Shelf")
    held: dict[str, list[Track]]
    listed: list[Ref]
    searched: SearchResult
    calls: list[str]

    def lookup(self, uri: Uri) -> list[Track]:
        self.calls.append(f"lookup {uri}")
        return self.held.get(uri, [])

    def browse(self, uri: Uri) -> list[Ref]:
        self.calls.append(f"browse {uri}")
        return self.listed

    def search(self, query: Any, uris: Any = None, exact: bool = False) -> SearchResult:
        [(field, [text])] = query.items()
        self.calls.append(f"search {field} {text}")
        return self.searched


def shelf(
    held: dict[str, list[Track]] | None = None,
    listed: Iterable[Ref] = (),
    searched: SearchResult | None = None,
) -> type[Shelf]:
    values = {
        "held": held or {},
        "listed": list(listed),
        "searched": searched or SearchResult(),
        "calls": [],
    }
    return cast(type[Shelf], type("Shelf", (Shelf,), values))


def numbered(name: str, disc: int | None, number: int | None) -> Track:
    return Track(uri=Uri(f"lib:track:{name}"), name=name, disc_no=disc, track_no=number)


@pytest.mark.parametrize(
    ("uri", "tracks", "expected"),
    [
        (
            "lib:album:1",
            [("c", 2, 1), ("b", 1, 2), ("a", 1, 0)],
            ["a", "b", "c"],
        ),
        ("lib:album:2", [("b", None, 2), ("a", None, 1)], ["a", "b"]),
        ("lib:album:3", [("b", 1, 2), ("a", 1, 1), ("x", 1, None)], ["b", "a", "x"]),
        ("lib:playlist:1", [("b", 1, 2), ("a", 1, 1)], ["b", "a"]),
    ],
)
@in_event_loop
async def test_an_album_is_opened_in_its_own_order(
    uri: str, tracks: list[tuple[str, int | None, int | None]], expected: list[str]
) -> None:
    async with question(shelf({uri: [numbered(*t) for t in tracks]})) as asked:
        await asked.open_uri(uri)

    assert column(make_rows(asked.found)["tracks"], "title") == expected


@in_event_loop
async def test_an_opened_artist_shows_songs_and_albums() -> None:
    queen = Artist(uri=Uri("lib:artist:q"), name="Queen")
    listed = [
        *(Ref.track(uri=Uri(f"lib:track:{n}")) for n in range(30)),
        Ref.album(uri=Uri("lib:album:jazz"), name="Queen - Jazz"),
        Ref.playlist(uri=Uri("lib:playlist:hits"), name="Hits"),
        Ref.directory(uri=Uri("lib:dir"), name="Queen - More"),
    ]
    held = {
        f"lib:track:{n}": [track(n, f"Song {n}", "Queen", "News")] for n in range(30)
    }
    queen_uri = Uri("lib:artist:Queen")
    searched = SearchResult(
        tracks=(
            track(99, "Found", "Queen", "News"),
            track(98, "Cover", "Other"),
            Track(
                uri=Uri("lib:track:97"),
                name="Respelled",
                artists=frozenset({Artist(uri=queen_uri, name="Qveen")}),
            ),
        ),
        albums=(
            Album(uri=Uri("lib:album:jazz"), name="Jazz", artists=frozenset({queen})),
            Album(uri=Uri("lib:album:no"), name="Queen tribute"),
        ),
    )
    library = shelf(held, listed, searched)
    async with question(library) as asked:
        await asked.open_artist("Queen", "lib:artist:Queen")

    rows = make_rows(asked.found)
    titles = column(rows["tracks"], "title")
    # "Respelled" is by the artist with this URI, whatever its name there.
    assert titles == [*(f"Song {n}" for n in range(25)), "Found", "Respelled"]
    assert rows["tracks"][0]["artists"] == ["Queen"]
    assert rows["artists"] == []
    assert [(album["name"], album["artists"]) for album in rows["albums"]] == [
        ("Jazz", ["Queen"]),
        ("Hits", []),
        ("News", ["Queen"]),
    ]
    assert library.calls[0] == "browse lib:artist:Queen"
    assert library.calls.count("search any queen") == 1


@in_event_loop
async def test_an_artist_without_a_uri_is_opened_by_name() -> None:
    searched = SearchResult(
        tracks=(
            track(1, "Mine", "QUEEN", "Jazz"),
            track(2, "Channel", "Queen (Channel)"),
            track(3, "Theirs", "Queens", "Else"),
        ),
        artists=(Artist(uri=Uri("lib:artist:x"), name="Queen"),),
    )
    library = shelf(listed=[Ref.album(uri=Uri("lib:album:9"))], searched=searched)
    async with question(library) as asked:
        await asked.open_artist("Queen", None)

    rows = make_rows(asked.found)
    assert column(rows["tracks"], "title") == ["Mine", "Channel"]
    assert column(rows["albums"], "name") == ["Jazz"]
    assert rows["artists"] == []
    assert library.calls == ["search any queen"]


@pytest.mark.parametrize(
    ("uri", "held"),
    [
        ("lib:album:gone", []),
        ("youtube:video:gone00000000", [Track(uri=Uri("youtube:video:unknown"))]),
    ],
)
@in_event_loop
async def test_an_album_that_no_longer_exists_is_empty(
    uri: str, held: list[Track]
) -> None:
    async with question(shelf({uri: held})) as asked:
        await asked.open_uri(uri)

    rows = make_rows(asked.found)
    assert rows == {"tracks": [], "artists": [], "albums": [], "more": False}


@pytest.mark.parametrize(
    "listed", [[Ref.playlist(uri=Uri("youtube:playlist:1"), name="Mix")], []]
)
@in_event_loop
async def test_a_link_to_an_artist_or_channel_is_browsed_and_never_looked_up(
    listed: list[Ref],
) -> None:
    library = shelf(listed=listed)
    async with question(library, "youtube") as asked:
        await asked.open_uri("youtube:channel:UC1")

    albums = column(make_rows(asked.found)["albums"], "name")
    assert albums == [ref.name for ref in listed]
    assert library.calls == ["browse youtube:channel:UC1"]


@in_event_loop
async def test_an_artist_link_of_a_source_without_browse_is_looked_up() -> None:
    class Flat(backend.LibraryProvider):
        def lookup(self, uri: Uri) -> list[Track]:
            return [track(1, "Song")]

    async with question(Flat) as asked:
        await asked.open_uri("lib:artist:1")

    assert column(make_rows(asked.found)["tracks"], "title") == ["Song"]


@in_event_loop
async def test_an_address_about_which_nothing_is_known_is_still_listed() -> None:
    uri = "http://example.org/radio/live%20now.mp3"
    async with question(shelf({uri: [Track(uri=Uri(uri))]}), "http") as asked:
        await asked.open_uri(uri)

    [row] = make_rows(asked.found)["tracks"]
    assert (row["title"], row["lengthMs"]) == ("live now.mp3", None)


@in_event_loop
async def test_a_youtube_artist_is_searched_and_not_browsed() -> None:
    searched = SearchResult(tracks=(track(1, "Song", "Queen Official (Channel)"),))
    library = shelf(searched=searched)
    async with question(library, "youtube") as asked:
        await asked.open_artist("Queen Official", "youtube:channel:UC1")

    assert column(make_rows(asked.found)["tracks"], "title") == ["Song"]
    assert library.calls == ["search any queen official"]


@in_event_loop
async def test_a_search_that_fails_halfway_keeps_its_rows_and_says_so() -> None:
    class Locked(Listing):
        def get_distinct(self, field: Any, query: Any = None) -> set[str]:
            raise OSError("database is locked")

    locked = library(Locked, Track(uri=Uri("lib:1"), name="mua"))
    with running_mopidy(libraries={"lib": locked}):
        sources = Sources()
        sources.start()
        [source] = [s for s in await sources.ready() if s.id == "lib"]
        message = await answer(
            source,
            partial(Question.search, text="mua"),
            partial(make_search_rows, text="mua"),
        )

    assert message["status"] == "failed"
    assert column(message["tracks"], "title") == ["mua"]
