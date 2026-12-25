/* Accounts pages (Wholesale and Retail), Dec 12 2026.
   Storage: app_settings rows (the box cannot run SQL on the live database, so no new tables yet).
     acct:<id>                account   {id,name,type,customer_id,mode,start_date,start_balance,start_source,notes}
     acctentry:<acctId>:<id>  entry     {id,acct,date,lines[],order_total,payment,paid_to,paid_to_other,who_collects,
                                         where,clues{},notes,source,kind,new_balance,old_balance,by,at}
   Balance sheet: starts at the account's starting balance on its start date; only entries dated AFTER the
   start date move it. A balance edit sets the balance. Payments-only accounts: orders never change the balance.
   Payments Made: every payment ever entered, any date, positive total. */
const amtTxt = n => Number(n) < 0 ? '-' + money(-Number(n)) : money(n);
const parts4 = () => ((location.hash || '').split('?')[1] || '').replace(/^back=/, '');
const noQ = x => x === undefined ? x : String(x).split('?')[0];
const ACCT_CATS = ['Regular', 'Real', 'PT', 'Crush', 'Slims'];
const PAID_TO = ['Saskatoon Depot', 'Main', 'Other'];   // choices for a new payment (old entries with nothing recorded show blank)
const A = { accts: [], entries: [] };
const acctMissing = e => /app_settings|schema cache|does not exist|PGRST20/i.test((e && e.message) || '');
const acctRand = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function acctLoad() {
  const rows = await q(sb.from('app_settings').select('key,value').like('key', 'acct%').not('key', 'like', 'acctlog:%'));
  A.accts = []; A.entries = [];
  for (const r of rows) {
    let v; try { v = JSON.parse(r.value); } catch (e) { continue; }
    if (r.key.startsWith('acct:')) A.accts.push(v);
    else if (r.key.startsWith('acctentry:')) A.entries.push(v);
  }
  A.accts.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}
async function acctPut(key, obj) { await q(sb.from('app_settings').upsert({ key, value: JSON.stringify(obj), updated_at: new Date().toISOString() })); }
const acctById = id => A.accts.find(a => a.id === id);
// Archived accounts (Dec 16 2026): archived_at is set only by scripts/archive_account.py, never from the app.
// An archived account is hidden from the account lists and the Account pickers, but its row, entries, balances and totals stay as they are.
const isArchived = a => !!(a && a.archived_at);
const activeAccts = () => A.accts.filter(a => !isArchived(a));
const acctEntries = id => A.entries.filter(e => e.acct === id).sort((a, b) => a.date.localeCompare(b.date) || ((b.kind === 'statement' ? 1 : 0) - (a.kind === 'statement' ? 1 : 0)) || String(a.at || '').localeCompare(String(b.at || '')));
// Entry type: delivery (boxes), payment, or a balance edit / statement (payment side).
const entryType = e => (e.kind === 'balance_edit' || e.kind === 'statement') ? 'balance' : (e.type === 'delivery' || e.type === 'payment') ? e.type : ((e.lines || []).length || e.kind === 'trade') ? 'delivery' : 'payment';
const isUpcoming = e => entryType(e) === 'delivery' && e.status === 'upcoming';
const entryBoxes = e => r2((e.lines || []).reduce((s, l) => s + Number(l.boxes || 0), 0));
const entryPaid = e => Number(e.payment || 0);
const entryOrderTotal = e => {
  if (e.order_total !== null && e.order_total !== undefined && e.order_total !== '') return Number(e.order_total);
  const ls = e.lines || [];
  if (!ls.length || ls.some(l => l.price === null || l.price === undefined || l.price === '')) return null;
  return r2(ls.reduce((s, l) => s + Number(l.boxes || 0) * Number(l.price), 0));
};
const paidToLabel = e => e.paid_to === 'Other' ? (e.paid_to_other ? e.paid_to_other : 'Other') : ((!e.paid_to || e.paid_to === "Don't know") ? '' : e.paid_to);
// Entries that need a look: a possible duplicate, or a ledger-only entry with no Telegram post behind it.
const needsLook = e => /possible duplicate|from the business ledger|no supporting telegram post|ledger[- ]only/i.test(e.notes || '') || /business ledger .*only \(no .* post/i.test(e.source || '');
const flagTag = e => needsLook(e) ? '<span class="flagtag" title="Needs a look">Needs a look</span>' : '';
// Usual Prices (per box, by category) live on the account row: usual_prices {Regular:{price,since}, ...}. CS Miles counts as Real.
const usualOf = a => a.usual_prices || {};
const usualPrice = (a, c) => { const u = usualOf(a)[c]; return u && u.price !== null && u.price !== undefined && u.price !== '' ? Number(u.price) : null; };
const boxTxt = n => { const v = r2(n); return (Number.isInteger(v) ? String(v) : v.toFixed(2)); };
const linesTxt = ls => (ls || []).map(l => (Number(l.boxes) < 0 ? 'back to us: ' + boxTxt(-l.boxes) : boxTxt(l.boxes)) + ' ' + (l.name || '?')).join(', ');

// Running balance (balance sheet). Returns rows in date order with the balance after each counted entry.
function acctSheet(acct) {
  const es = acctEntries(acct.id);
  let bal = (acct.start_balance === null || acct.start_balance === undefined || acct.start_balance === '') ? null : Number(acct.start_balance);
  const start = acct.start_date || null;
  const rows = [];
  for (const e of es) {
    // Entries on the start date are inside the starting balance, unless the account says start_same_day (then they count after it).
    const before = !!(start && acct.start_balance !== null && acct.start_balance !== undefined && acct.start_balance !== '' && (acct.start_same_day ? e.date < start : e.date <= start));
    const row = { e, counted: false, debit: null, credit: null, bal: null };
    if (e.kind === 'balance_edit' || e.kind === 'statement') {
      const skip = e.kind === 'statement' ? before : (start && e.date < start);
      if (!skip) { bal = Number(e.new_balance); row.counted = true; row.bal = bal; }
    } else if (!before) {
      const ot = entryOrderTotal(e);
      if (acct.mode !== 'payments_only' && ot && !isUpcoming(e)) row.debit = ot;
      if (entryPaid(e) > 0) row.credit = entryPaid(e);
      if (bal !== null) { bal = r2(bal + (row.debit || 0) - (row.credit || 0)); row.bal = bal; row.counted = true; }
    }
    rows.push(row);
  }
  return { rows, balance: bal };
}
function acctPricesSeen(acct) {
  const out = {};
  for (const e of acctEntries(acct.id)) {
    for (const c of ACCT_CATS) if (e.clues && e.clues[c]) out[c] = { price: Number(e.clues[c]), date: e.date };
  }
  return out;
}
// Label for an account's balance: 'Balance' on every account.
const balLabel = a => 'Balance';
const balTxt = b => b === null || b === undefined ? 'Not set' : amtTxt(b);
const balCls = b => b === null || b === undefined ? 'muted' : (b < 0 ? 'neg' : '');
function acctWire() { $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h)); }
function acctNotReady() { $app.innerHTML = '<p class="card">Accounts are not set up yet.</p>'; }

async function viewAccounts(a, b, c) {
  a = noQ(a); b = noQ(b); c = noQ(c);
  try { await acctLoad(); } catch (e) { if (acctMissing(e)) return acctNotReady(); throw e; }
  if (a === 'wholesale' || a === 'retail') return viewAcctList(a);
  if (a === 'acct') return viewAcctHome(b);
  if (a === 'delivery') return viewAcctDelivery(b, c);
  if (a === 'payment') return viewAcctPayment(b, c);
  if (a === 'new') {   // old New Entry links: open the right form
    const e = c ? A.entries.find(x => x.id === c) : null;
    return (e && entryType(e) !== 'delivery') ? viewAcctPayment(b, c) : viewAcctDelivery(b, c);
  }
  if (a === 'usual') return viewUsualPrices(b);
  if (a === 'ledger') return viewLedger(b);
  if (a === 'paysum') return viewPaySummary(b);
  if (a === 'payposts') return viewPayPosts(b);
  if (a === 'invsum') return viewInvSummary(b);
  if (a === 'invposts') return viewInvPosts(b);
  // old pages redirect to the nearest new page
  if (a === 'activity') { location.replace(location.pathname + location.search + '#/accounts/paysum/' + (b || '')); return; }
  if (a === 'payments') { location.replace(location.pathname + location.search + '#/accounts/payposts/' + (b || '')); return; }
  if (a === 'orders') { location.replace(location.pathname + location.search + '#/accounts/invposts/' + (b || '')); return; }
  if (a === 'main') return viewAcctMain();
  if (a === 'add') return viewAcctForm(null, b);
  if (a === 'edit') return viewAcctForm(b);
  return viewAcctList('wholesale');
}

function mainCollected() {
  const byAcct = [];
  let total = 0;
  for (const a of A.accts.filter(x => x.type === 'wholesale')) {
    const ps = acctEntries(a.id).filter(e => entryPaid(e) > 0);
    const t = r2(ps.reduce((s, e) => s + entryPaid(e), 0));
    const split = {};
    ps.forEach(e => { const k = paidToLabel(e); split[k] = r2((split[k] || 0) + entryPaid(e)); });
    byAcct.push({ a, t, split, n: ps.length }); total = r2(total + t);
  }
  return { byAcct, total };
}

function viewAcctList(type) {
  const title = type === 'wholesale' ? 'Wholesale Accounts' : 'Retail Accounts';
  setHead(title);
  const list = activeAccts().filter(a => a.type === type);
  $app.innerHTML = '<h2>' + title + '</h2>' +
    list.map(a => { const s = acctSheet(a); const last = acctEntries(a.id).slice(-1)[0];
      return '<button class="big alt" data-h="#/accounts/acct/' + esc(a.id) + '">' + esc(a.name) + ' <span class="' + balCls(s.balance) + '" style="float:right">' + balTxt(s.balance) + '</span>' +
        '<small>' + (a.mode === 'payments_only' ? 'Payments only · ' : '') + (last ? 'last entry ' + esc(shortDate(last.date)) : 'no entries yet') + '</small></button>'; }).join('') +
    (list.length ? '' : '<p class="card">No accounts yet.</p>') +
    '<p><button class="big alt" data-h="#/accounts/add/' + type + '">+ Add Account</button></p>' +
    '<p><button class="big alt" data-h="#/">Back to Home</button></p>';
  acctWire();
}

function viewAcctMain() {
  setHead('Money for Main');
  const mc = mainCollected();
  $app.innerHTML = '<h2>Money collected for Main</h2><p class="muted">Every payment on file from the wholesale accounts (they are all Main\'s accounts), split by who it was paid to.</p>' +
    mc.byAcct.map(x => '<div class="card"><div class="row"><b>' + esc(x.a.name) + '</b><b>' + amtTxt(x.t) + '</b></div>' +
      Object.entries(x.split).map(([k, v]) => '<div class="row"><span class="muted">Paid to ' + esc(k) + '</span><span>' + amtTxt(v) + '</span></div>').join('') +
      '<div class="muted">' + x.n + ' payment' + (x.n === 1 ? '' : 's') + '</div></div>').join('') +
    '<p><button class="big alt" data-h="#/accounts/wholesale">Back to Wholesale Accounts</button></p>';
  acctWire();
}

function acctBackBtn(a) { return '<p><button class="big alt" data-h="#/accounts/acct/' + esc(a.id) + '">Back to ' + esc(a.name) + '</button></p>'; }
function acctGone() { toast('That account is no longer there.'); go('#/accounts/wholesale'); }

function viewAcctHome(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead(a.name);
  $app.innerHTML = (isArchived(a) ? '<p class="card muted">This account is archived. Its history is kept.</p>' : '') +
    '<button class="big" data-h="#/accounts/delivery/' + esc(a.id) + '?back=acct">New Delivery</button>' +
    '<button class="big" data-h="#/accounts/payment/' + esc(a.id) + '?back=acct">New Payment</button>' +
    '<button class="big alt" data-h="#/accounts/ledger/' + esc(a.id) + '">Ledger</button>' +
    '<button class="big alt" data-h="#/accounts/paysum/' + esc(a.id) + '">Payments Summary</button>' +
    '<button class="big alt" data-h="#/accounts/payposts/' + esc(a.id) + '">Payment Posts</button>' +
    '<button class="big alt" data-h="#/accounts/invsum/' + esc(a.id) + '">Inventory Summary</button>' +
    '<button class="big alt" data-h="#/accounts/invposts/' + esc(a.id) + '">Inventory Posts</button>' +
    '<button class="big alt" data-h="#/accounts/usual/' + esc(a.id) + '">Usual Prices</button>' +
    '<button class="big alt" data-h="#/accounts/edit/' + esc(a.id) + '">Account details</button>' +
    '<p><button class="big alt" data-h="#/accounts/' + esc(a.type) + '">Back to ' + (a.type === 'wholesale' ? 'Wholesale' : 'Retail') + ' Accounts</button></p>';
  acctWire();
}

// Usual Prices: per-box price by category. Changed only here (Edit / Save) or by the "make this his usual price" pop-up on a delivery.
// Saved deliveries are never touched by a change here.
function viewUsualPrices(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Usual Prices');
  let editing = false;
  const draw = () => {
    const u = usualOf(a);
    $app.innerHTML = '<h2>' + esc(a.name) + ': Usual Prices</h2>' +
      '<p class="muted">Price per box by category. New Delivery fills these in as a suggestion you can type over. CS Miles counts as Real. Changing these never changes a saved delivery.</p>' +
      '<div class="card">' + ACCT_CATS.map(c => '<div class="row"><span>' + esc(c) + '</span>' + (editing
        ? '<input type="text" inputmode="decimal" class="up-in" data-c="' + c + '" placeholder="Not set" value="' + esc(usualPrice(a, c) === null ? '' : usualPrice(a, c)) + '" style="width:130px;text-align:right">'
        : '<b>' + (usualPrice(a, c) === null ? '<span class="muted">Not set</span>' : amtTxt(usualPrice(a, c))) + '</b>') + '</div>' +
        (!editing && usualPrice(a, c) !== null && u[c].since ? '<div class="muted" style="text-align:right;margin-top:-4px">since ' + esc(shortD(u[c].since)) + '</div>' : '')).join('') + '</div>' +
      (editing ? '<button class="big" id="up-save">Save</button><button class="big alt" id="up-cancel">Cancel</button>' : '<button class="big" id="up-edit">Edit</button>') +
      postsBack(a);
    acctWire();
    if (editing) {
      document.getElementById('up-cancel').onclick = () => { editing = false; draw(); };
      document.getElementById('up-save').onclick = async () => {
        const next = Object.assign({}, usualOf(a)); let changed = false;
        for (const i of document.querySelectorAll('.up-in')) {
          const c = i.dataset.c; const raw = i.value.trim(); const cur = usualPrice(a, c);
          if (raw === '') { if (cur !== null) { delete next[c]; changed = true; } continue; }
          const n = parseMoney(raw); if (isNaN(n)) return toast(c + ' must be a number.');
          if (n !== cur) { next[c] = { price: n, since: todayRegina() }; changed = true; }
        }
        if (!changed) { editing = false; return draw(); }
        if (!confirm('Save the usual prices for ' + a.name + '? Saved deliveries stay as they are.')) return;
        try { const na = Object.assign({}, a, { usual_prices: next }); await acctPut('acct:' + a.id, na); a.usual_prices = next; toast('Usual prices saved'); editing = false; draw(); }
        catch (err) { fail(err); }
      };
    } else document.getElementById('up-edit').onclick = () => { editing = true; draw(); };
  };
  draw();
}

const editBtn = (a, e, back) => '<div class="chips"><button class="chip edit" data-h="#/accounts/' + (entryType(e) === 'delivery' ? 'delivery' : 'payment') + '/' + esc(a.id) + '/' + esc(e.id) + '?back=' + back + '">Edit</button></div>';
const upcomingTag = e => isUpcoming(e) ? '<span class="memo flag" style="display:inline-block">Upcoming (not delivered yet)</span> ' : '';
const memoHtml = e => e.notes ? '<div class="memo' + (/possible duplicate|not paid yet|no supporting|from the business ledger/i.test(e.notes) ? ' flag' : '') + '">Memo: ' + esc(e.notes) + '</div>' : '';
const addBtn = (a, back, kinds) => (kinds.includes('d') ? '<button class="big" data-h="#/accounts/delivery/' + esc(a.id) + '?back=' + back + '">+ Add Delivery</button>' : '') +
    (kinds.includes('p') ? '<button class="big" data-h="#/accounts/payment/' + esc(a.id) + '?back=' + back + '">+ Add Payment</button>' : '');
function entrySummary(e) {
  if (e.kind === 'balance_edit') return 'Balance edited: ' + balTxt(e.old_balance) + ' to ' + amtTxt(e.new_balance);
  if (e.kind === 'statement') return 'Statement balance ' + amtTxt(e.new_balance);
  const bits = [];
  if ((e.lines || []).length) bits.push((isUpcoming(e) ? 'Upcoming: ' : 'Delivery: ') + (e.kind === 'trade' ? 'Exchange: ' : '') + linesTxt(e.lines) + ' (' + boxTxt(entryBoxes(e)) + ' bxs)' + (e.where ? ' · ' + e.where : ''));
  else if (entryPaid(e) > 0) bits.push('Payment');
  if (entryPaid(e) > 0) bits.push('Paid ' + amtTxt(entryPaid(e)) + (paidToLabel(e) ? ' to ' + paidToLabel(e) : ''));
  if (!bits.length && e.notes) bits.push(e.notes);
  return bits.join(' · ');
}
const shortD = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const bx2 = n => Number(n || 0).toFixed(2);
const memoMark = e => e.notes ? ' <span class="mmark" title="Has a memo">&#9998;</span>' : '';
const postsBack = a => '<p><button class="big alt" data-h="#/accounts/acct/' + esc(a.id) + '">Back to ' + esc(a.name) + '</button></p>';
function scrollToEntry() {
  const t = ((location.hash || '').split('?')[1] || '').replace(/^e=/, '');
  if (!t || t === (location.hash || '').split('?')[1] && !/\?e=/.test(location.hash)) return;
  const el = document.getElementById('entry-' + t);
  if (el) { el.scrollIntoView({ block: 'start' }); el.classList.add('hl'); }
}

// Ledger (v20261213h): laid out like the Business Ledger customer tabs. Date | Description | Debit | Credit | Balance | Total Boxes | one column per product.
// Display only; uses acctSheet so the Balance matches the account. Computed live every time the page opens.
const LEDGER_GROUPS = ['Regular', 'Real', 'PT', 'Crush', 'Slims', 'Other'];
function viewLedger(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Ledger');
  const s = acctSheet(a);
  const po = a.mode === 'payments_only';
  const hasStart = !!(a.start_date && a.start_balance !== null && a.start_balance !== undefined && a.start_balance !== '');
  const ents = acctEntries(a.id);
  // product columns: only products that appear on this account, grouped by category
  const prods = {};
  ents.forEach(e => { if (entryType(e) !== 'delivery') return; (e.lines || []).forEach(l => {
    const cat = l.cat && ACCT_CATS.includes(l.cat) ? l.cat : 'Other'; const name = l.name || 'Not known'; const k = cat + '|' + name;
    if (!prods[k]) { const ix = l.pid ? S.allProducts.findIndex(x => x.id == l.pid) : -1; prods[k] = { k, cat, name, ord: ix < 0 ? 99999 : ix }; } }); });
  const cols = Object.values(prods).sort((x, y) => LEDGER_GROUPS.indexOf(x.cat) - LEDGER_GROUPS.indexOf(y.cat) || x.ord - y.ord || x.name.localeCompare(y.name));
  const groups = LEDGER_GROUPS.map(g => ({ g, n: cols.filter(c => c.cat === g).length })).filter(x => x.n);
  const lines = [];
  if (hasStart) lines.push({ start: true, date: a.start_date, bal: a.start_balance, desc: 'Opening balance' });
  for (const r of s.rows) {
    const e = r.e; const t = entryType(e);
    if (e.kind === 'statement' && hasStart && e.date === a.start_date && Number(e.new_balance) === Number(a.start_balance)) continue;   // same as the Opening balance line
    const L = { e, date: e.date, desc: '', debit: '', credit: '', bal: r.counted ? r.bal : null, tb: '', cells: {}, target: 'payposts' };
    if (e.kind === 'balance_edit' || e.kind === 'statement') {
      if (!r.counted && e.kind !== 'statement') continue;
      L.desc = e.kind === 'statement' ? 'Statement balance' : 'Balance edited';
    } else if (t === 'payment') {
      const to = paidToLabel(e);
      L.desc = 'Payment' + (to ? ', paid to ' + to : '');
      if (entryPaid(e) > 0) L.credit = entryPaid(e);
    } else {
      const up = isUpcoming(e);
      L.desc = (e.kind === 'trade' ? 'Exchange' : (up ? 'Upcoming delivery' : 'Delivered')) + (e.where ? ', ' + e.where : '') + (e.kind !== 'trade' && !up && !po && (r.debit || entryOrderTotal(e)) ? ', on account' : '');
      const ch = r.counted ? r.debit : (up || po ? 0 : entryOrderTotal(e));
      if (!po && ch) L.debit = ch;
      if (entryPaid(e) > 0) L.credit = entryPaid(e);
      L.tb = entryBoxes(e); L.target = 'invposts';
      (e.lines || []).forEach(l => { const cat = l.cat && ACCT_CATS.includes(l.cat) ? l.cat : 'Other'; const k = cat + '|' + (l.name || 'Not known'); L.cells[k] = (L.cells[k] || 0) + Number(l.boxes || 0); });
    }
    lines.push(L);
  }
  lines.sort((x, y) => x.date.localeCompare(y.date) || ((y.start ? 1 : 0) - (x.start ? 1 : 0)));
  // totals (delivered only for boxes)
  const ptot = {}; let tbTot = 0, upBoxes = 0, dTot = 0, cTot = 0;
  lines.forEach(l => { if (l.start) return; if (l.debit) dTot += Number(l.debit); if (l.credit) cTot += Number(l.credit);
    if (l.e && entryType(l.e) === 'delivery') { if (isUpcoming(l.e)) upBoxes += Number(l.tb || 0); else { tbTot += Number(l.tb || 0); Object.keys(l.cells).forEach(k => { ptot[k] = (ptot[k] || 0) + l.cells[k]; }); } } });
  const bal = b => b === null || b === undefined || b === '' ? '' : '<span class="' + (Number(b) < 0 ? 'neg' : '') + '">' + amtTxt(b) + '</span>';
  const money2 = v => v === '' || v === null || v === undefined ? '' : amtTxt(v);
  const N = 6 + cols.length;
  const two = cols.length > 0;
  const head1 = '<tr><th class="pin" rowspan="' + (two ? 2 : 1) + '">Date</th><th class="dsc" rowspan="' + (two ? 2 : 1) + '">Description</th><th class="num" rowspan="' + (two ? 2 : 1) + '">Debit</th><th class="num" rowspan="' + (two ? 2 : 1) + '">Credit</th><th class="num" rowspan="' + (two ? 2 : 1) + '">Balance</th><th class="num" rowspan="' + (two ? 2 : 1) + '">Total Boxes</th>' +
    groups.map(x => '<th class="grp g-' + x.g + '" colspan="' + x.n + '">' + x.g + '</th>').join('') + '</tr>';
  const head2 = two ? '<tr>' + cols.map(c => '<th class="prd g-' + c.cat + '">' + esc(c.name) + '</th>').join('') + '</tr>' : '';
  let z = 0;
  const rowHtml = (l, i) => {
    const zc = (z++ % 2) ? ' z' : '';
    if (l.start) return '<tr class="lrow tap' + zc + '" data-i="' + i + '"><td class="pin">' + esc(shortD(l.date)) + '</td><td class="dsc">Opening balance</td><td class="num"></td><td class="num"></td><td class="num b">' + bal(l.bal) + '</td><td class="num b"></td>' + cols.map(() => '<td class="num"></td>').join('') + '</tr>';
    return '<tr class="lrow tap' + zc + '" data-i="' + i + '"><td class="pin">' + esc(shortD(l.date)) + '</td><td class="dsc">' + esc(l.desc) + (needsLook(l.e) ? ' <span class="flagtag">Check</span>' : '') + '</td><td class="num">' + money2(l.debit) + '</td><td class="num">' + money2(l.credit) + '</td><td class="num b">' + bal(l.bal) + '</td><td class="num b">' + (l.tb === '' ? '' : bx2(l.tb)) + '</td>' +
      cols.map(c => '<td class="num">' + (l.cells[c.k] !== undefined ? bx2(l.cells[c.k]) : '') + '</td>').join('') + '</tr>';
  };
  const totalRow = '<tr class="total"><td class="pin">Total</td><td class="dsc"></td><td class="num">' + (po ? '' : amtTxt(r2(dTot))) + '</td><td class="num">' + amtTxt(r2(cTot)) + '</td><td class="num b">' + (s.balance === null ? '<span class="muted">Not set</span>' : bal(s.balance)) + '</td><td class="num b">' + bx2(tbTot) + '</td>' +
    cols.map(c => '<td class="num">' + bx2(ptot[c.k] || 0) + '</td>').join('') + '</tr>';
  $app.innerHTML = '<h2>' + esc(a.name) + ': Ledger</h2>' +
    (po ? '<p class="muted">Payments only: deliveries show boxes, and only payments change the balance.</p>' : '') +
    '<div class="tscroll"><table class="grid acl"><thead>' + head1 + head2 + '</thead><tbody>' +
    (lines.length ? lines.map(rowHtml).join('') : '<tr><td colspan="' + N + '" class="muted">No entries yet.</td></tr>') + totalRow + '</tbody></table></div>' +
    '<div class="card"><div class="row"><span>Balance</span><b class="' + balCls(s.balance) + '">' + balTxt(s.balance) + '</b></div></div>' +
    '<p class="muted">Oldest at top. Debit is the charge, Credit is the amount paid. Swipe the table sideways to see the boxes by product. Tap a line to see its memo.' + (upBoxes ? ' Upcoming deliveries (' + bx2(upBoxes) + ' boxes) are not in the totals.' : '') + '</p>' +
    postsBack(a);
  acctWire();
  // tap a line: show its memo and the ways to open it
  const tb = $app.querySelector('table.acl tbody');
  tb.querySelectorAll('tr.lrow').forEach(tr => tr.onclick = () => {
    const open = tb.querySelector('tr.ldetail'); const was = open && open.previousSibling === tr;
    if (open) open.remove();
    if (was) return;
    const l = lines[Number(tr.dataset.i)];
    let h = '<div class="ldet"><div><b>' + esc(nice(l.date)) + '</b>: ' + esc(l.start ? 'Opening balance' : l.desc) + '</div>';
    if (l.start) h += '<div class="memo">' + (a.start_source ? esc(a.start_source) : 'No memo.') + '</div>';
    else {
      h += l.e.notes ? '<div class="memo' + (needsLook(l.e) ? ' flag' : '') + '">' + esc(l.e.notes) + '</div>' : '<div class="muted">No memo.</div>';
      if (l.e.source) h += '<div class="muted">Source: ' + esc(l.e.source) + '</div>';
      h += '<div class="chips"><button class="chip" data-h="#/accounts/' + l.target + '/' + esc(a.id) + '?e=' + esc(l.e.id) + '">Open full card</button>' +
        '<button class="chip edit" data-h="#/accounts/' + (entryType(l.e) === 'delivery' ? 'delivery' : 'payment') + '/' + esc(a.id) + '/' + esc(l.e.id) + '?back=ledger">Edit</button></div>';
    }
    h += '</div>';
    const d = document.createElement('tr'); d.className = 'ldetail'; d.innerHTML = '<td colspan="' + N + '">' + h + '</td>';
    tr.after(d);
    d.querySelectorAll('[data-h]').forEach(b => b.onclick = ev => { ev.stopPropagation(); go(b.dataset.h); });
  });
}

// Payments Summary: the compact ledger (the only ledger-style list in the app). Oldest at top.
function viewPaySummary(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Payments Summary');
  const s = acctSheet(a);
  const po = a.mode === 'payments_only';
  const lines = [];
  for (const r of s.rows) {
    const e = r.e; const t = entryType(e);
    if (e.kind === 'balance_edit' || e.kind === 'statement') {
      if (!r.counted && !(e.kind === 'statement')) continue;
      lines.push({ e, what: e.kind === 'statement' ? 'Statement balance' : 'Balance edited', paid: '', to: '', bal: r.bal, target: 'payposts' });
    } else if (t === 'payment') {
      if (entryPaid(e) > 0) lines.push({ e, what: 'Payment', paid: amtTxt(entryPaid(e)), to: paidToLabel(e), bal: r.counted ? r.bal : null, target: 'payposts' });
    } else if (!po && r.debit) {
      lines.push({ e, what: 'Delivery charge ' + amtTxt(r.debit), paid: '', to: '', bal: r.counted ? r.bal : null, target: 'invposts' });
    }
  }
  if (a.start_date) lines.push({ e: { id: '', date: a.start_date, notes: '' }, what: 'Start', paid: '', to: '', bal: a.start_balance, target: null, start: true });
  lines.sort((x, y) => x.e.date.localeCompare(y.e.date) || ((y.start ? 1 : 0) - (x.start ? 1 : 0)));
  const totalPaid = r2(acctEntries(a.id).reduce((x, e) => x + entryPaid(e), 0));
  const balCell = b => b === null || b === undefined ? '' : '<span class="' + (b < 0 ? 'neg' : '') + '">' + amtTxt(b) + '</span>';
  $app.innerHTML = '<h2>' + esc(a.name) + ': Payments Summary</h2>' +
    (po ? '<p class="muted">Payments only.</p>' : '') +
    '<div class="tscroll"><table class="grid plain ledger"><tr><th>Date</th><th>What</th><th>Paid</th><th>Paid to</th><th>' + balLabel(a) + '</th></tr>' +
    lines.map(l => '<tr' + (l.start ? '' : ' class="tap" data-h="#/accounts/' + l.target + '/' + esc(a.id) + '?e=' + esc(l.e.id) + '"') + '><td>' + esc(shortD(l.e.date)) + '</td><td>' + esc(l.what) + memoMark(l.e) + (needsLook(l.e) ? ' <span class="flagtag">Check</span>' : '') + '</td><td class="num">' + l.paid + '</td><td class="wrap">' + esc(l.to) + '</td><td class="num">' + balCell(l.bal) + '</td></tr>').join('') +
    '<tr class="total"><td></td><td>Total paid</td><td class="num">' + amtTxt(totalPaid) + '</td><td></td><td class="num">' + balCell(s.balance) + '</td></tr>' +
    '</table></div>' +
    '<div class="card"><div class="row"><span>' + balLabel(a) + '</span><b class="' + balCls(s.balance) + '">' + balTxt(s.balance) + '</b></div></div>' +
    (lines.length ? '<p class="muted">Oldest at top. &#9998; = has a memo. Tap a line to open it.</p>' : '<p class="card">No payments yet.</p>') +
    postsBack(a);
  acctWire();
}

// Payment Posts: big payment cards.
function viewPayPosts(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Payment Posts');
  const es = acctEntries(a.id).filter(e => entryType(e) === 'payment' || e.kind === 'balance_edit' || e.kind === 'statement').reverse();
  const ps = es.filter(e => entryPaid(e) > 0);
  const total = r2(ps.reduce((t, e) => t + entryPaid(e), 0));
  const split = {}; ps.forEach(e => { const k = paidToLabel(e); split[k] = r2((split[k] || 0) + entryPaid(e)); });
  $app.innerHTML = '<h2>' + esc(a.name) + ': Payment Posts</h2>' +
    '<div class="card"><div class="muted">Total paid (every payment on file)</div><div style="font-size:30px;font-weight:700">' + amtTxt(total) + '</div><div class="muted">' + ps.length + ' payment' + (ps.length === 1 ? '' : 's') + '</div>' +
    Object.entries(split).map(([k, v]) => '<div class="row"><span class="muted">Paid to ' + esc(k) + '</span><span>' + amtTxt(v) + '</span></div>').join('') + '</div>' +
    es.map(e => '<div class="card" id="entry-' + esc(e.id) + '"><div class="row"><span class="muted">' + esc(nice(e.date)) + ' ' + flagTag(e) + '</span>' + (entryPaid(e) > 0 ? '<b>' + amtTxt(entryPaid(e)) + '</b>' : '') + '</div>' +
      (e.kind === 'balance_edit' || e.kind === 'statement' ? '<div>' + esc(entrySummary(e)) + '</div>' : (paidToLabel(e) ? '<div>Paid to ' + esc(paidToLabel(e)) + '</div>' : '')) +
      memoHtml(e) + (e.source ? '<div class="muted">Source: ' + esc(e.source) + '</div>' : '') + editBtn(a, e, 'payposts') + '</div>').join('') +
    (es.length ? '' : '<p class="card">No payments yet.</p>') + postsBack(a);
  acctWire(); scrollToEntry();
}

const catBoxes = e => { const o = {}; ACCT_CATS.forEach(c => o[c] = 0); let other = 0; (e.lines || []).forEach(l => { const n = Number(l.boxes || 0); if (l.cat && o[l.cat] !== undefined) o[l.cat] += n; else other += n; }); o.other = other; return o; };

// Inventory Summary: one short line per delivery. Summary (grand total + categories) at the top, dates newest first (Dec 19 2026).
function viewInvSummary(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Inventory Summary');
  const ds = acctEntries(a.id).filter(e => entryType(e) === 'delivery').slice().reverse();   // newest date at top, oldest at bottom
  const tot = {}; ACCT_CATS.forEach(c => tot[c] = 0); let totOther = 0;
  const up = {}; ACCT_CATS.forEach(c => up[c] = 0); let upOther = 0;
  ds.forEach(e => { const c = catBoxes(e); ACCT_CATS.forEach(k => { if (isUpcoming(e)) up[k] += c[k]; else tot[k] += c[k]; }); if (isUpcoming(e)) upOther += c.other; else totOther += c.other; });
  const anyOther = totOther || upOther || ds.some(e => catBoxes(e).other);
  const cats = ACCT_CATS.concat(anyOther ? ['other'] : []);
  const label = c => c === 'other' ? 'Other' : c;
  const stTxt = e => isUpcoming(e) ? '<b class="up">Upcoming</b>' : (e.kind === 'trade' ? 'Exchange' : '');
  const catLine = c => cats.filter(k => c[k]).map(k => label(k) + ' ' + bx2(c[k])).join(' &middot; ');
  const totLine = (t, o) => cats.filter(k => k === 'other' ? o : t[k]).map(k => label(k) + ' ' + bx2(k === 'other' ? o : t[k])).join(' &middot; ') || 'none';
  const grand = (t, o) => ACCT_CATS.reduce((s, k) => s + t[k], 0) + o;
  const anyUp = ds.some(isUpcoming);
  $app.innerHTML = '<h2>' + esc(a.name) + ': Inventory Summary</h2>' +
    '<div class="card invtot"><div class="row"><span>Total delivered</span><b class="invgrand">' + bx2(grand(tot, totOther)) + ' boxes</b></div>' +
    '<div class="invcats">' + totLine(tot, totOther) + '</div>' +
    (anyUp ? '<div class="row"><span>Upcoming</span><b class="up">' + bx2(grand(up, upOther)) + ' boxes</b></div><div class="invcats up">' + totLine(up, upOther) + '</div>' : '') + '</div>' +
    (ds.length ? '<div class="card invs">' + ds.map(e => '<div class="irow tap" data-h="#/accounts/invposts/' + esc(a.id) + '?e=' + esc(e.id) + '">' +
      '<div class="itop"><span class="idate">' + esc(shortD(e.date)) + '</span><span class="iwhere">' + (e.where ? 'Delivered to ' + esc(e.where) : '') + memoMark(e) + (needsLook(e) ? ' <span class="flagtag">Check</span>' : '') + '</span><span class="istat">' + stTxt(e) + '</span></div>' +
      '<div class="icats">' + (catLine(catBoxes(e)) || 'No boxes') + '</div></div>').join('') + '</div>' : '<p class="card">No deliveries yet.</p>') +
    (ds.length ? '<p class="muted">Boxes. Newest at top. No status means Delivered. &#9998; = has a memo. Tap a line to open it.</p>' : '') + postsBack(a);
  acctWire();
}

// Inventory Posts: big delivery cards with exact products.
function viewInvPosts(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Inventory Posts');
  const ds = acctEntries(a.id).filter(e => entryType(e) === 'delivery');
  const total = r2(ds.filter(e => !isUpcoming(e)).reduce((t, e) => t + entryBoxes(e), 0));
  $app.innerHTML = '<h2>' + esc(a.name) + ': Inventory Posts</h2>' +
    '<div class="card"><div class="muted">Boxes delivered (all on file, exchanges net)</div><div style="font-size:30px;font-weight:700">' + boxTxt(total) + '</div></div>' +
    ds.slice().reverse().map(e => { const ot = entryOrderTotal(e);
      const lp = (e.lines || []).map(l => (Number(l.boxes) < 0 ? 'back to us: ' + boxTxt(-l.boxes) : boxTxt(l.boxes)) + ' ' + (l.name || '?') + (l.price ? ' @ ' + amtTxt(l.price) : '')).join(', ');
      return '<div class="card" id="entry-' + esc(e.id) + '"><div class="row"><span class="muted">' + esc(nice(e.date)) + ' ' + flagTag(e) + '</span><b>' + boxTxt(entryBoxes(e)) + ' bxs</b></div><div>' + upcomingTag(e) + (e.kind === 'trade' ? 'Exchange: ' : '') + esc(lp) + '</div>' +
        (e.where ? '<div>Delivered to: ' + esc(e.where) + '</div>' : '') +
        '<div class="muted">' + [ot ? 'Order ' + amtTxt(ot) : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
        memoHtml(e) + (e.source ? '<div class="muted">Source: ' + esc(e.source) + '</div>' : '') + editBtn(a, e, 'invposts') + '</div>'; }).join('') +
    (ds.length ? '' : '<p class="card">No deliveries yet.</p>') + postsBack(a);
  acctWire(); scrollToEntry();
}

// ---------- Delivery and Payment forms (v20261212d: two separate entry types) ----------
const acctGroups = a => [a.type === 'retail' ? 'retail' : 'wholesale'].map(t => '<optgroup label="' + (t === 'wholesale' ? 'Wholesale' : 'Retail') + '">' + A.accts.filter(x => x.type === t && (!isArchived(x) || x.id === a.id)).map(x => '<option value="' + esc(x.id) + '"' + (x.id === a.id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</optgroup>').join('');
const backOf = () => ['ledger', 'paysum', 'payposts', 'invsum', 'invposts', 'acct', 'wholesale', 'retail'].includes(parts4()) ? parts4() : 'acct';
// Post format: a same-day post has no date line; a post for another day starts with its date. A completed post ends with its signal (e.g. Exchanged).
const postHead = (d, name) => (!d || d === todayRegina()) ? [name, ''] : [nice(d), name, ''];
const copyBtn = () => { const b = document.getElementById('ae-copy'); b.onclick = async () => { try { await navigator.clipboard.writeText(document.getElementById('ae-post').value); toast('Post copied'); } catch (e) { document.getElementById('ae-post').select(); toast('Select the text and copy it.'); } }; };

// Pop-up for a price that differs from the usual one. Resolves true = "Usual price", false = "Just this once".
function askUsualPrice(cat, price, usual) {
  return new Promise(res => {
    const w = document.createElement('div'); w.className = 'popwrap'; w.id = 'usual-pop';
    w.innerHTML = '<div class="pop"><p><b>Make this his usual price, or just this once?</b></p><p class="muted">' + esc(cat) + ': ' + amtTxt(price) + ' per box on this delivery' + (usual === null ? ' (no usual price set yet)' : ' (usual price is ' + amtTxt(usual) + ')') + '</p>' +
      '<button class="big" id="pp-usual">Usual price</button><button class="big alt" id="pp-once">Just this once</button></div>';
    document.body.appendChild(w);
    const done = v => { w.remove(); res(v); };
    w.querySelector('#pp-usual').onclick = () => done(true);
    w.querySelector('#pp-once').onclick = () => done(false);
  });
}
function viewAcctDelivery(id, entryId) {
  if (!activeAccts().length && !(id && acctById(id))) { setHead('New Delivery'); $app.innerHTML = '<p class="card">Add an account first.</p>'; return; }
  const a = acctById(id) || activeAccts()[0];
  const old = entryId ? A.entries.find(e => e.id === entryId && e.acct === a.id) : null;
  const backTo = backOf();
  if (entryId && !old) { toast('That delivery is no longer there.'); return go('#/accounts/orders/' + a.id); }
  if (old && entryType(old) !== 'delivery') return viewAcctPayment(id, entryId);
  const isEdit = !!old;
  setHead(isEdit ? 'Edit Delivery' : 'New Delivery');
  const lines = old ? JSON.parse(JSON.stringify(old.lines || [])) : [];
  // New delivery: Upcoming (a planned future delivery) unless its date is before today. Existing ones without a status are Delivered.
  let status = old ? (old.status === 'upcoming' ? 'upcoming' : 'delivered') : 'upcoming';
  let statusTouched = isEdit;
  const opt = (v, cur) => '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>';
  const prodOpts = famGroups(S.products).map(g => '<optgroup label="' + esc(g.fam) + '">' + g.items.map(p => '<option value="' + p.id + '">' + esc(p.display_name) + '</option>').join('') + '</optgroup>').join('') + '<option value="">Not known</option>';
  $app.innerHTML = '<h2>' + (isEdit ? 'Edit Delivery (' + esc(nice(old.date)) + ')' : 'New Delivery') + '</h2>' +
    '<label>Account</label><select id="ae-acct"' + (isEdit ? ' disabled' : '') + '>' + acctGroups(a) + '</select>' +
    '<label>Date</label><input type="date" id="ae-date" value="' + esc(old ? old.date : todayRegina()) + '"><div class="muted">Today by default. Change it for an older or a future delivery; the lists stay in date order.</div>' +
    '<label>Status</label><div class="chips"><button class="chip" id="ae-st-up">Upcoming</button><button class="chip" id="ae-st-del">Delivered</button></div>' +
    '<div class="muted">Upcoming = planned, not delivered yet: it shows on the lists but does not change the balance until it is marked Delivered.</div>' +
    '<label>Delivered to (destination, optional)</label><input type="text" id="ae-where" autocomplete="off" placeholder="e.g. Sask Inn" value="' + esc(old ? old.where || '' : '') + '">' +
    '<h3>Boxes</h3>' +
    '<select id="ae-prod">' + prodOpts + '</select>' +
    '<div class="calc" style="margin-top:8px"><label>Boxes <input type="text" id="ae-bx" inputmode="decimal" placeholder="0"></label><label>+ cartons <input type="text" id="ae-ct" inputmode="numeric" placeholder="0"></label><label>$/box <input type="text" id="ae-pr" inputmode="decimal" placeholder="?"></label><button class="chip" id="ae-add">Add</button></div>' +
    '<div id="ae-lines"></div>' +
    '<div class="card" id="ae-math"></div>' +
    '<label>Memo / Notes</label><textarea id="ae-notes" rows="3" style="width:100%">' + esc(old ? old.notes || '' : '') + '</textarea>' +
    (old && old.source ? '<p class="muted">Source: ' + esc(old.source) + '</p>' : '') +
    '<h3>Telegram post</h3><p class="muted">For preparing a delivery post: customer, products, boxes, destination, total.</p><textarea id="ae-post" rows="9" style="width:100%" readonly></textarea><button class="chip" id="ae-copy">Copy post</button>' +
    '<p><button class="big alt" data-h="' + (backTo === 'wholesale' || backTo === 'retail' ? '#/accounts/' + backTo : '#/accounts/' + backTo + '/' + esc(a.id)) + '">Back</button></p>' +
    (isEdit ? '<p style="margin-top:24px"><button class="big danger" id="ae-del">Delete delivery</button></p>' : '') +
    '<div style="height:90px"></div><div class="savebar"><div class="tot" id="ae-tot"></div><button id="ae-save">' + (isEdit ? 'Save changes' : 'Save delivery') + '</button></div>';
  const el = x => document.getElementById(x);
  acctWire();
  if (!isEdit) el('ae-acct').onchange = () => go('#/accounts/delivery/' + el('ae-acct').value + '?back=' + backTo);
  const drawStatus = () => { el('ae-st-up').classList.toggle('on', status === 'upcoming'); el('ae-st-del').classList.toggle('on', status === 'delivered'); };
  const autoStatus = () => { if (!statusTouched) { status = el('ae-date').value && el('ae-date').value < todayRegina() ? 'delivered' : 'upcoming'; drawStatus(); } };
  el('ae-st-up').onclick = () => { status = 'upcoming'; statusTouched = true; drawStatus(); upd(); };
  el('ae-st-del').onclick = () => { status = 'delivered'; statusTouched = true; drawStatus(); upd(); };
  drawStatus();
  const catOf = pid => (productById(pid) || {}).family || null;
  // Suggested price per box = this account's Usual Price for the product's category (type over it freely).
  let prTouched = false;
  const fillPrice = () => { if (prTouched) return; const c = catOf(el('ae-prod').value); const u = c ? usualPrice(a, c) : null; el('ae-pr').value = u === null ? '' : u; };
  el('ae-pr').oninput = () => { prTouched = true; };
  el('ae-prod').onchange = () => { prTouched = false; fillPrice(); }; fillPrice();
  const orderTotal = () => lines.length && lines.every(l => l.price !== null && l.price !== '' && l.price !== undefined) ? r2(lines.reduce((s, l) => s + l.boxes * l.price, 0)) : null;
  const postText = () => {
    const ot = orderTotal(); const bx = r2(lines.reduce((s, l) => s + l.boxes, 0));
    const out = postHead(el('ae-date').value, a.name);
    if (!!(old && old.kind === 'trade')) out.push('Exchange');
    lines.forEach(l => out.push((l.boxes < 0 ? 'Back to us ' + boxTxt(-l.boxes) : boxTxt(l.boxes)) + ' ' + l.name + (l.price ? ' @ ' + amtTxt(l.price) : '')));
    if (lines.length) out.push(boxTxt(bx) + ' bxs');
    if (ot) out.push('Order total ' + amtTxt(ot));
    if (el('ae-where').value.trim()) out.push(el('ae-where').value.trim());
    if (status === 'upcoming') out.push('Upcoming');
    if (el('ae-notes').value.trim()) out.push(el('ae-notes').value.trim());
    if (!!(old && old.kind === 'trade') && status !== 'upcoming') out.push('Exchanged');
    return out.join('\n');
  };
  const drawLines = () => {
    el('ae-lines').innerHTML = lines.map((l, i) => '<div class="row"><span>' + (l.boxes < 0 ? 'back ' : '') + boxTxt(Math.abs(l.boxes)) + ' ' + esc(l.name) + (l.price ? ' @ ' + amtTxt(l.price) + ' = ' + amtTxt(l.boxes * l.price) : ' · no price') + '</span><button class="chip" data-rm="' + i + '">Remove</button></div>').join('');
    el('ae-lines').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { lines.splice(Number(b.dataset.rm), 1); drawLines(); upd(); });
  };
  const upd = () => {
    const ot = orderTotal(); const bx = r2(lines.reduce((s, l) => s + l.boxes, 0));
    el('ae-math').innerHTML = '<div class="row"><span>Boxes</span><b>' + boxTxt(bx) + '</b></div><div class="row"><span>Order total</span><b>' + (lines.length ? (ot === null ? 'price missing' : amtTxt(ot)) : '-') + '</b></div>' +
      (old && old.order_total ? '<div class="row"><span>Order total on file</span><span>' + amtTxt(old.order_total) + '</span></div>' : '') +
      '<div class="row"><span>Status</span><b>' + (status === 'upcoming' ? 'Upcoming' : 'Delivered') + '</b></div>';
    el('ae-tot').innerHTML = boxTxt(bx) + ' bxs' + (ot ? ' · <b>' + amtTxt(ot) + '</b>' : '');
    el('ae-post').value = postText();
  };
  drawLines(); upd();
  ['ae-where', 'ae-notes'].forEach(x => el(x).oninput = upd);
  el('ae-date').onchange = () => { autoStatus(); upd(); };
  el('ae-add').onclick = () => {
    const pid = el('ae-prod').value; const p = pid ? productById(pid) : null;
    const bxRaw = (el('ae-bx').value || '').trim(); const bx = bxRaw === '' ? 0 : Number(bxRaw.replace(',', '.'));
    const ct = (el('ae-ct').value || '').trim() === '' ? 0 : Number(el('ae-ct').value);
    if (!isFinite(bx) || !isFinite(ct) || !Number.isInteger(ct) || ct < 0) return toast('Boxes must be a number and cartons a whole number.');
    const per = p && p.cartons_per_box ? Number(p.cartons_per_box) : 50;
    let n = r2(Math.abs(bx) + ct / per); if (bx < 0) n = -n;
    if (!n) return toast('Type the number of boxes or cartons.');
    const prRaw = el('ae-pr').value.trim(); const pr = prRaw === '' ? null : parseMoney(prRaw);
    if (prRaw !== '' && isNaN(pr)) return toast('Price must be a number.');
    lines.push({ pid: p ? p.id : null, name: p ? p.display_name : 'Not known', cat: p ? p.family : null, boxes: n, price: pr });
    el('ae-bx').value = ''; el('ae-ct').value = ''; prTouched = false; fillPrice(); drawLines(); upd();
  };
  copyBtn();
  const snap = () => JSON.stringify([el('ae-date').value, status, el('ae-where').value, el('ae-notes').value, lines]);
  const startSnap = snap();
  leaveGuard = () => snap() === startSnap || ((window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn("You haven't saved this delivery. Leave without saving?") : confirm("You haven't saved this delivery. Leave without saving?"));
  el('ae-save').onclick = async () => {
    const dt = el('ae-date').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    const clues = old && old.clues ? old.clues : {};   // stored price clues are kept as they were
    const notes = el('ae-notes').value.trim();
    if (!lines.length && !notes && !Object.keys(clues).length && !el('ae-where').value.trim()) return toast('Add the boxes first.');
    const linesChanged = old && JSON.stringify(old.lines || []) !== JSON.stringify(lines);
    const e = Object.assign({}, old || { id: 'd' + acctRand(), acct: a.id, by: S.name, at: new Date().toISOString(), source: 'app' }, {
      type: 'delivery', date: dt, status, lines, order_total: old && !linesChanged ? (old.order_total ?? null) : null, payment: null,
      who_collects: old ? old.who_collects || null : null, where: el('ae-where').value.trim(), clues, notes,
      kind: old ? old.kind || null : null   // exchanges are recorded on the Trades page; older exchange entries keep their kind
    });
    if (old) { e.edited_by = S.name; e.edited_at = new Date().toISOString(); }
    const dup = !old && A.entries.find(x => x.acct === a.id && x.date === dt && entryType(x) === 'delivery' && entryBoxes(x) === r2(lines.reduce((s, l) => s + l.boxes, 0)));
    if (dup && !confirm('A delivery with the same date and boxes is already saved. Save this one too?')) return;
    if (!confirm((old ? 'Save changes to this delivery for ' : 'Save this delivery for ') + a.name + ' on ' + nice(dt) + ' (' + (status === 'upcoming' ? 'Upcoming' : 'Delivered') + ')?')) return;
    // Usual Price check: a price on this delivery that differs from the account's usual price for the category.
    const newUsual = Object.assign({}, usualOf(a)); let usualChanged = false;
    if (!!!(old && old.kind === 'trade')) {
      for (const c of ACCT_CATS) {
        const ls = lines.filter(l => l.cat === c && l.price !== null && l.price !== undefined && l.price !== '' && l.boxes > 0);
        if (!ls.length) continue;
        const price = Number(ls[ls.length - 1].price); const cur = usualPrice(a, c); const since = (usualOf(a)[c] || {}).since;
        if (cur !== null && cur === price) continue;
        if (cur !== null && since && dt < since) continue;   // older than the current usual price: does not change it
        const yes = await askUsualPrice(c, price, cur);
        if (yes) { newUsual[c] = { price, since: dt }; usualChanged = true; }
      }
    }
    try {
      el('ae-save').disabled = true;
      await acctPut('acctentry:' + a.id + ':' + e.id, e);
      if (usualChanged) await acctPut('acct:' + a.id, Object.assign({}, a, { usual_prices: newUsual }));
      toast(old ? 'Delivery updated' : 'Delivery saved'); leaveGuard = null; go(backTo === 'wholesale' || backTo === 'retail' ? '#/accounts/' + backTo : '#/accounts/' + (backTo === 'acct' || backTo === 'ledger' || backTo === 'paysum' || backTo === 'payposts' || backTo === 'invsum' || backTo === 'invposts' ? backTo : 'invposts') + '/' + a.id);
    } catch (err) { el('ae-save').disabled = false; fail(err); }
  };
  if (isEdit) el('ae-del').onclick = async () => {
    if (!confirm('Delete this delivery for ' + a.name + ' on ' + nice(old.date) + '?')) return;
    try { await q(sb.from('app_settings').delete().eq('key', 'acctentry:' + a.id + ':' + old.id)); toast('Delivery deleted'); leaveGuard = null; go('#/accounts/' + backTo + '/' + a.id); }
    catch (err) { fail(err); }
  };
}

function viewAcctPayment(id, entryId) {
  if (!activeAccts().length && !(id && acctById(id))) { setHead('New Payment'); $app.innerHTML = '<p class="card">Add an account first.</p>'; return; }
  const a = acctById(id) || activeAccts()[0];
  const old = entryId ? A.entries.find(e => e.id === entryId && e.acct === a.id) : null;
  const backTo = backOf();
  if (entryId && !old) { toast('That payment is no longer there.'); return go('#/accounts/payments/' + a.id); }
  if (old && entryType(old) === 'delivery') return viewAcctDelivery(id, entryId);
  const isEdit = !!old;
  const isBal = old && (old.kind === 'balance_edit' || old.kind === 'statement');
  setHead(isEdit ? 'Edit Payment' : 'New Payment');
  const balNow = acctSheet(a).balance;
  const balBefore = old ? (() => { const keep = A.entries; A.entries = keep.filter(e => e.id !== old.id); const b = acctSheet(a).balance; A.entries = keep; return b; })() : balNow;
  const opt = (v, cur) => '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>';
  $app.innerHTML = '<h2>' + (isEdit ? 'Edit ' + (isBal ? 'Balance Edit' : 'Payment') + ' (' + esc(nice(old.date)) + ')' : 'New Payment') + '</h2>' +
    '<label>Account</label><select id="ae-acct"' + (isEdit ? ' disabled' : '') + '>' + acctGroups(a) + '</select>' +
    '<div class="card"><div class="muted">' + balLabel(a) + (a.mode === 'payments_only' ? ' (payments only)' : '') + '</div><div class="row"><b class="' + balCls(balNow) + '" style="font-size:26px">' + balTxt(balNow) + '</b></div></div>' +
    '<label>Date</label><input type="date" id="ae-date" value="' + esc(old ? old.date : todayRegina()) + '"><div class="muted">Today by default. Change it to add an older payment; the lists stay in date order.</div>' +
    (isBal ? '<p class="card">' + esc(entrySummary(old)) + '</p>' :
    '<label>Payment received ($)</label><input type="text" id="ae-pay" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + (old && old.payment ? esc(r2(old.payment)) : '') + '">' +
    '<label>Paid to</label><select id="ae-paidto"><option value="">Choose&hellip;</option>' + PAID_TO.map(v => opt(v, old ? old.paid_to : '')).join('') + '</select>' +
    '<input type="text" id="ae-paidother" placeholder="Name (e.g. Alex)" autocomplete="off" value="' + esc(old ? old.paid_to_other || '' : '') + '" style="margin-top:8px">') +
    '<label>Memo / Notes</label><textarea id="ae-notes" rows="3" style="width:100%">' + esc(old ? old.notes || '' : '') + '</textarea>' +
    (old && old.source ? '<p class="muted">Source: ' + esc(old.source) + '</p>' : '') +
    (isBal ? '' : '<div class="card" id="ae-math"></div><h3>Telegram post</h3><textarea id="ae-post" rows="6" style="width:100%" readonly></textarea><button class="chip" id="ae-copy">Copy post</button>') +
    '<p><button class="big alt" data-h="' + (backTo === 'wholesale' || backTo === 'retail' ? '#/accounts/' + backTo : '#/accounts/' + backTo + '/' + esc(a.id)) + '">Back</button></p>' +
    (isEdit ? '<p style="margin-top:24px"><button class="big danger" id="ae-del">Delete ' + (isBal ? 'balance edit' : 'payment') + '</button></p>' : '') +
    '<div style="height:90px"></div><div class="savebar"><div class="tot" id="ae-tot"></div><button id="ae-save">' + (isEdit ? 'Save changes' : 'Save payment') + '</button></div>';
  const el = x => document.getElementById(x);
  acctWire();
  if (!isEdit) el('ae-acct').onchange = () => go('#/accounts/payment/' + el('ae-acct').value + '?back=' + backTo);
  const payVal = () => { if (!el('ae-pay')) return 0; const v = el('ae-pay').value.trim(); return v === '' ? 0 : parseMoney(v); };
  const upd = () => {
    if (isBal) return;
    const pay = payVal() || 0;
    const after = balBefore === null ? null : r2(balBefore - pay);
    el('ae-math').innerHTML = (balBefore === null ? '<div class="muted">No balance set yet.</div>' :
      '<div class="row"><span>' + balLabel(a) + ' before this payment</span><span>' + amtTxt(balBefore) + '</span></div><div class="row"><span>- Payment</span><span>' + amtTxt(pay) + '</span></div><div class="row"><span>' + balLabel(a) + ' after this payment</span><b>' + amtTxt(after) + '</b></div>');
    el('ae-tot').innerHTML = after === null ? '' : balLabel(a) + ' after <b>' + amtTxt(after) + '</b>';
    const pt = el('ae-paidto').value;
    const out = postHead(el('ae-date').value, a.name);
    out.push('Payment received: ' + (pay > 0 ? amtTxt(pay) : '-'));
    if (pt === 'Other' || pt) out.push('Paid to: ' + (pt === 'Other' ? (el('ae-paidother').value.trim() || 'Other') : pt));
    el('ae-post').value = out.join('\n');
  };
  upd();
  if (!isBal) {
    ['ae-pay', 'ae-date', 'ae-notes', 'ae-paidother'].forEach(x => el(x).oninput = upd);
    const showOther = () => { el('ae-paidother').style.display = el('ae-paidto').value === 'Other' ? '' : 'none'; };
    el('ae-paidto').onchange = () => { showOther(); upd(); }; showOther();
    copyBtn();
  }
  const snap = () => JSON.stringify([el('ae-date').value, el('ae-pay') ? el('ae-pay').value : '', el('ae-paidto') ? el('ae-paidto').value : '', el('ae-notes').value]);
  const startSnap = snap();
  leaveGuard = () => snap() === startSnap || ((window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn("You haven't saved this payment. Leave without saving?") : confirm("You haven't saved this payment. Leave without saving?"));
  el('ae-save').onclick = async () => {
    const dt = el('ae-date').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    const notes = el('ae-notes').value.trim();
    let e;
    if (isBal) {
      e = Object.assign({}, old, { date: dt, notes });
    } else {
      const pay = payVal();
      if (isNaN(pay)) return toast('Payment must be a number (up to 2 decimals).');
      if (!(pay > 0) && !notes) return toast('Type the payment amount.');
      const pt = el('ae-paidto').value;
      // No choice = saved blank (Dec 13 2026).
      if (pt === 'Other' && !el('ae-paidother').value.trim()) return toast('Type the name for Other.');
      e = Object.assign({}, old || { id: 'p' + acctRand(), acct: a.id, by: S.name, at: new Date().toISOString(), source: 'app' }, {
        type: 'payment', date: dt, lines: [], payment: pay || null, paid_to: pt || null, paid_to_other: pt === 'Other' ? el('ae-paidother').value.trim() : '', notes });
    }
    if (old) { e.edited_by = S.name; e.edited_at = new Date().toISOString(); }
    const dup = !old && !isBal && A.entries.find(x => x.acct === a.id && x.date === dt && entryPaid(x) === Number(e.payment || 0) && entryPaid(x) > 0);
    if (dup && !confirm('A payment with the same date and amount is already saved. Save this one too?')) return;
    if (!confirm((old ? 'Save changes for ' : 'Save this payment for ') + a.name + ' on ' + nice(dt) + '?')) return;
    if (!old && !isBal && Number(e.payment || 0) > 0) {
      if (window.ChaChing) {
        try { ChaChing.play(); } catch (err) { /* sound never blocks the payment save */ }
      }
      try {
        if (window.PaymentAlerts) PaymentAlerts.announceLocalAccountPayment(e, a.name);
      } catch (err) { /* remote alerts never block the payment save */ }
    }
    try {
      el('ae-save').disabled = true;
      await acctPut('acctentry:' + a.id + ':' + e.id, e);
      toast(old ? 'Saved' : 'Payment saved'); leaveGuard = null; go(backTo === 'wholesale' || backTo === 'retail' ? '#/accounts/' + backTo : '#/accounts/' + (backTo === 'acct' || backTo === 'ledger' || backTo === 'paysum' || backTo === 'payposts' || backTo === 'invsum' || backTo === 'invposts' ? backTo : 'payposts') + '/' + a.id);
    } catch (err) { el('ae-save').disabled = false; fail(err); }
  };
  if (isEdit) el('ae-del').onclick = async () => {
    if (!confirm('Delete this ' + (isBal ? 'balance edit' : 'payment') + ' for ' + a.name + ' on ' + nice(old.date) + '?')) return;
    try { await q(sb.from('app_settings').delete().eq('key', 'acctentry:' + a.id + ':' + old.id)); toast('Deleted'); leaveGuard = null; go('#/accounts/' + backTo + '/' + a.id); }
    catch (err) { fail(err); }
  };
}

// ---------- Add / edit account ----------
// No way to delete an account from the app (Dec 16 2026). Removing an account = Celine archives it with scripts/archive_account.py
// after checking everything the account touches (see the rulebook, "Removing an account").
function viewAcctForm(id, type) {
  const a = id ? acctById(id) : null;
  if (id && !a) return acctGone();
  setHead(a ? 'Account details' : 'Add Account');
  const t = a ? a.type : (type === 'retail' ? 'retail' : 'wholesale');
  // The running balance is never edited here: once an account has a starting balance, only its entries move it.
  const hasStart = !!(a && a.start_balance !== null && a.start_balance !== undefined && a.start_balance !== '');
  $app.innerHTML = '<h2>' + (a ? esc(a.name) : 'Add Account') + '</h2>' +
    '<label>Name</label><input type="text" id="af-name" autocomplete="off" value="' + esc(a ? a.name : '') + '">' +
    '<label>Type</label><select id="af-type"><option value="wholesale"' + (t === 'wholesale' ? ' selected' : '') + '>Wholesale (Main\'s account)</option><option value="retail"' + (t === 'retail' ? ' selected' : '') + '>Retail</option></select>' +
    '<label>Balance</label><select id="af-mode"><option value="normal">Orders and payments</option><option value="payments_only"' + (a && a.mode === 'payments_only' ? ' selected' : '') + '>Payments only (orders do not change the balance)</option></select>' +
    (hasStart ? '' : '<label>Starting balance ($, optional; use - for a credit)</label><input type="text" id="af-bal" inputmode="decimal" autocomplete="off" value="">' +
    '<label>Balance as of (date)</label><input type="date" id="af-date" value="' + esc(todayRegina()) + '">' +
    '<label>Where the starting balance came from</label><input type="text" id="af-src" autocomplete="off" value="">') +
    '<label>Memo / Notes</label><textarea id="af-notes" rows="3" style="width:100%">' + esc(a ? a.notes || '' : '') + '</textarea>' +
    '<p><button class="big alt" data-h="' + (a ? '#/accounts/acct/' + esc(a.id) : '#/accounts/' + t) + '">Back</button></p>' +
    '<div style="height:90px"></div><div class="savebar"><div class="tot"></div><button id="af-save">' + (a ? 'Save changes' : 'Add account') + '</button></div>';
  acctWire();
  const el = x => document.getElementById(x);
  el('af-save').onclick = async () => {
    const name = el('af-name').value.trim(); if (!name) return toast('Type a name.');
    if (A.accts.some(x => x.name.toLowerCase() === name.toLowerCase() && (!a || x.id !== a.id))) return toast('There is already an account with that name.');
    const braw = hasStart ? '' : el('af-bal').value.trim().replace(/[$,\s]/g, '');
    if (braw && !/^-?\d+(\.\d{1,2})?$/.test(braw)) return toast('Starting balance must be a number.');
    const na = Object.assign({}, a || { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + acctRand().slice(-4), created_by: S.name, created_at: new Date().toISOString() }, {
      name, type: el('af-type').value, mode: el('af-mode').value, notes: el('af-notes').value.trim() },
      hasStart ? {} : { start_balance: braw === '' ? null : r2(Number(braw)), start_date: braw === '' ? null : el('af-date').value, start_source: el('af-src').value.trim() });
    if (!confirm((a ? 'Save changes to ' : 'Add the account ') + name + '?')) return;
    try { await acctPut('acct:' + na.id, na); if (a) toast(a ? 'Account saved' : 'Account added'); go('#/accounts/acct/' + na.id); }
    catch (err) { fail(err); }
  };
}
