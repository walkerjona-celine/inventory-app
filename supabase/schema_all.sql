-- Inventory app, stage 1 schema

-- audit helper: stamps updated_at / updated_by on every change
create or replace function public.stamp_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid()::text, new.updated_by, 'system');
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.created_by := coalesce(new.created_by, auth.uid()::text, 'system');
  end if;
  return new;
end $$;

create table if not exists public.people (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null
);

create table if not exists public.products (
  id serial primary key,
  code text unique not null,
  display_name text not null,
  family text not null,
  cartons_per_box int not null default 50 check (cartons_per_box > 0),
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text
);

create table if not exists public.locations (
  id serial primary key,
  code text unique not null,
  display_name text not null,           -- rename freely; history keys on id
  sort_order int not null default 0,
  active boolean not null default true, -- retire instead of delete
  has_loose_cartons boolean not null default true,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text
);

create table if not exists public.customers (
  id serial primary key,
  code text unique not null,
  display_name text not null,
  owner text not null default 'Retail' check (owner in ('Retail','Main')),
  charge_account boolean not null default false,
  boxes_out_class text not null default 'retail' check (boxes_out_class in ('retail','wholesale')),
  aliases text,
  notes text,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text
);

-- one physical count of one location on one date
create table if not exists public.counts (
  id serial primary key,
  count_date date not null,
  location_id int not null references public.locations(id),
  counted_at timestamptz,
  counted_by text,
  note text,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text,
  unique (count_date, location_id)
);

create table if not exists public.count_lines (
  id serial primary key,
  count_id int not null references public.counts(id) on delete cascade,
  product_id int not null references public.products(id),
  boxes numeric(10,2) not null default 0 check (boxes >= 0),
  loose_cartons int not null default 0 check (loose_cartons >= 0),
  note text,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text,
  unique (count_id, product_id)
);

-- every stock movement: one overall total per day (location optional, used for restocks)
create table if not exists public.movements (
  id serial primary key,
  move_date date not null,
  product_id int not null references public.products(id),
  move_type text not null check (move_type in
    ('restock_in','retail_out','wholesale_out','trade_in','trade_out','promo_out','adjustment')),
  quantity_boxes numeric(10,2) not null,          -- decimal boxes, positive
  whole_boxes numeric(10,2),                      -- as typed on the Restock page
  loose_cartons int,                              -- as typed on the Restock page
  stock_delta numeric(10,2) not null,             -- effect on stock (+ in, - out)
  customer_id int references public.customers(id),
  location_id int references public.locations(id),
  source text not null default 'app',             -- app / seed / night_end
  note text,
  created_at timestamptz, created_by text, updated_at timestamptz, updated_by text,
  check (move_type <> 'wholesale_out' or customer_id is not null)
);
create index if not exists movements_date_idx on public.movements(move_date);

do $$ declare t text; begin
  foreach t in array array['products','locations','customers','counts','count_lines','movements'] loop
    execute format('drop trigger if exists %1$s_audit on public.%1$s', t);
    execute format('create trigger %1$s_audit before insert or update on public.%1$s for each row execute function public.stamp_audit()', t);
  end loop;
end $$;

-- change history for corrections and deletes
create table if not exists public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  who text,
  table_name text not null,
  action text not null,
  row_id text,
  old_row jsonb,
  new_row jsonb
);
create or replace function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(who, table_name, action, row_id, old_row, new_row)
  values (coalesce(auth.uid()::text,'system'), tg_table_name, tg_op,
          coalesce((case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id',''),
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['products','locations','customers','counts','count_lines','movements'] loop
    execute format('drop trigger if exists %1$s_log on public.%1$s', t);
    execute format('create trigger %1$s_log after update or delete on public.%1$s for each row execute function public.log_change()', t);
  end loop;
end $$;

-- ===== Views =====
-- count line in decimal boxes (1 box = 50 cartons, Slims 30)
create or replace view public.count_line_boxes with (security_invoker = true) as
select cl.id, c.id as count_id, c.count_date, c.location_id, l.display_name as location,
       p.id as product_id, p.code as product_code, p.display_name as product, p.family, p.sort_order,
       cl.boxes, cl.loose_cartons,
       round(cl.boxes + cl.loose_cartons::numeric / p.cartons_per_box, 2) as decimal_boxes
from public.count_lines cl
join public.counts c on c.id = cl.count_id
join public.locations l on l.id = c.location_id
join public.products p on p.id = cl.product_id;

-- totals per count date and location
create or replace view public.count_totals with (security_invoker = true) as
select c.count_date, c.location_id, l.display_name as location, l.sort_order,
       coalesce(sum(clb.decimal_boxes),0) as total_boxes
from public.counts c
join public.locations l on l.id = c.location_id
left join public.count_line_boxes clb on clb.count_id = c.id
group by c.count_date, c.location_id, l.display_name, l.sort_order;

-- for each count date: counted total vs expected (previous count + movements in between).
-- Counts are taken in the morning, so a movement dated on a count date is AFTER that count.
create or replace view public.count_check with (security_invoker = true) as
with d as (
  select count_date, sum(total_boxes) as counted_total,
         count(*) as locations_counted
  from public.count_totals group by count_date
), dd as (
  select d.*, lag(count_date) over (order by count_date) as prev_date,
         lag(counted_total) over (order by count_date) as prev_total
  from d
)
select dd.count_date, dd.counted_total, dd.locations_counted, dd.prev_date, dd.prev_total,
       case when dd.prev_date is null then null else
         round(dd.prev_total + coalesce((select sum(m.stock_delta) from public.movements m
              where m.move_date >= dd.prev_date and m.move_date < dd.count_date),0), 2) end as expected_total,
       case when dd.prev_date is null then null else
         round(dd.counted_total - (dd.prev_total + coalesce((select sum(m.stock_delta) from public.movements m
              where m.move_date >= dd.prev_date and m.move_date < dd.count_date),0)), 2) end as difference
from dd;

-- live current total: latest count + every movement on/after that count date
-- uses the latest COMPLETE count (every active location counted that date)
create or replace view public.complete_count_dates with (security_invoker = true) as
select c.count_date from public.counts c join public.locations l on l.id = c.location_id
group by c.count_date
having count(distinct c.location_id) >= (select count(*) from public.locations where active);

create or replace view public.current_expected with (security_invoker = true) as
with last as (select max(count_date) as count_date from public.complete_count_dates)
select last.count_date as last_count_date,
       (select coalesce(sum(total_boxes),0) from public.count_totals t where t.count_date = last.count_date) as last_count_total,
       coalesce((select sum(stock_delta) from public.movements m where m.move_date >= last.count_date),0) as moves_since,
       coalesce((select sum(stock_delta) from public.movements m where m.move_date >= last.count_date and m.stock_delta > 0),0) as stock_in_since,
       coalesce((select sum(stock_delta) from public.movements m where m.move_date >= last.count_date and m.stock_delta < 0),0) as out_since,
       round((select coalesce(sum(total_boxes),0) from public.count_totals t where t.count_date = last.count_date)
         + coalesce((select sum(stock_delta) from public.movements m where m.move_date >= last.count_date),0), 2) as expected_now
from last;

-- per product: latest count + movements since
create or replace view public.current_expected_by_product with (security_invoker = true) as
with last as (select max(count_date) as count_date from public.complete_count_dates)
select p.id as product_id, p.code, p.display_name as product, p.family, p.sort_order,
       coalesce((select sum(decimal_boxes) from public.count_line_boxes c, last where c.product_id = p.id and c.count_date = last.count_date),0) as last_counted,
       coalesce((select sum(stock_delta) from public.movements m, last where m.product_id = p.id and m.move_date >= last.count_date),0) as moves_since,
       round(coalesce((select sum(decimal_boxes) from public.count_line_boxes c, last where c.product_id = p.id and c.count_date = last.count_date),0)
           + coalesce((select sum(stock_delta) from public.movements m, last where m.product_id = p.id and m.move_date >= last.count_date),0), 2) as expected_now
from public.products p;

-- ===== Security: signed-in users only =====
do $$ declare t text; begin
  foreach t in array array['people','products','locations','customers','counts','count_lines','movements','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists signed_in_all on public.%I', t);
    if t = 'audit_log' then
      execute format('create policy signed_in_all on public.%I for select to authenticated using (true)', t);
    else
      execute format('create policy signed_in_all on public.%I for all to authenticated using (true) with check (true)', t);
    end if;
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke all on public.count_line_boxes, public.count_totals, public.count_check, public.complete_count_dates, public.current_expected, public.current_expected_by_product from anon;
grant select on public.count_line_boxes, public.count_totals, public.count_check, public.complete_count_dates, public.current_expected, public.current_expected_by_product to authenticated;
grant usage, select on all sequences in schema public to authenticated;
-- names shown as "entered by"
insert into public.people(user_id, display_name) values
  ('036f70ff-1cb3-49d0-9224-1a9ca1c99ab8','Lee'),
  ('a44df6c1-01cc-4ec3-85f1-c6a204d45e6f','Habeeb')
on conflict (user_id) do update set display_name = excluded.display_name;
-- Save a whole location count in one step (replaces that date+location if it already exists)
-- p_lines: [{"product_id":1,"boxes":2,"loose_cartons":10}, ...]
create or replace function public.save_count(p_date date, p_location int, p_lines jsonb, p_counted_by text default null, p_note text default null)
returns int language plpgsql security invoker set search_path = public as $$
declare v_id int;
begin
  insert into counts(count_date, location_id, counted_at, counted_by, note)
  values (p_date, p_location, now(), p_counted_by, p_note)
  on conflict (count_date, location_id) do update
    set counted_at = now(), counted_by = coalesce(excluded.counted_by, counts.counted_by), note = excluded.note
  returning id into v_id;
  delete from count_lines where count_id = v_id;
  insert into count_lines(count_id, product_id, boxes, loose_cartons)
  select v_id, (l->>'product_id')::int, coalesce((l->>'boxes')::numeric,0), coalesce((l->>'loose_cartons')::int,0)
  from jsonb_array_elements(p_lines) l
  where coalesce((l->>'boxes')::numeric,0) > 0 or coalesce((l->>'loose_cartons')::int,0) > 0;
  return v_id;
end $$;

-- Save a restock (stock in) for one date + place (replaces app restocks for that date+place)
create or replace function public.save_restock(p_date date, p_location int, p_lines jsonb, p_note text default null)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  delete from movements where source = 'app' and move_type = 'restock_in' and move_date = p_date
    and location_id is not distinct from p_location;
  insert into movements(move_date, product_id, move_type, quantity_boxes, stock_delta, whole_boxes, loose_cartons, location_id, source, note)
  select p_date, p.id, 'restock_in', q, q, b, c, p_location, 'app', p_note
  from (select (l->>'product_id')::int pid, coalesce((l->>'boxes')::numeric,0) b, coalesce((l->>'loose_cartons')::int,0) c
        from jsonb_array_elements(p_lines) l) x
  join products p on p.id = x.pid
  cross join lateral (select round(x.b + x.c::numeric / p.cartons_per_box, 2) as q) qq
  where x.b > 0 or x.c > 0;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.save_count(date,int,jsonb,text,text), public.save_restock(date,int,jsonb,text) from public, anon;
grant execute on function public.save_count(date,int,jsonb,text,text), public.save_restock(date,int,jsonb,text) to authenticated;
-- Let the secret (service_role) key run load/backup scripts.
-- The first schema only granted signed-in users. Safe to re-run.
do $$ declare t text; begin
  foreach t in array array['people','products','locations','customers','counts','count_lines','movements','audit_log'] loop
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.count_line_boxes, public.count_totals, public.count_check, public.complete_count_dates, public.current_expected, public.current_expected_by_product to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.save_count(date,int,jsonb,text,text), public.save_restock(date,int,jsonb,text) to service_role;
