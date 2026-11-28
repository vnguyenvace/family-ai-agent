#!/usr/bin/env bash
# Recreate the nBOT demo family in LOCAL Supabase (dates relative to today).
# Usage (from the repo root or app/): app/scripts/demo.sh [time-zone]
set -euo pipefail
cd "$(dirname "$0")/.."                       # app/
TZ_NAME="${1:-$(readlink /etc/localtime | sed 's|.*/zoneinfo/||')}"
STATUS=$(cd .. && supabase status -o json 2>/dev/null) || { echo "Local Supabase isn't running: run 'supabase start' first." >&2; exit 1; }
key() { echo "$STATUS" | python3 -c "import json,sys; print(json.load(sys.stdin)['$1'])"; }
SMOKE_SUPABASE_URL="$(key API_URL)" \
SMOKE_SUPABASE_KEY="$(key PUBLISHABLE_KEY)" \
SUPABASE_SECRET_KEY="$(key SECRET_KEY)" \
DEMO_TZ="$TZ_NAME" \
node scripts/seed-demo.mjs
