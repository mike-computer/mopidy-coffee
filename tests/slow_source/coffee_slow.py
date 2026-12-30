"""A Mopidy extension for the end-to-end tests: a source that is slow to answer.

Only the `e2e` stage of `dev/mopidy/Dockerfile` installs it. Its search and its
browse sleep in the backend's actor, as a slow web service would. They find
nothing, because Mopidy Coffee does not cache an empty answer: every test finds
the source slow, however often it has asked before.
"""

import time
from collections.abc import Iterable
from typing import Any, ClassVar

import pykka
from mopidy import backend, config, ext
from mopidy.models import Ref, SearchResult
from mopidy.types import Query, SearchField, Uri, UriScheme


class Extension(ext.Extension):
    dist_name = "coffee-slow-source"
    ext_name = "slow"
    version = "0"

    def get_default_config(self) -> str:
        return "[slow]\nenabled = true\ndelay = 5\n"

    def get_config_schema(self) -> config.ConfigSchema:
        schema = super().get_config_schema()
        schema["delay"] = config.Integer(minimum=0)
        return schema

    def setup(self, registry: ext.Registry) -> None:
        registry.add("backend", SlowBackend)


class SlowBackend(pykka.ThreadingActor, backend.Backend):
    uri_schemes: ClassVar = [UriScheme("slow")]

    def __init__(self, config: Any, audio: object) -> None:
        super().__init__()
        self.library = SlowLibrary(self, config["slow"]["delay"])


class SlowLibrary(backend.LibraryProvider):
    root_directory = Ref.directory(uri=Uri("slow:directory"), name="Slow source")

    def __init__(self, backend: SlowBackend, delay: int) -> None:
        super().__init__(backend)
        self._delay = delay

    def browse(self, uri: Uri) -> list[Ref]:
        time.sleep(self._delay)
        return []

    def search(
        self,
        query: Query[SearchField],
        uris: Iterable[Uri] | None = None,
        exact: bool = False,
    ) -> SearchResult:
        time.sleep(self._delay)
        return SearchResult()
