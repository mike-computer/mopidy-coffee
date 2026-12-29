import pathlib
from importlib.metadata import version

from mopidy import config, ext

__version__ = version("mopidy-coffee")


class Extension(ext.Extension):
    dist_name = "mopidy-coffee"
    ext_name = "coffee"
    version = __version__

    def get_default_config(self) -> str:
        return config.read(pathlib.Path(__file__).parent / "ext.conf")

    def setup(self, registry: ext.Registry) -> None:
        # Imported here so the module loads without the HTTP dependencies.
        from .web import make_routes

        registry.add(
            "http:app",
            {"name": self.ext_name, "factory": make_routes},
        )
