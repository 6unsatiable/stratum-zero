#!/usr/bin/env bash
# Post-deploy smoke test. Usage: smoke-test.sh [BASE ...]   (or BASES="url url", default: BASE or http://127.0.0.1)
# On the LXC auto-update.sh runs it against the game server (:8080) AND nginx (:80), so proxy gaps
# (missing /api/ or /ws location, HTML served instead of JSON) are caught.
# Checks per base: /health, /api/rooms is JSON, /ws handshake. Account round trip: the FIRST base registers a
# throwaway key-only account "smoke_<random>" (no password; the server prunes smoke_* accounts after ~10 min) and
# key-logs-in; later bases only key-login with that key (registration is rate limited to 5/h per IP).
# Exit 0 = all pass; 1 = failure, with "SMOKE FAIL: <reason>" on stderr. Prints a JSON summary line on stdout:
# SMOKE_RESULT {"ok":true,"checks":{...},"error":null}
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(dirname "$HERE")
WSMOD=${WS_MODULE:-$ROOT/server/node_modules/ws}
[ -d "$WSMOD" ] || WSMOD=$ROOT/node_modules/ws
if [ $# -gt 0 ]; then BASES=("$@"); else read -r -a BASES <<<"${BASES:-${BASE:-http://127.0.0.1}}"; fi
EXPECT_COMMIT=${EXPECT_COMMIT:-}
CT=${SMOKE_TIMEOUT:-8}
declare -A RES
ERR=""
fail() { ERR="$1"; echo "SMOKE FAIL: $1" >&2; }
mark() { RES["$1"]=$2; }
need() { command -v "$1" >/dev/null || { fail "missing tool: $1"; return 1; }; }

summary() {
  local out="" k first=1
  for k in "${!RES[@]}"; do [ $first = 1 ] || out+=","; first=0; out+="\"$k\":${RES[$k]}"; done
  local ok=true; [ -n "$ERR" ] && ok=false
  local e; e=$(printf '%s' "$ERR" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(s?JSON.stringify(s):"null"))' 2>/dev/null || echo null)
  echo "SMOKE_RESULT {\"ok\":$ok,\"checks\":{$out},\"error\":${e:-null}}"
}

need curl && need node || { summary; exit 1; }
[ -d "$WSMOD" ] || { fail "ws module not found (looked in $WSMOD); run npm ci"; summary; exit 1; }

jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{let v=JSON.parse(s);for(const k of process.argv[1].split("."))v=v?.[k];process.stdout.write(v==null?"":String(v))}catch{process.exit(3)}})' "$1"; }
http() { # method url [json-body] -> sets CODE BODY CTYPE
  local m=$1 u=$2 b=${3:-} tmp; tmp=$(mktemp)
  local args=(-s -m "$CT" -o "$tmp" -w '%{http_code} %{content_type}' -X "$m")
  [ -n "$b" ] && args+=(-H 'content-type: application/json' -d "$b")
  [ -n "${AUTH:-}" ] && args+=(-H "authorization: Bearer $AUTH")
  local meta; meta=$(curl "${args[@]}" "$u") || { CODE=000; CTYPE=""; BODY=""; rm -f "$tmp"; return; }
  CODE=${meta%% *}; CTYPE=${meta#* }; BODY=$(cat "$tmp"); rm -f "$tmp"
}

ws_check() { # base
  local u=${1/#http/ws}/ws
  WS_URL=$u WS_MOD=$WSMOD node -e '
const WebSocket = require(process.env.WS_MOD);
const ws = new WebSocket(process.env.WS_URL, { handshakeTimeout: 6000 });
const t = setTimeout(() => { console.error("timeout"); process.exit(2); }, 8000);
ws.on("open", () => { ws.send(JSON.stringify({ t: "ping_keepalive", ts: 1 })); });
ws.on("message", (m) => { if (String(m).includes("pong_keepalive")) { clearTimeout(t); ws.close(); process.exit(0); } });
ws.on("unexpected-response", (_q, r) => { console.error("HTTP " + r.statusCode); process.exit(2); });
ws.on("error", (e) => { console.error(e.message); process.exit(2); });' 2>&1
}

KEY=""
for BASE in "${BASES[@]}"; do
  BASE=${BASE%/}; P=$BASE; AUTH=""
  # 1. /health
  http GET "$BASE/health"
  [ "$CODE" = 200 ] || { fail "$P/health returned HTTP $CODE (want 200)"; mark "health@$P" false; break; }
  [ "$(jget status <<<"$BODY")" = ok ] || { fail "$P/health is not JSON with status=ok (got: ${BODY:0:80})"; mark "health@$P" false; break; }
  C=$(jget commit <<<"$BODY"); [ -n "$C" ] || { fail "$P/health has no commit"; mark "health@$P" false; break; }
  if [ -n "$EXPECT_COMMIT" ] && [ "$C" != "$EXPECT_COMMIT" ]; then fail "$P/health commit $C != expected $EXPECT_COMMIT (old process still running?)"; mark "health@$P" false; break; fi
  mark "health@$P" true
  # 2. /api/rooms must be JSON, not the SPA index.html fallback
  http GET "$BASE/api/rooms"
  if [ "$CODE" != 200 ] || [[ "$CTYPE" != application/json* ]] || ! jget rooms <<<"$BODY" >/dev/null 2>&1 || [ -z "$(printf '%s' "$BODY" | grep -o '"rooms"')" ]; then
    fail "$P/api/rooms not JSON (HTTP $CODE, content-type '$CTYPE'); proxy missing /api/ location?"; mark "rooms@$P" false; break
  fi
  mark "rooms@$P" true
  # 3. account round trip
  if [ -z "$KEY" ]; then
    NAME="smoke_$(head -c6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    http POST "$BASE/api/register" "{\"username\":\"$NAME\"}"
    if [ "$CODE" = 429 ]; then mark "register@$P" true; echo "note: register rate limited (429), skipping account round trip" >&2
    elif [ "$CODE" = 200 ] && [[ "$CTYPE" == application/json* ]] && [ -n "$(jget accountKey <<<"$BODY")" ]; then KEY=$(jget accountKey <<<"$BODY"); mark "register@$P" true
    else fail "$P/api/register failed (HTTP $CODE, content-type '$CTYPE', body ${BODY:0:80})"; mark "register@$P" false; break; fi
  fi
  if [ -n "$KEY" ]; then
    http POST "$BASE/api/key-login" "{\"key\":\"$KEY\"}"
    TOK=$(jget sessionToken <<<"$BODY")
    if [ "$CODE" != 200 ] || [ -z "$TOK" ]; then fail "$P/api/key-login failed (HTTP $CODE, ${BODY:0:80})"; mark "login@$P" false; break; fi
    AUTH=$TOK http GET "$BASE/api/me"
    [ "$CODE" = 200 ] || { fail "$P/api/me with session token returned HTTP $CODE"; mark "login@$P" false; break; }
    AUTH=$TOK http POST "$BASE/api/logout" '{}'
    mark "login@$P" true
  fi
  # 4. WebSocket handshake + app-level pong
  if OUT=$(ws_check "$BASE"); then mark "ws@$P" true; else fail "$P/ws handshake failed: ${OUT:0:120}"; mark "ws@$P" false; break; fi
done
summary
[ -z "$ERR" ]
