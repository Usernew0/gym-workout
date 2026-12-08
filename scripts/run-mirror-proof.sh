#!/usr/bin/env bash
# Run the Supabase mirror proof.
#
#   SUPABASE_URL=https://<project>.supabase.co SUPABASE_KEY_FILE=/path/to/key bash scripts/run-mirror-proof.sh
#
# The key file must exist and is never printed. MIRROR_MODE=direct skips the esbuild step and has
# the script issue the same upsert the mirror issues; the default (app) runs the mirror inside
# saveWorkoutPlanDoc, which needs the VITE_SUPABASE_* values inlined into the bundle at build time.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SUPABASE_URL:?SUPABASE_URL is required}"
: "${SUPABASE_KEY_FILE:?SUPABASE_KEY_FILE is required}"
[ -s "$SUPABASE_KEY_FILE" ] || { echo "key file is missing or empty" >&2; exit 1; }

export FIRESTORE_EMULATOR_HOST="${FIRESTORE_EMULATOR_HOST:-127.0.0.1:8090}"
MODE="${MIRROR_MODE:-app}"
OUT_BUNDLE="$(pwd)/.mirror-proof.bundle.cjs"
EMU_LOG=/tmp/mirror-emulator.log

cleanup() {
  rm -f "$OUT_BUNDLE"
  if [ -n "${EMU_PID:-}" ]; then kill "$EMU_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT

if ! (exec 3<>/dev/tcp/127.0.0.1/8090) 2>/dev/null; then
  echo "starting firestore emulator..."
  nohup npx firebase emulators:start --only firestore --project demo-gym-test > "$EMU_LOG" 2>&1 &
  EMU_PID=$!
  for _ in $(seq 1 40); do
    if (exec 3<>/dev/tcp/127.0.0.1/8090) 2>/dev/null; then break; fi
    sleep 1
  done
fi

if [ "$MODE" = "app" ]; then
  KEY_VALUE="$(cat "$SUPABASE_KEY_FILE")"
  NODE_ENV=production npx esbuild scripts/mirror-proof.ts \
    --bundle --platform=node --format=cjs --packages=external \
    --define:import.meta.env="{\"VITE_SUPABASE_URL\":\"${SUPABASE_URL}\",\"VITE_SUPABASE_ANON_KEY\":\"${KEY_VALUE}\"}" \
    --outfile="$OUT_BUNDLE" --log-level=error
  node "$OUT_BUNDLE"
else
  npx tsx scripts/mirror-proof.ts
fi
