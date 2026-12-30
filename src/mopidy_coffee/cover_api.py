"""`<path>/api/covers`, which covers there are, and `api/cover/<id>`, their images."""

from http import HTTPStatus

from .api import ApiError, ApiHandler, invalid
from .covers import Covers

MAX_COVERS = 10  # In one request.
MAX_URI = 2000
KEPT_BY_THE_BROWSER = "private, max-age=86400"


class CoversHandler(ApiHandler):
    def initialize(self, *, covers: Covers, allowed_origins: frozenset[str]) -> None:
        self._covers = covers
        self._allowed_origins = allowed_origins

    async def post(self) -> None:
        uris = self.read_body().get("uris")
        if not (
            isinstance(uris, list)
            and 0 < len(uris) <= MAX_COVERS
            and all(isinstance(uri, str) and 0 < len(uri) <= MAX_URI for uri in uris)
        ):
            raise invalid(
                f"uris must be a list of 1 to {MAX_COVERS} texts of at most"
                f" {MAX_URI} characters."
            )
        self.write({"covers": await self._covers.find(uris)})


class CoverHandler(ApiHandler):
    """The image of an ID that `api/covers` has given out."""

    def initialize(
        self, *, covers: Covers, up: str, allowed_origins: frozenset[str]
    ) -> None:
        self._covers = covers
        self._up = up  # From here to the root of Mopidy's web server.
        self._allowed_origins = allowed_origins

    async def get(self, id: str) -> None:
        address = self._covers.address(id)
        if address and address.startswith("/"):
            # Mopidy's own web server has it. Relative, so that it works behind a
            # proxy that adds a prefix.
            self.set_header("Cache-Control", KEPT_BY_THE_BROWSER)
            self.redirect(self._up + address.lstrip("/"))
            return
        loaded = await self._covers.load(id)
        if not loaded:
            # Not 502, which Tornado logs as an error.
            raise ApiError(HTTPStatus.NOT_FOUND, "not_found", "There is no such cover.")
        self.set_header("Cache-Control", KEPT_BY_THE_BROWSER)
        self.set_header("Content-Type", loaded.type)
        self.set_header("X-Content-Type-Options", "nosniff")
        self.set_header("Cross-Origin-Resource-Policy", "same-origin")
        self.write(loaded.data)
