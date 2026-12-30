"""PyPI shows the README too, and resolves no relative link or image."""

import re
from pathlib import Path

ROOT = Path(__file__).parent.parent
README = (ROOT / "README.md").read_text(encoding="utf-8")
# Markdown links and images, and the same as HTML.
TARGETS = re.findall(r'\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"', README)
RAW = "https://raw.githubusercontent.com/mike-computer/mopidy-coffee/main/"


def targets() -> list[str]:
    return [markdown or html for markdown, html in TARGETS]


def test_every_link_and_image_of_the_readme_is_absolute():
    relative = [
        target for target in targets() if not target.startswith(("https://", "#"))
    ]

    assert relative == []


def test_every_picture_of_the_readme_is_in_the_repository():
    pictures = [
        target.removeprefix(RAW) for target in targets() if target.startswith(RAW)
    ]

    assert pictures
    assert [name for name in pictures if not (ROOT / name).is_file()] == []
