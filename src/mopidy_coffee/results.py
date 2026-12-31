"""From a backend's answers to the rows that clients get. Everything here is pure."""

import unicodedata
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, replace

from mopidy.models import Album, Artist, Ref, SearchResult, Track

from .state import Json, make_title, make_track_row, names_of

MAX_TRACKS = 100
MAX_ARTISTS = 50
MAX_ALBUMS = 50
MAX_OPENED_TRACKS = 500  # For an album, an artist or a link.
MAX_LISTED = 2000  # Entries of a folder, or albums of an artist.
FOLDER_SONGS = 100  # So many are looked up, and can be added at once.

# Letters that Unicode does not decompose into a plain letter and a mark.
LETTERS = str.maketrans({"đ": "d", "ø": "o", "ł": "l", "æ": "ae", "œ": "oe"})
# What mopidy-youtube returns for something it cannot find.
UNKNOWN_URI = "youtube:video:unknown"


@dataclass(frozen=True)
class Answer:
    """What one call gave, and also what a Question has found so far."""

    tracks: tuple[Track, ...] = ()
    artists: tuple[Artist, ...] = ()
    albums: tuple[Album, ...] = ()
    # Only of a folder, which is neither cached nor merged as an `Answer`.
    folders: tuple[Ref, ...] = ()
    more: bool = False  # There is more than is listed.

    def __len__(self) -> int:  # All items, so that an empty answer is falsy.
        return len(self.tracks) + len(self.artists) + len(self.albums)


class Names(tuple[tuple[str, str], ...]):
    """Sorted pairs (folded, original)."""


def from_search(result: SearchResult | None) -> Answer:
    if result is None:  # A query that the backend does not support.
        return Answer()
    if not isinstance(result, SearchResult):
        raise TypeError(f"not a search result: {type(result).__name__}")
    return Answer(result.tracks, result.artists, result.albums)


def from_tracks(tracks: Iterable[Track]) -> Answer:
    known = tuple(track for track in tracks if track.uri != UNKNOWN_URI)
    return Answer(known[:MAX_OPENED_TRACKS], more=len(known) > MAX_OPENED_TRACKS)


def from_refs(refs: tuple[Ref, ...]) -> Answer:
    """What a folder lists. Of its songs, only the names are known."""
    folders: list[Ref] = []
    tracks: list[Track] = []
    artists: list[Artist] = []
    albums: list[Album] = []
    for ref in refs[:MAX_LISTED]:
        name = make_title(ref.name, ref.uri)
        match ref.type:
            case Ref.TRACK:
                tracks.append(Track(uri=ref.uri, name=ref.name))
            case Ref.ARTIST:
                artists.append(Artist(uri=ref.uri, name=name))
            case Ref.ALBUM | Ref.PLAYLIST:
                albums.append(Album(uri=ref.uri, name=name))
            case Ref.DIRECTORY:
                folders.append(ref)
    return Answer(
        tuple(tracks),
        tuple(artists),
        tuple(albums),
        tuple(folders),
        more=len(refs) > MAX_LISTED,
    )


def with_details(found: Answer, known: Iterable[Track]) -> Answer:
    """The songs as they are known better, by their addresses.

    A title that was listed stays if the better knowledge has none.
    """
    details = {track.uri: track for track in known}

    def better(track: Track) -> Track:
        detail = details.get(track.uri)
        if detail is None:
            return track
        return detail.model_copy(update={"name": detail.name or track.name})

    return replace(found, tracks=tuple(better(track) for track in found.tracks))


def from_names(names: Iterable[str] | None) -> Names:
    return Names(sorted((fold(name), name) for name in names or () if name))


def best_names(names: Names, text: str, count: int) -> list[str]:
    """The names in which every word of `text` starts a word, best first."""
    query = fold(text)
    ranked = ((rank(query, folded), original) for folded, original in names)
    matches = [match for match in ranked if match[0] < 3]
    matches.sort(key=lambda match: match[0])
    return [original for _, original in matches[:count]]


def merge(first: Answer, second: Answer) -> Answer:
    """Both in a row; making rows removes the duplicates."""
    return Answer(
        first.tracks + second.tracks,
        first.artists + second.artists,
        first.albums + second.albums,
        more=first.more or second.more,
    )


def by_artist(answer: Answer, name: str, uri: str | None) -> Answer:
    """The tracks and albums of this artist, and the albums of those tracks."""
    wanted = _fold_artist(name)

    def is_theirs(artists: Iterable[Artist]) -> bool:
        return any(
            (uri and artist.uri == uri)
            or (artist.name and _fold_artist(artist.name) == wanted)
            for artist in artists
        )

    tracks = tuple(track for track in answer.tracks if is_theirs(track.artists))
    of_tracks = [
        track.album.model_copy(update={"artists": track.album.artists or track.artists})
        for track in tracks
        if track.album
    ]
    albums = (*answer.albums, *of_tracks)
    return Answer(
        tracks, albums=tuple(album for album in albums if is_theirs(album.artists))
    )


def _fold_artist(name: str) -> str:
    """YouTube calls the artist of a track "Name (Channel)", and elsewhere "Name"."""
    return fold(name.removesuffix(" (Channel)"))


def in_album_order(answer: Answer) -> Answer:
    """By disc and track number, if every track has one."""
    if any(track.track_no is None for track in answer.tracks):
        return answer
    tracks = sorted(
        answer.tracks,
        key=lambda track: (
            1 if track.disc_no is None else track.disc_no,
            track.track_no or 0,
        ),
    )
    return replace(answer, tracks=tuple(tracks))


def says_more(track: Track) -> bool:
    """Whether more than a title is known: a named artist, or a length.

    A source that failed may still answer, with an artist without a name and a
    length of 0.
    """
    return bool(track.length) or any(artist.name for artist in track.artists)


def fold(text: str) -> str:
    """The text without what should not matter for matching."""
    decomposed = unicodedata.normalize("NFKD", text.casefold()).translate(LETTERS)
    plain = "".join(c for c in decomposed if not unicodedata.combining(c))
    # Not \W, which splits words of scripts whose vowel signs are marks.
    words = "".join(c if unicodedata.category(c)[0] in "LNM" else " " for c in plain)
    # Nothing is left of a name such as "!!!".
    return " ".join(words.split()) or " ".join(plain.split())


def rank(query: str, name: str, context: Iterable[str] = ()) -> int:
    """How well a name matches, from 0 (equal) to 4. All arguments are folded."""
    if name == query:
        return 0
    if name.startswith(query):
        return 1
    words = name.split()
    if _all_start_a_word(query, words):
        return 2
    words += [word for other in context for word in other.split()]
    return 3 if _all_start_a_word(query, words) else 4


def _all_start_a_word(query: str, words: list[str]) -> bool:
    return all(any(word.startswith(part) for word in words) for part in query.split())


def make_search_rows(found: Answer, text: str) -> Json:
    """Derive what the source did not name, put the best matches first, and cut."""
    query = fold(text)
    artists = found.artists or tuple(_derive_artists(found.tracks, query))
    albums = found.albums or tuple(_derive_albums(found.tracks, query))

    def rank_track(row: Json) -> int:
        artists = [fold(name) for name in row["artists"]]
        context = [*artists, fold(row["album"] or "")]
        result = rank(query, fold(row["title"]), context)
        return min(result, 1) if query in artists else result

    def rank_album(row: Json) -> int:
        context = [fold(name) for name in row["artists"]]
        return rank(query, fold(row["name"]), context)

    tracks = sorted(_track_rows(found.tracks), key=rank_track)
    return {
        "tracks": tracks[:MAX_TRACKS],
        "artists": sorted(
            _artist_rows(artists), key=lambda row: rank(query, fold(row["name"]))
        )[:MAX_ARTISTS],
        "albums": sorted(_album_rows(albums), key=rank_album)[:MAX_ALBUMS],
    }


def make_rows(found: Answer, *, alike: bool = False) -> Json:
    """The rows of what was opened, in the order of the source.

    With `alike`, songs that look the same stay apart: an album or a link lists
    what it has, while an artist's page is joined from several answers.
    """
    tracks = _track_rows(found.tracks, alike=alike)
    artists = _artist_rows(found.artists)
    albums = _album_rows(found.albums)
    return {
        "tracks": tracks[:MAX_OPENED_TRACKS],
        "artists": artists[:MAX_LISTED],
        "albums": albums[:MAX_LISTED],
        "more": found.more
        or len(tracks) > MAX_OPENED_TRACKS
        or max(len(artists), len(albums)) > MAX_LISTED,
    }


def make_folder_rows(found: Answer) -> Json:
    """Everything that a folder lists, in its order and without a search's limits."""
    folders: dict[str, Json] = {}
    for ref in found.folders:
        row = {"uri": ref.uri, "name": make_title(ref.name, ref.uri)}
        folders.setdefault(ref.uri, row)
    tracks = _track_rows(found.tracks, alike=True)  # Parts of an audio book.
    return {
        "folders": list(folders.values()),
        "tracks": tracks,
        "artists": _artist_rows(found.artists),
        "albums": _album_rows(found.albums),
        "more": found.more,
        # Its songs cannot be added together.
        "tooMany": found.more or len(tracks) > FOLDER_SONGS,
    }


def make_playlist_rows(found: Answer) -> Json:
    """The songs of a stored playlist: a row for each, also for equal recordings."""
    return {
        "tracks": [make_track_row(track) for track in found.tracks],
        "artists": [],
        "albums": [],
        "more": found.more,
    }


def _by_name(artists: Iterable[Artist]) -> list[Artist]:
    """A model holds them in a set, whose order changes from run to run."""
    return sorted(artists, key=lambda artist: (artist.name or "", artist.uri or ""))


def _derive_artists(tracks: Iterable[Track], query: str) -> Iterator[Artist]:
    for track in tracks:
        for artist in _by_name(track.artists):
            if artist.name and rank(query, fold(artist.name)) < 3:
                yield artist


def _derive_albums(tracks: Iterable[Track], query: str) -> Iterator[Album]:
    for track in tracks:
        album = track.album
        if not album or not album.name:
            continue
        artists = album.artists or track.artists
        context = [fold(name) for name in names_of(artists)]
        if rank(query, fold(album.name), context) < 4:
            yield album.model_copy(update={"artists": artists})


def _track_rows(tracks: Iterable[Track], *, alike: bool = False) -> list[Json]:
    """One row per URI, and per title, artists and length if all are known.

    With `alike`, songs that look the same stay apart.
    """
    rows: list[Json] = []
    seen: set[object] = set()
    for track in tracks:
        row = make_track_row(track)
        keys: list[object] = [track.uri]
        if not alike and track.name and row["artists"] and track.length:
            artists = tuple(sorted(fold(name) for name in row["artists"]))
            keys.append((fold(track.name), artists, track.length // 1000))
        if seen.isdisjoint(keys):
            rows.append(row)
        seen.update(keys)
    return rows


def _artist_rows(artists: Iterable[Artist]) -> list[Json]:
    """One per URI. Without one, only for a name that no other row has."""
    named = [artist for artist in artists if artist.name]
    with_uri = {fold(artist.name or "") for artist in named if artist.uri}
    rows: dict[str | tuple[str], Json] = {}
    for artist in named:
        name = fold(artist.name or "")
        if artist.uri or name not in with_uri:
            key = artist.uri or (name,)
            rows.setdefault(key, {"uri": artist.uri or None, "name": artist.name})
    return list(rows.values())


def _album_rows(albums: Iterable[Album]) -> list[Json]:
    """One per URI only, because two editions have different songs."""
    rows: dict[str, Json] = {}
    for album in albums:
        if not album.uri or not album.name:
            continue
        artists = names_of(album.artists)
        if album.uri not in rows or (artists and not rows[album.uri]["artists"]):
            rows[album.uri] = {
                "uri": album.uri,
                "name": album.name,
                "artists": artists,
                "trackCount": album.num_tracks or None,
            }
    return list(rows.values())
