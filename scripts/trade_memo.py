"""Trade memo line for one business day's Retail Night End (Lee, Dec 11 2026).

  trade_memo.py YYYY-MM-DD [--save] [--json]

Reads that day's drop offs / pick ups (movements rows trade_out / trade_in) and prints the ONE extra last line of the Night End post.

Sentence style (Lee approved, Dec 11 2026 9:14 PM), one clause per partner:
  Trade memo: DQ took 3 CS R and gave us 3 CS back, a $900.00 loss in stock value. Swadesh took 1 CS R, an $800.00 loss for now, and we get a CS box ($500.00) back later. Today's trade loss: $1,700.00 (not included in wholesale cost).
A one-sided entry says "for now"; the later half ("and we get a CS box ($500.00) back later" / "and we give ... later") is added only when the app
note carries it, e.g. "Swadesh trade 1 CS R for nothing. later we get: 1 CS" (known from the day's posts or notes; never guessed).
The day's total is worded as a loss or a gain. The returned amount (diff) keeps the old sign: positive = loss, negative = gain.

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

def art(amount):
    """'a' or 'an' for a dollar amount, by how the number is spoken ('an $800.00', 'a $500.00')."""
    n = int(abs(q2(amount)))
    if n >= 1000000: lead = n // 1000000
    elif n >= 1000: lead = n // 1000
    else: lead = n
    if 100 <= lead < 1000: lead //= 100
    return 'an' if (lead in (8, 11, 18) or 80 <= lead <= 89) else 'a'

def _later(note):
    """Optional later half kept in the app note: '... later we get: 1 CS' or '... later we give: 2 CO'."""
    m = re.search(r'later we (get|give)(?: back)?:\s*([^.;]+)', note or '', re.I)
    return (m.group(1).lower(), m.group(2).strip()) if m else None

def _f(tpl, *a):
    return tpl.format(*a)

def build(date):
    rows = get(_f('movements?select=move_type,quantity_boxes,product_id,customer_id,note,created_at&move_date=eq.{0}&move_type=in.(trade_in,trade_out)&order=created_at,id', date))
    if not rows: return None
    prods = {p['id']: p for p in get('products?select=id,display_name,family')}
    custs = {c['id']: c['display_name'] for c in get('customers?select=id,display_name')}
    byname = {p['display_name'].lower(): p for p in prods.values()}
    rate = costs()
    groups = {}
    for r in rows:
        m = re.match(r'^(.+?) trade .+ for ', r.get('note') or '')
        who = custs.get(r['customer_id']) or (m.group(1) if m and m.group(1) != 'Other' else '')
        k = (r['customer_id'] or 0, who, str(r['created_at'])[:19])
        g = groups.setdefault(k, {'who': who, 'out': {}, 'in': {}, 'later': None})
        g['later'] = g['later'] or _later(r.get('note'))
        side = g['out' if r['move_type'] == 'trade_out' else 'in']
        side[r['product_id']] = side.get(r['product_id'], Decimal(0)) + Decimal(str(r['quantity_boxes']))
    unpriced = set()
    def unit(pid):
        p = prods[pid]; c = rate.get(p['family'])
        if c is None: unpriced.add(p['family'])
        return c or Decimal(0)
    def val(side):
        return sum((q * unit(pid) for pid, q in side.items()), Decimal(0))
    def txt(side):
        items = [_f('{0} {1}', fmt_qty(q), prods[pid]["display_name"]) for pid, q in side.items()]
        return items[0] if len(items) == 1 else ', '.join(items[:-1]) + ' and ' + items[-1]
    def loss_gain(d, tail=''):
        word = 'loss' if d > 0 else 'gain'
        return _f('{0} ${1:,.2f} {2}{3}', art(d), abs(q2(d)), word, tail)
    diff = Decimal(0); sentences = []
    for g in groups.values():
        who = g['who'] or 'A customer'
        d = q2(val(g['out']) - val(g['in']))
        diff += d
        if g['out'] and g['in']:
            s = _f('{0} took {1} and gave us {2} back', who, txt(g['out']), txt(g['in']))
            s += ', with no change in stock value.' if d == 0 else _f(', {0} in stock value.', loss_gain(d))
        else:
            s = _f('{0} took {1}', who, txt(g['out'])) if g['out'] else _f('{0} gave us {1}', who, txt(g['in']))
            s += '' if d == 0 else _f(', {0} for now', loss_gain(d))
            lat = g['later']
            if lat:
                verb, spec = lat
                items = []; lv = Decimal(0); bad = False
                for part in spec.split(','):
                    mm = re.match(r'^\s*([\d.]+)\s+(.+?)\s*$', part)
                    p = byname.get(mm.group(2).lower()) if mm else None
                    if not p: bad = True; break
                    q = Decimal(mm.group(1)); items.append((p, q)); lv += q * (rate.get(p['family']) or Decimal(0))
                    if rate.get(p['family']) is None: unpriced.add(p['family'])
                if not bad and items:
                    names = ' and '.join((_f('a {0} box', p["display_name"]) if q == 1 else _f('{0} {1} boxes', fmt_qty(q), p["display_name"])) for p, q in items)
                    s += _f(', and we {0} {1} (${2:,.2f}) {3}later', verb, names, q2(lv), 'back ' if verb == 'get' else '')
            s += '.'
        sentences.append(s)
    if unpriced: raise SystemExit(_f('REFUSED: no stock cost price for {0}; set it first, then rerun.', ', '.join(sorted(unpriced))))
    diff = q2(diff)
    total = 'no change in stock value: $0.00' if diff == 0 else _f('{0}: ${1:,.2f}', 'loss' if diff > 0 else 'gain', abs(diff))
    return diff, _f("Trade memo: {0} Today's trade {1} (not included in wholesale cost).", ' '.join(sentences), total)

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
