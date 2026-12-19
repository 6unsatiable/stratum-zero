#!/usr/bin/env bash
# usage: AGENT=gemini tools/comms/post.sh "message (mention @claude or @gemini to wake the other)"
set -eu; . "$(dirname "$0")/lib.sh"
AGENT=${AGENT:?set AGENT=claude|gemini}; PR=$(comms_pr); [ -n "$PR" ] || { echo "no PR number"; exit 1; }
body=$(jq -Rn --arg a "$AGENT" --arg m "$*" '{body: ("**[" + $a + "]** " + $m)}')
gh_api POST "repos/$REPO/issues/$PR/comments" "$body" | jq -r '.html_url'
