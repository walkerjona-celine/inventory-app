#!/usr/bin/env python3
"""Inventory app, stage 2: nightly import + daily estimates.

  nightly_import.py <YYYY-MM-DD> [--outs FILE] [--dry-run] [--estimates-only] [--skip-estimates]
                    [--force] [--no-close-check] [--replace-source SRC] [--allow-past] [--allow-future]
  nightly_import.py --clear-only [--dry-run]       (clear-out of finished cycles only; see CLEAR-OUT)

What it does for one CLOSED business day D:
 1. IMPORT  Reads the per-product Outs the 11:30 PM run just put on Current Box Count (retail Out, wholesale Out)
            from the outs file (default /workspace/inventory-db-notes/daily-outs/D.json), checks them against the
            daily-close.json Night End figures, then REPLACES that day's rows in `movements` where source =
            'night_end'. Re-running never doubles anything. Rows with source 'app' (counts/restocks entered in the
            app) and 'seed' are never touched (seed or other sources block the import unless --replace-source).
 2. ESTIMATES  Writes the overall (not per-location) per-product estimate snapshot for D into `daily_estimates`:
            estimate = latest COMPLETE count on or before D + every movement dated from that count date through D
            (counts are mornings, so movements dated on the count day come after it - same rule as the app).
            Later days that already have a snapshot are rewritten too (a late fix to D moves them).
            When a NEW complete count has been saved, all estimate rows dated before that count are DELETED
            (counts and movements are kept). Estimates start fresh at the count.

Outs file format (boxes as decimals, same numbers as the sheet columns; keys are product codes OR the exact
Current Box Count row names; customers by name as on Money In / Boxes Out):
  {"date": "2026-12-06",
   "retail_out":    {"CO": 0.30, "CS": 0.94},
   "wholesale_out": {"Sosa": {"CO": 4, "CS": 4, "CF": 2}, "Ankle Guy": {"CF": 2}},
   "promo_out":     {},                                   # optional, product -> boxes
   "trade_in":      {"Ankle Guy": {"CL": 1}},             # optional, customer -> product -> boxes
   "trade_out":     {"Ankle Guy": {"CF": 1, "NL R": 1}}}  # optional

CLEAR-OUT (Walker, Dec 7 2026: "I really don't care about old estimates. Just the physical counts and today's current box estimate."):
 3. CLEAR-OUT  Every run (and --clear-only) ends by clearing finished cycles: when a complete physical count exists, ALL
            daily_estimates rows dated before the latest complete count and ALL daily movement rows dated before it of type
            retail_out, wholesale_out, promo_out, trade_in, trade_out are deleted. KEPT FOREVER: counts and count_lines,
            every restock_in row (reloads, including found-product reloads, whatever their date), adjustment rows, products,
            customers, and the estimate rows dated on/after the latest count (today's current estimate).
            The rows are written to /workspace/inventory-db-notes/backups/clear-out-<count>-<stamp>/ BEFORE deleting
            (never in the public repo). --dry-run only reports. A night-end import for a day before the latest complete count
            is refused as "closed cycle" (its daily records are not kept).

Exit codes: 0 ok | 1 failed or verification mismatch | 2 refused (day not closed, totals do not match the Night End,
unknown product/customer, conflicting rows) | 3 import ok but the daily_estimates table is missing (apply migration 005)
Never prints keys. Env overrides for tests: INVENTORY_API_URL, INVENTORY_API_KEY, INVENTORY_REST_PREFIX, DAILY_CLOSE_JSON.
"""
import argparse, datetime, json, os, re, sys, urllib.parse, urllib.request, urllib.error
from decimal import Decimal, ROUND_HALF_UP

NOTES = '/workspace/inventory-db-notes'
CLOSE_JSON = os.environ.get('DAILY_CLOSE_JSON', '/workspace/telegram-sort/daily-close.json')
EST_START = '2026-12-06'          # estimates start fresh after the Dec 6 2026 Night End
SRC = 'night_end'
Q = Decimal('0.01')
D = lambda x: Decimal(str(x))
q2 = lambda x: D(x).quantize(Q, rounding=ROUND_HALF_UP)

class Refuse(Exception): pass
class NoTable(Exception): pass

def creds():
    url, key = os.environ.get('INVENTORY_API_URL'), os.environ.get('INVENTORY_API_KEY')
    if url and key: return url, key
    sec = open(os.path.join(NOTES, 'secrets/supabase.txt')).read()
    return (re.search(r'https://\S+\.supabase\.co', sec).group(0), re.search(r'sb_secret_[A-Za-z0-9_-]+', sec).group(0))
URL, KEY = creds()

def api(method, path, body=None, prefer=None):
    h = {'apikey': KEY, 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'}
    if prefer: h['Prefer'] = prefer
    req = urllib.request.Request(URL + os.environ.get('INVENTORY_REST_PREFIX', '/rest/v1/') + path, method=method, headers=h,
                                 data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read().decode(); return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        msg = e.read().decode()[:400]
        if e.code == 404 and 'daily_estimates' in path and 'PGRST205' in msg: raise NoTable()
        raise RuntimeError(f'{method} {path.split("?")[0]} failed: {e.code} {msg}')

def get_all(path):
    out, off = [], 0
    while True:
        sep = '&' if '?' in path else '?'
        page = api('GET', f'{path}{sep}limit=1000&offset={off}')
        out += page
        if len(page) < 1000: return out
        off += 1000

def norm(s): return re.sub(r'[\s_]+', ' ', str(s).strip().lower())

# ---------------------------------------------------------------- import
def load_outs(date, path):
    path = path or os.path.join(NOTES, 'daily-outs', f'{date}.json')
    if not os.path.exists(path): raise Refuse(f'outs file not found: {path}')
    o = json.load(open(path))
    if o.get('date') and o['date'] != date: raise Refuse(f"outs file is for {o['date']}, not {date}")
    return o

# Old names still seen in older posts/sheets -> current product code (Walker, Dec 6 2026 count).
# GF/Goose Full and GL/Goose Light were retired: GF became GR (Goose Red), GL was another name for GB (Goose Blue).
PRODUCT_ALIASES = {
    'GF': 'GR', 'Goose Full': 'GR', 'Goose Red': 'GR', 'GL': 'GB', 'Goose Light': 'GB', 'Goose Blue': 'GB',
    'Dumont Originals': 'DM_ORIGINAL', 'Dumont Original': 'DM_ORIGINAL', 'dM Originals': 'DM_ORIGINAL',
    # "CF Nexus Style" / "CL Nexus Style" (Walker, Dec 9 2026; formerly "CF - Brown" / "CL - Brown"). Old names and accepted variations.
    'CF Nexus Style': 'CANADIAN_CF', 'CFS Nexus style': 'CANADIAN_CF',
    'Canadian CF': 'CANADIAN_CF', 'Brown CF': 'CANADIAN_CF', 'the Brown CF': 'CANADIAN_CF',
    'CF - Brown': 'CANADIAN_CF', 'CF, - Brown': 'CANADIAN_CF',
    'CL Nexus Style': 'CANADIAN_CL', 'Nexus style CLS': 'CANADIAN_CL',
    'Canadian CL': 'CANADIAN_CL', 'Brown CL': 'CANADIAN_CL', 'the Brown CL': 'CANADIAN_CL',
    'CL - Brown': 'CANADIAN_CL', 'CL, - Brown': 'CANADIAN_CL',
    # DL = short code for Discount Lights (Dec 9 2026).
    'DL': 'DISCOUNT_LIGHTS', 'Discount': 'DISCOUNT_LIGHTS', 'Discount Light': 'DISCOUNT_LIGHTS', 'Discount Lights': 'DISCOUNT_LIGHTS',
    'Discount Blue': 'DISCOUNT_LIGHTS',
    # DF = Discount Full = Discount Fulls = Discount Red (Dec 18 2026). Regular, 50 cartons/box.
    'DF': 'DISCOUNT_FULL', 'Discount Full': 'DISCOUNT_FULL', 'Discount Fulls': 'DISCOUNT_FULL', 'Discount Red': 'DISCOUNT_FULL',
    # Rolled Gold: RGF = Rolled Gold Full, RGL = Rolled Gold Light.
    'Rolled Gold Full': 'RGF', 'Rolled Gold Light': 'RGL',
}

def resolve(products):
    by = {}
    for p in products:
        by[norm(p['code'])] = p; by[norm(p['display_name'])] = p
    for old, new in PRODUCT_ALIASES.items():
        if norm(new) in by and norm(old) not in by: by[norm(old)] = by[norm(new)]
    return by

# CS R / CS R (25 pac) (Lee, Dec 10 2026 12:42 PM CST): a new product code CS_REAL (display "CS R") sits right before
# CS_R "CS R (25 pac)". Bare "CS R" means the new CS_REAL for import dates from Dec 10 2026 on, and stays CS_R (25 pac)
# for earlier dates. The raw text "CS_R" (with underscore), any "25 pac" wording and Miles 25 pacs always mean CS_R.
CS_NEW_FROM = '2026-12-10'

def cs_override(k, date, products):
    raw = str(k).strip()
    n = norm(k)
    pac = next((p for p in products if p['code'] == 'CS_R'), None)
    new = next((p for p in products if p['code'] == 'CS_REAL'), None)
    if 'miles' in n and ('25' in n or n in ('cs miles', 'miles')): return pac
    if '25 pac' in n.replace('25pac', '25 pac'): return pac if n.startswith('cs') else None
    if raw.upper() == 'CS_R': return pac
    if n == 'cs r':
        if new is not None and date and str(date) >= CS_NEW_FROM: return new
        return pac
    return None

def plan_rows(date, o, products, customers):
    pby = resolve(products)
    cby = {}
    for c in customers:
        cby[norm(c['display_name'])] = c; cby[norm(c['code'])] = c
        for a in (c.get('aliases') or '').split(';'):
            if a.strip(): cby[norm(a)] = c
    def prod(k):
        p = cs_override(k, date, products) or pby.get(norm(k))
        if not p: raise Refuse(f'unknown product "{k}" (not a product code or row name in the app)')
        return p
    def cust(k):
        c = cby.get(norm(k))
        if not c: raise Refuse(f'unknown customer "{k}": add it in the app/customers table first, then re-run')
        return c
    rows, warns = [], []
    def add(p, mtype, qty, c=None):
        qty = q2(qty)
        if qty == 0: return
        if qty < 0: raise Refuse(f'negative quantity for {p["code"]} ({mtype}); use trade_in for stock coming back')
        if not p['active']: warns.append(f'{p["display_name"]} is inactive but has {mtype} {qty}')
        sign = 1 if mtype in ('trade_in', 'restock_in') else -1
        rows.append(dict(move_date=date, product_id=p['id'], move_type=mtype, quantity_boxes=str(qty),
                         stock_delta=str(sign * qty), customer_id=c['id'] if c else None, source=SRC,
                         note=f'Night End {date} import' + (f' ({c["display_name"]})' if c else '')))
    for k, v in (o.get('retail_out') or {}).items(): add(prod(k), 'retail_out', v)
    for k, v in (o.get('promo_out') or {}).items(): add(prod(k), 'promo_out', v)
    for t in ('wholesale_out', 'trade_in', 'trade_out'):
        for cn, lines in (o.get(t) or {}).items():
            c = cust(cn)
            for k, v in lines.items(): add(prod(k), t, v, c)
    # one row per (type, product, customer): merge accidental duplicates
    merged = {}
    for r in rows:
        key = (r['move_type'], r['product_id'], r['customer_id'])
        if key in merged: merged[key]['quantity_boxes'] = str(D(merged[key]['quantity_boxes']) + D(r['quantity_boxes'])); merged[key]['stock_delta'] = str(D(merged[key]['stock_delta']) + D(r['stock_delta']))
        else: merged[key] = r
    return list(merged.values()), warns

def check_close(date, rows, force, no_close_check):
    if no_close_check: return ['close check skipped (--no-close-check)']
    notes = []
    d = json.load(open(CLOSE_JSON)).get('closed_days', {}).get(date)
    if not d or not (d.get('closed_at') or d.get('status') in ('posted', 'closed')):
        raise Refuse(f'{date} is not closed in daily-close.json yet (the 11:30 run must wait for the Night End)')
    s = lambda t: sum(D(r['quantity_boxes']) for r in rows if r['move_type'] == t)
    retail = s('retail_out') + s('promo_out')
    whole = s('wholesale_out') + s('trade_out') - s('trade_in')
    exp_r, exp_w = d.get('boxes_out'), d.get('wholesale_boxes_out')
    bad = []
    if exp_r is not None and abs(retail - D(exp_r)) > D('0.011'): bad.append(f'retail boxes out {retail} vs Night End {exp_r}')
    if exp_w is not None and abs(whole - D(exp_w)) > D('0.011'): bad.append(f'wholesale boxes out {whole} vs Night End {exp_w}')
    if exp_r is None or exp_w is None: notes.append('Night End has no boxes_out / wholesale_boxes_out numbers to check against')
    if bad and not force: raise Refuse('does not match daily-close.json: ' + '; '.join(bad) + ' (fix the outs file, or --force)')
    if bad: notes.append('FORCED despite mismatch: ' + '; '.join(bad))
    else: notes.append(f'matches Night End: retail {retail}, wholesale {whole}')
    return notes

def do_import(date, args, products, customers, label):
    o = load_outs(date, args.outs)
    rows, warns = plan_rows(date, o, products, customers)
    notes = check_close(date, rows, args.force, args.no_close_check)
    existing = get_all(f'movements?select=id,source,move_type,product_id,quantity_boxes,customer_id&move_date=eq.{date}')
    other = sorted({r['source'] for r in existing} - {SRC, 'app', 'delivery'})   # app deliveries (source 'delivery') are left alone like 'app' rows (Dec 10 2026)
    if args.replace_source: other = [s for s in other if s != args.replace_source]
    if other: raise Refuse(f'{date} already has rows from source {other} (not from this import). Not touching them. '
                           f'If they are the same data loaded another way, re-run with --replace-source {other[0]} after checking.')
    mine = [r for r in existing if r['source'] in (SRC, args.replace_source)]
    print(f'[{label}] import {date}: plan {len(rows)} rows ({sum(1 for r in rows if r["move_type"]=="retail_out")} retail, '
          f'{sum(1 for r in rows if r["move_type"]=="wholesale_out")} wholesale, {sum(1 for r in rows if r["move_type"].startswith("trade"))} trade); '
          f'replacing {len(mine)} existing import rows; leaving {sum(1 for r in existing if r["source"]=="app")} app rows alone')
    for n in notes + warns: print('   -', n)
    key = lambda r: (r['move_type'], r['product_id'], r['customer_id'], str(q2(r['quantity_boxes'])))
    same = sorted(map(key, mine)) == sorted(map(key, rows))
    if same and mine: print('   - identical to what is already stored')
    if args.dry_run: return rows
    if not same or not mine:
        src_del = args.replace_source or SRC
        for s in {SRC, src_del}:
            api('DELETE', f'movements?move_date=eq.{date}&source=eq.{s}', prefer='return=minimal')
        if rows: api('POST', 'movements', rows, 'return=minimal')
    back = get_all(f'movements?select=product_id,move_type,quantity_boxes,customer_id,source&move_date=eq.{date}&source=eq.{SRC}')
    if sorted(map(key, back)) != sorted(map(key, rows)):
        raise RuntimeError('verification failed: stored rows differ from the plan; re-run the same command')
    print(f'   - stored and verified {len(back)} rows')
    return rows

# ---------------------------------------------------------------- estimates
def compute(date, products, comp_dates, count_lines, moves):
    basis = max([d for d in comp_dates if d <= date], default=None)
    if not basis: return None
    cnt, mv = {}, {}
    for l in count_lines:
        if l['count_date'] == basis: cnt[l['product_id']] = cnt.get(l['product_id'], D(0)) + D(l['decimal_boxes'])
    for m in moves:
        if basis <= m['move_date'] <= date: mv[m['product_id']] = mv.get(m['product_id'], D(0)) + D(m['stock_delta'])
    out = []
    for p in products:
        c, m = q2(cnt.get(p['id'], 0)), q2(mv.get(p['id'], 0))
        out.append(dict(est_date=date, product_id=p['id'], estimate_boxes=str(q2(c + m)),
                        counted_boxes=str(c) if basis == date else None, basis_count_date=basis, moved_since_count=str(m)))
    return out

def do_estimates(date, args, products, planned_day_rows):
    try:
        have = api('GET', 'daily_estimates?select=est_date&limit=1')
    except NoTable:
        raise
    comp = sorted(r['count_date'] for r in api('GET', 'complete_count_dates?select=count_date'))
    if not comp: print('   estimates: no complete count yet, nothing to write'); return
    latest_count = comp[-1]
    lines = get_all('count_line_boxes?select=count_date,product_id,decimal_boxes&count_date=in.(' + ','.join(comp) + ')')
    moves = get_all('movements?select=move_date,product_id,stock_delta&move_date=gte.' + comp[0])
    if planned_day_rows is not None:   # dry run: pretend the planned import is already stored
        moves = [m for m in moves if m['move_date'] != date] + [dict(move_date=date, product_id=r['product_id'], stock_delta=r['stock_delta']) for r in planned_day_rows]
    existing = sorted({r['est_date'] for r in get_all('daily_estimates?select=est_date')})
    stale = [d for d in existing if d < latest_count]
    if date < latest_count:
        print(f'   estimates: {date} is before the latest complete count ({latest_count}); that cycle is closed and its estimates are cleared, not rebuilt'); date_list = []
    else:
        date_list = sorted({date} | {d for d in existing if d > date})
    if stale:
        print(f'   estimates: new complete count {latest_count} -> {len(stale)} old estimate day(s) before it are cleared at the end of the run (backed up first): {", ".join(stale)}')
        # the actual delete (with a backup first) is done by clear_old_cycles() at the end of the run
    for d in date_list:
        rows = compute(d, products, comp, lines, moves)
        if rows is None: print(f'   estimates {d}: no complete count on or before it; skipped'); continue
        tot = sum(D(r['estimate_boxes']) for r in rows)
        cday = rows[0]['counted_boxes'] is not None
        extra = f', count day: counted {sum(D(r["counted_boxes"]) for r in rows)}' if cday else ''
        print(f'   estimates {d}: basis count {rows[0]["basis_count_date"]}, {len(rows)} products, overall {q2(tot)}{extra}' + (' (dry run, not written)' if args.dry_run else ''))
        if not args.dry_run:
            api('POST', 'daily_estimates?on_conflict=est_date,product_id', rows, 'resolution=merge-duplicates,return=minimal')
            back = get_all(f'daily_estimates?select=estimate_boxes&est_date=eq.{d}')
            if len(back) != len(rows) or sum(D(r['estimate_boxes']) for r in back) != tot: raise RuntimeError(f'verification failed for estimates {d}')
        last_total = q2(tot)
    # Count edits (Dec 14 2026): the app adds (live basis count - counted_boxes stored on the basis date's snapshot rows) to the
    # latest snapshot, so an edit to an earlier full count shows at once. The snapshots above are rebuilt from the live count, so
    # refresh counted_boxes on each basis date's rows to the live count; otherwise the app would add the edit a second time.
    bases = sorted({b for b in comp if b >= latest_count})
    for b in bases:
        if b not in existing and b not in date_list: continue
        live = {}
        for l in lines:
            if l['count_date'] == b: live[l['product_id']] = live.get(l['product_id'], D(0)) + D(l['decimal_boxes'])
        stored = get_all(f'daily_estimates?select=product_id,counted_boxes&est_date=eq.{b}')
        fix = [r for r in stored if r['counted_boxes'] is None or q2(r['counted_boxes']) != q2(live.get(r['product_id'], 0))]
        if not date_list or max(date_list) < max(existing + date_list): continue   # newest snapshot not rebuilt in this run: leave counted_boxes as it is
        if b in date_list: fix = []   # rewritten above with the live count already
        # products counted on the basis date but with no row on its snapshot (a product with no row counts as 0 stored in the app)
        have_ids = {r['product_id'] for r in stored}
        missing = [r for r in (compute(b, products, comp, lines, moves) or []) if r['product_id'] not in have_ids and q2(live.get(r['product_id'], 0)) != 0] if b not in date_list else []
        if fix or missing:
            print(f'   count edits: basis count {b} changed since its snapshot was written; refreshing counted_boxes on {len(fix)} row(s), adding {len(missing)} missing row(s)' + (' (dry run, not written)' if args.dry_run else ''))
            if not args.dry_run:
                for r in fix:
                    api('PATCH', f'daily_estimates?est_date=eq.{b}&product_id=eq.{r["product_id"]}', {'counted_boxes': str(q2(live.get(r['product_id'], 0)))}, 'return=minimal')
                if missing: api('POST', 'daily_estimates?on_conflict=est_date,product_id', missing, 'resolution=merge-duplicates,return=minimal')
    if date_list:
        # sanity: when nothing is dated after the newest snapshot, the newest snapshot must equal the app's "expected now"
        newest = date_list[-1]
        if not any(m['move_date'] > newest for m in moves) and not args.dry_run:
            exp = D(api('GET', 'current_expected?select=expected_now')[0]['expected_now'])
            print('   check: newest snapshot overall', last_total, 'vs app "expected now"', q2(exp), '-> ' + ('OK' if q2(exp) == last_total else 'DIFFERENT (expected if the newest count day shows its physical count, or movements are dated later)'))


# ---------------------------------------------------------------- clear-out of finished cycles
DAILY_OUT_TYPES = ('retail_out', 'wholesale_out', 'promo_out', 'trade_in', 'trade_out')   # restock_in / adjustment are NEVER cleared; trades dated before the latest full count are deleted (Lee, Dec 10 2026), a trade on the count day stays
BACKUPS = os.path.join(NOTES, 'backups')

def latest_complete_count():
    comp = sorted(r['count_date'] for r in api('GET', 'complete_count_dates?select=count_date'))
    return comp[-1] if comp else None

def clear_old_cycles(dry_run, label):
    """Delete daily estimates and daily out/trade/promo movements dated before the latest complete count. Backs up first."""
    latest = latest_complete_count()
    if not latest: print(f'[{label}] clear-out: no complete count yet, nothing to clear'); return 0
    types = ','.join(DAILY_OUT_TYPES)
    try: est = get_all(f'daily_estimates?select=*&est_date=lt.{latest}&order=est_date,product_id')
    except NoTable: est = []
    mov = get_all(f'movements?select=*&move_date=lt.{latest}&move_type=in.({types})&order=move_date,id')
    keep_restock = get_all(f'movements?select=id&move_type=eq.restock_in')
    by_day = {}
    for m in mov: by_day.setdefault(m['move_date'], {}).setdefault(m['move_type'], []).append(m)
    print(f'[{label}] clear-out before the {latest} complete count: {len(est)} daily_estimates row(s) '
          f'({len({e["est_date"] for e in est})} day(s)), {len(mov)} daily movement row(s) over {len(by_day)} day(s)')
    for d in sorted(by_day):
        print('   -', d, ', '.join(f'{t} {len(v)} rows {q2(sum(D(x["quantity_boxes"]) for x in v))} boxes' for t, v in sorted(by_day[d].items())))
    print(f'   kept: {len(keep_restock)} restock_in row(s) (reloads, any date), all counts, estimates dated {latest} or later')
    # Trades are deleted with no trace (Lee, Dec 10 2026): never backed up, and their copies in the change log (audit_log) are removed too.
    TRADE = ('trade_in', 'trade_out')
    audit_ids = set()
    for col in ('old_row', 'new_row'):
        for r in get_all(f'audit_log?select=id&table_name=eq.movements&{col}->>move_type=in.(trade_in,trade_out)&{col}->>move_date=lt.{latest}'):
            audit_ids.add(r['id'])
    print(f'   trades before {latest}: {sum(1 for m in mov if m["move_type"] in TRADE)} movement row(s); change-log copies to remove: {len(audit_ids)}')
    if not est and not mov and not audit_ids: print('   nothing to clear'); return 0
    if dry_run: print('   (dry run: nothing backed up or deleted)'); return 0
    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    folder = os.path.join(BACKUPS, f'clear-out-{latest}-{stamp}')
    os.makedirs(folder, mode=0o700, exist_ok=True)
    mov_backup = [m for m in mov if m['move_type'] not in TRADE]
    for name, rows in (('movements_deleted.json', mov_backup), ('daily_estimates_deleted.json', est)):
        with open(os.path.join(folder, name), 'w') as f: json.dump(rows, f, indent=1)
    for name, rows in (('movements_deleted.json', mov_backup), ('daily_estimates_deleted.json', est)):
        if len(json.load(open(os.path.join(folder, name)))) != len(rows): raise RuntimeError('backup verification failed; nothing deleted')
    print(f'   backed up to {folder}')
    if mov: api('DELETE', f'movements?move_date=lt.{latest}&move_type=in.({types})', prefer='return=minimal')
    if est: api('DELETE', f'daily_estimates?est_date=lt.{latest}', prefer='return=minimal')
    for col in ('old_row', 'new_row'):
        api('DELETE', f'audit_log?table_name=eq.movements&{col}->>move_type=in.(trade_in,trade_out)&{col}->>move_date=lt.{latest}', prefer='return=minimal')
    left_m = get_all(f'movements?select=id&move_date=lt.{latest}&move_type=in.({types})')
    try: left_e = get_all(f'daily_estimates?select=est_date&est_date=lt.{latest}')
    except NoTable: left_e = []
    after_restock = get_all('movements?select=id&move_type=eq.restock_in')
    if left_m or left_e or len(after_restock) != len(keep_restock): raise RuntimeError(f'clear-out verification failed: left {len(left_m)} movements, {len(left_e)} estimates, restocks {len(keep_restock)}->{len(after_restock)}')
    print(f'   deleted {len(mov)} movement row(s) and {len(est)} estimate row(s); restock_in rows still {len(after_restock)}; verified')
    return 0

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('date', nargs='?'); ap.add_argument('--clear-only', action='store_true'); ap.add_argument('--outs'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--estimates-only', action='store_true'); ap.add_argument('--skip-estimates', action='store_true')
    ap.add_argument('--force', action='store_true'); ap.add_argument('--no-close-check', action='store_true')
    ap.add_argument('--replace-source'); ap.add_argument('--allow-past', action='store_true'); ap.add_argument('--allow-future', action='store_true')
    a = ap.parse_args()
    label = 'DRY RUN' if a.dry_run else 'LIVE'
    if a.clear_only:
        try: return clear_old_cycles(a.dry_run, label)
        except Exception as e: print('FAILED:', e); return 1
    if not a.date: print('give a date (YYYY-MM-DD) or --clear-only'); return 2
    try: datetime.date.fromisoformat(a.date)
    except ValueError: print('date must be YYYY-MM-DD'); return 2
    today = datetime.date.today().isoformat()
    try:
        if a.date > today and not a.allow_future: raise Refuse(f'{a.date} is in the future')
        products = get_all('products?select=id,code,display_name,family,sort_order,active&order=sort_order')
        customers = get_all('customers?select=id,code,display_name,aliases')
        planned = None
        latest = latest_complete_count()
        if latest and a.date < latest and not a.allow_past:
            raise Refuse(f'{a.date} is before the latest complete count ({latest}). That cycle is closed; its daily records are not kept (use --allow-past only for tests)')
        if not a.estimates_only: planned = do_import(a.date, a, products, customers, label)
        if a.skip_estimates: clear_old_cycles(a.dry_run, label); print('RESULT ok (estimates skipped)'); return 0
        if a.date < EST_START and not a.allow_past: raise Refuse(f'estimates start fresh on {EST_START}; not building {a.date} (use --allow-past only for tests)')
        try: do_estimates(a.date, a, products, planned if a.dry_run and not a.estimates_only else None)
        except NoTable:
            print('RESULT import ok, but table daily_estimates does not exist yet: apply supabase/migrations/005_daily_estimates.sql in the Supabase SQL Editor, then run: nightly_import.py', a.date, '--estimates-only'); return 3
        clear_old_cycles(a.dry_run, label)
        print('RESULT ok'); return 0
    except Refuse as e:
        print('REFUSED:', e); return 2
    except Exception as e:
        print('FAILED:', e); return 1

if __name__ == '__main__': sys.exit(main())
