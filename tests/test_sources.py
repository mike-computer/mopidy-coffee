"""The queue and cache of each backend, on real actors and threads."""

import asyncio
import threading
import time
from collections.abc import Generator
from concurrent.futures import CancelledError
from functools import partial
from typing import Any
from unittest import mock

import pytest
from mopidy import backend
from mopidy.models import Ref, SearchResult, Track
from mopidy.types import Uri

from mopidy_coffee import bridge, sources
from mopidy_coffee.bridge import ActorLane, Library
from mopidy_coffee.results import Names
from mopidy_coffee.sources import (
    Cache,
    Source,
    SourceOverloaded,
    Sources,
    find_owner,
    weigh,
)

from .fakes import FakeMopidy, in_event_loop, running_mopidy


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


def found(text: str) -> tuple[SearchResult]:
    return (SearchResult(uri=Uri(f"fake:search:{text}")),)


async def fake_source(known: Sources | None = None) -> Source:
    known = known or Sources()
    known.start()
    return next(source for source in await known.ready() if source.id == "fake")


class Calls:
    """Searches through a source, and which of them were sent to the backend."""

    def __init__(self, source: Source) -> None:
        self.source = source
        self.sent: list[str] = []

    async def search(self, text: str) -> Any:
        def send() -> Any:
            self.sent.append(text)
            query = self.source.library.calls.search({"any": [text]})
            # The fake's result has no tracks, so it would not be worth keeping.
            return query.map(lambda result: (result,))

        return await self.source.ask(("search", text), send)

    async def nothing(self, text: str) -> Any:
        def send() -> Any:
            self.sent.append(text)
            query = self.source.library.calls.search({"any": [text]})
            return query.map(lambda result: result.tracks if result else ())

        return await self.source.ask(("search", text), send)


async def start(calls: Calls, *texts: str) -> list[asyncio.Task[Any]]:
    """Ask in this order, without waiting for the answers."""
    tasks = [asyncio.create_task(calls.search(text)) for text in texts]
    await asyncio.sleep(0)  # Each of them runs up to its first wait, in order.
    return tasks


async def busy(
    mopidy: FakeMopidy, calls: Calls, text: str = "slow"
) -> asyncio.Task[Any]:
    """Keep the backend busy with a slow search until the gate opens."""
    mopidy.controls.search_gate.close()
    [task] = await start(calls, text)
    await asyncio.to_thread(mopidy.controls.search_gate.wait_until_reached)
    return task


@in_event_loop
async def test_sessions_take_turns_at_a_busy_source(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    first = await busy(mopidy, calls)
    others = await start(calls, "second", "third")

    mopidy.controls.search_gate.open()
    await asyncio.gather(first, *others)

    assert mopidy.controls.searches == ["slow", "second", "third"]


@in_event_loop
async def test_too_much_waiting_work_is_refused(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    with mock.patch.object(sources, "MAX_WAITING", 2):
        first = await busy(mopidy, calls)
        waiting = await start(calls, "second", "third")

        with pytest.raises(SourceOverloaded, match="fake"):
            await calls.search("fourth")
        # Joining a call that already waits is no new work.
        waiting += await start(calls, "second")

        mopidy.controls.search_gate.open()
        await asyncio.gather(first, *waiting)

    assert mopidy.controls.searches == ["slow", "second", "third"]


@in_event_loop
async def test_identical_searches_share_one_call(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    first = await busy(mopidy, calls)
    both = [*await start(calls, "same"), *await start(calls, "same")]
    running = await start(calls, "slow")

    mopidy.controls.search_gate.open()

    assert await asyncio.gather(*both) == [found("same")] * 2
    assert await asyncio.gather(first, *running) == [found("slow")] * 2
    assert calls.sent == ["slow", "same"]


@in_event_loop
async def test_one_of_two_identical_searches_can_leave(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    first = await busy(mopidy, calls)
    [leaving, staying] = await start(calls, "same", "same")

    leaving.cancel()
    await asyncio.sleep(0)
    mopidy.controls.search_gate.open()

    assert await staying == found("same")
    await first
    assert leaving.cancelled()
    assert calls.sent == ["slow", "same"]


@in_event_loop
async def test_a_dropped_call_never_reaches_the_backend(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    first = await busy(mopidy, calls)
    [dropped] = await start(calls, "dropped")

    dropped.cancel()
    await asyncio.sleep(0)
    [next_one] = await start(calls, "next")
    mopidy.controls.search_gate.open()
    await asyncio.gather(first, next_one)

    assert calls.sent == ["slow", "next"]
    assert mopidy.controls.searches == ["slow", "next"]


@in_event_loop
async def test_failures_and_empty_answers_are_asked_for_again(
    mopidy: FakeMopidy,
) -> None:
    calls = Calls(await fake_source())

    for _ in range(2):
        with pytest.raises(LookupError):
            await calls.search("fail")
        assert await calls.nothing("empty") == ()

    assert calls.sent == ["fail", "empty", "fail", "empty"]


@in_event_loop
async def test_each_source_keeps_its_own_answers(mopidy: FakeMopidy) -> None:
    everyone = Sources()
    everyone.start()
    known = await everyone.ready()

    async def ask(source: Source) -> Any:
        query = source.library.calls.search
        return await source.ask(
            ("search", "x"),
            lambda: query({"any": ["x"]}).map(lambda _: (source.id,)),
        )

    assert [await ask(source) for source in known] == [("fake",), ("other",)]


@pytest.mark.parametrize("text", ["fail", "empty"])
@in_event_loop
async def test_a_caller_that_leaves_late_does_not_drop_the_next_call(
    mopidy: FakeMopidy, text: str
) -> None:
    """Of two who share a call that is not cached, the first asks again at once."""
    calls = Calls(await fake_source())
    ask = calls.search if text == "fail" else calls.nothing

    async def answer() -> Any:
        try:
            return await ask(text)
        except LookupError:
            return ()

    async def twice() -> Any:
        await answer()
        return await answer()

    first, second = asyncio.create_task(twice()), asyncio.create_task(answer())

    assert await asyncio.gather(first, second) == [(), ()]
    assert calls.sent == [text, text]


@in_event_loop
async def test_a_call_that_raises_a_cancellation_fails_only_itself() -> None:
    """The one of concurrent.futures, which asyncio takes for its own."""

    class Cancelling(backend.LibraryProvider):
        def search(self, query: Any, uris: Any = None, exact: bool = False) -> Any:
            if query["any"] == ["cancel"]:
                raise CancelledError

    with running_mopidy(libraries={"cancelling": Cancelling}):
        everyone = Sources()
        everyone.start()
        [source] = [s for s in await everyone.ready() if s.id == "cancelling"]
        calls = Calls(source)
        [first, second] = await start(calls, "cancel", "next")

        with pytest.raises(CancelledError):
            await first
        assert await second == (None,)
        assert await calls.search("later") == (None,)


@in_event_loop
async def test_a_retry_after_a_timeout_gets_the_late_answer(
    mopidy: FakeMopidy,
) -> None:
    calls = Calls(await fake_source())
    first = await busy(mopidy, calls)
    first.cancel()  # As the time limit does.
    await asyncio.wait([first])

    mopidy.controls.search_gate.open()
    await calls.search("after")  # Comes after the late answer.

    assert await calls.search("slow") == found("slow")
    assert calls.sent == ["slow", "after"]


@in_event_loop
async def test_old_and_excess_answers_are_forgotten(mopidy: FakeMopidy) -> None:
    now = [0.0]
    with mock.patch.object(sources, "CACHE_SIZE", 2):
        calls = Calls(await fake_source(Sources(timer=lambda: now[0])))
    await calls.search("a")
    now[0] = 299
    await calls.search("a")
    assert calls.sent == ["a"]
    now[0] = 301
    await calls.search("a")
    assert calls.sent == ["a", "a"]

    await calls.search("b")
    await calls.search("c")  # "a" has to make room.
    await calls.search("c")
    await calls.search("a")

    assert calls.sent == ["a", "a", "b", "c", "a"]


@in_event_loop
async def test_an_answer_larger_than_the_cache_is_still_given(
    mopidy: FakeMopidy,
) -> None:
    with mock.patch.object(sources, "CACHE_SIZE", 0):
        calls = Calls(await fake_source())

    assert await calls.search("a") == found("a")


def test_a_list_of_names_weighs_less_than_as_many_items() -> None:
    assert weigh(("a",) * 90) == 90
    assert weigh(Names([("a", "A")] * 90)) == 4
    assert weigh(()) == 0


@in_event_loop
async def test_a_backend_that_does_not_describe_itself_delays_only_the_first_search(
    mopidy: FakeMopidy,
) -> None:
    mopidy.controls.search_gate.close()
    mopidy.backend.library.search({"any": ["slow"]})
    late = asyncio.Event()

    def create(library: Library, lane: ActorLane, cache: Cache) -> Source:
        if library.schemes[0] == "fake":
            late.set()
        return Source(library, lane, cache)

    known = Sources()
    with (
        mock.patch.object(sources, "READY_LIMIT", 0.2),
        mock.patch.object(sources, "Source", create),
    ):
        known.start()
        assert [source.id for source in await known.ready()] == ["other"]

        mopidy.controls.search_gate.open()
        await late.wait()

    assert [source.id for source in await known.ready()] == ["fake", "other"]


@in_event_loop
async def test_the_owner_of_a_uri_is_found_by_its_scheme(mopidy: FakeMopidy) -> None:
    everyone = Sources()
    everyone.start()
    known = await everyone.ready()

    owner = find_owner(known, Uri("OTHER:track:1"))

    assert owner is not None
    assert (owner.id, owner.name) == ("other", "other")
    assert owner.can("browse", "search")
    assert not owner.can("browse")
    assert find_owner(known, Uri("AC:DC")) is None


@in_event_loop
async def test_playback_goes_before_waiting_searches(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    mopidy.add("fake:1")
    mopidy.controls.translate_delay = 0.05
    first = await busy(mopidy, calls, "slow 1")
    [second] = await start(calls, "slow 2")
    ref = mopidy.backend.actor_ref
    ask, core_waits = ref.ask, threading.Event()

    def watch(message: Any, **options: Any) -> Any:
        answer = ask(message, **options)  # Now it is in the backend's mailbox.
        if message.attr_path == ("playback", "change_track"):
            core_waits.set()
        return answer

    with mock.patch.object(ref, "ask", watch):
        playing = mopidy.core.playback.play()
        assert await asyncio.to_thread(core_waits.wait, 5)
    mopidy.controls.search_gate.open()

    await asyncio.to_thread(lambda: playing.get(timeout=5))
    await asyncio.gather(first, second)
    assert mopidy.controls.backend_calls == ["slow 1", "translate", "play", "slow 2"]


@in_event_loop
async def test_a_busy_backend_delays_a_search_by_a_bounded_number_of_calls() -> None:
    """Another client calls the backend again and again without a break."""
    lookups: list[str] = []
    before_search: list[int] = []

    class Busy(backend.LibraryProvider):
        def lookup(self, uri: Uri) -> list[Track]:
            lookups.append(uri)
            time.sleep(0.02)
            return []

        def search(self, query: Any, uris: Any = None, exact: bool = False) -> None:
            before_search.append(len(lookups))

    with running_mopidy(libraries={"busy": Busy}) as mopidy:
        other_client = mopidy.library_backends["busy"].library
        started, stop = threading.Event(), threading.Event()

        def keep_calling() -> None:
            while not stop.is_set():
                other_client.lookup(Uri("busy:track")).get(timeout=5)
                started.set()

        thread = threading.Thread(target=keep_calling)
        thread.start()
        try:
            everyone = Sources()
            everyone.start()
            [source] = [s for s in await everyone.ready() if s.id == "busy"]
            assert await asyncio.to_thread(started.wait, 5)
            with (
                mock.patch.object(bridge, "QUIET", 0),
                mock.patch.object(bridge, "PAUSE", 0),
            ):
                asked_after = len(lookups)
                await Calls(source).nothing("x")
        finally:
            stop.set()
            thread.join(timeout=5)

    assert before_search[0] - asked_after < 10


async def covers(calls: Calls, *texts: str) -> list[asyncio.Task[Any]]:
    """Ask in the background, without waiting for the answers."""

    def send(text: str) -> Any:
        calls.sent.append(text)
        query = calls.source.library.calls.search({"any": [text]})
        return query.map(lambda result: (result,))

    tasks = [
        asyncio.create_task(
            calls.source.ask(("images", text), partial(send, text), background=True)
        )
        for text in texts
    ]
    await asyncio.sleep(0)  # Each of them runs up to its first wait, in order.
    return tasks


@in_event_loop
async def test_a_search_goes_before_waiting_covers(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    mopidy.controls.search_gate.close()
    [first] = await covers(calls, "slow")
    await asyncio.to_thread(mopidy.controls.search_gate.wait_until_reached)
    [second] = await covers(calls, "second batch")
    [search] = await start(calls, "search")

    mopidy.controls.search_gate.open()
    await asyncio.gather(first, second, search)

    assert calls.sent == ["slow", "search", "second batch"]


@in_event_loop
async def test_a_background_answer_is_not_kept(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())

    for _ in range(2):
        [answer] = await covers(calls, "a")
        assert await answer == found("a")

    assert calls.sent == ["a", "a"]


@in_event_loop
async def test_waiting_covers_are_not_refused(mopidy: FakeMopidy) -> None:
    calls = Calls(await fake_source())
    with mock.patch.object(sources, "MAX_WAITING", 2):
        first = await busy(mopidy, calls)
        waiting = await covers(calls, "a", "b", "c")
        # Nor do they take room from others.
        others = await start(calls, "d", "e")

        mopidy.controls.search_gate.open()
        await asyncio.gather(first, *waiting, *others)

    assert calls.sent == ["slow", "d", "e", "a", "b", "c"]


@in_event_loop
async def test_a_large_folder_leaves_other_answers_in_the_cache(
    mopidy: FakeMopidy,
) -> None:
    with mock.patch.object(sources, "CACHE_SIZE", 200):
        source = await fake_source()
    calls = Calls(source)
    await calls.search("first")
    refs = tuple(Ref.track(uri=Uri(f"fake:{n}"), name=str(n)) for n in range(200))

    def browse() -> Any:
        return source.library.calls.search({"any": ["folder"]}).map(lambda _: refs)

    await source.ask(("browse", "fake:root"), browse)
    await calls.search("first")

    assert calls.sent == ["first"]


@in_event_loop
async def test_a_fresh_answer_is_neither_taken_from_the_cache_nor_kept(
    mopidy: FakeMopidy,
) -> None:
    source = await fake_source()
    sent: list[bool] = []

    async def ask(*, fresh: bool) -> None:
        def send() -> Any:
            sent.append(fresh)
            query = source.library.calls.search({"any": ["mua"]})
            return query.map(lambda result: (result,))

        await source.ask(("search", "mua"), send, fresh=fresh)

    await ask(fresh=True)
    await ask(fresh=False)  # Nothing was kept.
    await ask(fresh=False)  # Now it is.
    await ask(fresh=True)  # And not taken.

    assert sent == [True, False, True]
