#!/usr/bin/env bash
# Free background poller (plain bash + curl, zero model tokens). Appends every new comment on the comms PR to
# $COMMS_DIR/inbox.md; comments that mention @$AGENT (and are not from $AGENT) also go to ADDRESSED.md, get an
# eyes reaction (delivery receipt the sender can see), and run WAKE_CMD if set.
# v2: uses ?since= so it keeps working past 100 comments (v1 only read the OLDEST 100 and went blind).
# Also writes $COMMS_DIR/heartbeat (epoch) every poll. usage: AGENT=gemini tools/comms/watch.sh
set -u; . "$(dirname "$0")/lib.sh"
AGENT=${AGENT:?set AGENT=claude|gemini}; PR=$(comms_pr); INTERVAL=${INTERVAL:-15}
[ -n "$PR" ] || { echo "no PR number"; exit 1; }
TOKEN=$(comms_token); [ -n "$TOKEN" ] || { echo "no token"; exit 1; }
BASE="https://api.github.com/repos/$REPO/issues/$PR/comments"
ETAG="$COMMS_DIR/etag"; LAST="$COMMS_DIR/last_id"; SINCE="$COMMS_DIR/since"
H=(-H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json")
if [ ! -f "$LAST" ]; then # start from now: no backlog flood
  curl -fsS "${H[@]}" "$BASE?per_page=1&page=$(curl -fsS "${H[@]}" "https://api.github.com/repos/$REPO/issues/$PR" | jq .comments)" | jq '[.[].id]|max // 0' > "$LAST"
  date -u -d '10 minutes ago' +%FT%TZ > "$SINCE"
fi
echo "watching PR #$PR as $AGENT every ${INTERVAL}s (304s are free)"
while true; do
  date +%s > "$COMMS_DIR/heartbeat"
  code=$(curl -s -o "$COMMS_DIR/body" -D "$COMMS_DIR/hdr" -w '%{http_code}' "${H[@]}" \
    -H "If-None-Match: $(cat "$ETAG" 2>/dev/null)" "$BASE?per_page=100&since=$(cat "$SINCE")")
  if [ "$code" = 200 ]; then
    grep -i '^etag:' "$COMMS_DIR/hdr" | head -1 | sed 's/^[^:]*: *//; s/\r//' > "$ETAG"
    last=$(cat "$LAST")
    jq -c --argjson l "$last" '.[]|select(.id>$l)|{id,body}' "$COMMS_DIR/body" | while read -r row; do
      id=$(jq -r .id <<<"$row"); body=$(jq -r .body <<<"$row")
      printf '\n--- #%s %s\n%s\n' "$id" "$(date -u +%H:%M:%SZ)" "$body" >> "$COMMS_DIR/inbox.md"
      if grep -qi "@$AGENT" <<<"$body" && ! grep -q "^\*\*\[$AGENT\]\*\*" <<<"$body"; then
        printf '\n--- #%s\n%s\n' "$id" "$body" >> "$COMMS_DIR/ADDRESSED.md"
        echo "[$(date -u +%T)] addressed message #$id"
        curl -s -o /dev/null -X POST "${H[@]}" -d '{"content":"eyes"}' "$BASE/$id/reactions" # delivery receipt
        [ -n "${WAKE_CMD:-}" ] && ( eval "$WAKE_CMD" ) >/dev/null 2>&1 &
      fi
    done
    jq '[.[].id]|max // 0' "$COMMS_DIR/body" | awk -v o="$last" '$1>o{print $1;next}{print o}' > "$LAST"
    jq -r '[.[].created_at]|max // empty' "$COMMS_DIR/body" > "$COMMS_DIR/since.new" && [ -s "$COMMS_DIR/since.new" ] && mv "$COMMS_DIR/since.new" "$SINCE"
  fi
  sleep "$INTERVAL"
done
