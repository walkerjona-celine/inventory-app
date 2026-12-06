# Inventory app (stage 1)

Phone-friendly count pages for Main, Garage, Retail and Minivan, a Restock page, a count summary (counted vs expected), past entries and places.
Static site (GitHub Pages) + Supabase (Postgres, auth, row-level security). No build step.

- `index.html`, `app.js`, `style.css`, `config.js` – the front end. `config.js` holds only the public URL and publishable key; every table is locked to signed-in users.
- `supabase/migrations/` – schema, people, save functions. Business data is not kept in this public repo: `scripts/build_seed_sql.py` builds `supabase/seed/seed.sql` (git-ignored) from private CSVs.
- `scripts/apply.sh [--seed]` – apply SQL over HTTPS with a Supabase access token. `supabase/setup_all.sql` – same thing as one file for the SQL Editor.
- Expected = last full count + every movement dated on/after that count date (counts are taken in the morning).
