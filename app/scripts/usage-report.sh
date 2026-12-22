#!/usr/bin/env bash
# Claude cost per family. Local Supabase by default; --remote for the live project (read-only).
set -euo pipefail
cd "$(dirname "$0")/.."                       # app/
if [[ " $* " == *" --remote "* ]]; then
  REF=jrnloruxkkyrdzavucfh
  export SUPABASE_URL="https://$REF.supabase.co"
  SUPABASE_SECRET_KEY=$(cd .. && supabase projects api-keys --remote=$REF --reveal -o json | python3 -c "import json,sys; print([k['api_key'] for k in json.load(sys.stdin) if k.get('type')=='secret'][0])")
else
  STATUS=$(cd .. && supabase status -o json 2>/dev/null) || { echo "Local Supabase isn't running: run 'supabase start' first." >&2; exit 1; }
  SUPABASE_URL=$(echo "$STATUS" | python3 -c "import json,sys; print(json.load(sys.stdin)['API_URL'])")
  SUPABASE_SECRET_KEY=$(echo "$STATUS" | python3 -c "import json,sys; print(json.load(sys.stdin)['SECRET_KEY'])")
  export SUPABASE_URL
fi
export SUPABASE_SECRET_KEY
node scripts/usage-report.mjs "$@"
