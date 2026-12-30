"""Rules from "Architecture" in CLAUDE.md that ruff's banned-api cannot express."""

import ast
import re
from collections.abc import Iterator
from pathlib import Path

import pytest

# Names such as `mopidy.core._library`, but not `mopidy.__version__`.
PRIVATE = re.compile(r"mopidy\.(\w+\.)*_(?!_)")
BACKEND = re.compile(r"mopidy\.backend\b")
SOURCES = sorted((Path(__file__).parent.parent / "src").rglob("*.py"))


BRIDGE = "bridge.py"


def find_violations(source: str, filename: str) -> Iterator[str]:
    for node in ast.walk(ast.parse(source)):
        match node:
            # Only by keywords, unlike `str.replace` and `dataclasses.replace`.
            case ast.Call(
                func=ast.Attribute(attr="replace"), args=[], keywords=[_, *_] as given
            ) if not any(keyword.arg == "count" for keyword in given):
                yield (
                    f"line {node.lineno}: a Mopidy model's replace() fails for one"
                    " parsed from JSON; use model_copy(update={...})"
                )
                continue
            case (
                ast.Attribute(value=ast.Name(id=owner), attr=("library" | "playlists"))
                | ast.Attribute(
                    value=ast.Attribute(attr=owner), attr=("library" | "playlists")
                )
            ) if owner.endswith("core"):
                yield (
                    f"line {node.lineno}: core.library and core.playlists block every"
                    " core call; ask the backends through the bridge"
                )
                continue
            case ast.ImportFrom(module=str(module), names=aliases, level=0):
                names = [f"{module}.{alias.name}" for alias in aliases]
            case ast.Import(names=aliases):
                names = [alias.name for alias in aliases]
            case ast.Attribute():
                names = [ast.unparse(node)]
            case _:
                continue
        for name in names:
            if PRIVATE.match(name):
                yield f"line {node.lineno}: {name} is private to Mopidy"
            elif BACKEND.match(name) and filename != BRIDGE:
                yield f"line {node.lineno}: only {BRIDGE} may use mopidy.backend"


@pytest.mark.parametrize("path", SOURCES, ids=lambda path: path.name)
def test_source_respects_the_architecture(path: Path) -> None:
    assert list(find_violations(path.read_text(), path.name)) == []


@pytest.mark.parametrize(
    "source",
    [
        "core.library.search({})",
        "self.core.library.browse(None)",
        "core.playlists.as_list()",
        "self.core.playlists.lookup(uri)",
        "playlists = self._core.playlists",
        "library = self._core.library",
        "from mopidy.core._library import LibraryController",
        "from mopidy.core import _library",
        "import mopidy._exts.http",
        "controller = mopidy.core._library",
        "from mopidy.backend import Backend",
        "from mopidy import backend",
        "import mopidy.backend",
        "track.replace(name=name)",
        "track.album.replace(artists=artists)",
        "detail.replace(**changes)",
    ],
)
def test_forbidden_mopidy_access_is_found(source: str) -> None:
    assert len(list(find_violations(source, "frontend.py"))) == 1


@pytest.mark.parametrize(
    "source",
    [
        "backend.library.search({})",
        "self.backend.playlists.as_list()",
        "core.playback.play()",
        "from mopidy import __version__",
        "from mopidy.core import CoreProxy",
        'text.replace("(", " ")',
        'text.replace("a", "b", count=1)',
        "replace(found, tracks=tracks)",
        "dataclasses.replace(found, more=True)",
        "path.replace(target)",
        "track.model_copy(update={'name': name})",
    ],
)
def test_allowed_mopidy_access_is_not_reported(source: str) -> None:
    assert list(find_violations(source, "frontend.py")) == []


def test_the_bridge_may_use_backends_but_not_private_modules() -> None:
    source = "from mopidy.backend import Backend\nimport mopidy._exts"

    assert len(list(find_violations(source, "bridge.py"))) == 1
