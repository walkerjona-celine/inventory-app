"""Trade memo line for one business day's Retail Night End (Lee, Dec 11 2026).

  trade_memo.py YYYY-MM-DD [--save] [--json]

Reads that day's drop offs / pick ups (movements rows trade_out / trade_in) and prints the ONE extra last line of the Night End post, e.g.
  Trade memo: dropped off 3 CS R, picked up 3 CS (DQ). Wholesale stock cost +$900.00
  Trade memo: dropped off 1 CS R (Swadesh). Wholesale stock cost +$800.00      (only dropped off that day)
  Trade memo: picked up 1 CS (Swadesh). Wholesale stock cost -$500.00          (only picked up that day)
Each day's entry is closed that day: a one-sided entry is a normal, complete entry for that day.
"dropped off" = boxes we gave (trade_out), "picked up" = boxes we got (trade_in).
Amount = value of boxes we gave minus value of boxes we got, at the category stock cost rates
(Regular 500, Real 800, PT 800, Crush 900; category_costs table if it exists, else these). Negative when the pick up gains value ("-$500.00").
Several entries on one day: one line, entries joined with "; ", ONE combined amount. Prints nothing (exit 0) when the day has no entries.
Exit 2 if a product's category has no price (Slims): fix the price, do not guess.

--save  also stores {"trade_memo": {"amount": "1500.00", "line": "..."}} on that day in daily-close.json (backup .prev-trade-memo first, once).
The Night End post holds the record: nightend_import.py keeps the whole post text (memo line included) and the app reads the amount from it.
Nothing else in the Night End changes (retail figures, cash, boxes, stock cost, profit). Never prints keys.
"""
import argparse, json, os, re, shutil, sys, urllib.request, urllib.error
from decimal import Decimal, ROUND_HALF_UP

NOTES = '/workspace/inventory-db-notes'
CLOSE_JSON = os.environ.get('DAILY_CLOSE_JSON', '/workspace/telegram-sort/daily-close.json')
COSTS = {'Regular': Decimal(500), 'Real': Decimal(800), 'PT': Decimal(800), 'Crush': Decimal(900), 'Slims': None}
Q = Decimal('0.01')
q2 = lambda x: Decimal(str(x)).quantize(Q, rounding=ROUND_HALF_UP)

def creds():
    url, key = os.environ.get('INVENTORY_API_URL'), os.environ.get('INVENTORY_API_KEY')
    if url and key: return url, key
    sec = open(os.path.join(NOTES, 'secrets/supabase.txt')).read()
    return (re.search(r'https://\S+\.supabase\.co', sec).group(0), re.search(r'sb_secret_[A-Za-z0-9_-]+', sec).group(0))

def get(path):
    url, key = creds()
    req = urllib.request.Request(url + '/rest/v1/' + path, headers={'apikey': key, 'Authorization': 'Bearer ' + key})
    with urllib.request.urlopen(req, timeout=60) as r: return json.loads(r.read().decode() or 'null')

def costs():
    c = dict(COSTS)
    try:
        for r in get('category_costs?select=family,cost_per_box'):
            c[r['family']] = None if r['cost_per_box'] is None else Decimal(str(r['cost_per_box']))
    except urllib.error.HTTPError: pass     # table not applied yet: built-in rates
    return c

def fmt_qty(x):
    s = format(Decimal(str(x)).quantize(Q), 'f').rstrip('0').rstrip('.')
    return s or '0'

def money(x, sign=False):
    x = q2(x); body = '${:,.2f}'.format(abs(x))
    return ('-' if x < 0 else '+') + body if sign else body

def build(date):
    rows = get(f'movements?select=move_type,quantity_boxes,product_id,customer_id,note,created_at&move_date=eq.{date}&move_type=in.(trade_in,trade_out)&order=created_at,id')
    if not rows: return None
    prods = {p['id']: p for p in get('products?select=id,display_name,family')}
    custs = {c['id']: c['display_name'] for c in get('customers?select=id,display_name')}
    rate = costs()
    groups = {}
    for r in rows:
        m = re.match(r'^(.+?) trade .+ for ', r.get('note') or '')
        who = custs.get(r['customer_id']) or (m.group(1) if m and m.group(1) != 'Other' else '')
        k = (r['customer_id'] or 0, who, str(r['created_at'])[:19])
        groups.setdefault(k, {'who': who, 'out': {}, 'in': {}})
        side = groups[k]['out' if r['move_type'] == 'trade_out' else 'in']
        side[r['product_id']] = side.get(r['product_id'], Decimal(0)) + Decimal(str(r['quantity_boxes']))
    diff = Decimal(0); parts = []; unpriced = set()
    for g in groups.values():
        def val(side):
            t = Decimal(0)
            for pid, q in side.items():
                p = prods[pid]; c = rate.get(p['family'])
                if c is None: unpriced.add(p['family']); continue
                t += q * c
            return t
        diff += val(g['out']) - val(g['in'])
        txt = lambda side: ', '.join(f'{fmt_qty(q)} {prods[pid]["display_name"]}' for pid, q in side.items())
        seg = ', '.join(x for x in (('dropped off ' + txt(g['out'])) if g['out'] else '', ('picked up ' + txt(g['in'])) if g['in'] else '') if x)
        parts.append(seg + (f' ({g["who"]})' if g['who'] else ''))
    if unpriced: raise SystemExit(f'REFUSED: no stock cost price for {", ".join(sorted(unpriced))}; set it first, then rerun.')
    diff = q2(diff)
    return diff, f'Trade memo: {"; ".join(parts)}. Wholesale stock cost {money(diff, True)}'

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('date'); ap.add_argument('--save', action='store_true'); ap.add_argument('--json', action='store_true')
    a = ap.parse_args()
    if not re.match(r'^\d{4}-\d{2}-\d{2}$', a.date): raise SystemExit('REFUSED: date must be YYYY-MM-DD')
    res = build(a.date)
    if not res:
        if a.json: print(json.dumps({'date': a.date, 'trades': False}))
        return 0
    diff, line = res
    print(json.dumps({'date': a.date, 'amount': str(diff), 'line': line}) if a.json else line)
    if a.save:
        bak = CLOSE_JSON + '.prev-trade-memo'
        if not os.path.exists(bak): shutil.copy(CLOSE_JSON, bak)
        d = json.load(open(CLOSE_JSON)); day = d.setdefault('closed_days', {}).setdefault(a.date, {})
        if not isinstance(day, dict): raise SystemExit(f'REFUSED: daily-close.json entry for {a.date} is not a set of figures')
        day['trade_memo'] = {'amount': str(diff), 'line': line}
        json.dump(d, open(CLOSE_JSON, 'w'), indent=1, ensure_ascii=False)
        print(f'saved trade_memo on {a.date} in daily-close.json', file=sys.stderr)
    return 0

if __name__ == '__main__': sys.exit(main())
