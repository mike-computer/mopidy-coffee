"""How events reach the web server, whichever of the two starts first."""

import logging
from collections.abc import Callable, Generator
from contextlib import AbstractContextManager
from functools import partial
from pathlib import Path
from unittest import mock

import pykka
import pytest
from mopidy.types import Percentage

from mopidy_coffee import web
from mopidy_coffee.frontend import CoffeeFrontend
from mopidy_coffee.hub import StateHub

from .fakes import LIMIT, FakeMopidy, running_mopidy
from .mopidy_http import Server, running_server

type Serve = Callable[[], AbstractContextManager[Server]]


@pytest.fixture
def mopidy(monkeypatch: pytest.MonkeyPatch) -> Generator[FakeMopidy]:
    # As in a new process: no web server has been started yet.
    monkeypatch.setattr(CoffeeFrontend, "notify", None)
    # So rarely that only events can bring news.
    monkeypatch.setattr(web, "StateHub", partial(StateHub, period=60))
    with running_mopidy() as fake:
        yield fake


@pytest.fixture
def serve(mopidy: FakeMopidy, tmp_path: Path) -> Serve:
    return lambda: running_server(mopidy.core, tmp_path)


def start_listener(mopidy: FakeMopidy) -> pykka.ActorRef[CoffeeFrontend]:
    return CoffeeFrontend.start(config={}, core=mopidy.core)


def assert_live(mopidy: FakeMopidy, server: Server, known: str) -> None:
    """Check that a client has the known track, and gets one that is added."""
    with server.events() as client:
        queue = client.state()["queue"]
        while [entry["uri"] for entry in queue] != [known]:
            queue = client.until("queue")["queue"]

        mopidy.add("fake:new")
        queue = client.until("queue")["queue"]
        assert [entry["uri"] for entry in queue] == [known, "fake:new"]


def test_state_is_live_when_the_web_server_starts_first(
    mopidy: FakeMopidy, serve: Serve
) -> None:
    with serve() as server:
        mopidy.add("fake:between")
        start_listener(mopidy)

        assert_live(mopidy, server, "fake:between")


def test_state_is_live_when_the_listener_starts_first(
    mopidy: FakeMopidy, serve: Serve
) -> None:
    start_listener(mopidy)
    mopidy.add("fake:between")
    with serve() as server:
        assert_live(mopidy, server, "fake:between")


def test_every_kind_of_event_is_pushed(mopidy: FakeMopidy, serve: Serve) -> None:
    start_listener(mopidy)
    with serve() as server, server.events() as client:
        client.state()

        mopidy.core.mixer.set_volume(Percentage(12))
        assert client.until("mixer")["mixer"]["volume"] == 12
        mopidy.core.tracklist.set_repeat(True)
        assert client.until("options")["options"]["repeat"] is True
        mopidy.add("fake:1")
        assert len(client.until("queue")["queue"]) == 1
        mopidy.play()
        assert client.until("playback")["playback"]["state"] == "playing"


def test_the_listener_makes_everything_be_read_when_it_starts(
    mopidy: FakeMopidy, serve: Serve
) -> None:
    with serve() as server, server.events() as client:
        client.state()
        mopidy.add("fake:1")
        assert CoffeeFrontend.notify
        CoffeeFrontend.notify("tracklist_changed")
        client.until("queue")  # The first client's reads are over.
        mopidy.controls.volume = 12  # Without an event.

        start_listener(mopidy)

        assert client.until("mixer")["mixer"]["volume"] == 12


def test_changes_still_arrive_when_the_listener_has_stopped(
    mopidy: FakeMopidy, serve: Serve, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(web, "StateHub", partial(StateHub, period=0.05))
    listener = start_listener(mopidy)
    with serve() as server, server.events() as client:
        client.state()
        listener.stop(timeout=LIMIT)

        mopidy.core.tracklist.set_repeat(True)
        assert client.until("options")["options"]["repeat"] is True
        mopidy.add("fake:1")
        assert len(client.until("queue")["queue"]) == 1
        mopidy.play()
        assert client.until("playback")["playback"]["state"] == "playing"


def test_events_after_the_web_server_has_stopped_are_harmless(
    mopidy: FakeMopidy, serve: Serve, caplog: pytest.LogCaptureFixture
) -> None:
    listener = start_listener(mopidy)
    with serve():
        pass

    mopidy.add("fake:1")
    listener.proxy().on_event("tracklist_changed").get(timeout=LIMIT)

    assert listener.is_alive()
    assert [r for r in caplog.records if r.levelno >= logging.ERROR] == []


def test_a_failure_does_not_stop_the_listener(
    mopidy: FakeMopidy, caplog: pytest.LogCaptureFixture
) -> None:
    listener = start_listener(mopidy)
    with mock.patch.object(CoffeeFrontend, "notify", side_effect=RuntimeError):
        listener.proxy().on_event("tracklist_changed").get(timeout=LIMIT)

    assert listener.is_alive()
    assert "Mopidy Coffee" in caplog.text
