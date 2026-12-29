"""Pasted links and URIs. Everything here is pure."""

import re
from urllib.parse import parse_qs, urlsplit

URI = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]*:\S+")
YOUTUBE_HOSTS = ("youtube.com", "music.youtube.com")
VIDEO_ID = r"[A-Za-z0-9_-]{11}"
LIST_ID = r"[A-Za-z0-9_-]+"
SPOTIFY_PATH = re.compile(
    r"/(?:intl-[A-Za-z-]+/)?(track|album|artist|playlist)/([A-Za-z0-9]+)/?"
)


def is_web_address(text: str) -> bool:
    return text.partition(":")[0].lower() in ("http", "https")


def to_uri(text: str) -> str | None:
    """The URI that a text stands for.

    None for ordinary text, and "" for a link to YouTube or Spotify that leads to
    nothing their sources can open. Mopidy's stream backend would otherwise scan
    the web page.
    """
    if not URI.fullmatch(text):
        return None
    if not is_web_address(text):
        return text
    try:
        address = urlsplit(text)
        host = (address.hostname or "").removeprefix("www.").removeprefix("m.")
    except ValueError:
        return ""
    if host == "youtu.be":
        return _video(address.path.removeprefix("/"))
    if host in YOUTUBE_HOSTS:
        return _from_youtube(address.path, parse_qs(address.query))
    if host == "open.spotify.com":
        match = SPOTIFY_PATH.fullmatch(address.path)
        return f"spotify:{match[1]}:{match[2]}" if match else ""
    return text


def _video(video_id: str) -> str:
    found = re.fullmatch(VIDEO_ID, video_id)
    return f"youtube:video:{video_id}" if found else ""


def _from_youtube(path: str, query: dict[str, list[str]]) -> str:
    kind, _, rest = path.strip("/").partition("/")
    if kind == "watch" and not rest:
        return _video(query.get("v", [""])[0])
    if kind in ("shorts", "live", "embed"):
        return _video(rest)
    if kind == "playlist" and not rest:
        wanted, found = "playlist", query.get("list", [""])[0]
    else:
        wanted, found = "channel", rest if kind == "channel" else ""
    return f"youtube:{wanted}:{found}" if re.fullmatch(LIST_ID, found) else ""
