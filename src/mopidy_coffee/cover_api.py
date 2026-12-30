"""`<path>/api/covers`: which covers there are."""

from .api import ApiHandler, invalid
from .covers import Covers

MAX_COVERS = 10  # In one request.
MAX_URI = 2000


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
