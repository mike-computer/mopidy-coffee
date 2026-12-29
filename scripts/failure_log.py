"""Remember which checks failed, so that repeated mistakes can become rules.

The log lives in the common git directory: shared by all worktrees, never tracked.
`make check` writes it, `make lessons` prints it.
"""

import fcntl
import json
import os
import subprocess
import sys
from collections import defaultdict
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path

MAX_BYTES = 500_000
MAX_CODES = 20
MAX_CODE_LENGTH = 200


def _git(*arguments: str) -> str:
    return subprocess.run(
        ("git", *arguments), check=True, capture_output=True, text=True
    ).stdout.strip()


def log_path() -> Path:
    common = _git("rev-parse", "--path-format=absolute", "--git-common-dir")
    return Path(common) / "check-failures.jsonl"


def record(failures: Mapping[str, list[str]]) -> None:
    """Append one line per failed check. Never raises: a log must not break a gate."""
    if os.environ.get("CI"):
        return
    try:
        path = log_path()
        entry = {
            "time": datetime.now(UTC).isoformat(timespec="seconds"),
            "branch": _git("branch", "--show-current") or "(detached)",
        }
        lines = ""
        for check, codes in failures.items():
            short = [code[:MAX_CODE_LENGTH] for code in codes[:MAX_CODES]]
            lines += json.dumps({**entry, "check": check, "codes": short}) + "\n"
        with path.open("a+") as log:
            fcntl.flock(log, fcntl.LOCK_EX)  # Released when the file closes.
            if path.stat().st_size + len(lines) > MAX_BYTES:
                log.seek(0)
                newest = log.read()[-MAX_BYTES // 2 :]
                log.truncate(0)
                log.write(newest.partition("\n")[2])  # Drop the line cut in half.
            log.write(lines)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"note: could not record the failures: {error}", file=sys.stderr)


def summarize(lines: list[str]) -> list[str]:
    """Group by check and code: how often, on how many branches, and when last."""
    counts: dict[tuple[str, str], int] = defaultdict(int)
    branches: dict[tuple[str, str], set[str]] = defaultdict(set)
    last: dict[tuple[str, str], str] = {}
    for line in lines:
        try:
            entry = json.loads(line)
            for code in entry["codes"] or ["-"]:
                key = (entry["check"], code)
                counts[key] += 1
                branches[key].add(entry["branch"])
                last[key] = entry["time"][:10]
        except (ValueError, KeyError, TypeError):
            continue  # A line cut short by a full disk or a killed process.
    return [
        f"{counts[key]:5}  {len(branches[key]):8}  {last[key]}  {key[0]}: {key[1]}"
        for key in sorted(counts, key=lambda key: (-counts[key], key))
    ]


def main() -> None:
    try:
        lines = log_path().read_text().splitlines()
    except FileNotFoundError:
        lines = []
    rows = summarize(lines)
    if not rows:
        print("No failures recorded.")
        return
    print("count  branches  last        check: rule or test")
    print("\n".join(rows))


if __name__ == "__main__":
    main()
