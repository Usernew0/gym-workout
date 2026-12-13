#!/usr/bin/env bash
#
# Every proof that needs a real Firestore, in one command.
#
# It starts one emulator, generates one throwaway service account outside the tree, runs each live
# proof against it, and prints a pass or fail per script with its count. It exits non-zero if any
# script fails, and also if a proof script exists that this list does not name, so a script added
# later shows up as a gap instead of silently never running.
#
# The individual scripts stay runnable on their own; this is a wrapper, not a merge.
#
#   scripts/live-proofs.sh
#
# Environment:
#   FIREBASE_BIN   the firebase CLI (default: found on PATH, in /tmp/fbtools, or via npx)
#   JAVA_HOME      a JDK 21 or newer (firebase-tools needs it)
#   LIVE_PROOF_PORT  the Firestore emulator port (default 8091; 8080 and 8090 are often taken)
#
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PORT="${LIVE_PROOF_PORT:-8091}"
AUTH_PORT="${LIVE_PROOF_AUTH_PORT:-9099}"
STORAGE_PORT="${LIVE_PROOF_STORAGE_PORT:-9199}"
PROJECT="demo-live-proofs"

# The proofs that need a database. A script whose name ends in -live-proof.ts, or that runs a
# proof against the emulator (-emulator.ts, firestore-emulator-proof.ts), has to appear here or the
# run fails.
REGISTERED=(
  "scripts/firestore-emulator-proof.ts"
  "scripts/free-session-live-proof.ts"
  "scripts/catalogue-admin-live-proof.ts"
  "scripts/storage-rules-live-proof.ts"
  "scripts/monthly-notification-emulator.ts"
  "scripts/monthly-route-proof.ts"
  "scripts/import-specifier-proof.ts"
  "scripts/entitlement-usage-live-proof.ts"
  "scripts/webhook-secret-live-proof.ts"
  "scripts/import-e2e.ts"
  "scripts/update-proof.ts"
)

fail() { echo "live-proofs: $*" >&2; exit 1; }

# --- the tools ---------------------------------------------------------------
FIREBASE="${FIREBASE_BIN:-}"
if [ -z "$FIREBASE" ]; then
  for candidate in "$(command -v firebase 2>/dev/null)" /tmp/fbtools/node_modules/.bin/firebase; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then FIREBASE="$candidate"; break; fi
  done
fi
if [ -z "$FIREBASE" ]; then
  FIREBASE="npx --no-install firebase"
  $FIREBASE --version >/dev/null 2>&1 || fail "no firebase CLI found. Set FIREBASE_BIN to one."
fi
command -v openssl >/dev/null || fail "openssl is needed to generate the throwaway service account."
command -v npx >/dev/null || fail "npx is needed to run the proofs with tsx."

# --- the registration check --------------------------------------------------
missing=()
for script in scripts/*-live-proof.ts scripts/*-emulator.ts scripts/firestore-emulator-proof.ts; do
  [ -e "$script" ] || continue
  registered=0
  for known in "${REGISTERED[@]}"; do
    [ "$known" = "$script" ] && registered=1 && break
  done
  [ "$registered" = 1 ] || missing+=("$script")
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "live-proofs: these proof scripts exist but are not in the list, so they would never run:" >&2
  printf '  %s\n' "${missing[@]}" >&2
  exit 2
fi
for script in "${REGISTERED[@]}"; do
  [ -e "$script" ] || fail "the list names $script, but it is not in the tree."
done

# --- the emulator and its throwaway key --------------------------------------
WORK="$(mktemp -d "${TMPDIR:-/tmp}/live-proofs.XXXXXX")"
EMU_PID=""
cleanup() {
  if [ -n "$EMU_PID" ] && kill -0 "$EMU_PID" 2>/dev/null; then
    kill "$EMU_PID" 2>/dev/null
    wait "$EMU_PID" 2>/dev/null
  fi
  # The key is generated here, lives outside the tree, and never outlives the run.
  rm -rf "$WORK"
}
trap cleanup EXIT INT TERM

cat > "$WORK/firebase.json" <<JSON
{"firestore":{"rules":"firestore.rules"},"storage":{"rules":"storage.rules"},
 "emulators":{"firestore":{"host":"127.0.0.1","port":$PORT},
              "auth":{"host":"127.0.0.1","port":$AUTH_PORT},
              "storage":{"host":"127.0.0.1","port":$STORAGE_PORT},
              "ui":{"enabled":false}}}
JSON
cp "$ROOT/storage.rules" "$WORK/storage.rules" || fail "storage.rules is missing from the tree."
cat > "$WORK/firestore.rules" <<'RULES'
rules_version = "2";
service cloud.firestore {
  match /databases/{db}/documents {
    match /{document=**} { allow read, write: if true; }
  }
}
RULES

openssl genrsa -out "$WORK/key.pem" 2048 >/dev/null 2>&1 || fail "could not generate the throwaway key."
python3 - "$WORK" <<'PY' || fail "could not write the throwaway service account."
import json, sys
work = sys.argv[1]
key = open(work + '/key.pem').read()
json.dump({
    'type': 'service_account',
    'project_id': 'demo-live-proofs',
    'private_key_id': 'local-emulator-only',
    'private_key': key,
    'client_email': 'emulator@demo-live-proofs.iam.gserviceaccount.com',
    'client_id': '000000000000000000000',
    'token_uri': 'https://oauth2.googleapis.com/token',
}, open(work + '/sa.json', 'w'))
PY

for port in "$PORT" "$AUTH_PORT" "$STORAGE_PORT"; do
  [[ "$port" =~ ^[0-9]{1,5}$ ]] && (( 10#$port > 0 && 10#$port <= 65535 )) || fail "invalid emulator port: $port"
  if probe=$(timeout 1 bash -c 'exec 3<>"/dev/tcp/127.0.0.1/$1"' _ "$port" 2>&1); then
    fail "port $port is already in use; choose unused LIVE_PROOF_*_PORT values. Existing emulator data will not be reused."
  fi
done

echo "live-proofs: starting the Firestore emulator on 127.0.0.1:$PORT"
( cd "$WORK" && exec $FIREBASE emulators:start --only firestore,auth,storage --project "$PROJECT" > "$WORK/emulator.log" 2>&1 ) &
EMU_PID=$!

ready=0
for _ in $(seq 1 60); do
  kill -0 "$EMU_PID" 2>/dev/null || break
  if timeout 1 bash -c "exec 3<>/dev/tcp/127.0.0.1/$PORT" 2>/dev/null \
     && timeout 1 bash -c "exec 3<>/dev/tcp/127.0.0.1/$AUTH_PORT" 2>/dev/null \
     && timeout 1 bash -c "exec 3<>/dev/tcp/127.0.0.1/$STORAGE_PORT" 2>/dev/null; then ready=1; break; fi
  sleep 1
done
if [ "$ready" != 1 ] || ! kill -0 "$EMU_PID" 2>/dev/null; then
  echo "live-proofs: the emulator did not come up on $PORT. Its log:" >&2
  tail -20 "$WORK/emulator.log" >&2
  exit 3
fi

# --- the proofs --------------------------------------------------------------
export FIRESTORE_EMULATOR_HOST="127.0.0.1:$PORT"
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:$AUTH_PORT"
export STORAGE_EMULATOR_HOST="127.0.0.1:$STORAGE_PORT"
export IMPORT_E2E_REQUIRE_EMULATOR=1
export GCLOUD_PROJECT="$PROJECT"
export FIREBASE_PROJECT_ID="$PROJECT"
export FIREBASE_SERVICE_ACCOUNT_JSON="$(cat "$WORK/sa.json")"

failed=0
declare -a SUMMARY
for script in "${REGISTERED[@]}"; do
  printf '\n=== %s\n' "$script"
  out="$WORK/$(basename "$script" .ts).log"
  if npx tsx "$script" > "$out" 2>&1; then
    line="$(grep -E 'checks passed' "$out" | tail -1)"
    SUMMARY+=("PASS  $script  ${line:-no count printed}")
  else
    failed=1
    line="$(grep -E 'checks passed' "$out" | tail -1)"
    SUMMARY+=("FAIL  $script  ${line:-no count printed}")
    echo "--- output ---"
    tail -40 "$out"
  fi
done

printf '\n=== live proofs\n'
for row in "${SUMMARY[@]}"; do printf '%s\n' "$row"; done
if [ "$failed" != 0 ]; then
  echo "live-proofs: at least one proof failed." >&2
  exit 1
fi
echo "live-proofs: all ${#REGISTERED[@]} proofs passed."
