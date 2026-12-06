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
