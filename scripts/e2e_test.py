#!/usr/bin/env python3
"""End-to-end check as a signed-in user: anon locked out, save a test count + restock, read summary views, delete test data."""
import json, os, re, sys, urllib.request
NOTES = os.environ.get('NOTES', '/workspace/inventory-db-notes')
sec = open(os.path.join(NOTES, 'secrets/supabase.txt')).read()
URL = re.search(r'https://\S+\.supabase\.co', sec).group(0)
PK = re.search(r'sb_publishable_[A-Za-z0-9_-]+', sec).group(0)
lg = open(os.path.join(NOTES, 'secrets/logins.txt')).read()
EMAIL, PW = re.search(r'^(tim@inventory\.local)\S*\s.*?password: (\S+)', lg, re.M).groups()
def call(method, path, body=None, tok=None, prefer='return=representation'):
    h = {'apikey': PK, 'Content-Type': 'application/json', 'Prefer': prefer}
    if tok: h['Authorization'] = 'Bearer ' + tok
    req = urllib.request.Request(URL + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req) as r: t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]
s, d = call('GET', '/rest/v1/products?select=id&limit=1'); print('anon read products ->', s, 'rows' if isinstance(d, list) and d else d)
assert not (isinstance(d, list) and d), 'anon can read!'
s, d = call('POST', '/auth/v1/token?grant_type=password', {'email': EMAIL, 'password': PW}); assert s == 200, d; tok = d['access_token']; print('sign in as Tim -> ok')
prods = call('GET', '/rest/v1/products?select=id,code,cartons_per_box&order=sort_order', tok=tok)[1]
locs = call('GET', '/rest/v1/locations?select=id,display_name&order=sort_order', tok=tok)[1]
TEST_DATE = '2000-01-01'
lines = [{'product_id': prods[0]['id'], 'boxes': 3, 'loose_cartons': 25}, {'product_id': prods[1]['id'], 'boxes': 2, 'loose_cartons': 0}]
s, cid = call('POST', '/rest/v1/rpc/save_count', {'p_date': TEST_DATE, 'p_location': locs[0]['id'], 'p_lines': lines, 'p_counted_by': 'Tim (test)'}, tok); assert s == 200, cid
s, tot = call('GET', f'/rest/v1/count_totals?count_date=eq.{TEST_DATE}&select=location,total_boxes', tok=tok); print('test count saved ->', tot)
assert float(tot[0]['total_boxes']) == 5.5, tot
s, c = call('GET', f'/rest/v1/counts?id=eq.{cid}&select=created_by,updated_by', tok=tok); print('audit stamps ->', 'user id set' if c[0]['updated_by'] not in (None, 'system') else c)
s, n = call('POST', '/rest/v1/rpc/save_restock', {'p_date': TEST_DATE, 'p_location': locs[1]['id'], 'p_lines': [{'product_id': prods[0]['id'], 'boxes': 1, 'loose_cartons': 0}]}, tok); assert s == 200 and n == 1, n
print('test restock saved -> 1 line')
s, ce = call('GET', '/rest/v1/current_expected?select=*', tok=tok); print('current_expected ->', ce)
# clean up
call('POST', '/rest/v1/rpc/save_restock', {'p_date': TEST_DATE, 'p_location': locs[1]['id'], 'p_lines': []}, tok)
s, _ = call('DELETE', f'/rest/v1/counts?id=eq.{cid}', tok=tok, prefer='return=minimal')
s, left = call('GET', f'/rest/v1/counts?count_date=eq.{TEST_DATE}&select=id', tok=tok)
s, left2 = call('GET', f'/rest/v1/movements?move_date=eq.{TEST_DATE}&select=id', tok=tok)
print('test data deleted ->', 'yes' if not left and not left2 else (left, left2))
