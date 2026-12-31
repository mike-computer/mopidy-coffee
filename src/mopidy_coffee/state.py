"""From Mopidy's models to the JSON that clients get. Nothing here waits."""

import json
from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import Any
from urllib.parse import unquote

from mopidy.models import Artist, TlTrack, Track
from mopidy.types import PlaybackState, TracklistId

type Json = dict[str, Any]

TOLERANCE_MS = 1000
# What mopidy-youtube says of every video without an album.
NO_ALBUM = "YouTube Playlist"


def make_entry(tl_track: TlTrack) -> Json:
    """A queue entry or the current track."""
    return {"tlid": tl_track.tlid, **make_track_row(tl_track.track)}


def make_track_row(track: Track) -> Json:
    """A track as clients get it. Any metadata may be missing."""
    artists = names_of(track.artists)
    album = (track.album and track.album.name) or None
    if album == NO_ALBUM and track.album and not track.album.uri:
        album = None
    row: Json = {
        "uri": track.uri,
        "title": make_title(track.name, track.uri),
        "artists": artists,
        "album": album,
        "lengthMs": track.length or None,
    }
    # Addresses are left out if there are none, so that a long queue does not grow.
    if album and track.album and track.album.uri:
        row["albumUri"] = track.album.uri
    uris = _uris_of(artists, track.artists)
    if any(uris):
        row["artistUris"] = uris
    return row


def _uris_of(names: list[str], artists: Iterable[Artist]) -> list[str | None]:
    """The address of each name, in the order of the names."""
    known = sorted((a.name, a.uri) for a in artists if a.name and a.uri)
    # Of two with the same name, the first address wins.
    by_name: dict[str, str] = dict(reversed(known))
    return [by_name.get(name) for name in names]


def names_of(artists: Iterable[Artist]) -> list[str]:
    names = {artist.name for artist in artists if artist.name}
    return sorted(names, key=lambda name: (name.casefold(), name))


def make_title(name: str | None, uri: str) -> str:
    """The name, or for something without one the last part of its address."""
    if name and name.strip():
        return name
    file_name = unquote(uri.rpartition("/")[2])
    return file_name if file_name.strip() else uri


def encode_queue(tl_tracks: Iterable[TlTrack]) -> str:
    return encode([make_entry(tl_track) for tl_track in tl_tracks])


def encode(value: object) -> str:
    """JSON on one line, in ASCII so that broken file names cannot break it."""
    return json.dumps(value, separators=(",", ":"))


@dataclass(frozen=True)
class Playback:
    """What clients were told: the position is as of `sampled_at`."""

    state: PlaybackState
    current: Json | None
    stream_title: str | None
    position_ms: int
    sampled_at: float
    # Without a current entry in the queue: the one up to which the queue was heard.
    heard: TracklistId | None = None

    def position_at(self, now: float) -> int:
        """The position to expect if the track has played without stalling."""
        position = self.position_ms
        if self.state == PlaybackState.PLAYING:
            position += round((now - self.sampled_at) * 1000)
        length = self.current["lengthMs"] if self.current else None
        return min(position, length) if length else position

    def to_json(self, now: float) -> Json:
        told: Json = {
            "state": self.state.value,
            "current": self.current,
            "positionMs": self.position_at(now),
            "streamTitle": self.stream_title,
        }
        if self.heard is not None:
            told["heard"] = self.heard
        return told


def follow_up(
    last: Playback | None,
    read: Playback,
    *,
    sampled: bool,
    after_event: bool,
) -> Playback:
    """Return what to tell clients next, or `last` itself if nothing is new.

    `read` holds a fresh sample of the position, or any number if `sampled` is
    false. Small differences are dropped and not stored, so that they add up
    until they are corrected.
    """
    now = read.sampled_at
    same_track = last if last and last.current == read.current else None
    expected = same_track.position_at(now) if same_track else 0
    if read.state == PlaybackState.STOPPED:
        position = 0
    elif not sampled or (
        # The audio output also reports 0 when it cannot answer.
        read.position_ms == 0
        and expected > TOLERANCE_MS
        and not after_event
        and same_track
        and same_track.state == read.state
    ):
        position = expected
    else:
        position = read.position_ms

    result = replace(read, position_ms=position)
    # After an event any difference: a short seek that is not pushed would let
    # the slider fall back.
    tolerance = 0 if after_event else TOLERANCE_MS
    if (
        same_track
        and (same_track.state, same_track.stream_title, same_track.heard)
        == (result.state, result.stream_title, result.heard)
        and abs(result.position_at(now) - expected) <= tolerance
    ):
        return same_track
    return result
