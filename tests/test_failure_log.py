import json
import os
import subprocess
from pathlib import Path

import check
import failure_log
import pytest


@pytest.fixture
def log(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Work in an empty repository, outside CI; return where its log will be."""
    subprocess.run(["git", "init", "-q", "-b", "main", tmp_path], check=True)
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("CI", raising=False)
    return tmp_path / ".git" / "check-failures.jsonl"


def test_a_failure_is_recorded_with_branch_check_and_codes(log: Path) -> None:
    failure_log.record({"python lint": ["F401"], "web format": []})

    entries = [json.loads(line) for line in log.read_text().splitlines()]
    assert [(e["branch"], e["check"], e["codes"]) for e in entries] == [
        ("main", "python lint", ["F401"]),
        ("main", "web format", []),
    ]


def test_all_worktrees_share_one_log(
    log: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    identity = ("-c", "user.name=t", "-c", "user.email=t@example.invalid")
    for command in (
        (*identity, "commit", "--quiet", "--allow-empty", "--message", "x"),
        ("worktree", "add", "--quiet", "-b", "other", "tree"),
    ):
        subprocess.run(("git", *command), check=True)
    monkeypatch.chdir(tmp_path / "tree")

    failure_log.record({"python lint": ["F401"]})

    assert json.loads(log.read_text())["branch"] == "other"


def test_nothing_is_recorded_in_ci(log: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CI", "true")

    failure_log.record({"python lint": ["F401"]})

    assert not log.exists()


def test_a_log_that_cannot_be_written_only_prints_a_note(
    log: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    log.mkdir()

    failure_log.record({"python lint": ["F401"]})

    assert "could not record the failures" in capsys.readouterr().err


def test_outside_a_repository_only_a_note_is_printed(
    log: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    (tmp_path / ".git").rename(tmp_path / "gone")

    failure_log.record({"python lint": ["F401"]})

    assert "could not record the failures" in capsys.readouterr().err


def test_the_log_keeps_only_the_newest_entries(
    log: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(failure_log, "MAX_BYTES", 200)
    monkeypatch.setattr(failure_log, "MAX_ENTRIES", 2)

    for number in range(5):
        failure_log.record({"python lint": [f"F{number}"]})

    codes = [json.loads(line)["codes"] for line in log.read_text().splitlines()]
    assert codes == [["F3"], ["F4"]]


def test_the_summary_puts_the_most_frequent_failure_first() -> None:
    def entry(branch: str, *codes: str) -> str:
        return json.dumps(
            {"time": "2026-01-02T03", "branch": branch, "check": "lint", "codes": codes}
        )

    rows = failure_log.summarize(
        [entry("a", "E1"), entry("a", "F1", "E1"), "{cut off", entry("b", "E1")]
    )

    assert [row.split() for row in rows] == [
        ["3", "2", "2026-01-02", "lint:", "E1"],
        ["1", "1", "2026-01-02", "lint:", "F1"],
    ]


@pytest.mark.parametrize(
    ("name", "output", "codes"),
    [
        ("python lint", "F401 [*] `os` imported\n  --> a.py:1:8", ["F401"]),
        ("python types", "error[missing-attribute]: Module x", ["missing-attribute"]),
        (
            "python tests",
            "FAILED tests/a.py::test_b - assert 1",
            ["tests/a.py::test_b"],
        ),
        (
            "python tests",
            "FAIL Required test coverage of 75% not reached",
            ["coverage"],
        ),
        ("python tests", "++++++ Timeout ++++++", ["Timeout"]),
        (
            "python unused code",
            "a.py:1: unused variable 'x' (60%)",
            ["unused variable"],
        ),
        (
            "web lint",
            "  1:19  error  Do not.  vitest/no-x\n\n✖ 1 problem",
            ["vitest/no-x"],
        ),
        ("web types", "src/a.ts(1,2): error TS2322: Type", ["TS2322"]),
        ("web tests", " FAIL  src/a.test.ts > does it", ["src/a.test.ts > does it"]),
        ("web unused code", "Unused files (1)\nsrc/a.ts", ["Unused files"]),
        ("web format", "[warn] src/a.ts", []),
    ],
)
def test_codes_are_found_in_the_output(
    name: str, output: str, codes: list[str]
) -> None:
    assert check.find_codes(check.CHECKS[name].pattern, output) == codes


def test_tests_cannot_reach_the_repository_of_a_git_hook() -> None:
    assert [name for name in os.environ if name.startswith("GIT_")] == []
