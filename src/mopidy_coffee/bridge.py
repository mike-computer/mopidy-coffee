"""The only module that waits on Mopidy's actors.

Each of them handles one message at a time and may take minutes, so all waiting
happens in worker threads and never on the web server's event loop.
"""

import asyncio
import logging
import threading
import time
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, cast

import pykka
from mopidy.audio import Audio, AudioProxy
from mopidy.backend import (
    Backend,
    BackendProxy,
    LibraryProvider,
    LibraryProviderProxy,
    PlaylistsProvider,
    PlaylistsProviderProxy,
)
from mopidy.core import CoreProxy
from mopidy.types import TracklistId
from pykka.messages import ProxyGetAttr

logger = logging.getLogger(__name__)

type MopidyFuture[T] = pykka.Future[T]

# The methods of a library that a backend may or may not have.
METHODS = (
    "browse",
    "get_distinct",
    "get_images",
    "lookup",
    "lookup_many",
    "search",
)
# Those of a playlists provider without which its playlists cannot be shown.
PLAYLIST_METHODS = ("as_list", "lookup")

# An answer that takes longer means that somebody else was using the backend.
QUIET = 0.01
# Long enough for core to send its next call.
PAUSE = 0.05
# `play()` and `next()` answer before core names the new song: 0.01 to 0.12 s on a
# real Mopidy. So long it is waited for, and so often core is asked.
SWITCH_LIMIT = 1.0
SWITCH_POLL = 0.02


class MopidyTimeout(Exception):
    """Mopidy did not answer in time."""

    def __init__(self, *, sent: bool) -> None:
        super().__init__(
            "Mopidy did not answer in time; the call "
            + ("may still take effect" if sent else "was not sent")
        )
        self.sent = sent


class ActorLane:
    """The calls to one actor: one at a time, in order, on one thread.

    The next call is sent only when the actor has answered the previous one, even
    if its caller has long given up. Until then calls wait here, where they can
    still be withdrawn, and not in the actor's mailbox.
    """

    def __init__(self, name: str) -> None:
        self._thread = ThreadPoolExecutor(1, thread_name_prefix=f"coffee-{name}")

    async def call[T](
        self, send: Callable[[], MopidyFuture[T]], max_wait: float | None
    ) -> T:
        """Send a message and return the answer, or raise what the actor raised.

        Raises MopidyTimeout after `max_wait` seconds, queueing included. Only a
        caller whose own callers each have a limit may pass None, such as the
        queue of a source, which keeps the backend's slot until it answers.
        """
        call = self._thread.submit(lambda: send().get())
        answer = asyncio.wrap_future(call)
        try:
            # Unlike wait_for, this cannot confuse our timeout with a
            # TimeoutError raised by the actor.
            done, _ = await asyncio.wait([answer], timeout=max_wait)
            if not done:
                raise MopidyTimeout(sent=not call.cancel())
            # Retrieved here; asyncio would turn CancelledError into a cancellation.
            answer.exception()
            return call.result()
        finally:
            # On a timeout or cancellation: withdraw the call if it is still
            # waiting, and ignore a late answer. Does nothing otherwise.
            call.cancel()
            answer.cancel()


def find_audio() -> AudioProxy | None:
    """Mopidy's audio output. Asking it for the position does not involve core."""
    # Finds subclasses too; Audio itself is only the interface.
    refs = pykka.ActorRegistry.get_by_class(cast(type[pykka.Actor], Audio))
    return cast(AudioProxy, refs[0].proxy()) if refs else None


@dataclass(frozen=True)
class Library:
    """A backend's library and playlists. Calls to them must go through its lane."""

    schemes: tuple[str, ...]
    name: str  # Of the root directory, else the first scheme.
    methods: frozenset[str]  # Those that the backend overrides.
    backend: BackendProxy
    root: str | None = None  # The URI of its root directory.
    playlist_methods: frozenset[str] = frozenset()  # Those that it overrides.
    has_songs: bool = True  # Whether there is a library at all.

    @property
    def calls(self) -> LibraryProviderProxy:
        return self.backend.library

    @property
    def playlists(self) -> PlaylistsProviderProxy:
        return self.backend.playlists


def find_backends() -> list[BackendProxy]:
    # Finds subclasses too; Backend itself is only the interface.
    refs = pykka.ActorRegistry.get_by_class(cast(type[pykka.Actor], Backend))
    return [cast(BackendProxy, ref.proxy()) for ref in refs]


def overridden(provider: object, base: type, names: tuple[str, ...]) -> frozenset[str]:
    """Those of the methods that the provider has of its own."""
    return frozenset(
        name
        for name in names
        if provider is not None
        and getattr(type(provider), name) is not getattr(base, name)
    )


def describe_library(backend: BackendProxy) -> MopidyFuture[Library | None]:
    """What the backend's library and playlists can do, or None if it has neither."""
    # The proxy cannot return a provider itself, only call into it.
    library, playlists = (
        backend.actor_ref.ask(ProxyGetAttr(attr_path=(name,)), block=False)
        for name in ("library", "playlists")
    )

    def describe(answers: Any) -> Library | None:
        schemes, library, playlists = answers
        if (library is None and playlists is None) or not schemes:
            return None
        root = None if library is None else library.root_directory
        return Library(
            schemes=tuple(schemes),
            name=(root and root.name) or schemes[0],
            methods=overridden(library, LibraryProvider, METHODS),
            backend=backend,
            root=root.uri if root else None,
            playlist_methods=overridden(playlists, PlaylistsProvider, PLAYLIST_METHODS),
            has_songs=library is not None,
        )

    return backend.uri_schemes.join(library, playlists).map(describe)


def let_others_finish(backend: BackendProxy) -> MopidyFuture[bool]:
    """Pause once if the backend was busy, so that core can use it next."""
    asked = time.monotonic()

    def pause(answer: bool) -> bool:  # Runs in the lane's thread.
        if time.monotonic() - asked > QUIET:
            time.sleep(PAUSE)
        return answer

    return backend.ping().map(pause)


# The entry that the lane's last `switched` led away from, if the new song was not
# there in time. Until it is, core names the old one, also as paused.
_unfinished = threading.local()


def is_leaving(current: TracklistId | None) -> bool:
    """Whether our last change of songs still waits for the new one.

    Only for a `follow` of `then`: each lane's thread knows its own changes.
    """
    return current is not None and getattr(_unfinished, "left", None) == current


def forget_change(current: TracklistId | None = None) -> None:
    """Somebody has paused, or `current` is what core names now."""
    if not is_leaving(current):
        _unfinished.left = None


def switched(
    core: CoreProxy, change: MopidyFuture[None], left: TracklistId | None
) -> MopidyFuture[None]:
    """The change to another song, answered only when Mopidy names that song.

    Or the next command of the lane would still take `left` for the current one.
    Only for a change that leads away from `left`: otherwise this waits in vain.
    """

    def wait(_: None) -> None:  # Runs in the lane's thread.
        _unfinished.left = left
        deadline = time.monotonic() + SWITCH_LIMIT
        # None until the new song is there, if `left` has been removed.
        while core.playback.get_current_tlid().get() in (None, left):
            if time.monotonic() > deadline:
                return
            time.sleep(SWITCH_POLL)
        _unfinished.left = None

    return change.map(wait)


def then[T, U](
    first: MopidyFuture[T], follow: Callable[[T], MopidyFuture[U] | U]
) -> MopidyFuture[U]:
    """A call and what follows from its answer, as one lane call.

    `follow` runs in the lane's thread. It returns the next call or the result.
    """

    def run(answer: T) -> U:
        result = follow(answer)
        return result.get() if isinstance(result, pykka.Future) else result

    return first.map(run)


def or_undo[T, U](
    call: Callable[[], MopidyFuture[T]], undo: Callable[[], MopidyFuture[U]]
) -> T:
    """For a `follow` of `then`: the answer of `call`.

    If `call` raises, `undo` is called and waited for before the error goes on.
    """
    try:
        return call().get()
    except Exception:
        try:
            undo().get()
        except Exception as error:
            logger.warning("Mopidy Coffee: could not undo a failed change: %r", error)
        raise


def in_turn[T](
    sends: Sequence[Callable[[], MopidyFuture[T]]],
) -> MopidyFuture[list[T]]:
    """Several messages in one lane call, each sent after the previous answer."""
    first, *rest = sends
    return first().map(lambda answer: [answer, *(send().get() for send in rest)])
