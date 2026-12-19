#!/usr/bin/env bash
# Create a git worktree for parallel work without paying for a full `npm ci` or a browser download.
#   scripts/worktree.sh <dir> [branch] [base-ref]     e.g. scripts/worktree.sh ../stratum-feat claude/feat origin/claude/optimistic-mayer-e4vozq
# - branch is created from base-ref (default HEAD) unless it already exists.
# - node_modules: if the new tree's package-lock.json matches this tree's, node_modules is CLONED with copy-on-write
#   (`cp -a --reflink=auto`: instant on btrfs/xfs/overlay with reflink, a normal copy otherwise) and falls back to `npm ci --prefer-offline`
#   (uses the shared ~/.npm cache) when the lockfiles differ. node_modules is deliberately not symlinked: @stratum/* workspace links
#   would then resolve into the OTHER tree and tests would silently run its code.
# - Playwright: browsers are never copied. They live in a shared dir (/opt/pw-browsers if present); this script prints the env
#   to use. e2e/lib.mjs finds `playwright` in /opt/node-tools or node_modules, and Chromium via PLAYWRIGHT_BROWSERS_PATH.
set -euo pipefail
[ $# -ge 1 ] || { sed -n '2,12p' "$0"; exit 2; }
DIR=$1; BRANCH=${2:-}; BASE=${3:-HEAD}
SRC=$(git rev-parse --show-toplevel)
if [ -n "$BRANCH" ]; then
  if git show-ref --verify --quiet "refs/heads/$BRANCH"; then git worktree add "$DIR" "$BRANCH"
  else git worktree add "$DIR" -b "$BRANCH" "$BASE"; fi
else git worktree add --detach "$DIR" "$BASE"; fi
DIR=$(cd "$DIR" && pwd)
if [ -d "$SRC/node_modules" ] && cmp -s "$SRC/package-lock.json" "$DIR/package-lock.json"; then
  cp -a --reflink=auto "$SRC/node_modules" "$DIR/node_modules"
  for w in shared server client; do [ -d "$SRC/$w/node_modules" ] && cp -a --reflink=auto "$SRC/$w/node_modules" "$DIR/$w/node_modules"; done
  # node_modules/@stratum/* are relative symlinks (../../<ws>), so after the copy they point into the NEW tree
  echo "cloned node_modules from $SRC"
else
  echo "lockfile differs (or no node_modules in $SRC): npm ci from the shared npm cache"
  (cd "$DIR" && npm ci --prefer-offline --no-audit --no-fund)
fi
PW=${PLAYWRIGHT_BROWSERS_PATH:-/opt/pw-browsers}
echo "worktree ready: $DIR"
[ -d "$PW" ] && echo "playwright browsers (shared, do not copy): export PLAYWRIGHT_BROWSERS_PATH=$PW" || echo "note: no shared Playwright browsers at $PW; install once with 'npx playwright install chromium' and point PLAYWRIGHT_BROWSERS_PATH at it"
echo "quick check: (cd $DIR && npm run test:quick)"
