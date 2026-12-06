#!/usr/bin/env bash
# Apply migrations + seed through the Supabase Management API (HTTPS).
# Needs a Supabase personal access token in $NOTES/secrets/supabase-pat.txt (never committed).
set -euo pipefail
NOTES=${NOTES:-/workspace/inventory-db-notes}
REF=dkfjgmrjbkkovjlfkmhy
PAT=$(tr -d '\n' < "$NOTES/secrets/supabase-pat.txt")
cd "$(dirname "$0")/.."
run() { python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$1" \
  | curl -sS -f -X POST "https://api.supabase.com/v1/projects/$REF/database/query" \
      -H "Authorization: Bearer $PAT" -H 'Content-Type: application/json' --data-binary @- >/dev/null && echo "applied $1"; }
files=(supabase/migrations/*.sql)
[ "${1:-}" = "--seed" ] && files+=(supabase/seed/seed.sql)
for f in "${files[@]}"; do run "$f"; done
