from pathlib import Path

import pytest
from release import ReleaseError, check_dist, main, parse_tag, release_notes

CHANGELOG = """# Changelog

## [Unreleased]

## [0.2.0] - unreleased

- Not dated yet.

## [0.1.0] - 2027-01-05

### Added

- The first release.

## [0.0.1] - 2026-01-01

- Older.

[0.1.0]: https://example.org/v0.1.0
"""


@pytest.mark.parametrize(
    ("tag", "version", "prerelease"),
    [
        ("v0.1.0", "0.1.0", False),
        ("v10.2.33", "10.2.33", False),
        ("v0.1.0rc1", "0.1.0rc1", True),
        ("v0.1.0a2", "0.1.0a2", True),
        ("v0.1.0b10", "0.1.0b10", True),
    ],
)
def test_a_tag_names_a_version(tag, version, prerelease):
    release = parse_tag(tag)

    assert (release.version, release.prerelease) == (version, prerelease)


@pytest.mark.parametrize(
    "tag",
    # Python packaging would rewrite these, so the files would not match the tag.
    ["0.1.0", "v0.1", "v0.1.0-rc1", "v0.1.0.rc1", "v01.1.0", "v0.1.0rc", "vnext"],
)
def test_a_tag_that_is_no_version_is_refused(tag):
    with pytest.raises(ReleaseError, match="tag"):
        parse_tag(tag)


def test_the_notes_are_the_section_of_the_version():
    assert release_notes(CHANGELOG, parse_tag("v0.1.0")) == (
        "### Added\n\n- The first release.\n"
    )


def test_a_prerelease_takes_the_notes_of_the_version_it_leads_to():
    assert release_notes(CHANGELOG, parse_tag("v0.2.0rc1")) == "- Not dated yet.\n"


def test_the_last_section_ends_before_the_links():
    assert release_notes(CHANGELOG, parse_tag("v0.0.1")) == "- Older.\n"


def test_a_final_release_needs_a_date():
    with pytest.raises(ReleaseError, match="date"):
        release_notes(CHANGELOG, parse_tag("v0.2.0"))


@pytest.mark.parametrize("changelog", [CHANGELOG, "## [0.3.0] - 2027-01-01\n"])
def test_a_version_without_notes_is_refused(changelog):
    with pytest.raises(ReleaseError, match=r"0\.3\.0"):
        release_notes(changelog, parse_tag("v0.3.0"))


def make_files(directory: Path, *names: str) -> Path:
    for name in names:
        (directory / name).touch()
    return directory


WHEEL = "mopidy_coffee-0.1.0-py3-none-any.whl"
SDIST = "mopidy_coffee-0.1.0.tar.gz"


def test_the_files_must_carry_the_version_of_the_tag(tmp_path):
    check_dist(make_files(tmp_path, WHEEL, SDIST), parse_tag("v0.1.0"))


@pytest.mark.parametrize(
    "names",
    [
        # setuptools-scm took another version than the tag.
        [
            "mopidy_coffee-0.1.0rc1-py3-none-any.whl",
            "mopidy_coffee-0.1.0rc1.tar.gz",
        ],
        [WHEEL],
        [SDIST],
        [WHEEL, SDIST, "mopidy_coffee-0.0.9.tar.gz"],
    ],
)
def test_other_files_are_refused(tmp_path, names):
    with pytest.raises(ReleaseError, match=r"0\.1\.0"):
        check_dist(make_files(tmp_path, *names), parse_tag("v0.1.0"))


def test_what_the_build_leaves_beside_the_files_is_ignored(tmp_path):
    # `make wheel` leaves dist/direct/, and uv writes dist/.gitignore.
    (tmp_path / "direct").mkdir()
    (tmp_path / ".gitignore").touch()

    check_dist(make_files(tmp_path, WHEEL, SDIST), parse_tag("v0.1.0"))


def test_the_command_line_tells_the_workflow(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "CHANGELOG.md").write_text(CHANGELOG)

    assert main(["meta", "v0.1.0rc1"]) == 0
    assert capsys.readouterr().out == "version=0.1.0rc1\nprerelease=true\n"
    assert main(["notes", "v0.1.0"]) == 0
    assert capsys.readouterr().out == "### Added\n\n- The first release.\n"
    assert main(["check-dist", "v0.1.0", str(tmp_path)]) == 1
    assert "0.1.0" in capsys.readouterr().err
    assert main(["meta", "nonsense"]) == 1
    assert main([]) == 2


def test_the_changelog_of_this_repository_has_notes_for_its_first_release():
    changelog = (Path(__file__).parent.parent / "CHANGELOG.md").read_text()

    assert release_notes(changelog, parse_tag("v0.1.0rc1"))
