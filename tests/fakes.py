"""A real Core with small fake actors around it. Everything started here is stopped."""

from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import cast

import pykka
from mopidy.config import Config
from mopidy.core import Core, CoreProxy


@contextmanager
def running_core() -> Generator[CoreProxy]:
    with TemporaryDirectory() as directory:
        config = Config(
            {"core": {"data_dir": Path(directory), "max_tracklist_length": 10_000}}
        )
        core = Core.start(config, backends=[])
        try:
            yield cast(CoreProxy, core.proxy())
        finally:
            pykka.ActorRegistry.stop_all(timeout=5)
