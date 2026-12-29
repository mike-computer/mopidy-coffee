#!/usr/bin/env bash
# Stop and SubagentStop hook: refuse to finish while `make check` fails.
# A subagent is sent back only once, and never when it reports BLOCKED:.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/subagent-report.sh"

input="$(cat)"
advice="Fix it before finishing."
if [[ "$(jq -r '.hook_event_name' <<<"$input")" == SubagentStop ]]; then
  if already_sent_back || is_blocked; then exit 0; fi
  advice="Fix it before finishing, or report BLOCKED: with the reason."
fi

# For a subagent in its own worktree, cwd is that worktree, while
# CLAUDE_PROJECT_DIR stays the main checkout.
cwd="$(jq -r '.cwd // empty' <<<"$input")"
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
{
  printf 'make check fails. %s\n\n' "$advice"
  tail -n 150 <<<"$output" | tail -c 9000
} | block
