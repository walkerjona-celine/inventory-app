#!/usr/bin/env python3
"""Retail Night End record-keeper: load one posted Night End into the app database.

  nightend_import.py FILE [--date YYYY-MM-DD] [--dry-run] [--allow-before-dec1]
  nightend_import.py -    (read the post text from stdin)

FILE is the exact text of that day's Retail Night End post, e.g.
  Retail Night End — Monday Dec 7, 2026
  Retail only
  Expected cash before expenses: $2,495.00
  ...
  Owed: $0.00

What it does:
 1. PARSE   Reads the business date from the first line (weekday must match the date; --date, if given, must match too)
            and every figure line. Category splits (Regular/Real/PT/Crush/Slims) are optional, so older posts without them load.
 2. VERIFY  Refuses (exit 2) unless the figures add up:
              before - cash expenses = after;  after + e-transfer = cash + e-transfer;
              retail Regular+Real+PT+Crush(+Slims) = retail boxes out (when the split is shown); same for wholesale;
              estimated profit = total collected - stock cost - cash expenses  (or cash + e-transfer - stock cost);
              expense / picked-up / owed line amounts add up to their totals (when every line has an amount).
 3. UPSERT  One row per business date in retail_night_ends (re-running replaces that date in place, never duplicates),
            and that date's lines in retail_night_end_lines are replaced. post_text keeps the post exactly
            (only trailing blank space at the very end is trimmed). Then reads it back and checks it.
 4. CHECK   Warns (does not refuse) if /workspace/telegram-sort/daily-close.json has different money figures for that day.
 5. TRADE MEMO (Lee, Dec 11 2026; sentence style approved 9:14 PM)  On a day with a trade the post ends with ONE extra line:
              "Trade memo: DQ took 3 CS R and gave us 3 CS back, a $900.00 loss in stock value. Swadesh took 1 CS R, an $800.00 loss for now, and we get a CS box ($500.00) back later. Today's trade loss: $1,700.00 (not included in wholesale cost)."
            The older style below is still accepted for posts already saved:
              "Trade memo: dropped off 3 CS R, picked up 3 CS (DQ). Wholesale stock cost +$900.00"
            or one-sided: "Trade memo: dropped off 1 CS R (Swadesh). Wholesale stock cost +$800.00" / "Trade memo: picked up 1 CS (Swadesh). Wholesale stock cost -$500.00".
            Older wording ("5 CS R out, 5 CS in") is accepted too.
            It stays inside post_text (that is where the app reads the amount from; no extra column). Refuses a malformed memo line;
            warns if the app's trades for that date give a different line or amount, or a trade day has no memo line.
            Nothing else in the post changes. Build the line with scripts/trade_memo.py DATE.

Days before Dec 1 2026 are refused unless --allow-before-dec1 (Dec 8 2026: "Let's only work with Dec 1 - present for now").
Exit codes: 0 ok | 1 failed (rerun) | 2 refused, read the message | 3 tables missing (apply migration 010).
Never prints keys. Env overrides for tests: INVENTORY_API_URL, INVENTORY_API_KEY, INVENTORY_REST_PREFIX, DAILY_CLOSE_JSON.
"""
import argparse, datetime, json, os, re, sys, urllib.error, urllib.request
from decimal import Decimal, ROUND_HALF_UP

NOTES = '/workspace/inventory-db-notes'
CLOSE_JSON = os.environ.get('DAILY_CLOSE_JSON', '/workspace/telegram-sort/daily-close.json')
FIRST_DAY = datetime.date(2026, 12, 1)
Q = Decimal('0.01')
q2 = lambda x: Decimal(str(x)).quantize(Q, rounding=ROUND_HALF_UP)
MONTHS = {m: i for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], 1)}

class Refuse(Exception): pass
class NoTable(Exception): pass

def creds():
    url, key = os.environ.get('INVENTORY_API_URL'), os.environ.get('INVENTORY_API_KEY')
    if url and key: return url, key
    sec = open(os.path.join(NOTES, 'secrets/supabase.txt')).read()
    return (re.search(r'https://\S+\.supabase\.co', sec).group(0), re.search(r'sb_secret_[A-Za-z0-9_-]+', sec).group(0))

def api(method, path, body=None, prefer=None):
    url, key = creds()
    h = {'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'}
    if prefer: h['Prefer'] = prefer
    req = urllib.request.Request(url + os.environ.get('INVENTORY_REST_PREFIX', '/rest/v1/') + path, method=method, headers=h,
                                 data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read().decode(); return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        msg = e.read().decode()[:400]
        if e.code == 404 and ('PGRST205' in msg or 'does not exist' in msg): raise NoTable()
        raise RuntimeError(f'{method} {path.split("?")[0]} failed: {e.code} {msg}')

# ---------- parsing ----------
AMT = r'-?\$?-?[\d,]+(?:\.\d+)?'
def num(s):
    s = s.replace('$', '').replace(',', '').strip()
    neg = s.startswith('-'); s = s.lstrip('-')
    return q2(('-' if neg else '') + s)

def parse_items(inner):
    """'Ali commission $50.00 · Robax $45.72' -> [('Ali commission', 50.00), ('Robax', 45.72)];
       'gas, Domo' -> [('gas, Domo', None)]; 'none' -> []"""
    inner = (inner or '').strip()
    if not inner or inner.lower() in ('none', 'none today'): return []
    parts = [p.strip() for p in re.split(r'\s+·\s+|;\s*', inner) if p.strip()]
    if len(parts) == 1 and ',' in inner and re.search(r'\$\d', inner):
        parts = [p.strip() for p in inner.split(',') if p.strip()]
    out = []
    for p in parts:
        m = re.match(r'^(.*?)\s*(' + AMT + r')$', p)
        if m and '$' in m.group(2) or (m and re.search(r'\d', m.group(2)) and m.group(1)):
            out.append((m.group(1).strip(' :-'), num(m.group(2))))
        else:
            out.append((p, None))
    if any(a is None for _, a in out) and len(out) > 1 and all(a is None for _, a in out):
        return [(inner, None)]          # e.g. "gas, Domo" style lists without amounts: keep as one description
    return out

def money_line(text, label):
    m = re.search(r'^' + re.escape(label) + r':\s*(' + AMT + r')(?:\s*\((.*)\))?\s*$', text, re.M | re.I)
    return (num(m.group(1)), m.group(2)) if m else (None, None)

def split_line(line):
    """'Regular 5.30 · Real 0.08 · PT 0.00 · Crush 0.04 · Slims 0.10' -> dict"""
    d = {}
    for k, v in re.findall(r'(Regular|Real|PT|Crush|Slims)\s+(-?[\d.]+)', line or ''):
        d[k.lower()] = q2(v)
    return d

def parse_post(text):
    text = text.replace('\r\n', '\n').replace('\u00a0', ' ').rstrip()
    lines = text.split('\n')
    head = lines[0].strip()
    m = re.match(r'^Retail Night End\s*[—–-]\s*(\w+)\s+(\w{3})\w*\.?\s+(\d{1,2}),\s*(\d{4})$', head)
    if not m: raise Refuse(f'first line is not a Retail Night End header: {head!r}')
    wd, mon, day, yr = m.groups()
    if mon.lower() not in MONTHS: raise Refuse(f'unknown month in header: {head!r}')
    date = datetime.date(int(yr), MONTHS[mon.lower()], int(day))
    if date.strftime('%A').lower() != wd.lower(): raise Refuse(f'header weekday {wd} does not match {date.isoformat()} ({date.strftime("%A")})')
    r = {'business_date': date.isoformat(), 'post_text': text}
    need = [('expected_before_expenses', 'Expected cash before expenses'), ('cash_expenses_total', 'Cash expenses'),
            ('expected_after_expenses', 'Expected cash after expenses'), ('e_transfer', 'E-transfer'),
            ('cash_plus_etransfer', 'Cash + E-transfer (after expenses)'), ('cash_picked_up_total', 'Cash picked up'),
            ('opening_cash', 'Opening cash'), ('total_collected', 'Total Collected'), ('owed_total', 'Owed')]
    details = {}
    for key, label in need:
        v, inner = money_line(text, label)
        if v is None and key == 'cash_plus_etransfer': v, inner = money_line(text, 'Cash + E-transfer')
        if v is None: raise Refuse(f'missing line "{label}: $..."')
        r[key] = v; details[key] = inner
    for key, label in [('stock_cost', 'Stock cost (retail boxes out)'), ('estimated_profit', 'Estimated profit after expenses')]:
        v, _ = money_line(text, label)
        if v is None and key == 'stock_cost': v, _ = money_line(text, 'Stock cost')
        if v is None and key == 'estimated_profit': v, _ = money_line(text, 'Estimated profit')
        r[key] = v
    # boxes
    rb = None; wb = None
    for i, ln in enumerate(lines):
        s = ln.strip()
        mb = re.match(r'^Boxes out:\s*(-?[\d.,]+)\s*boxes?', s, re.I)
        if mb and rb is None:
            rb = (q2(mb.group(1).replace(',', '')), split_line(lines[i + 1] if i + 1 < len(lines) else ''))
        mw = re.match(r'^Wholesale boxes out(?:\s*\((.*)\))?:\s*(-?[\d.,]+)\s*boxes?', s, re.I)
        if mw and wb is None:
            wb = (q2(mw.group(2).replace(',', '')), split_line(lines[i + 1] if i + 1 < len(lines) else ''), mw.group(1))
    if rb is None: raise Refuse('missing line "Boxes out: N boxes"')
    r['retail_boxes_out'] = rb[0]
    for k in ('regular', 'real', 'pt', 'crush', 'slims'): r['retail_' + k] = rb[1].get(k)
    if wb is None:
        r['wholesale_boxes_out'] = None; r['wholesale_note'] = None
        for k in ('regular', 'real', 'pt', 'crush', 'slims'): r['wholesale_' + k] = None
    else:
        r['wholesale_boxes_out'] = wb[0]
        for k in ('regular', 'real', 'pt', 'crush', 'slims'): r['wholesale_' + k] = wb[1].get(k)
        note = (wb[2] or '').split(';')[0].strip()
        note = re.sub(r'\bAnkle guy\b', 'Ankle Guy', note)        # house spelling (Dec 5 2026 rule); post_text stays exact
        r['wholesale_note'] = None if not note or note.lower().startswith('none') else note
    # lines
    lines_out = []
    for kind, key in [('expense', 'cash_expenses_total'), ('picked_up', 'cash_picked_up_total'), ('owed', 'owed_total')]:
        items = parse_items(details.get(key))
        if len(items) == 1 and items[0][1] is None: items = [(items[0][0], r[key])]
        for n, (label, amt) in enumerate(items, 1):
            lines_out.append({'business_date': r['business_date'], 'kind': kind, 'line_no': n, 'label': label, 'amount': amt})
    return r, lines_out

def verify(r, lines):
    bad = []
    def eq(a, b, what):
        if a is None or b is None: return
        if q2(a) != q2(b): bad.append(f'{what}: {q2(a)} vs {q2(b)}')
    eq(r['expected_before_expenses'] - r['cash_expenses_total'], r['expected_after_expenses'], 'before - expenses != after')
    eq(r['expected_after_expenses'] + r['e_transfer'], r['cash_plus_etransfer'], 'after + e-transfer != cash + e-transfer')
    for side, tot in (('retail', 'retail_boxes_out'), ('wholesale', 'wholesale_boxes_out')):
        parts = [r[f'{side}_{k}'] for k in ('regular', 'real', 'pt', 'crush', 'slims') if r.get(f'{side}_{k}') is not None]
        if parts and r[tot] is not None: eq(sum(parts), r[tot], f'{side} split does not add up to {side} boxes out')
    if r['estimated_profit'] is not None and r['stock_cost'] is not None:
        a = r['total_collected'] - r['stock_cost'] - r['cash_expenses_total']
        b = r['cash_plus_etransfer'] - r['stock_cost']
        if q2(r['estimated_profit']) not in (q2(a), q2(b)):
            bad.append(f'estimated profit {r["estimated_profit"]} is neither collected - stock - expenses ({q2(a)}) nor cash + e-transfer - stock ({q2(b)})')
    for kind, key in [('expense', 'cash_expenses_total'), ('picked_up', 'cash_picked_up_total'), ('owed', 'owed_total')]:
        ls = [l for l in lines if l['kind'] == kind]
        if ls and all(l['amount'] is not None for l in ls): eq(sum(l['amount'] for l in ls), r[key], f'{kind} lines do not add up to the total')
    return bad

def close_check(r):
    """Compare with daily-close.json. Warn only; never crash. Non-numeric / malformed daily-close values are skipped with a warning."""
    warns = []
    try: cd = json.load(open(CLOSE_JSON)).get('closed_days', {}).get(r['business_date'])
    except Exception as e: return [f'daily-close.json could not be read ({type(e).__name__}); daily-close check skipped']
    if not cd: return []
    if not isinstance(cd, dict):
        return [f'daily-close.json entry for {r["business_date"]} is not a set of figures ({type(cd).__name__}); daily-close check skipped']
    pairs = [('expected_cash_before_expenses', 'expected_before_expenses'), ('cash_expenses', 'cash_expenses_total'),
             ('expected_cash_after_expenses', 'expected_after_expenses'), ('etransfer', 'e_transfer'),
             ('stock_cost', 'stock_cost'), ('estimated_profit_after_expenses', 'estimated_profit'),
             ('total_collected', 'total_collected'), ('owed', 'owed_total'), ('boxes_out', 'retail_boxes_out')]
    for a, b in pairs:
        if cd.get(a) is None or r.get(b) is None: continue
        try: cv = q2(cd[a])
        except Exception:
            warns.append(f'daily-close value for {a} is not a number ({str(cd[a])[:40]!r}); skipped')
            continue
        try:
            if cv != q2(r[b]): warns.append(f'{b}: post {r[b]} vs daily-close {cv}')
        except Exception:
            warns.append(f'post value for {b} is not a number; skipped')
    return warns

# New sentence style (Lee approved Dec 11 2026 9:14 PM): ends "Today's trade loss|gain: $X.XX (not included in wholesale cost)." (loss = positive, gain = negative)
MEMO_NEW_RE = re.compile(r"^Trade memo:\s*.+\.\s+Today's trade (?:(loss|gain):\s*\$([\d,]+\.\d{2})|no change in stock value:\s*\$0\.00)\s*\(not included in wholesale cost\)\.?\s*$", re.I)
MEMO_RE = re.compile(r'^Trade memo:\s*(.+?)\.?\s+Wholesale stock cost\s+([+-])\$([\d,]+\.\d{2})\s*$')
def trade_memo_lines(text):
    """Returns (amount Decimal or None, [memo lines]). Refuses a 'Trade memo:' line that is not in the exact format."""
    found = [l.strip() for l in text.split('\n') if re.match(r'^\s*Trade memo:', l, re.I)]
    total = Decimal(0)
    for l in found:
        m = MEMO_RE.match(l); n = MEMO_NEW_RE.match(l)
        if m: total += (1 if m.group(2) == '+' else -1) * Decimal(m.group(3).replace(',', ''))
        elif n: total += (1 if n.group(1).lower() == 'loss' else -1) * Decimal(n.group(2).replace(',', '')) if n.group(1) else Decimal(0)
        else: raise Refuse(f'trade memo line is not in the format "Trade memo: <partner> took ... . Today\'s trade loss: $0.00 (not included in wholesale cost)." (or the older "... Wholesale stock cost +$0.00"): {l[:160]!r}')
    if len(found) > 1: raise Refuse('more than one Trade memo line; use ONE line with one combined amount')
    if found and not text.rstrip().split('\n')[-1].lstrip().lower().startswith('trade memo:'):
        raise Refuse('the Trade memo line must be the very last line of the post')
    return (q2(total) if found else None), found

def trade_memo_check(r):
    """Warn only: compare the memo with the app's trades for the date (trades may already be wiped by a later full count)."""
    amt, found = trade_memo_lines(r['post_text'])
    warns = []
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import trade_memo
        res = trade_memo.build(r['business_date'])
    except SystemExit as e: return amt, [str(e)]
    except Exception as e: return amt, [f'trade memo cross-check skipped ({type(e).__name__})']
    if res and amt is None: warns.append(f'the app has trades on {r["business_date"]} but the post has no Trade memo line; expected: {res[1]}')
    elif res and q2(res[0]) != amt: warns.append(f'Trade memo amount {amt} differs from the app trades ({res[0]}); expected: {res[1]}')
    elif amt is not None and not res: warns.append('Trade memo line present but the app has no trades for this date (fine if a full count already wiped them)')
    return amt, warns

def jsonable(d): return {k: (float(v) if isinstance(v, Decimal) else v) for k, v in d.items()}

def main():
    ap = argparse.ArgumentParser(description='Load one Retail Night End post into the app database.')
    ap.add_argument('file'); ap.add_argument('--date'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--allow-before-dec1', action='store_true')
    a = ap.parse_args()
    try:
        text = sys.stdin.read() if a.file == '-' else open(a.file, encoding='utf-8').read()
        r, lines = parse_post(text)
        if a.date and a.date != r['business_date']: raise Refuse(f'--date {a.date} but the post is for {r["business_date"]}')
        if datetime.date.fromisoformat(r['business_date']) < FIRST_DAY and not a.allow_before_dec1:
            raise Refuse(f'{r["business_date"]} is before Dec 1 2026; only Dec 1 on is loaded for now')
        bad = verify(r, lines)
        if bad: raise Refuse('figures do not add up: ' + '; '.join(bad))
        for w in close_check(r): print('WARNING (daily-close.json differs, post wins):', w)
        memo_amt, memo_warns = trade_memo_check(r)
        if memo_amt is not None: print(f'trade memo: wholesale stock cost {memo_amt:+} (kept in the post text; no other figure changed)')
        for w in memo_warns: print('WARNING (trade memo):', w)
        d = r['business_date']
        print(f'{d}: before {r["expected_before_expenses"]} expenses {r["cash_expenses_total"]} after {r["expected_after_expenses"]} '
              f'e-transfer {r["e_transfer"]} collected {r["total_collected"]} retail boxes {r["retail_boxes_out"]} '
              f'wholesale {r["wholesale_boxes_out"]} ({r["wholesale_note"] or "none"}) stock {r["stock_cost"]} profit {r["estimated_profit"]} '
              f'owed {r["owed_total"]}; lines: ' + (', '.join(f'{l["kind"]} {l["label"]} {l["amount"]}' for l in lines) or 'none'))
        if a.dry_run: print('dry run: nothing written'); return 0
        api('POST', 'retail_night_ends?on_conflict=business_date', [jsonable(r)], 'resolution=merge-duplicates,return=minimal')
        api('DELETE', f'retail_night_end_lines?business_date=eq.{d}')
        if lines: api('POST', 'retail_night_end_lines', [jsonable(l) for l in lines], 'return=minimal')
        got = api('GET', f'retail_night_ends?business_date=eq.{d}&select=*')
        gl = api('GET', f'retail_night_end_lines?business_date=eq.{d}&select=kind,line_no,label,amount&order=kind,line_no')
        if len(got) != 1: raise RuntimeError(f'read-back found {len(got)} rows for {d}')
        g = got[0]; diffs = []
        for k, v in r.items():
            gv = g.get(k)
            if isinstance(v, Decimal): ok = gv is not None and q2(gv) == v
            else: ok = gv == v
            if not ok: diffs.append(k)
        if len(gl) != len(lines): diffs.append('lines')
        if diffs: raise RuntimeError('read-back mismatch: ' + ', '.join(diffs))
        print(f'OK {d}: saved and verified (1 row, {len(gl)} line(s))')
        return 0
    except Refuse as e: print('REFUSED:', e); return 2
    except NoTable: print('TABLES MISSING: apply supabase/migrations/010_retail_night_ends.sql in the Supabase SQL Editor first'); return 3
    except Exception as e: print('FAILED:', e); return 1

if __name__ == '__main__': sys.exit(main())
