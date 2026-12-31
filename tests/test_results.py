"""From answers to rows. Pure: no actor is involved."""

import unicodedata
from typing import Any, cast

import pytest
from mopidy.models import Album, Artist, SearchResult, Track
from mopidy.types import DurationMs, Uri

from mopidy_coffee.add_api import listed_tracks
from mopidy_coffee.results import (
    Answer,
    best_names,
    fold,
    from_names,
    from_search,
    from_tracks,
    in_album_order,
    make_rows,
    make_search_rows,
    merge,
    rank,
)


def track(
    uri: str,
    name: str | None = None,
    *,
    artists: tuple[Artist, ...] = (),
    album: Album | None = None,
    length: int | None = None,
) -> Track:
    return Track(
        uri=Uri(uri),
        name=name,
        artists=frozenset(artists),
        album=album,
        length=None if length is None else DurationMs(length),
    )


def artist(name: str | None, uri: str | None = None) -> Artist:
    return Artist(name=name, uri=Uri(uri) if uri else None)


def album(
    name: str | None, uri: str | None = None, *artists: Artist, num_tracks: Any = None
) -> Album:
    return Album(
        name=name,
        uri=Uri(uri) if uri else None,
        artists=frozenset(artists),
        num_tracks=num_tracks,
    )


def column(rows: list[dict[str, Any]], key: str) -> list[Any]:
    return [row[key] for row in rows]


def titles(found: Answer, text: str) -> list[str]:
    return column(make_search_rows(found, text)["tracks"], "title")


@pytest.mark.parametrize(
    ("text", "folded"),
    [
        ("ĐÊM  Mưa", "dem mua"),
        ("Đường về", "duong ve"),
        ("AC/DC", "ac dc"),
        ("Straße", "strasse"),
        ("mua_hong.mp3", "mua hong mp3"),
        ("!!!", "!!!"),
        ("दिल से", "दिल से"),
        ("Björk—Jóga", "bjork joga"),
    ],
)
def test_fold(text: str, folded: str) -> None:
    assert fold(text) == folded


def test_words_are_recognised_in_every_script() -> None:
    for form in ("NFC", "NFD"):
        name = unicodedata.normalize(form, "Đường về")
        assert rank(fold("duong"), fold(name)) == 1
    assert rank(fold("हिन्दी"), fold("हिन्दी गाना")) == 1
    assert rank(fold("hong"), fold("mua_hong.mp3")) == 2


def test_artists_and_albums_are_derived_from_tracks() -> None:
    queen = artist("Queen", "local:artist:1")
    other = artist("Other", "local:artist:2")
    found = from_tracks(
        [
            track("local:track:1", "A", artists=(queen, other)),
            track(
                "local:track:2",
                "B",
                artists=(queen,),
                album=album("Queen II", "local:album:1"),
            ),
            track(
                "local:track:3",
                "C",
                artists=(other,),
                album=album("Elsewhere", "local:album:2"),
            ),
            track(
                "local:track:4",
                "D",
                artists=(queen,),
                album=album("Jazz", "local:album:3"),
            ),
        ]
    )

    rows = make_search_rows(found, "queen")

    assert rows["artists"] == [{"uri": "local:artist:1", "name": "Queen"}]
    assert rows["albums"] == [
        {
            "uri": "local:album:1",
            "name": "Queen II",
            "artists": ["Queen"],
            "trackCount": None,
        },
        {  # Only its artist matches.
            "uri": "local:album:3",
            "name": "Jazz",
            "artists": ["Queen"],
            "trackCount": None,
        },
    ]


def test_missing_metadata_does_not_hide_a_track() -> None:
    rows = make_search_rows(from_tracks([track("file:///m/a%20song.mp3")]), "x")

    assert rows["tracks"] == [
        {
            "uri": "file:///m/a%20song.mp3",
            "title": "a song.mp3",
            "artists": [],
            "album": None,
            "lengthMs": None,
        }
    ]
    assert rows["artists"] == rows["albums"] == []


def test_only_what_can_be_opened_is_listed() -> None:
    found = from_tracks(
        [
            track(
                "local:track:1",
                "A",
                artists=(artist("Queen"), artist(None, "local:artist:9")),
                album=album("Queen", None),
            ),
            track("local:track:2", "B", album=album(None, "local:album:1"), artists=()),
        ]
    )

    rows = make_search_rows(found, "queen")

    assert rows["artists"] == [{"uri": None, "name": "Queen"}]
    assert rows["albums"] == []


def test_duplicates_within_a_source_are_merged() -> None:
    queen = artist("Queen")
    found = from_search(
        SearchResult(
            tracks=(
                track("a:1", "Song", artists=(queen,), length=1000),
                track("a:1", "Again"),
                track("a:2", "SONG", artists=(artist("queen"),), length=1400),
                track("a:3", "Song", artists=(queen,), length=2000),
                track("a:4", "Song", artists=(queen,), length=0),
                track("a:5", "Song", artists=(queen,)),
            ),
            artists=(
                artist("Queen"),
                artist("Queen", "a:q"),
                artist("Queen Also", "a:q"),
                artist("Other"),
                artist("OTHER"),
            ),
            albums=(
                album("First", "a:x"),
                album("Edition", "a:y"),
                album("First", "a:x", queen),
                album("Edition", "a:z"),
            ),
        )
    )

    rows = make_rows(found)

    assert column(rows["tracks"], "uri") == ["a:1", "a:3", "a:4", "a:5"]
    assert rows["artists"] == [
        {"uri": "a:q", "name": "Queen"},
        {"uri": None, "name": "Other"},
    ]
    assert column(rows["albums"], "uri") == ["a:x", "a:y", "a:z"]
    assert rows["albums"][0]["artists"] == ["Queen"]


def test_exact_matches_come_first_and_then_prefixes() -> None:
    found = from_tracks(
        [track("a:1", "Chiều mưa"), track("a:2", "Mưa hồng"), track("a:3", "Mưa")]
    )

    assert titles(found, "mua") == ["Mưa", "Mưa hồng", "Chiều mưa"]


def test_songs_of_an_artist_with_that_name_come_early() -> None:
    found = from_tracks(
        [
            track("a:1", "Save Queen"),
            track("a:2", "Bohemian", artists=(artist("Queen"),)),
            track("a:3", "Queen of hearts"),
            track("a:4", "Stars", album=album("Queen", "a:b")),
        ]
    )

    assert titles(found, "queen") == [
        "Bohemian",
        "Queen of hearts",
        "Save Queen",
        "Stars",
    ]


def test_equal_matches_keep_the_order_of_the_source() -> None:
    found = from_tracks([track(f"a:{n}", f"Mua {n}") for n in (3, 1, 2)])

    assert titles(found, "mua") == ["Mua 3", "Mua 1", "Mua 2"]


def test_long_results_are_cut_after_ordering() -> None:
    found = from_search(
        SearchResult(
            tracks=(
                *(track(f"a:{n}", f"other {n}") for n in range(120)),
                track("a:last", "mua"),
            ),
            artists=(
                *(artist(f"other {n}", f"a:r{n}") for n in range(60)),
                artist("mua", "a:r"),
            ),
            albums=(
                *(album(f"other {n}", f"a:l{n}") for n in range(60)),
                album("mua", "a:l"),
            ),
        )
    )

    rows = make_search_rows(found, "mua")

    assert [len(rows[kind]) for kind in ("tracks", "artists", "albums")] == [
        100,
        50,
        50,
    ]
    assert rows["tracks"][0]["title"] == rows["artists"][0]["name"] == "mua"
    assert rows["albums"][0]["name"] == "mua"
    opened = make_rows(found)
    assert len(opened["tracks"]) == 121
    assert (
        len(make_rows(from_tracks([track(f"a:{n}") for n in range(600)]))["tracks"])
        == 500
    )


def test_named_artists_and_albums_are_not_derived_again() -> None:
    found = from_search(
        SearchResult(
            tracks=(
                track(
                    "a:1",
                    "x",
                    artists=(artist("Queen", "a:q"),),
                    album=album("Queen", "a:b"),
                ),
            ),
            albums=(album("Playlist", "a:p"),),
        )
    )

    rows = make_search_rows(found, "queen")

    assert column(rows["artists"], "uri") == ["a:q"]
    assert column(rows["albums"], "uri") == ["a:p"]


def test_an_answer_says_how_much_it_holds() -> None:
    one = from_tracks([track("a:1"), track("youtube:video:unknown")])

    assert not Answer()
    assert len(merge(one, one)) == 2
    assert from_search(None) == Answer()
    with pytest.raises(TypeError):
        from_search(cast(Any, []))


def test_only_names_that_start_words_are_searched_for() -> None:
    names = from_names(["Chiều mưa", "Mưa", "Amuasing", "Mưa hồng", "", "Other"])

    assert best_names(names, "mua", 5) == ["Mưa", "Mưa hồng", "Chiều mưa"]
    assert best_names(names, "mua", 1) == ["Mưa"]
    assert from_names(None) == ()


def test_an_opened_album_lists_songs_that_look_alike() -> None:
    parts = [
        track(f"a:{n}", "The Book", artists=(artist("Ann"),), length=300_000)
        for n in range(12)
    ]

    assert len(make_rows(from_tracks(parts), alike=True)["tracks"]) == 12
    assert len(listed_tracks(from_tracks(parts), folder=False)) == 12


def test_what_is_cut_from_an_opened_page_is_said() -> None:
    albums = tuple(album(f"Album {n}", f"a:{n}") for n in range(80))
    page = make_rows(Answer(albums=albums))
    assert (len(page["albums"]), page["more"]) == (80, False)

    long = make_rows(from_tracks([track(f"a:{n}") for n in range(501)]))
    assert (len(long["tracks"]), long["more"]) == (500, True)
    opened = in_album_order(from_tracks([track(f"a:{n}") for n in range(501)]))
    assert make_rows(merge(Answer(), opened))["more"]
