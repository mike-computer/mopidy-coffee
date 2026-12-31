import json
from dataclasses import replace

import pytest
from mopidy.models import Album, Artist, TlTrack, Track
from mopidy.types import DurationMs, PlaybackState, TracklistId, Uri

from mopidy_coffee.state import Playback, encode_queue, follow_up, make_entry


def entry(**track: object) -> dict[str, object]:
    fields = {"uri": Uri("fake:1"), **track}
    return make_entry(TlTrack(TracklistId(7), Track.model_validate(fields)))


@pytest.mark.parametrize(
    ("uri", "title"),
    [
        ("file:///music/My%20Song.mp3", "My Song.mp3"),
        ("local:track:Artist/Album/01%20Caf%C3%A9.ogg", "01 Café.ogg"),
        ("http://radio.example:8000", "radio.example:8000"),
        ("http://radio.example/", "http://radio.example/"),
        ("youtube:video:x", "youtube:video:x"),
        ("fake:folder/%20", "fake:folder/%20"),
    ],
)
def test_a_track_without_metadata_still_has_a_title(uri: str, title: str) -> None:
    assert entry(uri=uri) == {
        "tlid": 7,
        "uri": uri,
        "title": title,
        "artists": [],
        "album": None,
        "lengthMs": None,
    }


def test_a_blank_name_counts_as_missing() -> None:
    assert entry(uri="fake:a/b", name=" ")["title"] == "b"


def test_complete_metadata_is_passed_on() -> None:
    assert entry(
        name="Song",
        artists=[Artist(name="A")],
        album=Album(name="Record"),
        length=DurationMs(213_000),
    ) == {
        "tlid": 7,
        "uri": "fake:1",
        "title": "Song",
        "artists": ["A"],
        "album": "Record",
        "lengthMs": 213_000,
    }


def test_the_stand_in_for_a_missing_album_is_not_shown() -> None:
    assert entry(album=Album(name="YouTube Playlist"))["album"] is None
    real = Album(name="YouTube Playlist", uri=Uri("fake:album"))
    assert entry(album=real)["album"] == "YouTube Playlist"


def test_a_length_of_zero_is_unknown() -> None:
    assert entry(length=0, album=Album())["lengthMs"] is None


def test_artists_are_listed_in_a_stable_order() -> None:
    names = ["Zed", "abba", "Émile", "Beck", None, "b"]
    artists = [Artist(name=name) for name in names]

    for order in (artists, artists[::-1]):
        assert entry(artists=order)["artists"] == ["abba", "b", "Beck", "Zed", "Émile"]


def test_the_queue_is_encoded_as_json_that_is_safe_to_send() -> None:
    # File names that are not valid UTF-8 reach us as lone surrogates.
    track = Track(uri=Uri("fake:1"), name="line\nbreak \udcff")

    text = encode_queue([TlTrack(TracklistId(1), track)])

    assert "\n" not in text
    text.encode()
    assert json.loads(text)[0]["title"] == "line\nbreak \udcff"


def playback(
    position_ms: int,
    now: float,
    *,
    state: PlaybackState = PlaybackState.PLAYING,
    length: int | None = 100_000,
) -> Playback:
    return Playback(state, entry(length=length), None, position_ms, now)


def test_the_position_runs_only_while_playing_and_not_beyond_the_end() -> None:
    assert playback(10_000, 5).position_at(7.5) == 12_500
    assert playback(99_000, 5).position_at(8) == 100_000
    assert playback(99_000, 5, length=None).position_at(8) == 102_000
    paused = playback(10_000, 5, state=PlaybackState.PAUSED)
    assert paused.position_at(8) == 10_000


def test_a_track_that_is_longer_than_its_metadata_says_is_not_corrected() -> None:
    last = playback(100_000, 5)

    read = playback(110_000, 15)

    assert follow_up(last, read, sampled=True, after_event=False) is last


def test_the_position_of_a_new_track_starts_at_zero_without_a_sample() -> None:
    last = playback(60_000, 5)
    read = replace(playback(60_000, 6), current=entry(uri="fake:2"))

    told = follow_up(last, read, sampled=False, after_event=True)

    assert told.position_at(6) == 0


def test_a_pause_keeps_the_expected_position_without_a_sample() -> None:
    read = playback(0, 7, state=PlaybackState.PAUSED)

    told = follow_up(playback(60_000, 5), read, sampled=False, after_event=True)

    assert told.to_json(now=9)["positionMs"] == 62_000


def test_a_song_with_addresses_sends_them() -> None:
    row = entry(
        album=Album(uri=Uri("fake:album:1"), name="Record"),
        artists=[
            Artist(uri=Uri("fake:artist:z"), name="Zed"),
            Artist(name="Abba"),
            Artist(uri=Uri("fake:artist:nameless")),
        ],
    )

    assert row["albumUri"] == "fake:album:1"
    assert row["artists"] == ["Abba", "Zed"]
    assert row["artistUris"] == [None, "fake:artist:z"]


def test_a_song_without_addresses_is_sent_as_before() -> None:
    row = entry(
        album=Album(name="Record"),
        # An artist without a name is not listed, so its address is not either.
        artists=[Artist(name="Abba"), Artist(uri=Uri("fake:artist:x"))],
    )
    nameless = entry(album=Album(uri=Uri("fake:album:1")))

    for sent in (row, nameless):
        assert "albumUri" not in sent
        assert "artistUris" not in sent


def test_of_two_addresses_of_one_name_the_first_is_sent() -> None:
    uris = ["fake:artist:b", "fake:artist:a"]

    row = entry(artists=[Artist(uri=Uri(uri), name="Abba") for uri in uris])

    assert row["artistUris"] == ["fake:artist:a"]
