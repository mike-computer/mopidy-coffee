"""Rules from "Architecture" in CLAUDE.md that ruff's banned-api cannot express."""

import ast
from collections.abc import Iterator
from pathlib import Path

import pytest

SOURCES = sorted((Path(__file__).parent.parent / "src").rglob("*.py"))


def find_violations(source: str) -> Iterator[str]:
    for node in ast.walk(ast.parse(source)):
        match node:
            case (
                ast.Attribute(value=ast.Name(id=owner), attr="library")
                | ast.Attribute(value=ast.Attribute(attr=owner), attr="library")
            ) if owner.endswith("core"):
                yield (
                    f"line {node.lineno}: core.library blocks every core call;"
                    " ask the backends through the bridge"
                )
            case ast.ImportFrom(module=str(module), names=names, level=0):
                for alias in names:
                    yield from _find_private(f"{module}.{alias.name}", node.lineno)
            case ast.Import(names=names):
                for alias in names:
                    yield from _find_private(alias.name, node.lineno)


def _find_private(name: str, line: int) -> Iterator[str]:
    package, *parts = name.split(".")
    if package == "mopidy" and any(
        part.startswith("_") and not part.startswith("__") for part in parts
    ):
        yield f"line {line}: {name} is private to Mopidy"


@pytest.mark.parametrize("path", SOURCES, ids=lambda path: path.name)
def test_source_respects_the_architecture(path: Path) -> None:
    assert list(find_violations(path.read_text())) == []


@pytest.mark.parametrize(
    "source",
    [
        "core.library.search({})",
        "self.core.library.browse(None)",
        "library = self._core.library",
        "from mopidy.core._library import LibraryController",
        "from mopidy.core import _library",
        "import mopidy._exts.http",
    ],
)
def test_forbidden_mopidy_access_is_found(source: str) -> None:
    assert len(list(find_violations(source))) == 1


@pytest.mark.parametrize(
    "source",
    [
        "backend.library.search({})",
        "core.playback.play()",
        "from mopidy import __version__",
        "from mopidy.core import CoreProxy",
    ],
)
def test_allowed_mopidy_access_is_not_reported(source: str) -> None:
    assert list(find_violations(source)) == []
