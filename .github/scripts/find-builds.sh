#!/bin/bash
# Finds the build of main with the same program as this commit, and waits for
# it. Writes `run`, `commit` and `mac`, the result of the test on a Mac.
set -euo pipefail
runs=repos/$GITHUB_REPOSITORY/actions/runs

# Two commits have the same builds if only these files differ
mapfile -t ignored < <(yq '.on.push.paths-ignore[]' .github/workflows/release.yml | sed 's/^/:(exclude,glob)/')
run=
while read -r id commit; do
  git merge-base --is-ancestor "$commit" HEAD 2> /dev/null || continue
  ! git diff --quiet "$commit" HEAD -- . "${ignored[@]}" || run=$id
  break
done < <(gh run list --workflow release.yml --branch main --limit 50 --json databaseId,headSha --jq '.[] | "\(.databaseId) \(.headSha)"')
if [ -z "$run" ]; then
  echo '::error::main has no build of this version. Push it to main first.'
  exit 1
fi

until result=$(gh api "$runs/$run" --jq '.conclusion // ""') && [ -n "$result" ]; do sleep 20; done
if [ "$result" != success ]; then
  echo "::error::The build $run did not pass"
  exit 1
fi

mac=$(gh api "repos/$GITHUB_REPOSITORY/commits/$commit/status" --jq '[.statuses[] | select(.context == "macOS")][0].state // "missing"')
[ "$mac" = success ] || echo "::warning::Result of the test on a Mac: $mac"
echo "::notice::Publishes the build $run of $commit"
printf '%s\n' "run=$run" "commit=$commit" "mac=$mac" >> "$GITHUB_OUTPUT"
