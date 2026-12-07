-- 009: Deliveries page details (Walker approved Dec 7 2026, t1959u). ADDITIVE ONLY.
-- Adds optional columns to movements for restock_in rows ("deliveries"):
--   delivery_group : groups the per-product rows of one delivery (same date) together
--   source_note    : where the delivery info came from, e.g. "Habeeb's notes", "Main's records"
--   cost           : optional cost of that line (for later comparison with payments to Main)
--   amount_paid    : optional amount paid for that line
-- Plus one settings table for the optional "start date" of "Since the start".
-- Nothing existing is changed or dropped. Until this is applied, the app stores these details
-- in a hidden marker at the end of movements.note (see app.js DELIVERY META) and keeps the
-- start date on the device.

alter table public.movements add column if not exists delivery_group text;
alter table public.movements add column if not exists source_note text;
alter table public.movements add column if not exists cost numeric(12,2);
alter table public.movements add column if not exists amount_paid numeric(12,2);

create table if not exists public.app_settings (
  key text primary key,
  value text,
  updated_at timestamptz default now()
);
alter table public.app_settings enable row level security;
drop policy if exists signed_in_all on public.app_settings;
create policy signed_in_all on public.app_settings for all to authenticated using (true) with check (true);
revoke all on public.app_settings from anon;
grant select, insert, update, delete on public.app_settings to authenticated;
grant select, insert, update, delete on public.app_settings to service_role;
