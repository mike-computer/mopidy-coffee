"""What reviews of specs kept finding, checked for the specs and finished changes."""

import re
from functools import cache
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
SPECS = ROOT / "openspec/specs"
CHANGES = ROOT / "openspec/changes"
DELTAS = sorted(CHANGES.glob("*/specs/*/spec.md"))  # Not of archived changes.


def is_finished(delta: Path) -> bool:
    tasks = delta.parents[2] / "tasks.md"
    return tasks.exists() and "- [ ]" not in tasks.read_text()


def simplify(text: str) -> str:
    """Only words, so that a scenario equals the name of a Python or a web test."""
    text = text.lower().replace("'", "")
    return f" {re.sub(r'[^a-z0-9]+', ' ', text).strip()} "


@cache
def read_tests() -> str:
    files = [
        *ROOT.glob("tests/**/test_*.py"),
        *ROOT.glob("web/src/**/*.test.ts*"),
        *ROOT.glob("web/layout/**/*.ts"),
        *ROOT.glob("web/e2e/**/*.ts"),
    ]
    return " ".join(simplify(path.read_text()) for path in files)


def name(path: Path) -> str:
    return "/".join(path.relative_to(ROOT / "openspec").parts[:-1])


@pytest.mark.parametrize(
    "spec",
    [*sorted(SPECS.glob("*/spec.md")), *filter(is_finished, DELTAS)],
    ids=name,
)
def test_every_scenario_is_the_name_of_a_test(spec: Path) -> None:
    text = spec.read_text()
    scenarios = re.findall(r"^#### Scenario: (.+)$", text, re.MULTILINE)
    assert scenarios or "## REMOVED" in text
    untested = [each for each in scenarios if simplify(each) not in read_tests()]
    assert not untested


@pytest.mark.parametrize("delta", DELTAS, ids=name)
def test_a_new_capability_says_what_it_is_for(delta: Path) -> None:
    text = delta.read_text()
    known = (SPECS / delta.parent.name / "spec.md").exists()
    # A change that modifies an unknown capability waits for the one that adds it.
    if not known and "## MODIFIED" not in text:
        assert re.search(r"^## Purpose\n+\w", text, re.MULTILINE), (
            "Archiving would leave a TBD in the main spec."
        )
