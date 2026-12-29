import json
import tempfile
from pathlib import Path
from unittest import mock

from mopidy.config import Config
from tornado.testing import AsyncHTTPTestCase
from tornado.web import Application

from mopidy_coffee import __version__, web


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

    def test_version_endpoint_returns_the_extension_version(self) -> None:
        response = self.fetch("/coffee/api/version")

        assert response.code == 200
        assert response.headers["Content-Type"].startswith("application/json")
        assert json.loads(response.body) == {"version": __version__}

    def test_unknown_api_path_is_not_found(self) -> None:
        assert self.fetch("/coffee/api/unknown").code == 404
