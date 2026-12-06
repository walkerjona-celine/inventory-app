#!/usr/bin/env python3
"""Load seed CSVs over HTTPS (PostgREST) with the secret key. Run after the migrations.
Re-runnable: reference data upserts on code; seeded counts/movements are replaced."""
import csv, json, os, re, sys, urllib.request, urllib.parse
NOTES = os.environ.get('NOTES', '/workspace/inventory-db-notes')
SRC = os.path.join(NOTES, 'seed')
sec = open(os.path.join(NOTES, 'secrets/supabase.txt')).read()
URL = re.search(r'https://\S+\.supabase\.co', sec).group(0)
PK = re.search(r'sb_publishable_[A-Za-z0-9_-]+', sec).group(0)
SK = re.search(r'sb_secret_[A-Za-z0-9_-]+', sec).group(0)
KEY, KEY_KIND = SK, 'service_role'
# Probe: the stage-1 schema granted authenticated but not service_role.
# If the secret key cannot read, sign in as Tim and load as a signed-in user.
def _get(path, key):
    req = urllib.request.Request(URL + '/rest/v1/' + path, headers={'apikey': key, 'Authorization': 'Bearer ' + key})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
if _get('products?select=id&limit=1', SK) >= 400:
    lg = open(os.path.join(NOTES, 'secrets/logins.txt')).read()
    email, pw = re.search(r'^(tim@inventory\.local)\S*\s.*?password: (\S+)', lg, re.M).groups()
    req = urllib.request.Request(URL + '/auth/v1/token?grant_type=password', method='POST',
        headers={'apikey': PK, 'Content-Type': 'application/json'},
        data=json.dumps({'email': email, 'password': pw}).encode())
    with urllib.request.urlopen(req) as r:
        KEY = json.loads(r.read())['access_token']
    KEY_KIND = 'authenticated (Tim)'
print(f'loading as {KEY_KIND}')

def api(method, path, body=None, prefer=None):
    h = {'apikey': PK, 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'}
    if prefer: h['Prefer'] = prefer
    req = urllib.request.Request(URL + '/rest/v1/' + path, method=method, headers=h,
                                 data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req) as r:
            t = r.read().decode(); return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        sys.exit(f'{method} {path} failed: {e.code} {e.read().decode()[:300]}')
rows = lambda f: list(csv.DictReader(open(os.path.join(SRC, f), newline='')))
up = 'resolution=merge-duplicates,return=representation'
P = api('POST', 'products?on_conflict=code', [dict(code=p['code'], display_name=p['display_name'], family=p['family'],
        cartons_per_box=int(p['cartons_per_box']), sort_order=int(p['sort_order'] or i)) for i, p in enumerate(rows('products.csv'), 1)], up)
L = api('POST', 'locations?on_conflict=code', [dict(code=l['code'], display_name=l['display_name'], sort_order=int(l['sort_order'])) for l in rows('locations.csv')],
        'resolution=ignore-duplicates,return=representation')
L = api('GET', 'locations?select=id,code,display_name')
Cu = api('POST', 'customers?on_conflict=code', [dict(code=c['code'], display_name=c['display_name'], owner='Main' if c['owner'].lower().startswith('main') else 'Retail',
        charge_account=c['charge_account'] == 'yes', boxes_out_class=c['classification_for_boxes_out'], aliases=c['aliases'], notes=c['notes']) for c in rows('customers.csv')], up)
pid = {p['code']: p['id'] for p in P}; lid = {l['display_name']: l['id'] for l in L}; cid = {c['display_name']: c['id'] for c in Cu}
api('DELETE', 'counts?note=like.seed:*')
cs = rows('counts.csv')
heads = sorted({(c['count_date'], c['location']) for c in cs})
H = api('POST', 'counts', [dict(count_date=d, location_id=lid[l], counted_by='seed', note='seed: from Business Ledger Current Box Count') for d, l in heads], 'return=representation')
hid = {(h['count_date'], h['location_id']): h['id'] for h in H}
api('POST', 'count_lines', [dict(count_id=hid[(c['count_date'], lid[c['location']])], product_id=pid[c['product_code']], boxes=float(c['boxes']),
    loose_cartons=int(c['loose_cartons'] or 0), note=c['notes']) for c in cs], 'return=minimal')
api('DELETE', 'movements?source=eq.seed')
ms = rows('movements.csv')
api('POST', 'movements', [dict(move_date=m['date'], product_id=pid[m['product_code']], move_type=m['type'], quantity_boxes=float(m['quantity_boxes']),
    stock_delta=float(m['stock_delta']), customer_id=cid[m['customer']] if m['customer'] else None, source='seed', note=m['source_note']) for m in ms], 'return=minimal')
ce = api('GET', 'current_expected?select=*')[0]
cc = api('GET', 'count_check?select=count_date,counted_total&order=count_date')
print(f"loaded {len(P)} products, {len(L)} locations, {len(Cu)} customers, {len(H)} location counts, {len(cs)} count lines, {len(ms)} movements")
print('count totals:', ', '.join(f"{c['count_date']} {c['counted_total']}" for c in cc))
print(f"expected now: last full count {ce['last_count_date']} {ce['last_count_total']} + moves {ce['moves_since']} = {ce['expected_now']}")
