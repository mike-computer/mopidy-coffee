"""The bridge against a real Core and real actors, which is where threads matter."""

import asyncio
import threading
import time
from collections.abc import Generator
from typing import ClassVar
from unittest import mock

import pykka
import pytest
from mopidy import backend
from mopidy.models import Ref, SearchResult, Track
from mopidy.types import Uri, UriScheme

from mopidy_coffee import bridge
from mopidy_coffee.bridge import (
    ActorLane,
    MopidyTimeout,
    describe_library,
    find_backends,
    in_turn,
    let_others_finish,
    then,
)

from .fakes import LIMIT, FakeMopidy, in_event_loop, running_mopidy


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


async def until_reached(mopidy: FakeMopidy) -> None:
    await asyncio.to_thread(mopidy.controls.search_gate.wait_until_reached)


def search(mopidy: FakeMopidy, text: str):
    return lambda: mopidy.backend.library.search({"any": [text]})


@in_event_loop
async def test_a_result_arrives_within_the_timeout(mopidy: FakeMopidy) -> None:
    mopidy.add("fake:1")

    length = await ActorLane("core").call(mopidy.core.tracklist.get_length, max_wait=5)

    assert length == 1


@in_event_loop
async def test_several_calls_are_sent_as_one(mopidy: FakeMopidy) -> None:
    tracklist = mopidy.core.tracklist

    values = await ActorLane("core").call(
        lambda: tracklist.get_repeat().join(tracklist.get_length()), max_wait=5
    )

    assert values == [False, 0]


@in_event_loop
async def test_a_result_and_a_further_call_follow_an_answer(
    mopidy: FakeMopidy,
) -> None:
    mopidy.add("fake:1")
    tracklist = mopidy.core.tracklist
    lane = ActorLane("core")

    doubled = await lane.call(
        lambda: then(tracklist.get_length(), lambda length: length * 2), max_wait=5
    )
    version = await lane.call(
        lambda: then(tracklist.get_length(), lambda _: tracklist.get_version()),
        max_wait=5,
    )

    assert doubled == 2
    assert version == tracklist.get_version().get(timeout=LIMIT)


@in_event_loop
async def test_an_error_raised_by_mopidy_reaches_the_caller(
    mopidy: FakeMopidy,
) -> None:
    lane = ActorLane("backend")

    with pytest.raises(LookupError, match="fail"):
        await lane.call(search(mopidy, "fail"), max_wait=5)

    mopidy.backend.actor_ref.stop()
    with pytest.raises(pykka.ActorDeadError):
        await lane.call(search(mopidy, "x"), max_wait=5)


@in_event_loop
async def test_a_timeout_error_raised_by_mopidy_is_not_taken_for_ours() -> None:
    def send() -> pykka.Future[None]:
        raise TimeoutError("the backend's own")

    with pytest.raises(TimeoutError, match="the backend's own"):
        await ActorLane("backend").call(send, max_wait=5)


@in_event_loop
async def test_a_call_that_was_sent_times_out_as_sent(mopidy: FakeMopidy) -> None:
    mopidy.controls.search_gate.close()

    with pytest.raises(MopidyTimeout) as error:
        await ActorLane("backend").call(search(mopidy, "slow"), max_wait=0.05)

    assert error.value.sent is True


@in_event_loop
async def test_an_actor_stays_occupied_after_a_timeout(mopidy: FakeMopidy) -> None:
    lane = ActorLane("backend")
    mopidy.controls.search_gate.close()
    with pytest.raises(MopidyTimeout):
        await lane.call(search(mopidy, "slow"), max_wait=0.05)

    second = asyncio.create_task(lane.call(search(mopidy, "second"), max_wait=5))
    await asyncio.sleep(0)  # Let it start.
    # Sent past the lane, this reaches the backend's mailbox after anything the
    # lane has sent by now.
    direct = mopidy.backend.library.search({"any": ["direct"]})
    mopidy.controls.search_gate.open()

    result = await second
    assert result is not None
    assert result.uri == "fake:search:second"
    direct.get(timeout=5)
    assert mopidy.controls.searches == ["slow", "direct", "second"]


@in_event_loop
async def test_a_call_that_times_out_before_it_was_sent_never_happens(
    mopidy: FakeMopidy,
) -> None:
    lane = ActorLane("backend")
    mopidy.controls.search_gate.close()
    first = asyncio.create_task(lane.call(search(mopidy, "slow"), max_wait=5))
    await until_reached(mopidy)

    with pytest.raises(MopidyTimeout) as error:
        await lane.call(search(mopidy, "second"), max_wait=0.05)
    mopidy.controls.search_gate.open()
    await first
    await lane.call(search(mopidy, "third"), max_wait=5)

    assert error.value.sent is False
    assert mopidy.controls.searches == ["slow", "third"]


@in_event_loop
async def test_a_call_cancelled_before_it_was_sent_never_happens(
    mopidy: FakeMopidy,
) -> None:
    lane = ActorLane("backend")
    mopidy.controls.search_gate.close()
    first = asyncio.create_task(lane.call(search(mopidy, "slow"), max_wait=5))
    await until_reached(mopidy)

    second = asyncio.create_task(lane.call(search(mopidy, "second"), max_wait=5))
    await asyncio.sleep(0)  # Let it start.
    second.cancel()
    with pytest.raises(asyncio.CancelledError):
        await second
    mopidy.controls.search_gate.open()
    await first
    await lane.call(search(mopidy, "third"), max_wait=5)

    assert mopidy.controls.searches == ["slow", "third"]


@in_event_loop
async def test_a_stuck_backend_delays_neither_core_nor_other_backends(
    mopidy: FakeMopidy,
) -> None:
    stuck, other, core = ActorLane("stuck"), ActorLane("other"), ActorLane("core")
    mopidy.controls.search_gate.close()
    waiting = [
        asyncio.create_task(stuck.call(search(mopidy, f"slow {n}"), max_wait=5))
        for n in range(5)
    ]
    await until_reached(mopidy)

    result = await other.call(
        lambda: mopidy.other_backend.library.search({"any": ["x"]}), max_wait=5
    )
    assert result is not None
    assert result.uri == "fake:search:x"
    assert await core.call(mopidy.core.tracklist.get_length, max_wait=5) == 0

    assert not any(task.done() for task in waiting)
    names = [thread.name for thread in threading.enumerate()]
    assert len([name for name in names if name.startswith("coffee-stuck")]) == 1
    mopidy.controls.search_gate.open()
    await asyncio.gather(*waiting)


@in_event_loop
async def test_a_call_without_a_timeout_waits_until_the_actor_answers(
    mopidy: FakeMopidy,
) -> None:
    mopidy.controls.search_gate.close()
    call = asyncio.create_task(
        ActorLane("backend").call(search(mopidy, "slow"), max_wait=None)
    )
    await until_reached(mopidy)
    done, _ = await asyncio.wait([call], timeout=0.05)
    assert not done

    mopidy.controls.search_gate.open()
    result = await call

    assert result is not None
    assert result.uri == "fake:search:slow"


class OnlySearch(backend.LibraryProvider):
    root_directory = Ref.directory(uri=Uri("only-search:root"), name="Searchable")

    def search(self, query, uris=None, exact=False) -> SearchResult:
        return SearchResult()


class OnlyLookup(backend.LibraryProvider):
    def lookup(self, uri: Uri) -> list[Track]:
        return []


class NoLibrary(backend.BackendActor):
    uri_schemes: ClassVar = [UriScheme("nothing")]


def test_a_library_is_described_by_the_methods_it_overrides() -> None:
    libraries = {"only-search": OnlySearch, "only-lookup": OnlyLookup}
    with running_mopidy(libraries=libraries) as mopidy:
        NoLibrary.start()
        found = [
            describe_library(proxy).get(timeout=LIMIT) for proxy in find_backends()
        ]
        described = {library.schemes[0]: library for library in found if library}
        searching = mopidy.library_backends["only-search"]

        assert found.count(None) == 1
        assert set(described) == {"fake", "other", "only-search", "only-lookup"}
        assert described["only-search"].methods == {"search"}
        assert described["only-search"].name == "Searchable"
        assert described["only-search"].backend.actor_ref == searching.actor_ref
        assert described["only-lookup"].methods == {"lookup"}
        assert described["only-lookup"].name == "only-lookup"
        result = described["only-search"].calls.search({"any": ["x"]})
        assert result.get(timeout=LIMIT) == SearchResult()


@in_event_loop
async def test_messages_sent_in_turn_never_queue_up(mopidy: FakeMopidy) -> None:
    mopidy.controls.search_gate.close()
    sends = [search(mopidy, "slow"), search(mopidy, "second")]
    both = asyncio.create_task(
        ActorLane("backend").call(lambda: in_turn(sends), max_wait=5)
    )
    await until_reached(mopidy)
    # Sent while the first is being answered, this overtakes the second.
    direct = mopidy.backend.library.search({"any": ["direct"]})
    mopidy.controls.search_gate.open()

    results = await both
    direct.get(timeout=LIMIT)

    assert [result.uri for result in results if result] == [
        "fake:search:slow",
        "fake:search:second",
    ]
    assert mopidy.controls.searches == ["slow", "direct", "second"]


@pytest.mark.parametrize(("quiet", "paused"), [(-1.0, True), (60.0, False)])
def test_only_a_backend_that_was_busy_is_given_a_pause(
    mopidy: FakeMopidy, quiet: float, paused: bool
) -> None:
    with (
        mock.patch.object(bridge, "QUIET", quiet),
        mock.patch.object(bridge, "PAUSE", 0.2),
    ):
        asked = time.monotonic()
        assert let_others_finish(mopidy.backend).get(timeout=LIMIT) is True

    assert (time.monotonic() - asked >= 0.2) is paused
