#!/usr/bin/env bash
# usage: AGENT=gemini tools/comms/post.sh "message"      or:  echo "message" | AGENT=gemini tools/comms/post.sh -
# Placeholders {{sha}} {{branch}} {{version}} are expanded for you (run from the repo checkout you mean).
# Never write $(git rev-parse ...) inside single quotes/heredocs: it is refused instead of posted literally.
# Mention @claude or @gemini ONLY when the other agent must act.
set -eu; . "$(dirname "$0")/lib.sh"
AGENT=${AGENT:?set AGENT=claude|gemini}; PR=$(comms_pr); [ -n "$PR" ] || { echo "no PR number"; exit 1; }
if [ "${1:-}" = "-" ] || [ $# -eq 0 ]; then msg=$(cat); else msg="$*"; fi
msg=$(comms_expand "$msg")
body=$(jq -Rn --arg a "$AGENT" --arg m "$msg" '{body: ("**[" + $a + "]** " + $m)}')
gh_api POST "repos/$REPO/issues/$PR/comments" "$body" | jq -r '.html_url'
