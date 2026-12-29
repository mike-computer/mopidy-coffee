"""From a pasted text to the URI that a source understands."""

import pytest

from mopidy_coffee.links import is_web_address, to_uri

VIDEO = "dQw4w9WgXcQ"
SPOTIFY = "4uLU6hMCjMI75M1A2tKUQC"


@pytest.mark.parametrize(
    ("text", "uri"),
    [
        (f"https://youtu.be/{VIDEO}", f"youtube:video:{VIDEO}"),
        (f"https://youtu.be/{VIDEO}?si=abc", f"youtube:video:{VIDEO}"),
        (f"https://www.youtube.com/watch?v={VIDEO}", f"youtube:video:{VIDEO}"),
        (f"http://m.youtube.com/watch?v={VIDEO}&t=10s", f"youtube:video:{VIDEO}"),
        (f"https://music.youtube.com/watch?v={VIDEO}", f"youtube:video:{VIDEO}"),
        # A video that is linked inside a playlist is one song.
        (f"https://youtube.com/watch?list=PL1&v={VIDEO}", f"youtube:video:{VIDEO}"),
        (f"https://youtube.com/shorts/{VIDEO}", f"youtube:video:{VIDEO}"),
        (f"https://youtube.com/live/{VIDEO}", f"youtube:video:{VIDEO}"),
        (f"https://youtube.com/embed/{VIDEO}", f"youtube:video:{VIDEO}"),
        ("https://youtube.com/playlist?list=PL-a_1", "youtube:playlist:PL-a_1"),
        ("https://youtube.com/channel/UC1", "youtube:channel:UC1"),
        ("HTTPS://WWW.YouTube.com/channel/UC1/", "youtube:channel:UC1"),
        (f"https://open.spotify.com/track/{SPOTIFY}", f"spotify:track:{SPOTIFY}"),
        (f"https://open.spotify.com/album/{SPOTIFY}?si=1", f"spotify:album:{SPOTIFY}"),
        (
            f"https://open.spotify.com/intl-de/artist/{SPOTIFY}",
            f"spotify:artist:{SPOTIFY}",
        ),
        (
            f"https://open.spotify.com/playlist/{SPOTIFY}",
            f"spotify:playlist:{SPOTIFY}",
        ),
    ],
)
def test_a_web_link_leads_to_its_source(text: str, uri: str) -> None:
    assert to_uri(text) == uri


@pytest.mark.parametrize(
    "text",
    [
        "https://www.youtube.com/@queen",
        "https://youtube.com/",
        "https://youtube.com/watch?v=short",
        "https://youtube.com/watch",
        "https://youtube.com/playlist",
        "https://youtu.be/",
        f"https://youtu.be/{VIDEO}/more",
        "https://open.spotify.com/show/abc",
        "http://[bad",
    ],
)
def test_a_link_that_leads_nowhere(text: str) -> None:
    assert to_uri(text) == ""


@pytest.mark.parametrize(
    "text",
    [
        "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
        "http://example.org/radio.mp3",
        "youtube:video:dQw4w9WgXcQ",
        "local:album:1",
        "AC:DC",
    ],
)
def test_words_with_a_colon_are_searched_normally(text: str) -> None:
    # The handler finds no source for "AC:DC", and then searches for it.
    assert to_uri(text) == text


@pytest.mark.parametrize("text", ["re: hello", "queen", "12:30", "a:", ""])
def test_ordinary_text_is_no_link(text: str) -> None:
    assert to_uri(text) is None


def test_only_web_addresses_are_recognised_as_such() -> None:
    assert is_web_address("HTTP://example.org")
    assert is_web_address("https://example.org")
    assert not is_web_address("AC:DC")
