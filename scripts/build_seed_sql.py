#!/usr/bin/env python3
"""Turn the seed CSVs into supabase/seed/seed.sql (idempotent: upserts reference data,
replaces seeded counts/movements)."""
import csv, sys, os
src = sys.argv[1] if len(sys.argv) > 1 else '/workspace/inventory-db-notes/seed'
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'supabase', 'seed', 'seed.sql')
def q(v):
    return 'null' if v is None or v == '' else "'" + str(v).replace("'", "''") + "'"
def rows(f): return list(csv.DictReader(open(os.path.join(src, f), newline='')))
L = ['begin;']
for i, p in enumerate(rows('products.csv'), 1):
    so = p['sort_order'] or str(i)
    L.append(f"insert into products(code,display_name,family,cartons_per_box,sort_order) values ({q(p['code'])},{q(p['display_name'])},{q(p['family'])},{int(p['cartons_per_box'])},{int(so)}) on conflict (code) do update set display_name=excluded.display_name,family=excluded.family,cartons_per_box=excluded.cartons_per_box,sort_order=excluded.sort_order;")
for l in rows('locations.csv'):
    L.append(f"insert into locations(code,display_name,sort_order) values ({q(l['code'])},{q(l['display_name'])},{int(l['sort_order'])}) on conflict (code) do nothing;")
for c in rows('customers.csv'):
    owner = 'Main' if c['owner'].lower().startswith('main') else 'Retail'
    L.append(f"insert into customers(code,display_name,owner,charge_account,boxes_out_class,aliases,notes) values ({q(c['code'])},{q(c['display_name'])},{q(owner)},{'true' if c['charge_account']=='yes' else 'false'},{q(c['classification_for_boxes_out'])},{q(c['aliases'])},{q(c['notes'])}) on conflict (code) do update set display_name=excluded.display_name,owner=excluded.owner,charge_account=excluded.charge_account,boxes_out_class=excluded.boxes_out_class,aliases=excluded.aliases,notes=excluded.notes;")
counts = rows('counts.csv')
dates = sorted({c['count_date'] for c in counts})
L.append("delete from counts where note like 'seed:%';")
for d in dates:
    for loc in sorted({c['location'] for c in counts if c['count_date'] == d}):
        L.append(f"insert into counts(count_date,location_id,counted_by,note) select {q(d)},id,'seed','seed: from Business Ledger Current Box Count' from locations where display_name={q(loc)};")
for c in counts:
    L.append(f"insert into count_lines(count_id,product_id,boxes,loose_cartons,note) select c.id,p.id,{c['boxes']},{int(c['loose_cartons'] or 0)},{q(c['notes'])} from counts c join locations l on l.id=c.location_id, products p where c.count_date={q(c['count_date'])} and l.display_name={q(c['location'])} and p.code={q(c['product_code'])};")
L.append("delete from movements where source='seed';")
for m in rows('movements.csv'):
    cust = f"(select id from customers where display_name={q(m['customer'])})" if m['customer'] else 'null'
    L.append(f"insert into movements(move_date,product_id,move_type,quantity_boxes,stock_delta,customer_id,source,note) select {q(m['date'])},id,{q(m['type'])},{m['quantity_boxes']},{m['stock_delta']},{cust},'seed',{q(m['source_note'])} from products where code={q(m['product_code'])};")
L.append('commit;')
open(out, 'w').write('\n'.join(L) + '\n')
print(f'wrote {out}: {len(L)} statements')
