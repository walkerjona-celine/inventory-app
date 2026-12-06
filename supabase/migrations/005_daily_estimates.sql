-- Stage 2: daily estimates (one row per product per day, overall only, no per-location split).
-- Written only by scripts/nightly_import.py (secret key). Signed-in app users can read, never write.
-- Safe to re-run.
create table if not exists public.daily_estimates (
  est_date date not null,
  product_id int not null references public.products(id),
  estimate_boxes numeric(10,2) not null,          -- end-of-day estimate: basis count + movements dated basis..est_date
  counted_boxes numeric(10,2),                    -- physical count total; only filled on a count day
  basis_count_date date not null,                 -- latest COMPLETE count on or before est_date
  moved_since_count numeric(10,2) not null,       -- sum of stock_delta from basis_count_date through est_date
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text,
  primary key (est_date, product_id)
);
create index if not exists daily_estimates_date_idx on public.daily_estimates(est_date);

drop trigger if exists daily_estimates_audit on public.daily_estimates;
create trigger daily_estimates_audit before insert or update on public.daily_estimates
  for each row execute function public.stamp_audit();

alter table public.daily_estimates enable row level security;
drop policy if exists signed_in_read on public.daily_estimates;
create policy signed_in_read on public.daily_estimates for select to authenticated using (true);
revoke all on public.daily_estimates from anon;
revoke all on public.daily_estimates from authenticated;
grant select on public.daily_estimates to authenticated;
grant select, insert, update, delete on public.daily_estimates to service_role;
