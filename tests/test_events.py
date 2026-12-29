"""The push connection over HTTP, on Mopidy's real web server."""

import http.client
import threading
import time
from collections.abc import Callable, Generator
from pathlib import Path
from typing import Any
from unittest import mock

import pytest
from mopidy.models import Track
from mopidy.types import Uri

from mopidy_coffee import __version__, api, web
from mopidy_coffee.hub import StateHub, Subscription

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import EventStream, Server, running_server

SMALL_BUFFER = 4096


class ObservedHub(StateHub):
    """Reads often instead of waiting for events, and says when clients leave."""

    def __init__(self, *args: Any) -> None:
        super().__init__(*args, period=0.05)
        self._left = threading.Semaphore(0)
        observed.append(self)

    def unsubscribe(self, subscription: Subscription) -> None:
        super().unsubscribe(subscription)
        self._left.release()

    def wait_until_a_client_left(self) -> None:
        assert self._left.acquire(timeout=LIMIT)


observed: list[ObservedHub] = []


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


@pytest.fixture
def server(mopidy: FakeMopidy, tmp_path: Path) -> Generator[Server]:
    observed.clear()
    with (
        mock.patch.object(web, "StateHub", ObservedHub),
        running_server(mopidy.core, tmp_path) as running,
    ):
        yield running


def uris(message: dict[str, Any]) -> list[str]:
    return [entry["uri"] for entry in message["queue"]]


def test_a_new_client_gets_the_complete_state_first(
    mopidy: FakeMopidy, server: Server
) -> None:
    mopidy.add("fake:1", "fake:2")
    mopidy.play()
    with server.events() as first:
        known = first.state()
        while known["playback"]["state"] != "playing" or not known["queue"]:
            known |= first.next()

    with server.events() as client:
        headers = client.response.headers
        message = client.next()

    assert client.response.status == 200
    assert headers["Content-Type"] == "text/event-stream"
    assert headers["Cache-Control"] == "no-store"
    assert headers["X-Accel-Buffering"] == "no"
    assert message["type"] == "snapshot"
    assert message["version"] == __version__
    assert message["busy"] is False
    state = message["state"]
    assert set(state) == {"playback", "mixer", "options", "queue"}
    assert state["playback"]["current"]["uri"] == "fake:1"
    assert uris(state) == ["fake:1", "fake:2"]


def test_a_change_right_after_the_snapshot_is_not_missed(
    mopidy: FakeMopidy, server: Server
) -> None:
    with server.events() as client:
        client.state()
        mopidy.add("fake:1")

        assert uris(client.until("queue")) == ["fake:1"]


def test_a_reconnecting_client_gets_what_it_missed(
    mopidy: FakeMopidy, server: Server
) -> None:
    with server.events() as other:
        with server.events() as client:
            client.state()
            other.state()
        mopidy.add("fake:1")
        other.until("queue")

        with server.events() as client:
            message = client.next()

    assert message["type"] == "snapshot"
    assert uris(message["state"]) == ["fake:1"]


def test_two_clients_get_the_same_change(mopidy: FakeMopidy, server: Server) -> None:
    with server.events() as one, server.events() as two:
        one.state()
        two.state()
        mopidy.add("fake:1")

        assert one.until("queue") == two.until("queue")


def test_a_quiet_connection_gets_pings(server: Server) -> None:
    with mock.patch.object(api, "PING_AFTER", 0.05), server.events() as client:
        client.state()

        assert client.until("type") is not None
        assert client.next() == {"type": "ping"}
        assert client.next() == {"type": "ping"}


def test_a_client_that_leaves_is_forgotten(server: Server) -> None:
    with server.events() as staying:
        staying.state()
        with server.events() as leaving:
            leaving.state()
        observed[0].wait_until_a_client_left()

        assert observed[0].client_count == 1


def test_only_get_is_supported(server: Server) -> None:
    response = server.request("POST", "/api/events")

    assert response.status == 405
    assert response.json()["code"] == "method_not_allowed"


@pytest.fixture
def grow_queue(mopidy: FakeMopidy) -> Callable[[], int]:
    """Fill the queue with more JSON than the sockets can buffer."""
    name = "x" * 10_000

    def add(count: int = 1) -> int:
        for uri in (f"fake:{n}" for n in range(count)):
            mopidy.controls.tracks[uri] = Track(uri=Uri(uri), name=name)
        mopidy.add(*(f"fake:{n}" for n in range(count)))
        return mopidy.core.tracklist.get_length().get(timeout=LIMIT)

    assert add(1000) == 1000
    return add


def wait_for_length(client: EventStream, length: int) -> None:
    while len(client.until("queue")["queue"]) != length:
        pass


def test_a_slow_client_gets_only_the_latest_state(
    mopidy: FakeMopidy, grow_queue: Callable[[], int], server: Server
) -> None:
    with server.events() as fast:
        fast.state()
        with server.events(receive_buffer=SMALL_BUFFER) as slow:
            # It has read only the headers when the queue changes.
            for _ in range(40):
                length = grow_queue()
            wait_for_length(fast, length)

            assert len(slow.state()["queue"]) == 1000
            assert len(slow.next()["queue"]) == length
            mopidy.core.tracklist.set_repeat(True)
            assert set(slow.next()) == {"type", "options"}


def test_a_client_on_a_slow_connection_is_not_cut_off(
    grow_queue: Callable[[], int], server: Server
) -> None:
    with (
        mock.patch.object(api, "SEND_LIMIT", 1.5),
        server.events() as fast,
    ):
        fast.state()
        with server.events(receive_buffer=SMALL_BUFFER) as slow:
            length = grow_queue()
            wait_for_length(fast, length)
            time.sleep(1)  # Two thirds of the limit, as 20 of 30 seconds.

            assert len(slow.state()["queue"]) == 1000
            assert len(slow.next()["queue"]) == length


def test_a_client_that_stops_reading_is_disconnected(
    mopidy: FakeMopidy, grow_queue: Callable[[], int], server: Server
) -> None:
    with (
        mock.patch.object(api, "SEND_LIMIT", 0.5),
        server.events() as fast,
    ):
        fast.state()
        with server.events(receive_buffer=SMALL_BUFFER) as stuck:
            mopidy.core.tracklist.set_repeat(True)
            assert fast.until("options")["options"]["repeat"] is True
            assert observed[0].client_count == 2  # Not even noticed yet.

            observed[0].wait_until_a_client_left()
            assert observed[0].client_count == 1
            with pytest.raises((AssertionError, OSError, http.client.HTTPException)):
                stuck.state()

        length = grow_queue()
        wait_for_length(fast, length)
