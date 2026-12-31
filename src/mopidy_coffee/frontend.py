import logging
from collections.abc import Callable
from typing import Any, ClassVar

import pykka
from mopidy.core import CoreEvent, CoreListener

logger = logging.getLogger(__name__)

# Mopidy's audio stops when a stream breaks, but tells nobody: core says that it
# plays on. All there is to see is this logger's error. A song that only loads
# slowly causes none.
STREAM_LOGGER = "mopidy.audio.gst"


class StreamErrors(logging.Handler):
    """Tells the web server that a song could not be played, or not to its end."""

    def __init__(self) -> None:
        super().__init__(logging.ERROR)

    def emit(self, record: logging.LogRecord) -> None:
        # Read once: the web server's thread may replace it.
        notify = CoffeeFrontend.notify_broken
        if notify is None:
            return
        try:
            notify()
        except Exception:
            self.handleError(record)


class CoffeeFrontend(pykka.ThreadingActor, CoreListener):
    """Tells the web server about Mopidy's events."""

    notify: ClassVar[Callable[[CoreEvent | None], None] | None] = None
    """Set by the web app, which Mopidy may start before or after this actor.

    None instead of an event means that anything may have changed.
    """

    notify_broken: ClassVar[Callable[[], None] | None] = None
    """Set by the web app too; called in GStreamer's thread."""

    def __init__(self, config: Any, core: Any) -> None:
        super().__init__()
        self._stream_errors = StreamErrors()

    def on_start(self) -> None:
        logging.getLogger(STREAM_LOGGER).addHandler(self._stream_errors)
        self._forward(None)

    def on_stop(self) -> None:
        logging.getLogger(STREAM_LOGGER).removeHandler(self._stream_errors)

    def on_event(self, event: CoreEvent, **_data: Any) -> None:
        self._forward(event)

    def _forward(self, event: CoreEvent | None) -> None:
        # Read once: the web server's thread may replace it.
        notify = CoffeeFrontend.notify
        if notify is None:
            return
        try:
            notify(event)
        except Exception:
            # Raising here would stop the actor.
            logger.exception("Mopidy Coffee could not handle an event")
