#!/usr/bin/env bash
# Stop hook: run `make check` and refuse to finish while it fails.
set -uo pipefail

cwd="$(jq -r '.cwd // empty')"
root="$(git -C "${cwd:-$PWD}" rev-parse --show-toplevel 2>/dev/null)" || exit 0
cd "$root" || exit 0

# Nothing to run before `make setup`, or on a branch without the tooling.
[[ -f Makefile && -x .venv/bin/ruff && -x web/node_modules/.bin/eslint ]] || exit 0

# Identify the working tree, untracked files included, by the tree object git
# would store for it. The index and objects written for that are thrown away.
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
mkdir "$scratch/objects"
cp "$(git rev-parse --git-path index)" "$scratch/index" 2>/dev/null
tree="$(
  export GIT_INDEX_FILE="$scratch/index"
  GIT_ALTERNATE_OBJECT_DIRECTORIES="$(realpath "$(git rev-parse --git-path objects)")"
  export GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_OBJECT_DIRECTORY="$scratch/objects"
  git add --all && git write-tree
)" || tree=""

# Kept in the git directory, so every worktree has its own and none is tracked.
passed="$(git rev-parse --git-path claude-check-passed)"
[[ -n "$tree" && "$(cat "$passed" 2>/dev/null)" == "$tree" ]] && exit 0

if output="$(make check 2>&1)"; then
  echo "$tree" >"$passed"
  exit 0
fi
printf 'make check fails. Fix it before finishing.\n\n%s\n' "$(tail -n 150 <<<"$output")" >&2
exit 2
