#!/usr/bin/env bash
# Gate Gemini's Two Rooms branch onto the current deploy branch.
# Usage: scripts/gate-tworooms.sh [deploy-branch]
set -euo pipefail

GEMINI="origin/gemini/s03-s14-tworooms-voices"
DEPLOY="${1:-$(git rev-parse --abbrev-ref HEAD)}"

git fetch origin
git checkout "$DEPLOY"

# Files Gemini changed relative to the merge base.
GEMINI_FILES="$(git diff --name-only "$DEPLOY"..."$GEMINI")"

# Merge; conflicts are expected and resolved below.
git merge --no-edit "$GEMINI" || true

# Resolve: take Gemini's side only for files it alone changed.
# Anything else is a real conflict and needs a human decision.
for f in $(git diff --name-only --diff-filter=U); do
  case "$f" in
    *package-lock.json|*.min.*|*generated*)
      echo "GENERATED: $f -- regenerate, do not hand-edit"
      ;;
    *)
      if printf '%s\n' "$GEMINI_FILES" | grep -qxF "$f"; then
        git checkout --theirs -- "$f"
        git add -- "$f"
        echo "RESOLVED (theirs): $f"
      else
        echo "MANUAL: $f -- both sides changed"
      fi
      ;;
  esac
done

# Stop here if anything still needs a human.
if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
  echo "Unresolved conflicts remain; aborting before commit."
  exit 1
fi

git commit --no-edit

npm run typecheck
npm run build
npm test

# Two-client browser/e2e script, if present and Playwright is installed.
if [ -d e2e ]; then
  ls e2e
  if npx --no-install playwright --version >/dev/null 2>&1; then
    echo "Playwright available; run the two-rooms script explicitly."
  else
    echo "Playwright not installed; e2e NOT run."
  fi
else
  echo "No e2e/ directory; e2e NOT run."
fi

git push
