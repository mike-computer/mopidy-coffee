#!/usr/bin/env bash
# commit-msg hook: the first line must be a Conventional Commit.
set -euo pipefail

header="$(head -n 1 "$1")"
types='build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test'

# Git writes these itself.
if [[ "$header" =~ ^(Merge|Revert|fixup!|squash!)\  ]]; then
  exit 0
fi
if [[ "$header" =~ ^($types)(\([a-z0-9-]+\))?!?:\ [^\ ] ]]; then
  exit 0
fi

echo "Not a Conventional Commit: $header" >&2
echo "Expected: type(scope): description, with type one of ${types//|/, }" >&2
exit 1
