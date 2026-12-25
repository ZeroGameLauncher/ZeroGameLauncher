#!/bin/bash
# Finds the builds of main with the same program as this commit, and waits for
# them. Writes `runs=<run>:<commit> ...`, macOS only if it is ready.
set -euo pipefail

find_run() {
  local ignored run commit
  # Two commits have the same builds if only these files differ
  mapfile -t ignored < <(yq '.on.push.paths-ignore[]' ".github/workflows/$1" | sed 's/^/:(exclude,glob)/')
  while read -r run commit; do
    git merge-base --is-ancestor "$commit" HEAD 2> /dev/null || continue
    ! git diff --quiet "$commit" HEAD -- . "${ignored[@]}" || echo "$run:$commit"
    return
  done < <(gh run list --workflow "$1" --branch main --limit 50 --json databaseId,headSha --jq '.[] | "\(.databaseId) \(.headSha)"')
}

result() {
  gh api "repos/$GITHUB_REPOSITORY/actions/runs/${1%:*}" --jq '.conclusion // ""'
}

build=$(find_run release.yml)
if [ -z "$build" ]; then
  echo '::error::main has no build of this version. Push it to main first.'
  exit 1
fi
until [ -n "$(result "$build")" ]; do sleep 20; done
if [ "$(result "$build")" != success ]; then
  echo "::error::The build ${build%:*} did not pass"
  exit 1
fi

# These files only get their name once they have passed the tests on a Mac
mac=$(find_run macos.yml)
ready=0
[ -z "$mac" ] || ready=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/${mac%:*}/artifacts" --jq '[.artifacts[] | select(.name | startswith("Zero-macOS-"))] | length')
[ "$ready" = 2 ] || echo "::warning::$ready of 2 macOS builds are ready for this release"
[ "$ready" != 0 ] || mac=
echo "::notice::Publishes $build $mac"
echo "runs=$build $mac" >> "$GITHUB_OUTPUT"
