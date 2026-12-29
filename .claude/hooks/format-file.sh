#!/usr/bin/env bash
# PostToolUse hook: format the file that was just edited or written.
set -uo pipefail

file="$(jq -r '.tool_input.file_path // empty')"
[[ -f "$file" ]] || exit 0
root="$(git -C "$(dirname "$file")" rev-parse --show-toplevel 2>/dev/null)" || exit 0
path="$(realpath "$file")"
root="$(realpath "$root")"

case "${path#"$root"/}" in
  .agents/* | .claude/* | design/* | openspec/*) ;;
  web/*)
    prettier="$root/web/node_modules/.bin/prettier"
    [[ -x "$prettier" ]] || exit 0
    cd "$root/web" && "$prettier" --write --ignore-unknown --log-level=error "$path"
    ;;
  *.py)
    ruff="$root/.venv/bin/ruff"
    [[ -x "$ruff" ]] || exit 0
    cd "$root" && "$ruff" format --quiet "$path"
    ;;
esac

# A file that does not parse yet is reported by `make check`, not here.
exit 0
