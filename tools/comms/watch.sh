#!/usr/bin/env bash
# Free background poller (plain bash + curl, no model calls). Keeps comments from the comms PR in
# $COMMS_DIR/inbox.md. Only a comment that mentions @$AGENT (and was not written by $AGENT) is "addressed":
# it is copied to $COMMS_DIR/ADDRESSED.md and, if WAKE_CMD is set, WAKE_CMD is run (e.g. start the agent).
# usage: AGENT=gemini tools/comms/watch.sh      (run it in its own tmux window)
set -u; . "$(dirname "$0")/lib.sh"
AGENT=${AGENT:?set AGENT=claude|gemini}; PR=$(comms_pr); INTERVAL=${INTERVAL:-20}
[ -n "$PR" ] || { echo "no PR number"; exit 1; }
TOKEN=$(comms_token); [ -n "$TOKEN" ] || { echo "no token"; exit 1; }
URL="https://api.github.com/repos/$REPO/issues/$PR/comments?per_page=100"
ETAG="$COMMS_DIR/etag"; LAST="$COMMS_DIR/last_id"
H=(-H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json")
if [ ! -f "$LAST" ]; then # start from now: no backlog flood
  curl -fsS "${H[@]}" "$URL" | jq '[.[].id]|max // 0' > "$LAST"
fi
echo "watching PR #$PR as $AGENT every ${INTERVAL}s (304s are free)"
while true; do
  code=$(curl -s -o "$COMMS_DIR/body" -D "$COMMS_DIR/hdr" -w '%{http_code}' "${H[@]}" \
    -H "If-None-Match: $(cat "$ETAG" 2>/dev/null)" "$URL")
  if [ "$code" = 200 ]; then
    grep -i '^etag:' "$COMMS_DIR/hdr" | head -1 | sed 's/^[^:]*: *//; s/\r//' > "$ETAG"
    last=$(cat "$LAST")
    jq -c --argjson l "$last" '.[]|select(.id>$l)|{id,body}' "$COMMS_DIR/body" | while read -r row; do
      id=$(jq -r .id <<<"$row"); body=$(jq -r .body <<<"$row")
      printf '\n--- #%s %s\n%s\n' "$id" "$(date -u +%H:%M:%SZ)" "$body" >> "$COMMS_DIR/inbox.md"
      if grep -qi "@$AGENT" <<<"$body" && ! grep -q "^\*\*\[$AGENT\]\*\*" <<<"$body"; then
        printf '\n--- #%s\n%s\n' "$id" "$body" >> "$COMMS_DIR/ADDRESSED.md"
        echo "[$(date -u +%T)] addressed message #$id"
        [ -n "${WAKE_CMD:-}" ] && ( eval "$WAKE_CMD" ) >/dev/null 2>&1 &
      fi
    done
    jq '[.[].id]|max // 0' "$COMMS_DIR/body" > "$LAST"
  fi
  sleep "$INTERVAL"
done
