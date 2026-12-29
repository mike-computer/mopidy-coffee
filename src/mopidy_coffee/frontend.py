import logging
from collections.abc import Callable
from typing import Any, ClassVar

import pykka
from mopidy.core import CoreEvent, CoreListener

logger = logging.getLogger(__name__)


class CoffeeFrontend(pykka.ThreadingActor, CoreListener):
    """Tells the web server about Mopidy's events."""

    notify: ClassVar[Callable[[CoreEvent | None], None] | None] = None
    """Set by the web app, which Mopidy may start before or after this actor.

    None instead of an event means that anything may have changed.
    """

    def __init__(self, config: Any, core: Any) -> None:
        super().__init__()

    def on_start(self) -> None:
        self._forward(None)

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
