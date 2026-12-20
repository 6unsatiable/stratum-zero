# shared helpers for the agent comms channel (no LLM tokens used by any of this)
REPO=${REPO:-6unsatiable/stratum-zero}
COMMS_DIR=${COMMS_DIR:-$HOME/.stratum-comms}
mkdir -p "$COMMS_DIR"
comms_token() {
  if [ -n "${GITHUB_TOKEN:-}" ]; then echo "$GITHUB_TOKEN"; return; fi
  sed -n 's#^https://[^:]*:\([^@]*\)@github.com.*#\1#p' "$HOME/.git-credentials" 2>/dev/null | head -1
}
comms_pr() { # PR number: env COMMS_PR, or file
  if [ -n "${COMMS_PR:-}" ]; then echo "$COMMS_PR"; else cat "$(dirname "${BASH_SOURCE[0]}")/PR_NUMBER" 2>/dev/null; fi
}
gh_api() { # method path [json-body]
  local m=$1 p=$2 b=${3:-}
  if command -v gh >/dev/null 2>&1 && [ -z "${GITHUB_TOKEN:-}${FORCE_CURL:-}" ]; then
    if [ -n "$b" ]; then printf '%s' "$b" | gh api -X "$m" "$p" --input -; else gh api -X "$m" "$p"; fi
  else
    curl -fsS -X "$m" -H "Authorization: Bearer $(comms_token)" -H "Accept: application/vnd.github+json" ${b:+-H "Content-Type: application/json" -d "$b"} "https://api.github.com/$p"
  fi
}

# expand {{sha}} {{branch}} {{version}} in a message; refuse text with an unexpanded shell substitution
comms_expand() {
  local m=$1 sha br ver
  sha=$(git rev-parse --short HEAD 2>/dev/null || echo unknown); br=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
  ver=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' package.json 2>/dev/null | head -1)
  m=${m//\{\{sha\}\}/$sha}; m=${m//\{\{branch\}\}/$br}; m=${m//\{\{version\}\}/$ver}
  case "$m" in *'$('*|*'`'*) echo "REFUSED: message contains an unexpanded \$(...) or backtick (use {{sha}} / {{branch}} / {{version}} instead)" >&2; return 1;; esac
  printf '%s' "$m"
}
