import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parent.parent / "scripts" / "check_wheel.py"
COMPLETE = {
    "mopidy_coffee/ext.conf": "[coffee]",
    "mopidy_coffee/static/index.html": (
        '<html data-default-template="pour">'
        '<script src="./assets/a.js"></script><link href="./assets/a.css" />'
    ),
    "mopidy_coffee/static/assets/a.js": "",
    "mopidy_coffee/static/assets/a.css": "",
}


def check(tmp_path: Path, files: dict[str, str]) -> subprocess.CompletedProcess[str]:
    wheel = tmp_path / "test.whl"
    with zipfile.ZipFile(wheel, "w") as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return subprocess.run(
        [sys.executable, SCRIPT, wheel],
        check=False,
        capture_output=True,
        text=True,
    )


def test_a_complete_wheel_passes(tmp_path: Path) -> None:
    assert check(tmp_path, COMPLETE).returncode == 0


@pytest.mark.parametrize("missing", COMPLETE)
def test_a_wheel_without_one_of_the_files_fails(tmp_path: Path, missing: str) -> None:
    files = {name: text for name, text in COMPLETE.items() if name != missing}

    result = check(tmp_path, files)

    assert result.returncode == 1
    assert f"missing {missing}" in result.stdout


def test_an_index_without_assets_fails(tmp_path: Path) -> None:
    files = {**COMPLETE, "mopidy_coffee/static/index.html": "<html></html>"}

    assert check(tmp_path, files).returncode == 1


def test_the_built_page_refers_to_its_files_relatively(tmp_path: Path) -> None:
    page = "mopidy_coffee/static/index.html"
    for prefix in ("/", "/coffee/", "https://example.com/"):
        html = COMPLETE[page].replace("./", prefix)

        result = check(tmp_path, {**COMPLETE, page: html})

        assert result.returncode == 1
        assert f"index.html refers to {prefix}assets/a.js" in result.stdout


def test_one_absolute_file_beside_relative_ones_fails(tmp_path: Path) -> None:
    page = "mopidy_coffee/static/index.html"
    html = COMPLETE[page] + '<link rel="modulepreload" href="/assets/b.js" />'

    result = check(tmp_path, {**COMPLETE, page: html})

    assert result.returncode == 1
    assert "/assets/b.js" in result.stdout


@pytest.mark.parametrize(
    "tag",
    [
        "<html>",
        '<html data-default-template="line">',
        '<html data-default-template="pour" data-default-template="pour">',
    ],
)
def test_a_page_the_default_look_cannot_be_written_into_fails(
    tmp_path: Path, tag: str
) -> None:
    page = "mopidy_coffee/static/index.html"
    html = COMPLETE[page].replace('<html data-default-template="pour">', tag)

    result = check(tmp_path, {**COMPLETE, page: html})

    assert result.returncode == 1
    assert 'data-default-template="pour" exactly once' in result.stdout


def test_the_wheel_contains_the_font_licences(tmp_path: Path) -> None:
    font = "mopidy_coffee/static/assets/commissioner-latin-full-normal-Ab1.woff2"
    licence = "mopidy_coffee-1.dist-info/licenses/licenses/Commissioner-OFL.txt"

    assert check(tmp_path, {**COMPLETE, font: "", licence: ""}).returncode == 0

    result = check(tmp_path, {**COMPLETE, font: ""})
    assert result.returncode == 1
    assert "no licence for the font commissioner" in result.stdout
