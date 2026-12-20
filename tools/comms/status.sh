#!/usr/bin/env bash
# Is the other agent actually receiving? Lists recent @mentions and whether they got an eyes receipt.
# usage: tools/comms/status.sh [N]    (works for either side; no model tokens)
set -eu; . "$(dirname "$0")/lib.sh"; PR=$(comms_pr); N=${1:-8}
total=$(gh_api GET "repos/$REPO/issues/$PR" | jq .comments); pg=$(( (total + 99) / 100 ))
gh_api GET "repos/$REPO/issues/$PR/comments?per_page=100&page=$pg" | jq -r --argjson n "$N" '[.[]|select(.body|test("@(claude|gemini)"))]|.[-$n:][]|"\(.id) \(.created_at) eyes=\(.reactions.eyes) \(.body|.[0:90]|gsub("\n";" "))"'
