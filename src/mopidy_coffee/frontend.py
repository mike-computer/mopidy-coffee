import logging
from collections.abc import Callable
from typing import Any, ClassVar, Literal

import pykka
from mopidy.core import CoreEvent, CoreListener

logger = logging.getLogger(__name__)

type Sign = Literal["broken", "refused", "unplayable"]

# Mopidy's audio stops when a stream breaks, but tells nobody: core says that it
# plays on. All there is to see are lines in the log. Each sign has a logger, a level
# and the beginning of the line.
SIGNS: dict[Sign, tuple[str, int, str]] = {
    # A stream has broken. A song that only loads slowly does not cause this.
    "broken": ("mopidy.audio.gst", logging.ERROR, ""),
    # In addition, if it was refused at once, as a missing file is. Core learns that
    # and goes on by itself.
    "refused": ("mopidy.audio", logging.WARNING, "Setting GStreamer state to"),
    # Core goes on from this song, or has nothing left to go on to.
    "unplayable": ("mopidy.core", logging.WARNING, "Track is not playable"),
}


class SignHandler(logging.Handler):
    """Tells the web server that a song could not be played, or not to its end."""

    def __init__(self, sign: Sign) -> None:
        self._sign: Sign = sign
        _, level, self._start = SIGNS[sign]
        super().__init__(level)

    def emit(self, record: logging.LogRecord) -> None:
        # Read once: the web server's thread may replace it.
        notify = CoffeeFrontend.notify_sign
        try:
            if notify and str(record.msg).startswith(self._start):
                notify(self._sign, record.getMessage())
        except Exception:
            self.handleError(record)


class CoffeeFrontend(pykka.ThreadingActor, CoreListener):
    """Tells the web server about Mopidy's events."""

    notify: ClassVar[Callable[[CoreEvent | None], None] | None] = None
    """Set by the web app, which Mopidy may start before or after this actor.

    None instead of an event means that anything may have changed.
    """

    notify_sign: ClassVar[Callable[[Sign, str], None] | None] = None
    """Set by the web app too; called in Mopidy's threads, with the line."""

    def __init__(self, config: Any, core: Any) -> None:
        super().__init__()
        self._handlers = [(SIGNS[sign][0], SignHandler(sign)) for sign in SIGNS]

    def on_start(self) -> None:
        for name, handler in self._handlers:
            logging.getLogger(name).addHandler(handler)
        self._forward(None)

    def on_stop(self) -> None:
        for name, handler in self._handlers:
            logging.getLogger(name).removeHandler(handler)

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
