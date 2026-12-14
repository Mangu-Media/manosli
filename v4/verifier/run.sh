#!/bin/bash
# Runs the live verifier set against the app worktree (default: ../app).
# usage: verifier/run.sh [<worktree>] ; exit 0 = every script passed.
#
# v1 and v6 are superseded (see README.md: v2 fixed v1's keyword, v7 fixed
# v6's track-count probe) and are intentionally not run. This mirrors the
# set used by runs/run13.log. Note that v2 performs its own `npm run build`.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
W="${1:-$HERE/../app}"
W="$(cd "$W" && pwd)" || exit 1
F=0
for v in v2 v3 v4 v5 v7 v8 v9 v10; do
  for s in "$HERE/$v"/*.sh; do
    echo "=== $v ($(basename "$s"))"
    bash "$s" "$W"
    rc=$?
    echo "$v exit=$rc"
    [ "$rc" -eq 0 ] || F=1
  done
done
exit $F
