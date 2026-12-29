"""The only module that waits on Mopidy's actors.

Each of them handles one message at a time and may take minutes, so all waiting
happens in worker threads and never on the web server's event loop.
"""

import asyncio
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import pykka

type MopidyFuture[T] = pykka.Future[T]


class MopidyTimeout(Exception):
    """Mopidy did not answer in time."""

    def __init__(self, *, sent: bool) -> None:
        super().__init__(
            "Mopidy did not answer in time; the call "
            + ("may still take effect" if sent else "was not sent")
        )
        self.sent = sent


class ActorLane:
    """The calls to one actor: one at a time, in order, on one thread.

    The next call is sent only when the actor has answered the previous one, even
    if its caller has long given up. Until then calls wait here, where they can
    still be withdrawn, and not in the actor's mailbox.
    """

    def __init__(self, name: str) -> None:
        self._thread = ThreadPoolExecutor(1, thread_name_prefix=f"coffee-{name}")

    async def call[T](self, send: Callable[[], MopidyFuture[T]], max_wait: float) -> T:
        """Send a message and return the answer, or raise what the actor raised.

        Raises MopidyTimeout after `max_wait` seconds, queueing included.
        """
        call = self._thread.submit(lambda: send().get())
        answer = asyncio.wrap_future(call)
        try:
            # Unlike wait_for, this cannot confuse our timeout with a
            # TimeoutError raised by the actor.
            done, _ = await asyncio.wait([answer], timeout=max_wait)
            if not done:
                raise MopidyTimeout(sent=not call.cancel())
            return answer.result()
        finally:
            # On a timeout or cancellation: withdraw the call if it is still
            # waiting, and ignore a late answer. Does nothing otherwise.
            call.cancel()
            answer.cancel()
