"""The hub on a real event loop, reading a real Core."""

import asyncio
import json
from collections.abc import Callable, Generator
from typing import Any

import pytest
from mopidy.models import Track
from mopidy.types import Uri

from mopidy_coffee.bridge import ActorLane, MopidyFuture
from mopidy_coffee.hub import StateHub

from .fakes import LIMIT, FakeMopidy, in_event_loop, running_mopidy


@pytest.fixture
def mopidy() -> Generator[FakeMopidy]:
    with running_mopidy() as fake:
        yield fake


def start_hub(mopidy: FakeMopidy, **options: Any) -> StateHub:
    hub = StateHub(mopidy.core, ActorLane("core"), **options)
    hub.start()
    return hub


class Client:
    def __init__(self, hub: StateHub) -> None:
        self.subscription = hub.subscribe()
        self.updates: list[dict[str, Any]] = []

    async def next(self) -> dict[str, Any]:
        text = await self.subscription.next_message(max_silence=LIMIT)
        assert text is not None
        message = json.loads(text)
        assert message["type"] != "ping"
        self.updates.append(message)
        return message

    async def until(self, name: str) -> dict[str, Any]:
        """The next message that contains the named section."""
        while name not in (message := await self.next()):
            pass
        return message

    async def state(self) -> dict[str, Any]:
        """The state of the next complete snapshot."""
        while not (state := (await self.until("state"))["state"]):
            pass
        self.updates.clear()
        return state


@in_event_loop
async def test_a_volume_change_is_pushed_without_the_queue(
    mopidy: FakeMopidy,
) -> None:
    hub = start_hub(mopidy)
    client = Client(hub)
    await client.state()

    mopidy.controls.volume = 65
    hub.on_core_event("volume_changed")

    assert await client.next() == {
        "type": "update",
        "mixer": {"volume": 65, "mute": False},
    }


@in_event_loop
async def test_a_changed_option_is_pushed_with_its_new_value(
    mopidy: FakeMopidy,
) -> None:
    hub = start_hub(mopidy)
    client = Client(hub)
    assert (await client.state())["options"]["repeat"] is False

    mopidy.core.tracklist.set_repeat(True)
    hub.on_core_event("options_changed")

    assert await client.next() == {
        "type": "update",
        "options": {"repeat": True, "random": False, "single": False, "consume": False},
    }


@in_event_loop
async def test_a_changed_queue_is_pushed(mopidy: FakeMopidy) -> None:
    hub = start_hub(mopidy)
    client = Client(hub)
    assert (await client.state())["queue"] == []

    [tlid] = mopidy.add("fake:1")
    hub.on_core_event("tracklist_changed")

    assert (await client.next())["queue"] == [
        {
            "tlid": tlid,
            "uri": "fake:1",
            "title": "fake:1",
            "artists": [],
            "album": None,
            "lengthMs": None,
        }
    ]


@in_event_loop
async def test_an_event_without_a_visible_change_is_not_pushed(
    mopidy: FakeMopidy,
) -> None:
    mopidy.add("fake:1")
    hub = start_hub(mopidy)
    client = Client(hub)
    await client.state()

    hub.on_core_event("options_changed")
    hub.on_core_event("tracklist_changed")
    hub.on_core_event("playback_state_changed")
    hub.on_core_event("playlists_loaded")
    # Read after the others, so anything they push comes first.
    mopidy.controls.volume = 65
    hub.on_core_event("volume_changed")

    assert set(await client.next()) == {"type", "mixer"}


@in_event_loop
async def test_an_empty_mopidy_has_a_valid_state() -> None:
    with running_mopidy(audio=False, mixer=False) as mopidy:
        state = await Client(start_hub(mopidy)).state()

    assert state == {
        "playback": {
            "state": "stopped",
            "current": None,
            "positionMs": 0,
            "streamTitle": None,
        },
        "mixer": {"volume": None, "mute": None},
        "options": {
            "repeat": False,
            "random": False,
            "single": False,
            "consume": False,
        },
        "queue": [],
    }


@in_event_loop
async def test_a_client_that_connects_while_core_is_blocked_gets_the_last_known_state(
    mopidy: FakeMopidy,
) -> None:
    mopidy.add("fake:1")
    hub = start_hub(mopidy)
    await Client(hub).state()
    mopidy.block_core()

    first = await Client(hub).next()

    assert first["type"] == "snapshot"
    assert [entry["uri"] for entry in first["state"]["queue"]] == ["fake:1"]


@in_event_loop
async def test_a_client_that_connects_before_any_state_is_known_is_told_to_wait(
    mopidy: FakeMopidy,
) -> None:
    mopidy.block_core()
    hub = start_hub(mopidy, read_timeout=0.05)
    client = Client(hub)

    first = await client.next()
    assert first["type"] == "snapshot"
    assert first["state"] is None
    assert await client.next() == {"type": "update", "busy": True}

    mopidy.unblock_core()
    assert set(await client.state()) == {"playback", "mixer", "options", "queue"}


@in_event_loop
async def test_clients_are_told_when_mopidy_is_busy_and_when_it_recovers(
    mopidy: FakeMopidy,
) -> None:
    hub = start_hub(mopidy, read_timeout=0.05)
    client = Client(hub)
    await client.state()

    mopidy.block_core()
    mopidy.core.tracklist.set_repeat(True)
    hub.on_core_event("options_changed")
    assert await client.next() == {"type": "update", "busy": True}

    mopidy.unblock_core()
    message = await client.next()
    assert message["busy"] is False
    assert message["options"]["repeat"] is True


@in_event_loop
async def test_a_mixer_that_is_always_too_slow_is_left_alone(
    mopidy: FakeMopidy,
) -> None:
    mopidy.controls.mixer_delay = 0.4
    hub = start_hub(mopidy, read_timeout=0.1)
    client = Client(hub)

    state = await client.state()
    assert state["mixer"] == {"volume": None, "mute": None}

    # Everything else goes on, and nothing asks the mixer again.
    mopidy.core.tracklist.set_repeat(True)
    hub.on_core_event("options_changed")
    assert (await client.until("options"))["options"]["repeat"] is True
    assert mopidy.controls.mixer_reads == 2

    # The next reason to read it does, and gets an answer this time.
    mopidy.controls.mixer_delay = 0
    hub.on_core_event("volume_changed")
    assert (await client.until("mixer"))["mixer"]["volume"] == 50

    # Too slow again: the last value stays.
    mopidy.controls.mixer_delay = 0.4
    mopidy.controls.volume = 80
    hub.on_core_event("volume_changed")
    assert (await client.until("busy"))["busy"] is True
    mopidy.core.tracklist.set_random(True)
    hub.on_core_event("options_changed")
    assert (await client.until("options"))["options"]["random"] is True
    assert (await Client(hub).state())["mixer"] == {"volume": 50, "mute": False}


class UnreliableLane(ActorLane):
    """Fails like an actor that raises, for as long as a test wants."""

    failing = False

    def __init__(self) -> None:
        super().__init__("core")
        self.called = asyncio.Event()

    async def call[T](self, send: Callable[[], MopidyFuture[T]], max_wait: float) -> T:
        self.called.set()
        if self.failing:
            raise LookupError("secret detail")
        return await super().call(send, max_wait)


@in_event_loop
async def test_a_failing_read_is_logged_once_until_it_succeeds(
    mopidy: FakeMopidy, caplog: pytest.LogCaptureFixture
) -> None:
    def messages() -> list[str]:
        return [
            record.getMessage()
            for record in caplog.records
            if record.name == "mopidy_coffee.hub"
        ]

    lane = UnreliableLane()
    hub = StateHub(mopidy.core, lane)
    hub.start()
    client = Client(hub)
    await client.state()

    lane.failing = True
    for _ in range(3):
        lane.called.clear()
        hub.on_core_event("volume_changed")
        await lane.called.wait()
    assert len(messages()) == 1
    assert "Mopidy Coffee" in messages()[0]

    lane.failing = False
    mopidy.controls.volume = 65
    hub.on_core_event("volume_changed")
    assert (await client.next())["mixer"]["volume"] == 65

    lane.failing = True
    lane.called.clear()
    hub.on_core_event("volume_changed")
    await lane.called.wait()
    assert len(messages()) == 2


@in_event_loop
async def test_a_track_without_metadata_is_pushed_with_a_title(
    mopidy: FakeMopidy,
) -> None:
    mopidy.controls.tracks["fake:a/b"] = Track(uri=Uri("fake:a/b"))
    mopidy.add("fake:a/b")

    state = await Client(start_hub(mopidy)).state()

    assert state["queue"][0]["title"] == "b"
