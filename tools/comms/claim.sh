#!/usr/bin/env bash
# Atomic claims via git refs. usage: AGENT=gemini tools/comms/claim.sh claim|release|list [path-or-area] ["goal"]
# A claim is the ref refs/heads/claims/<slug>. Creating it is atomic: the push fails if the other agent already holds it.
set -eu; . "$(dirname "$0")/lib.sh"
AGENT=${AGENT:?set AGENT=claude|gemini}; cmd=${1:?claim|release|list}; area=${2:-}; goal=${3:-}
slug() { echo "$1" | sed 's#[^A-Za-z0-9._-]#__#g'; }
case "$cmd" in
  list) git ls-remote origin 'refs/heads/claims/*' | while read -r sha ref; do
          echo "${ref#refs/heads/claims/}  $(git fetch -q origin "$ref" && git log -1 --format=%s FETCH_HEAD)"; done ;;
  claim) [ -n "$area" ] || { echo "need an area/path"; exit 2; }
         tree=$(git hash-object -t tree /dev/null)
         c=$(printf '%s claims %s: %s\n' "$AGENT" "$area" "$goal" | git commit-tree "$tree")
         if git push -q origin "$c:refs/heads/claims/$(slug "$area")" 2>/dev/null; then echo "CLAIMED $area"
         else echo "REFUSED: $area is already claimed:"; git fetch -q origin "refs/heads/claims/$(slug "$area")" && git log -1 --format=%s FETCH_HEAD; exit 1; fi ;;
  release) { git push -q origin --delete "claims/$(slug "$area")" 2>/dev/null || gh_api DELETE "repos/$REPO/git/refs/heads/claims/$(slug "$area")" >/dev/null; } && echo "RELEASED $area" ;;
  *) echo "usage"; exit 2 ;;
esac
