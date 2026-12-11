-- Main Money Received (approved Dec 10 2026). One row per payment sent to Main (the supplier).
-- Signed-in app users can read, add, correct and delete (same as movements); deletes and edits are copied to audit_log.
-- Data is not kept in this public repo: the backfill is a separate private SQL file. Safe to re-run.
create table if not exists public.main_payments (
  id bigserial primary key,
  pay_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  memo text,
  source text not null default 'app',
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text
);
create index if not exists main_payments_date_idx on public.main_payments(pay_date);

drop trigger if exists main_payments_audit on public.main_payments;
create trigger main_payments_audit before insert or update on public.main_payments
  for each row execute function public.stamp_audit();
drop trigger if exists main_payments_log on public.main_payments;
create trigger main_payments_log after update or delete on public.main_payments
  for each row execute function public.log_change();

alter table public.main_payments enable row level security;
drop policy if exists signed_in_all on public.main_payments;
create policy signed_in_all on public.main_payments for all to authenticated using (true) with check (true);
revoke all on public.main_payments from anon;
revoke all on public.main_payments from authenticated;
grant select, insert, update, delete on public.main_payments to authenticated;
grant select, insert, update, delete on public.main_payments to service_role;
grant usage, select on sequence public.main_payments_id_seq to authenticated, service_role;
