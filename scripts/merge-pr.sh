#!/usr/bin/env bash
# Squash-merge a pull request, but only the commit that CI has passed.
#
#   scripts/merge-pr.sh <number> <commit> <subject> <file with the message body>
#
# Waits for CI. Exits with 0 only if GitHub says that the PR is merged, and
# deletes the branch only then. PRs that build on it are pointed at its base.
set -euo pipefail

number=$1 commit=$2 subject="$3 (#$1)" body=$4

run=""
for _ in $(seq 24); do # The run appears some seconds after a push.
  run=$(gh run list --workflow CI --commit "$commit" --event pull_request \
    --limit 1 --json databaseId --jq '.[0].databaseId // empty')
  [ -n "$run" ] && break
  sleep 5
done
[ -n "$run" ] || { echo "No CI run for $commit." >&2; exit 1; }

gh run watch "$run" --exit-status --interval 15 >/dev/null || {
  echo "CI did not pass; nothing is merged:" >&2
  gh run view "$run" >&2
  exit 1
}

# Refuses when somebody has pushed since.
gh pr merge "$number" --squash --match-head-commit "$commit" \
  --subject "$subject" --body-file "$body"

for _ in 1 2 3 4 5; do
  state=$(gh pr view "$number" --json state --jq .state)
  [ "$state" = MERGED ] && break
  sleep 2
done
[ "$state" = MERGED ] || { echo "The PR is $state, not merged." >&2; exit 1; }

branch=$(gh pr view "$number" --json headRefName --jq .headRefName)
# GitHub closes the PRs that build on a deleted branch, and they cannot be opened
# again. Their branches still need a merge of the new base afterwards.
base=$(gh pr view "$number" --json baseRefName --jq .baseRefName)
for stacked in $(gh pr list --base "$branch" --json number --jq '.[].number'); do
  gh pr edit "$stacked" --base "$base" >/dev/null
  echo "Pointed #$stacked at $base."
done
gh api --silent --method DELETE "repos/{owner}/{repo}/git/refs/heads/$branch"
echo "Merged #$number and deleted $branch."
