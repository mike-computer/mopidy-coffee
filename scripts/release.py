"""What `.github/workflows/release.yml` asks about the tag of a release.

release.py meta TAG             the version, as GitHub step outputs
release.py notes TAG            the version's section of CHANGELOG.md
release.py check-dist TAG DIR   that DIR holds the files of this version
"""

import re
import sys
from dataclasses import dataclass
from pathlib import Path

# Only spellings that Python packaging leaves as they are.
NUMBER = r"(?:0|[1-9]\d*)"
TAG = re.compile(rf"v(({NUMBER}\.{NUMBER}\.{NUMBER})(?:(?:a|b|rc){NUMBER})?)")


class ReleaseError(Exception):
    pass


@dataclass(frozen=True)
class Release:
    version: str
    base: str
    """The version without its pre-release part."""

    @property
    def prerelease(self) -> bool:
        return self.version != self.base


def parse_tag(tag: str) -> Release:
    match = TAG.fullmatch(tag)
    if match is None:
        msg = f"the tag {tag!r} is not like v1.2.3 or v1.2.3rc1"
        raise ReleaseError(msg)
    return Release(version=match[1], base=match[2])


def release_notes(changelog: str, release: Release) -> str:
    """The section of the version. A pre-release has none of its own and takes
    that of the version it leads to, which need not have a date yet."""
    section = re.search(
        rf"^## \[{re.escape(release.base)}\] - (.+)$\n"
        # Up to the next version, the link definitions or the end.
        r"((?:(?!## |\[[^\]]+\]: ).*\n)*)",
        changelog,
        re.MULTILINE,
    )
    if section is None or not section[2].strip():
        msg = f"CHANGELOG.md has no notes for {release.base}"
        raise ReleaseError(msg)
    if not release.prerelease and not re.fullmatch(r"\d{4}-\d\d-\d\d", section[1]):
        msg = f"CHANGELOG.md needs the date of {release.base}, not {section[1]!r}"
        raise ReleaseError(msg)
    return section[2].strip() + "\n"


def check_dist(directory: Path, release: Release) -> None:
    """setuptools-scm chooses the version from Git, and two tags on one commit can
    make it choose the other one."""
    expected = {
        f"mopidy_coffee-{release.version}-py3-none-any.whl",
        f"mopidy_coffee-{release.version}.tar.gz",
    }
    # uv writes a .gitignore into dist/.
    found = {
        path.name
        for path in directory.iterdir()
        if path.is_file() and not path.name.startswith(".")
    }
    if found != expected:
        msg = (
            f"the files of {release.version} should be {sorted(expected)}, "
            f"but {directory} holds {sorted(found)}"
        )
        raise ReleaseError(msg)


def main(arguments: list[str]) -> int:
    try:
        match arguments:
            case ["meta", tag]:
                release = parse_tag(tag)
                print(f"version={release.version}")
                print(f"prerelease={str(release.prerelease).lower()}")
            case ["notes", tag]:
                changelog = Path("CHANGELOG.md").read_text(encoding="utf-8")
                print(release_notes(changelog, parse_tag(tag)), end="")
            case ["check-dist", tag, directory]:
                check_dist(Path(directory), parse_tag(tag))
            case _:
                print(__doc__, file=sys.stderr)
                return 2
    except ReleaseError as error:
        print(f"release: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
