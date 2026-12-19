#!/usr/bin/env bash
# Run one test suite N times SEQUENTIALLY and report the pass rate (use it to prove a test is not flaky).
#   scripts/flake-check.sh N <suite> [extra args...]
#   suites: leak world drop progression social accounts bot ai | e2e [scenario...] | features | juice | e2e-drop | "cmd:<any shell command>"
#   e.g.  scripts/flake-check.sh 5 leak        scripts/flake-check.sh 5 e2e loop      STRATUM_SEED=7 scripts/flake-check.sh 3 world
# Every run uses the same fixed STRATUM_SEED (default 424242, see server/test/seed.ts and e2e/lib.mjs); pass STRATUM_SEED=n to try another.
# Per-run logs: $FLAKE_OUT (default e2e/out/flake/<suite>-<i>.log). Exit 0 only if every run passed.
set -uo pipefail
[ $# -ge 2 ] || { sed -n '2,8p' "$0"; exit 2; }
N=$1; SUITE=$2; shift 2
case "$N" in ''|*[!0-9]*) echo "N must be a positive integer"; exit 2;; esac
ROOT=$(cd "$(dirname "$0")/.." && pwd); cd "$ROOT"
export STRATUM_SEED=${STRATUM_SEED:-424242}
OUT=${FLAKE_OUT:-$ROOT/e2e/out/flake}; mkdir -p "$OUT"
case "$SUITE" in
  leak|world|drop|progression|social|accounts|bot|ai) CMD=(npx tsx "server/test/$SUITE.ts" "$@");;
  e2e) CMD=(node e2e/playthrough.mjs "$@");;
  features) CMD=(node e2e/features.mjs "$@");;
  juice) CMD=(node e2e/juice.mjs "$@");;
  e2e-drop) CMD=(node e2e/drop.mjs "$@");;
  cmd:*) CMD=(bash -c "${SUITE#cmd:}");;
  *) echo "unknown suite $SUITE"; exit 2;;
esac
TAG=$(echo "$SUITE $*" | tr -c 'A-Za-z0-9\n' '_' | sed 's/_*$//')
pass=0; fail=0; failed=()
for i in $(seq 1 "$N"); do
  log="$OUT/$TAG-$i.log"; t0=$(date +%s)
  if "${CMD[@]}" >"$log" 2>&1; then pass=$((pass+1)); r=PASS; else fail=$((fail+1)); failed+=("$i"); r=FAIL; fi
  echo "run $i/$N $r ($(( $(date +%s) - t0 ))s) $log"
done
echo "flake-check: $SUITE ${*:-} seed=$STRATUM_SEED  $pass/$N passed ($(( 100 * pass / N ))%)"
if [ "$fail" -gt 0 ]; then
  echo "failed runs: ${failed[*]}  (see logs in $OUT; first failure tail:)"; tail -n 12 "$OUT/$TAG-${failed[0]}.log"
  echo "rerun: STRATUM_SEED=$STRATUM_SEED ${CMD[*]}"; exit 1
fi
