#!/usr/bin/env bash
# One file to paste into the Supabase SQL Editor: all migrations, then the seed.
cd "$(dirname "$0")/.." && cat supabase/migrations/*.sql supabase/seed/seed.sql > supabase/setup_all.sql && echo "wrote supabase/setup_all.sql"
