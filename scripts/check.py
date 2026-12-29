"""Run every check of `make check` in parallel and print only what failed."""

import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

PNPM = ("pnpm", "-C", "web", "--silent", "exec")

CHECKS: dict[str, tuple[str, ...]] = {
    "python format": ("ruff", "format", "--check", "--diff"),
    "python lint": ("ruff", "check"),
    "python types": ("ty", "check"),
    "python tests": ("pytest", "--quiet", "--cov"),
    "python unused code": ("vulture",),
    "web format": (*PNPM, "prettier", "--check", "."),
    "web lint": (*PNPM, "eslint", "--max-warnings=0", "."),
    "web types": (*PNPM, "tsc", "--build"),
    "web tests": (*PNPM, "vitest", "run", "--coverage"),
    "web unused code": (*PNPM, "knip"),
}


def run(command: tuple[str, ...]) -> tuple[int, str, float]:
    start = time.monotonic()
    result = subprocess.run(
        command,
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    return result.returncode, result.stdout, time.monotonic() - start


def main() -> int:
    start = time.monotonic()
    failures: dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=len(CHECKS)) as pool:
        futures = {pool.submit(run, command): name for name, command in CHECKS.items()}
        for future in as_completed(futures):
            name = futures[future]
            code, output, seconds = future.result()
            print(f"{'FAIL' if code else 'ok':4}  {name} ({seconds:.1f}s)", flush=True)
            if code:
                failures[name] = output

    for name, output in failures.items():
        print(f"\n----- {name}: {' '.join(CHECKS[name])}\n{output.rstrip()}")
    summary = f"failed: {', '.join(failures)}" if failures else "all checks passed"
    print(f"\n{summary} ({time.monotonic() - start:.1f}s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
