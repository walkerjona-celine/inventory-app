-- Purchase cost per box, by product family (Walker Dec 6 2026 Current value page).
-- Same figures as the master rulebook: Regular $500, Real $800, PT $800, Crush $900, Slims no price yet.
-- Not yet applied to the live project from the box (Postgres is blocked); the app falls back to config.js until this is pasted into the Supabase SQL Editor.
-- Safe to re-run.
create table if not exists public.category_costs (
  family text primary key,
  cost_per_box numeric(10,2),   -- null means no price yet; that family is left out of the dollar total
  updated_at timestamptz,
  updated_by text
);

insert into public.category_costs (family, cost_per_box) values
  ('Regular', 500),
  ('Real', 800),
  ('PT', 800),
  ('Crush', 900),
  ('Slims', null)
on conflict (family) do update set cost_per_box = excluded.cost_per_box;

alter table public.category_costs enable row level security;
drop policy if exists signed_in_read on public.category_costs;
create policy signed_in_read on public.category_costs for select to authenticated using (true);
revoke all on public.category_costs from anon;
revoke all on public.category_costs from authenticated;
grant select on public.category_costs to authenticated;
grant select, insert, update, delete on public.category_costs to service_role;
