import json
import os
import subprocess
import sys
from pathlib import Path

import check
import failure_log
import pytest

GIT_VARIABLES_AT_COLLECTION = [name for name in os.environ if name.startswith("GIT_")]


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


def test_a_full_log_is_cut_to_its_newest_half(
    log: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(failure_log, "MAX_BYTES", 1000)

    for number in range(100):
        failure_log.record({"python lint": [f"F{number}"]})
        assert log.stat().st_size <= 1000

    codes = [json.loads(line)["codes"][0] for line in log.read_text().splitlines()]
    assert codes == [f"F{number}" for number in range(100 - len(codes), 100)]
    assert len(codes) > 1


def test_a_long_failure_is_shortened(log: Path) -> None:
    failure_log.record({"web tests": ["x" * 100_000] * 1000})

    assert log.stat().st_size < 10_000


def test_parallel_writers_lose_nothing(log: Path) -> None:
    script = "import failure_log as f\nfor _ in range(50): f.record({'lint': ['E1']})"
    writers = [
        subprocess.Popen(
            [sys.executable, "-c", script],
            env={**os.environ, "PYTHONPATH": str(Path(failure_log.__file__).parent)},
        )
        for _ in range(4)
    ]

    assert [writer.wait() for writer in writers] == [0] * 4
    assert len([json.loads(line) for line in log.read_text().splitlines()]) == 200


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
    assert GIT_VARIABLES_AT_COLLECTION == []
