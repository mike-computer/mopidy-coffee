"""The hub on a real event loop, reading a real Core."""

import asyncio
import json
from collections.abc import Callable, Generator
from typing import Any

import pytest
from mopidy.models import Album, Artist, Track
from mopidy.types import DurationMs, TracklistId, Uri

from mopidy_coffee.bookmark import Bookmark, leave_silent
from mopidy_coffee.bridge import ActorLane, MopidyFuture, MopidyTimeout
from mopidy_coffee.hub import StateHub
from mopidy_coffee.player_api import go_play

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


class CountingLane(ActorLane):
    """Says when a number of reads have timed out."""

    def __init__(self, timeouts: int) -> None:
        super().__init__("core")
        self._timeouts_left = timeouts
        self.timed_out = asyncio.Event()

    async def call[T](
        self, send: Callable[[], MopidyFuture[T]], max_wait: float | None
    ) -> T:
        try:
            return await super().call(send, max_wait)
        except MopidyTimeout:
            self._timeouts_left -= 1
            if self._timeouts_left == 0:
                self.timed_out.set()
            raise


@in_event_loop
async def test_a_mixer_read_that_never_reached_core_does_not_count_against_it(
    mopidy: FakeMopidy,
) -> None:
    mopidy.block_core()
    # Enough for the mixer to have had its turn more than twice.
    lane = CountingLane(timeouts=12)
    hub = StateHub(mopidy.core, lane, read_timeout=0.05)
    hub.start()
    client = Client(hub)
    await asyncio.wait_for(lane.timed_out.wait(), LIMIT)

    mopidy.unblock_core()

    assert (await client.state())["mixer"] == {"volume": 50, "mute": False}


class UnreliableLane(ActorLane):
    """Fails like an actor that raises, for as long as a test wants."""

    failing = False

    def __init__(self) -> None:
        super().__init__("core")
        self.called = asyncio.Event()

    async def call[T](
        self, send: Callable[[], MopidyFuture[T]], max_wait: float | None
    ) -> T:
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


@in_event_loop
async def test_a_song_with_addresses_sends_them(mopidy: FakeMopidy) -> None:
    mopidy.controls.tracks["fake:1"] = Track(
        uri=Uri("fake:1"),
        album=Album(uri=Uri("fake:album:1"), name="Record"),
        artists=frozenset(
            [Artist(uri=Uri("fake:artist:z"), name="Zed"), Artist(name="Abba")]
        ),
    )
    mopidy.add("fake:1")

    [queued] = (await Client(start_hub(mopidy)).state())["queue"]

    assert queued["albumUri"] == "fake:album:1"
    assert queued["artistUris"] == [None, "fake:artist:z"]


@in_event_loop
async def test_a_song_without_addresses_is_sent_as_before(mopidy: FakeMopidy) -> None:
    mopidy.controls.tracks["fake:1"] = Track(
        uri=Uri("fake:1"),
        album=Album(name="Record"),
        artists=frozenset([Artist(name="Abba")]),
    )
    mopidy.add("fake:1")

    [queued] = (await Client(start_hub(mopidy)).state())["queue"]

    assert set(queued) == {"tlid", "uri", "title", "artists", "album", "lengthMs"}


class Clock:
    """Stands still, so that a test decides how much time has passed."""

    now = 1000.0

    def __call__(self) -> float:
        return self.now


async def play(
    mopidy: FakeMopidy, **options: Any
) -> tuple[StateHub, Client, Clock, Callable[[float, float], None]]:
    """Play a track of 100 seconds, with a client that already knows it."""
    uri = Uri("fake:song")
    mopidy.controls.tracks[uri] = Track(uri=uri, length=DurationMs(100_000))
    mopidy.add(uri)
    mopidy.play()
    clock = Clock()
    hub = start_hub(mopidy, clock=clock, **options)
    client = Client(hub)
    playback = (await client.state())["playback"]
    assert playback["state"] == "playing"
    assert playback["positionMs"] == 0
    await nothing_new(mopidy, hub, client)

    def advance(seconds: float, audio_seconds: float) -> None:
        clock.now += seconds
        mopidy.controls.position_ms += round(audio_seconds * 1000)

    return hub, client, clock, advance


async def nothing_new(mopidy: FakeMopidy, hub: StateHub, client: Client) -> None:
    """Check that the reads requested so far push nothing about the playback."""
    client.updates.clear()
    assert mopidy.controls.volume is not None
    mopidy.controls.volume += 1
    hub.on_core_event("volume_changed")
    volume = None
    while volume != mopidy.controls.volume:
        volume = (await client.until("mixer"))["mixer"]["volume"]
    assert not any("playback" in update for update in client.updates)


@in_event_loop
async def test_a_late_client_gets_the_current_position(mopidy: FakeMopidy) -> None:
    hub, _, _, advance = await play(mopidy)

    advance(30, 30)
    assert (await Client(hub).state())["playback"]["positionMs"] == 30_000

    advance(200, 0)
    assert (await Client(hub).state())["playback"]["positionMs"] == 100_000


@in_event_loop
async def test_a_small_seek_is_pushed(mopidy: FakeMopidy) -> None:
    hub, client, _, _ = await play(mopidy)
    mopidy.core.playback.pause().get(timeout=LIMIT)
    mopidy.controls.position_ms = 20_000
    hub.on_core_event("seeked")
    assert (await client.next())["playback"]["positionMs"] == 20_000

    mopidy.controls.position_ms = 21_000
    hub.on_core_event("seeked")

    assert (await client.next())["playback"]["positionMs"] == 21_000


@in_event_loop
async def test_a_short_seek_on_a_paused_song_is_pushed(
    mopidy: FakeMopidy,
) -> None:
    # One arrow step from 10.8 s goes to 11 s; unpushed, the slider falls back.
    hub, client, _, _ = await play(mopidy)
    mopidy.core.playback.pause().get(timeout=LIMIT)
    mopidy.controls.position_ms = 20_800
    hub.on_core_event("seeked")
    assert (await client.next())["playback"]["positionMs"] == 20_800

    mopidy.controls.position_ms = 21_000
    hub.on_core_event("seeked")

    assert (await client.next())["playback"]["positionMs"] == 21_000


@in_event_loop
async def test_a_position_that_drifted_while_buffering_is_corrected(
    mopidy: FakeMopidy,
) -> None:
    hub, client, _, advance = await play(mopidy)

    advance(10, 7)
    hub.poll()

    assert (await client.next())["playback"]["positionMs"] == 7_000


@in_event_loop
async def test_a_steady_position_is_not_pushed_again(mopidy: FakeMopidy) -> None:
    hub, client, _, advance = await play(mopidy)

    advance(10, 10)
    hub.poll()

    await nothing_new(mopidy, hub, client)


@in_event_loop
async def test_small_drifts_that_add_up_are_corrected(mopidy: FakeMopidy) -> None:
    hub, client, _, advance = await play(mopidy)

    for _ in range(2):
        advance(5, 4.6)
        hub.poll()
        await nothing_new(mopidy, hub, client)
    advance(5, 4.6)
    hub.poll()

    assert (await client.next())["playback"]["positionMs"] == 13_800


@in_event_loop
async def test_a_failed_position_query_does_not_move_the_position(
    mopidy: FakeMopidy,
) -> None:
    hub, client, _, advance = await play(mopidy)
    advance(60, 60)
    hub.on_core_event("seeked")
    await nothing_new(mopidy, hub, client)

    mopidy.controls.position_ms = 0
    advance(5, 0)
    hub.poll()

    await nothing_new(mopidy, hub, client)
    assert (await Client(hub).state())["playback"]["positionMs"] == 65_000


@in_event_loop
async def test_a_restarted_track_starts_at_zero(mopidy: FakeMopidy) -> None:
    hub, client, _, advance = await play(mopidy)
    advance(60, 60)
    hub.poll()
    await nothing_new(mopidy, hub, client)

    mopidy.controls.position_ms = 0
    hub.on_core_event("track_playback_started")

    assert (await client.next())["playback"]["positionMs"] == 0


@in_event_loop
async def test_the_position_keeps_running_without_an_answer_from_audio(
    mopidy: FakeMopidy,
) -> None:
    hub, client, _, advance = await play(mopidy, position_timeout=0.05)
    mopidy.controls.audio_gate.close()

    advance(5, 0)
    hub.on_core_event("seeked")

    await nothing_new(mopidy, hub, client)
    assert (await Client(hub).state())["playback"]["positionMs"] == 5_000


@in_event_loop
async def test_a_broken_audio_output_does_not_hide_other_changes(
    mopidy: FakeMopidy,
) -> None:
    hub, client, _, advance = await play(mopidy)
    mopidy.core.playback.pause().get(timeout=LIMIT)

    advance(5, -1)
    hub.on_core_event("playback_state_changed")

    playback = (await client.next())["playback"]
    assert playback["state"] == "paused"
    assert playback["positionMs"] == 5_000


@in_event_loop
async def test_a_stuck_audio_output_does_not_make_core_wait(
    mopidy: FakeMopidy,
) -> None:
    hub, client, _, _ = await play(mopidy, position_timeout=0.05)
    reads = mopidy.controls.mixer_reads
    mopidy.controls.audio_gate.close()
    mopidy.controls.mixer_gate.close()

    # The options are read after the playback, whose position is stuck.
    mopidy.core.tracklist.set_repeat(True)
    hub.poll()
    assert (await client.next())["options"]["repeat"] is True

    assert mopidy.core.tracklist.get_length().get(timeout=1) == 1
    assert mopidy.controls.mixer_reads == reads


@in_event_loop
async def test_the_first_client_gets_the_current_volume(mopidy: FakeMopidy) -> None:
    hub = start_hub(mopidy)
    client = Client(hub)
    await client.state()
    await nothing_new(mopidy, hub, client)
    client.subscription.close()

    mopidy.controls.volume = 33  # Without an event.
    client = Client(hub)

    volume = (await client.state())["mixer"]["volume"]
    while volume != 33:
        volume = (await client.until("mixer"))["mixer"]["volume"]


@in_event_loop
async def test_the_state_is_read_periodically_while_a_client_is_connected(
    mopidy: FakeMopidy,
) -> None:
    client = Client(start_hub(mopidy, period=0.02))
    await client.state()

    # Without an event, and after the reads that a first client causes.
    for repeat in (True, False, True):
        mopidy.core.tracklist.set_repeat(repeat)
        assert (await client.until("options"))["options"]["repeat"] is repeat


@in_event_loop
async def test_nothing_is_read_periodically_after_the_last_client_has_left(
    mopidy: FakeMopidy,
) -> None:
    lane = UnreliableLane()
    hub = StateHub(mopidy.core, lane, period=0.02)
    hub.start()
    client = Client(hub)
    await client.state()
    lane.called.clear()
    await asyncio.wait_for(lane.called.wait(), LIMIT)

    client.subscription.close()

    async def until_quiet() -> None:
        """Wait for a silence of many periods, after the reads under way."""
        while True:
            lane.called.clear()
            try:
                await asyncio.wait_for(lane.called.wait(), 0.5)
            except TimeoutError:
                return

    await asyncio.wait_for(until_quiet(), 3)


@in_event_loop
async def test_reading_the_position_does_not_wait_for_a_busy_backend(
    mopidy: FakeMopidy,
) -> None:
    hub, client, _, advance = await play(mopidy)
    mopidy.controls.search_gate.close()
    search = mopidy.backend.library.search({"any": ["slow"]})
    mopidy.controls.search_gate.wait_until_reached()

    advance(0, 42)
    hub.on_core_event("seeked")

    assert (await client.next())["playback"]["positionMs"] == 42_000
    assert mopidy.core.tracklist.get_length().get(timeout=1) == 1
    mopidy.controls.search_gate.open()
    search.get(timeout=LIMIT)


@in_event_loop
async def test_a_stopped_player_keeps_its_current_track(mopidy: FakeMopidy) -> None:
    hub, client, _, advance = await play(mopidy)
    advance(30, 30)

    mopidy.core.playback.stop().get(timeout=LIMIT)
    hub.on_core_event("playback_state_changed")

    playback = (await client.next())["playback"]
    assert playback["state"] == "stopped"
    assert playback["current"]["uri"] == "fake:song"
    assert playback["positionMs"] == 0


@pytest.mark.parametrize(
    ("position", "ending"), [(93_000, False), (94_001, True), (99_999, True)]
)
def test_a_song_is_ending_in_its_last_seconds(position: int, ending: bool) -> None:
    @in_event_loop
    async def check() -> None:
        with running_mopidy() as mopidy:
            hub, _, _, advance = await play(mopidy)
            assert not hub.is_ending()

            # Nothing is read again: the position runs on with the clock.
            advance(position / 1000, position / 1000)

            assert hub.is_ending() is ending

    check()


@in_event_loop
async def test_a_paused_song_ends_only_near_its_end(mopidy: FakeMopidy) -> None:
    hub, client, clock, advance = await play(mopidy)
    advance(95, 95)
    mopidy.core.playback.pause().get(timeout=LIMIT)
    hub.on_core_event("playback_state_changed")
    await client.until("playback")

    clock.now += 60

    assert hub.is_ending()


@in_event_loop
async def test_a_stopped_song_is_not_ending(mopidy: FakeMopidy) -> None:
    hub, client, _, advance = await play(mopidy)
    advance(95, 95)
    mopidy.core.playback.stop().get(timeout=LIMIT)
    hub.on_core_event("playback_state_changed")
    await client.until("playback")

    assert not hub.is_ending()


@in_event_loop
async def test_a_song_without_a_length_is_never_ending(mopidy: FakeMopidy) -> None:
    mopidy.add("fake:endless")
    mopidy.play()
    clock = Clock()
    hub = start_hub(mopidy, clock=clock)
    await Client(hub).state()

    clock.now += 10_000

    assert not hub.is_ending()


@pytest.mark.parametrize("state", ["playing", "paused"])
def test_mopidy_says_it_plays_but_has_no_song(state: str) -> None:
    @in_event_loop
    async def check() -> None:
        with running_mopidy() as mopidy:
            hub, client, _, advance = await play(mopidy)
            mopidy.add("fake:next", "fake:after")
            hub.on_core_event("tracklist_changed")
            await client.until("queue")
            # The queue comes first: its playback read must not see the pause.
            await nothing_new(mopidy, hub, client)
            if state == "paused":
                mopidy.core.playback.pause().get(timeout=LIMIT)
                hub.on_core_event("playback_state_changed")
                await client.until("playback")
            advance(30, 30)

            # As another client does, which leaves Mopidy's state as it was.
            mopidy.core.tracklist.remove({"uri": [Uri("fake:song")]}).get(timeout=LIMIT)
            assert mopidy.core.playback.get_state().get(timeout=LIMIT) == state
            hub.on_core_event("tracklist_changed")

            playback = (await client.until("playback"))["playback"]
            assert playback["state"] == "stopped"
            assert playback["current"] is None
            assert playback["positionMs"] == 0

            # One press of play, which is what the page now offers.
            go_play(mopidy.core, Bookmark()).get(timeout=LIMIT)
            hub.on_core_event("track_playback_started")

            playback = (await client.until("playback"))["playback"]
            assert playback["state"] == "playing"
            assert playback["current"]["uri"] == "fake:next"

    check()


@in_event_loop
async def test_a_song_that_arrives_late_is_shown(mopidy: FakeMopidy) -> None:
    hub, client, _, _ = await play(mopidy)
    [coming] = mopidy.add("fake:next")
    mopidy.controls.holds_start = True
    mopidy.core.playback.play(tlid=TracklistId(coming)).get(timeout=LIMIT)
    mopidy.core.tracklist.remove({"uri": [Uri("fake:song")]}).get(timeout=LIMIT)
    hub.on_core_event("tracklist_changed")
    assert (await client.until("playback"))["playback"]["state"] == "stopped"

    mopidy.controls.holds_start = False
    mopidy.start_held_song()
    hub.on_core_event("track_playback_started")

    playback = (await client.until("playback"))["playback"]
    assert playback["state"] == "playing"
    assert playback["current"]["uri"] == "fake:next"


@in_event_loop
async def test_a_change_of_songs_does_not_show_stopped(mopidy: FakeMopidy) -> None:
    hub, client, _, _ = await play(mopidy)
    mopidy.add("fake:next")
    hub.on_core_event("tracklist_changed")
    await client.until("queue")
    mopidy.controls.holds_start = True

    mopidy.core.playback.next().get(timeout=LIMIT)
    for event in ("track_playback_ended", "playback_state_changed"):
        hub.on_core_event(event)

    await nothing_new(mopidy, hub, client)
    mopidy.controls.holds_start = False
    mopidy.start_held_song()
    hub.on_core_event("track_playback_started")
    playback = (await client.until("playback"))["playback"]
    assert (playback["state"], playback["current"]["uri"]) == ("playing", "fake:next")


@in_event_loop
async def test_the_queue_and_the_playback_change_together(mopidy: FakeMopidy) -> None:
    hub, client, _, _ = await play(mopidy)
    mopidy.add("fake:next")
    hub.on_core_event("tracklist_changed")
    await client.until("queue")

    # In consume mode, the song that has ended leaves the queue.
    mopidy.core.playback.next().get(timeout=LIMIT)
    mopidy.core.tracklist.remove({"uri": [Uri("fake:song")]}).get(timeout=LIMIT)
    hub.on_core_event("tracklist_changed")

    message = await client.until("queue")
    assert [entry["uri"] for entry in message["queue"]] == ["fake:next"]
    assert message["playback"]["current"]["uri"] == "fake:next"


class Silent:
    """A song that plays, although its stream has broken."""

    def __init__(self, mopidy: FakeMopidy, length: int | None = 100_000) -> None:
        self.mopidy = mopidy
        self.now = 0.0
        for name in ("fake:1", "fake:2"):
            mopidy.controls.tracks[name] = Track(
                uri=Uri(name), length=None if length is None else DurationMs(length)
            )
        mopidy.add("fake:1", "fake:2")
        mopidy.play()
        self.hub = start_hub(mopidy, period=0.01, silent=15, clock=lambda: self.now)

    async def sound(self) -> None:
        """The song is heard, and then its stream breaks."""
        self.mopidy.controls.position_ms = 7_000
        await asyncio.sleep(0.1)
        self.mopidy.controls.position_ms = 0

    def current(self) -> str | None:
        track = self.mopidy.core.playback.get_current_track().get(timeout=LIMIT)
        return None if track is None else track.uri

    async def wait(self, seconds: float) -> None:
        await asyncio.sleep(0.1)  # Some periods, with the old time.
        self.now += seconds
        await asyncio.sleep(0.1)


@pytest.mark.parametrize("page", ["none", "open", "closed since"])
@in_event_loop
async def test_a_song_that_breaks_off_is_left(mopidy: FakeMopidy, page: str) -> None:
    silent = Silent(mopidy)
    client = None if page == "none" else Client(silent.hub)
    if client and page == "closed since":
        await client.state()
        client.subscription.close()

    await silent.sound()
    await silent.wait(14)
    assert silent.current() == "fake:1"
    await silent.wait(2)
    assert silent.current() == "fake:2"

    # The last one as well: then the music has ended.
    await silent.sound()
    await silent.wait(16)
    assert silent.current() is None


@pytest.mark.parametrize(
    "why",
    ["it is heard", "it still loads", "paused", "a live stream", "no answer"],
)
@in_event_loop
async def test_a_song_is_not_left_without_a_reason(
    mopidy: FakeMopidy, why: str
) -> None:
    silent = Silent(mopidy, length=None if why == "a live stream" else 100_000)
    if why != "it still loads":
        await silent.sound()
    if why == "it is heard":
        mopidy.controls.position_ms = 7_000
    elif why == "paused":
        mopidy.core.playback.pause().get(timeout=LIMIT)
    elif why == "no answer":
        mopidy.controls.position_ms = -1

    await silent.wait(16)
    await silent.wait(16)

    assert silent.current() == "fake:1"


@in_event_loop
async def test_a_song_that_starts_over_after_the_last_page_was_closed_is_not_left(
    mopidy: FakeMopidy,
) -> None:
    silent = Silent(mopidy)
    client = Client(silent.hub)
    await client.state()
    await silent.sound()
    await silent.wait(1)  # Its position is 0, as right after a start.
    client.subscription.close()
    mopidy.controls.position_ms = 7_000
    await silent.wait(60)

    mopidy.controls.position_ms = 0
    silent.hub.on_core_event("seeked")
    await asyncio.sleep(0.1)

    assert silent.current() == "fake:1"


@pytest.mark.parametrize("meanwhile", ["another song", "a pause"])
def test_only_the_song_that_was_silent_is_left(
    mopidy: FakeMopidy, meanwhile: str
) -> None:
    [first, second, _] = mopidy.add("fake:1", "fake:2", "fake:3")
    mopidy.play()
    playback = mopidy.core.playback
    if meanwhile == "a pause":
        playback.pause().get(timeout=LIMIT)
    else:
        playback.next().get(timeout=LIMIT)
    current = playback.get_current_tlid().get(timeout=LIMIT)

    leave_silent(mopidy.core, TracklistId(first)).get(timeout=LIMIT)

    assert playback.get_current_tlid().get(timeout=LIMIT) == current
    assert current == (first if meanwhile == "a pause" else second)
