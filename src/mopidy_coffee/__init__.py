import pathlib
from importlib.metadata import version

from mopidy import config, ext

from .webpath import normalize_web_path

__version__ = version("mopidy-coffee")

# The folder names in web/src/templates/.
TEMPLATES = ("pour", "line")

# What a played song does: add itself to the end, or go back to its place.
PLAY_AGAIN = ("add", "jump")


class Extension(ext.Extension):
    dist_name = "mopidy-coffee"
    ext_name = "coffee"
    version = __version__

    def get_default_config(self) -> str:
        return config.read(pathlib.Path(__file__).parent / "ext.conf")

    def get_config_schema(self) -> config.ConfigSchema:
        schema = super().get_config_schema()
        schema["path"] = config.String(transformer=normalize_web_path)
        schema["template"] = config.String(choices=TEMPLATES)
        schema["play_now"] = config.Boolean()
        schema["play_next"] = config.Boolean()
        schema["play_again"] = config.String(choices=PLAY_AGAIN)
        return schema

    def setup(self, registry: ext.Registry) -> None:
        # Imported here so the module loads without the HTTP dependencies.
        from .frontend import CoffeeFrontend
        from .web import make_routes

        registry.add(
            "http:app",
            {"name": self.ext_name, "factory": make_routes},
        )
        registry.add("frontend", CoffeeFrontend)
