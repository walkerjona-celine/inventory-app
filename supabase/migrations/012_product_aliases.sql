-- Optional aliases / abbreviations for each product (Dispatch matching and the product editor).
-- Safe to re-run. The app also stores the same lists in app_settings under products:aliases
-- so edits still sync if this column is not on the live project yet.
alter table public.products add column if not exists aliases text;
