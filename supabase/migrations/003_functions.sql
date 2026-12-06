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
