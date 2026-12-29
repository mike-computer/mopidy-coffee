"""Fail unless every given wheel ships the compiled frontend."""

import re
import sys
import zipfile
from pathlib import Path

PACKAGE = "mopidy_coffee/"
STATIC = f"{PACKAGE}static/"
# The server replaces this in the page with the configured default look.
DEFAULT_LOOK = 'data-default-template="pour"'


def missing_licences(names: set[str]) -> list[str]:
    """Each font that is shipped needs its licence: `commissioner-*.woff2` and
    `licenses/Commissioner-OFL.txt`."""
    fonts = {
        name.rsplit("/", 1)[-1].split("-", 1)[0]
        for name in names
        if name.startswith(STATIC) and name.endswith(".woff2")
    }
    return [
        f"no licence for the font {font}"
        for font in sorted(fonts)
        if not any(
            name.endswith(f"/licenses/licenses/{font.capitalize()}-OFL.txt")
            for name in names
        )
    ]


def find_problems(wheel: Path) -> list[str]:
    with zipfile.ZipFile(wheel) as archive:
        names = set(archive.namelist())
        problems = [
            f"missing {name}"
            for name in (f"{PACKAGE}ext.conf", f"{STATIC}index.html")
            if name not in names
        ]
        if f"{STATIC}index.html" not in names:
            return problems
        html = archive.read(f"{STATIC}index.html").decode()

    # The web path is configurable, so the page must not contain it.
    urls = re.findall(r'(?:src|href)="([^"]*assets/[^"]+)"', html)
    assets = [url.removeprefix("./") for url in urls if url.startswith("./")]
    problems += [
        f"index.html refers to {url}, which is not relative to the page"
        for url in urls
        if not url.startswith("./")
    ]
    if html.count(DEFAULT_LOOK) != 1:
        problems.append(f"index.html must contain {DEFAULT_LOOK} exactly once")
    problems += [
        f"index.html refers to no .{kind} asset"
        for kind in ("js", "css")
        if not any(asset.endswith(f".{kind}") for asset in assets)
    ]
    problems += [
        f"missing {STATIC}{asset}" for asset in assets if STATIC + asset not in names
    ]
    problems += missing_licences(names)
    return problems


def main(arguments: list[str]) -> int:
    if not arguments:
        print("usage: check_wheel.py WHEEL...", file=sys.stderr)
        return 2
    failed = False
    for wheel in map(Path, arguments):
        problems = find_problems(wheel)
        failed = failed or bool(problems)
        print(f"{wheel}: {'; '.join(problems) or 'ok'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
