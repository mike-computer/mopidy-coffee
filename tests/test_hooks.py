import json
import subprocess
from pathlib import Path

import pytest

HOOKS = Path(__file__).parent.parent / ".claude" / "hooks"


def run(hook: str, **event: object) -> subprocess.CompletedProcess[str]:
    defaults = {"hook_event_name": "SubagentStop", "stop_hook_active": False}
    return subprocess.run(
        [HOOKS / hook],
        check=False,
        input=json.dumps({**defaults, **event}),
        capture_output=True,
        text=True,
    )


@pytest.fixture
def failing_repo(tmp_path: Path) -> Path:
    """A repository with dependencies installed, where `make check` fails."""
    subprocess.run(["git", "init", "-q", tmp_path], check=True)
    for tool in (".venv/bin/ruff", "web/node_modules/.bin/eslint"):
        path = tmp_path / tool
        path.parent.mkdir(parents=True)
        path.touch(mode=0o755)
    (tmp_path / ".gitignore").write_text(".venv\nnode_modules\nruns\n")
    (tmp_path / "Makefile").write_text(
        "check:\n\t@echo run >> runs; echo a broken test; exit 1\n"
    )
    return tmp_path


def test_a_failing_check_sends_the_subagent_back_with_the_output(
    failing_repo: Path,
) -> None:
    result = run("check-on-stop.sh", cwd=str(failing_repo))

    assert result.returncode == 2
    assert "a broken test" in result.stderr


def test_a_failing_check_sends_a_subagent_back_only_once(failing_repo: Path) -> None:
    result = run("check-on-stop.sh", cwd=str(failing_repo), stop_hook_active=True)

    assert result.returncode == 0


def test_the_main_session_stays_blocked_while_the_check_fails(
    failing_repo: Path,
) -> None:
    result = run(
        "check-on-stop.sh",
        cwd=str(failing_repo),
        stop_hook_active=True,
        hook_event_name="Stop",
    )

    assert result.returncode == 2


def test_the_check_is_skipped_for_a_tree_that_already_passed(
    failing_repo: Path,
) -> None:
    makefile = failing_repo / "Makefile"
    makefile.write_text(makefile.read_text().replace("exit 1", "exit 0"))

    codes = [
        run("check-on-stop.sh", cwd=str(failing_repo)).returncode for _ in range(2)
    ]

    assert codes == [0, 0]
    assert (failing_repo / "runs").read_text() == "run\n"


def test_the_check_is_skipped_without_dependencies(failing_repo: Path) -> None:
    (failing_repo / ".venv/bin/ruff").unlink()

    assert run("check-on-stop.sh", cwd=str(failing_repo)).returncode == 0


@pytest.mark.parametrize(
    "message",
    ["Done.\nLESSONS: none", "- **LESSONS:** added a lint rule", "## LESSONS: x"],
)
def test_a_report_with_lessons_may_finish(message: str) -> None:
    assert run("require-lessons.sh", last_assistant_message=message).returncode == 0


@pytest.mark.parametrize("message", ["Done.", "No lessons learned", "BLOCKED: none"])
def test_a_report_without_lessons_is_sent_back_once(message: str) -> None:
    first = run("require-lessons.sh", last_assistant_message=message)
    second = run(
        "require-lessons.sh", last_assistant_message=message, stop_hook_active=True
    )

    assert (first.returncode, second.returncode) == (2, 0)
    assert "LESSONS:" in first.stderr


@pytest.mark.parametrize("hook", ["check-on-stop.sh", "require-lessons.sh"])
def test_a_blocked_subagent_may_finish(failing_repo: Path, hook: str) -> None:
    result = run(
        hook,
        cwd=str(failing_repo),
        last_assistant_message="**BLOCKED:** no access to example.org",
    )

    assert result.returncode == 0


def test_a_report_delivered_with_the_handback_tool_counts(tmp_path: Path) -> None:
    transcript = tmp_path / "agent.jsonl"
    call = {
        "type": "tool_use",
        "name": "SubagentHandback",
        "input": {"message": "Done.\nLESSONS: none"},
    }
    transcript.write_text(
        json.dumps({"type": "user", "message": {"content": "go"}})
        + "\n"
        + json.dumps({"type": "assistant", "message": {"content": [call]}})
        + "\n"
    )

    result = run(
        "require-lessons.sh",
        last_assistant_message="Reported.",
        agent_transcript_path=str(transcript),
    )

    assert result.returncode == 0
