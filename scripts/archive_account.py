#!/usr/bin/env python3
"""Archive or unarchive a Depot app Accounts account (Dec 16 2026). Only Celine runs this; the app has no archive or delete button.

  archive_account.py --list
  archive_account.py <account id or exact name> [--reason "why"] [--dry-run]
  archive_account.py <account id or exact name> --unarchive [--dry-run]

Accounts are app_settings rows keyed acct:<id>. Archiving sets "archived_at" (UTC time) and, if given, "archive_reason"
on that account's row. Unarchiving removes both. Nothing else is changed: the account row, its entries
(acctentry:<id>:...), balances, usual prices and history all stay, so past totals do not change. The app hides an
archived account from the Wholesale / Retail account lists and from the Account pickers on New Delivery / New Payment.
Never hard-delete an account. Before archiving, follow the rulebook section "Removing an account": check everything the
account touches, ask the follow-up questions one at a time, and update everything else first.
Exit 0 = ok (or dry run), 1 = network / database error, 2 = refused (unknown or ambiguous account, already in that state).
Never prints keys.
"""
import argparse, json, os, re, subprocess, sys, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone

NOTES = '/workspace/inventory-db-notes'
URL = 'https://dkfjgmrjbkkovjlfkmhy.supabase.co'

def key():
    k = os.environ.get('INVENTORY_API_KEY')
    if k: return k
    return subprocess.run(['bash', '-c', "grep -i service_role %s/secrets/supabase.txt | awk '{print $NF}'" % NOTES],
                          capture_output=True, text=True, check=True).stdout.strip()

def req(method, path, body=None, prefer=None):
    k = key()
    h = {'apikey': k, 'Authorization': 'Bearer ' + k, 'Content-Type': 'application/json'}
    if prefer: h['Prefer'] = prefer
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(URL + '/rest/v1/' + path, data=data, headers=h, method=method)
    with urllib.request.urlopen(r, timeout=30) as resp:
        txt = resp.read().decode()
        return json.loads(txt) if txt.strip() else None

def accounts():
    rows = req('GET', 'app_settings?select=key,value&key=like.acct:*')
    out = []
    for r in rows:
        try: out.append(json.loads(r['value']))
        except ValueError: pass
    return sorted(out, key=lambda a: a.get('name', '').lower())

def entries_count(aid):
    rows = req('GET', 'app_settings?select=key&key=like.' + urllib.parse.quote('acctentry:%s:*' % aid))
    return len(rows)

def find(accts, who):
    by_id = [a for a in accts if a.get('id') == who]
    if by_id: return by_id[0]
    by_name = [a for a in accts if (a.get('name') or '').strip().lower() == who.strip().lower()]
    if len(by_name) == 1: return by_name[0]
    if len(by_name) > 1:
        print('REFUSED: more than one account is named %r; use the id: %s' % (who, ', '.join(a['id'] for a in by_name))); sys.exit(2)
    print('REFUSED: no account with id or name %r. Accounts:' % who)
    for a in accts: print('  %-20s %s (%s)%s' % (a['id'], a.get('name'), a.get('type'), '  [archived]' if a.get('archived_at') else ''))
    sys.exit(2)

def main():
    p = argparse.ArgumentParser(description='Archive or unarchive a Depot app account (never deletes).')
    p.add_argument('account', nargs='?', help='account id (e.g. jay-jay-india) or exact name')
    p.add_argument('--unarchive', action='store_true')
    p.add_argument('--reason', default='')
    p.add_argument('--dry-run', action='store_true')
    p.add_argument('--list', action='store_true')
    a = p.parse_args()
    try:
        accts = accounts()
        if a.list:
            for x in accts:
                print('%-20s %-18s %-10s %-9s entries=%d%s' % (x['id'], x.get('name'), x.get('type'), x.get('mode'), entries_count(x['id']),
                      ('  ARCHIVED ' + x['archived_at']) if x.get('archived_at') else ''))
            return 0
        if not a.account: p.print_help(); return 2
        acct = find(accts, a.account)
        archived = bool(acct.get('archived_at'))
        n = entries_count(acct['id'])
        if a.unarchive:
            if not archived: print('REFUSED: %s (%s) is not archived.' % (acct.get('name'), acct['id'])); return 2
            new = dict(acct); new.pop('archived_at', None); new.pop('archive_reason', None)
            action = 'unarchive'
        else:
            if archived: print('REFUSED: %s (%s) is already archived (%s).' % (acct.get('name'), acct['id'], acct['archived_at'])); return 2
            new = dict(acct); new['archived_at'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
            if a.reason: new['archive_reason'] = a.reason
            action = 'archive'
        print('%s %s (%s, %s): %d entries kept' % (action, acct.get('name'), acct['id'], acct.get('type'), n))
        if a.dry_run:
            print('DRY RUN: nothing written. Would save:', json.dumps(new, ensure_ascii=False)); return 0
        req('PATCH', 'app_settings?key=eq.' + urllib.parse.quote('acct:' + acct['id']),
            {'value': json.dumps(new, ensure_ascii=False), 'updated_at': datetime.now(timezone.utc).isoformat()}, prefer='return=representation')
        check = [x for x in accounts() if x['id'] == acct['id']]
        ok = check and bool(check[0].get('archived_at')) == (not a.unarchive) and entries_count(acct['id']) == n
        # every other field unchanged
        if check:
            strip = lambda d: {k: v for k, v in d.items() if k not in ('archived_at', 'archive_reason')}
            ok = ok and strip(check[0]) == strip(acct)
        print('%s: %s' % ('DONE' if ok else 'CHECK FAILED', json.dumps(check[0] if check else None, ensure_ascii=False)))
        return 0 if ok else 1
    except (urllib.error.URLError, subprocess.CalledProcessError) as e:
        print('ERROR:', e); return 1

if __name__ == '__main__':
    sys.exit(main())
