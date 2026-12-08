-- Retail Night End record-keeper (approved Dec 8 2026). Separate from the inventory tables.
-- One row per business date: an exact copy of that day's Night End post plus its figures as fields.
-- No cash count / over-under fields. No cycle or monthly totals (they can be added later from business_date).
-- Written only by scripts/nightend_import.py (secret key). Signed-in app users can read, never write.
-- Safe to re-run.
create table if not exists public.retail_night_ends (
  business_date date primary key,
  post_text text not null,                          -- exact copy of the posted Night End
  expected_before_expenses numeric(12,2) not null,
  cash_expenses_total numeric(12,2) not null,
  expected_after_expenses numeric(12,2) not null,
  e_transfer numeric(12,2) not null,
  cash_plus_etransfer numeric(12,2) not null,
  cash_picked_up_total numeric(12,2) not null,
  opening_cash numeric(12,2) not null,
  retail_boxes_out numeric(10,2) not null,
  retail_regular numeric(10,2), retail_real numeric(10,2), retail_pt numeric(10,2), retail_crush numeric(10,2),
  retail_slims numeric(10,2),                       -- only when the post shows a Slims figure (e.g. Dec 6 2026)
  wholesale_boxes_out numeric(10,2),
  wholesale_regular numeric(10,2), wholesale_real numeric(10,2), wholesale_pt numeric(10,2), wholesale_crush numeric(10,2),
  wholesale_slims numeric(10,2),
  wholesale_note text,                              -- e.g. 'Moh Suri, Ankle Guy' (null when none)
  stock_cost numeric(12,2),
  estimated_profit numeric(12,2),
  total_collected numeric(12,2) not null,
  owed_total numeric(12,2) not null,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text
);

-- Expense, cash picked-up and owed lines. kind = 'expense' (label = what it was for), 'picked_up' or 'owed' (label = name).
-- amount is null when the post gives only the total (e.g. "Cash expenses: $90.80 (gas, Domo)").
create table if not exists public.retail_night_end_lines (
  id bigserial primary key,
  business_date date not null references public.retail_night_ends(business_date) on delete cascade,
  kind text not null check (kind in ('expense', 'picked_up', 'owed')),
  line_no int not null,
  label text not null,
  amount numeric(12,2),
  unique (business_date, kind, line_no)
);
create index if not exists retail_night_end_lines_date_idx on public.retail_night_end_lines(business_date);

drop trigger if exists retail_night_ends_audit on public.retail_night_ends;
create trigger retail_night_ends_audit before insert or update on public.retail_night_ends
  for each row execute function public.stamp_audit();
drop trigger if exists retail_night_ends_log on public.retail_night_ends;
create trigger retail_night_ends_log after update or delete on public.retail_night_ends
  for each row execute function public.log_change();

alter table public.retail_night_ends enable row level security;
alter table public.retail_night_end_lines enable row level security;
drop policy if exists signed_in_read on public.retail_night_ends;
create policy signed_in_read on public.retail_night_ends for select to authenticated using (true);
drop policy if exists signed_in_read on public.retail_night_end_lines;
create policy signed_in_read on public.retail_night_end_lines for select to authenticated using (true);
revoke all on public.retail_night_ends, public.retail_night_end_lines from anon;
revoke all on public.retail_night_ends, public.retail_night_end_lines from authenticated;
grant select on public.retail_night_ends, public.retail_night_end_lines to authenticated;
grant select, insert, update, delete on public.retail_night_ends, public.retail_night_end_lines to service_role;
grant usage, select on sequence public.retail_night_end_lines_id_seq to service_role;
