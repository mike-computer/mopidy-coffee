"""Which song was heard last, kept on disk for the next start of Mopidy.

Mopidy brings back its queue when `core/restore_state` is on, but not how far it
was heard. Nothing depends on the file: whatever goes wrong is logged, and the
queue then counts as not heard.
"""

import json
import logging

from mopidy.config import Config

from . import Extension

logger = logging.getLogger(__name__)

# The entry's `tlid` and the address of its song.
type Place = tuple[int, str]


class PlaceFile:
    """Small enough to be read and written wherever it is needed."""

    def __init__(self, config: Config) -> None:
        self._config = config

    def load(self) -> Place | None:
        try:
            path = Extension.get_data_dir(self._config) / "heard.json"
            match json.loads(path.read_bytes()):
                case {"tlid": int(tlid), "uri": str(uri)}:
                    return tlid, uri
        except FileNotFoundError:
            pass
        except (OSError, ValueError) as error:
            logger.warning("Mopidy Coffee: could not read what was heard: %r", error)
        return None

    def save(self, place: Place | None) -> None:
        text = json.dumps(place and {"tlid": place[0], "uri": place[1]})
        try:
            path = Extension.get_data_dir(self._config) / "heard.json"
            # In one step, so that no half of it is read after a power cut.
            new = path.with_suffix(".new")
            new.write_text(text)
            new.replace(path)
        except OSError as error:
            logger.warning("Mopidy Coffee: could not keep what was heard: %r", error)
