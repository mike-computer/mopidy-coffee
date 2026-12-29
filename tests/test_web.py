import json
import tempfile
from pathlib import Path
from unittest import mock

from mopidy.config import Config
from tornado.testing import AsyncHTTPTestCase
from tornado.web import Application

from mopidy_coffee import __version__, web

IMMUTABLE = "public, max-age=31536000, immutable"


class WebAppTest(AsyncHTTPTestCase):
    def get_app(self) -> Application:
        static = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (static / "index.html").write_text("<title>Coffee</title>")
        (static / "assets").mkdir()
        (static / "assets" / "app.js").write_text("export {};")
        self.enterContext(mock.patch.object(web, "STATIC_DIR", static))
        # Mopidy mounts every route below the extension's name.
        return Application(
            [
                (f"/coffee{pattern}", handler, kwargs)
                for pattern, handler, kwargs in web.make_routes(Config({}), mock.Mock())
            ],
        )

    def test_root_serves_the_built_frontend(self) -> None:
        response = self.fetch("/coffee/")

        assert response.code == 200
        assert b"<title>Coffee</title>" in response.body

    def test_assets_are_served_with_their_content_type(self) -> None:
        response = self.fetch("/coffee/assets/app.js")

        assert response.code == 200
        assert "javascript" in response.headers["Content-Type"]

    def test_index_is_revalidated_on_every_load(self) -> None:
        for path in ("/coffee/", "/coffee/index.html"):
            assert self.fetch(path).headers["Cache-Control"] == "no-cache"

    def test_hashed_assets_are_cached_forever(self) -> None:
        response = self.fetch("/coffee/assets/app.js")

        assert response.headers["Cache-Control"] == IMMUTABLE

    def test_not_modified_responses_keep_the_cache_policy(self) -> None:
        for path, policy in (
            ("/coffee/", "no-cache"),
            ("/coffee/assets/app.js", IMMUTABLE),
        ):
            etag = self.fetch(path).headers["Etag"]
            response = self.fetch(path, headers={"If-None-Match": etag})

            assert response.code == 304
            assert response.headers["Cache-Control"] == policy

    def test_a_missing_asset_is_not_cached_as_immutable(self) -> None:
        response = self.fetch("/coffee/assets/missing.js")

        assert response.code == 404
        assert response.headers["Cache-Control"] == "no-cache"

    def test_version_endpoint_returns_the_extension_version(self) -> None:
        response = self.fetch("/coffee/api/version")

        assert response.code == 200
        assert response.headers["Content-Type"].startswith("application/json")
        assert json.loads(response.body) == {"version": __version__}

    def test_unknown_api_path_is_not_found(self) -> None:
        assert self.fetch("/coffee/api/unknown").code == 404
