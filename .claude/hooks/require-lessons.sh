#!/usr/bin/env bash
# SubagentStop hook: the final message must say which lessons were recorded.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/subagent-report.sh"

input="$(cat)"
if already_sent_back || is_blocked || reports LESSONS; then
  exit 0
fi

cat >&2 <<'MESSAGE'
Your final message has no LESSONS: line. Did you, a check or a reviewer catch a
mistake that another agent could repeat? See .claude/rules/lessons.md.
Send the complete final message again, with one line added: what you recorded or
propose and where, or `LESSONS: none`.
MESSAGE
exit 2
