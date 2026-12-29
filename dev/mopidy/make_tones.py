"""Generate the test tones, tagged so that Mopidy shows them like songs."""

import sys
from pathlib import Path

import gi

gi.require_version("Gst", "1.0")
from gi.repository import Gst  # noqa: E402

TONES = {"Tone A": 440, "Tone C sharp": 554, "Tone E": 659}
SECONDS = 20
RATE = 44100
SAMPLES_PER_BUFFER = 1024


def make_tone(path: Path, number: int, title: str, frequency: int) -> None:
    pipeline = Gst.parse_launch(
        f"audiotestsrc freq={frequency} volume=0.3"
        f" samplesperbuffer={SAMPLES_PER_BUFFER}"
        f" num-buffers={SECONDS * RATE // SAMPLES_PER_BUFFER}"
        f" ! audio/x-raw,rate={RATE} ! taginject name=tags"
        " ! vorbisenc ! oggmux ! filesink name=sink"
    )
    pipeline.get_by_name("sink").set_property("location", str(path))
    pipeline.get_by_name("tags").set_property(
        "tags",
        f'title="{title}",artist="Test Tones",album="Dev Mopidy",'
        f"track-number=(uint){number}",
    )
    pipeline.set_state(Gst.State.PLAYING)
    message = pipeline.get_bus().timed_pop_filtered(
        Gst.CLOCK_TIME_NONE,
        Gst.MessageType.EOS | Gst.MessageType.ERROR,
    )
    pipeline.set_state(Gst.State.NULL)
    if message.type == Gst.MessageType.ERROR:
        sys.exit(str(message.parse_error()))


def main() -> None:
    Gst.init(None)
    directory = Path(sys.argv[1])
    directory.mkdir(parents=True, exist_ok=True)
    for number, (title, frequency) in enumerate(TONES.items(), start=1):
        make_tone(directory / f"{number}-{frequency}hz.ogg", number, title, frequency)


if __name__ == "__main__":
    main()
