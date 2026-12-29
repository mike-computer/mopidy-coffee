"""Run every check of `make check` in parallel and print only what failed."""

import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import NamedTuple

import failure_log

PNPM = ("pnpm", "-C", "web", "--silent", "exec")


class Check(NamedTuple):
    command: tuple[str, ...]
    pattern: str = ""
    """Finds rule codes or test names in the output, for the failure log."""


CHECKS = {
    "python format": Check(("ruff", "format", "--check", "--diff")),
    "python lint": Check(("ruff", "check"), r"^([A-Z]+[0-9]+) "),
    "python types": Check(("ty", "check"), r"^(?:error|warning)\[([\w-]+)\]"),
    "python tests": Check(
        ("pytest", "--quiet", "--cov"),
        r"^(?:FAILED|ERROR) (\S+)|^FAIL Required test (coverage)|\+ (Timeout) \+",
    ),
    "python unused code": Check(("vulture",), r": (unused \w+)"),
    "web format": Check((*PNPM, "prettier", "--check", ".")),
    "web lint": Check(
        (*PNPM, "eslint", "--max-warnings=0", "."),
        r"^ +\d+:\d+ +(?:error|warning) .* ([\w@/-]+)$",
    ),
    "web types": Check((*PNPM, "tsc", "--build"), r"error (TS\d+)"),
    "web tests": Check(
        (*PNPM, "vitest", "run", "--coverage"),
        r"^ *FAIL +(.+)$|^ERROR: (Coverage)",
    ),
    "web unused code": Check((*PNPM, "knip"), r"^(Un[\w ]+) \(\d+\)"),
}


def run(command: tuple[str, ...]) -> tuple[int, str, float]:
    start = time.monotonic()
    result = subprocess.run(
        command,
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
    )
    return result.returncode, result.stdout, time.monotonic() - start


def find_codes(pattern: str, output: str) -> list[str]:
    if not pattern:
        return []
    matches = re.finditer(pattern, output, re.MULTILINE)
    return sorted({match[match.lastindex or 0] for match in matches})


def main() -> int:
    start = time.monotonic()
    failures: dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=len(CHECKS)) as pool:
        futures = {
            pool.submit(run, check.command): name for name, check in CHECKS.items()
        }
        for future in as_completed(futures):
            name = futures[future]
            code, output, seconds = future.result()
            print(f"{'FAIL' if code else 'ok':4}  {name} ({seconds:.1f}s)", flush=True)
            if code:
                failures[name] = output

    for name, output in failures.items():
        print(f"\n----- {name}: {' '.join(CHECKS[name].command)}\n{output.rstrip()}")
    failure_log.record(
        {
            name: find_codes(CHECKS[name].pattern, text)
            for name, text in failures.items()
        }
    )
    summary = f"failed: {', '.join(failures)}" if failures else "all checks passed"
    print(f"\n{summary} ({time.monotonic() - start:.1f}s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
