/* Accounts pages (Wholesale and Retail), Dec 12 2026.
   Storage: app_settings rows (the box cannot run SQL on the live database, so no new tables yet).
     acct:<id>                account   {id,name,type,customer_id,mode,start_date,start_balance,start_source,notes}
     acctentry:<acctId>:<id>  entry     {id,acct,date,lines[],order_total,payment,paid_to,paid_to_other,who_collects,
                                         where,clues{},notes,source,kind,new_balance,old_balance,by,at}
     acctlog:<time>:<rand>    change log (balance edits, entry edits/deletes, account deletes) with full copies.
   Balance sheet: starts at the account's starting balance on its start date; only entries dated AFTER the
   start date move it. A balance edit sets the balance. Payments-only accounts: orders never change the balance.
   Payments Made: every payment ever entered, any date, positive total. */
const amtTxt = n => Number(n) < 0 ? '-' + money(-Number(n)) : money(n);
const parts4 = () => ((location.hash || '').split('?')[1] || '').replace(/^back=/, '');
const noQ = x => x === undefined ? x : String(x).split('?')[0];
const ACCT_CATS = ['Regular', 'Real', 'PT', 'Crush', 'Slims'];
const PAID_TO = ["Don't know", 'Saskatoon Depot', 'Main', 'Other'];
const WHO_COLLECTS = ["Don't know", 'Saskatoon Depot', 'Main', 'Deferred by Main'];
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
async function acctLog(action, acct, before, after) {
  try { await acctPut('acctlog:' + new Date().toISOString() + ':' + Math.random().toString(36).slice(2, 6), { action, acct, who: S.name, at: new Date().toISOString(), before: before || null, after: after || null }); }
  catch (e) { console.error(e); }
}
const acctById = id => A.accts.find(a => a.id === id);
const acctEntries = id => A.entries.filter(e => e.acct === id).sort((a, b) => a.date.localeCompare(b.date) || String(a.at || '').localeCompare(String(b.at || '')));
const entryBoxes = e => r2((e.lines || []).reduce((s, l) => s + Number(l.boxes || 0), 0));
const entryPaid = e => Number(e.payment || 0);
const entryOrderTotal = e => {
  if (e.order_total !== null && e.order_total !== undefined && e.order_total !== '') return Number(e.order_total);
  const ls = e.lines || [];
  if (!ls.length || ls.some(l => l.price === null || l.price === undefined || l.price === '')) return null;
  return r2(ls.reduce((s, l) => s + Number(l.boxes || 0) * Number(l.price), 0));
};
const paidToLabel = e => e.paid_to === 'Other' ? (e.paid_to_other ? e.paid_to_other : 'Other') : (e.paid_to || "Don't know");
const boxTxt = n => { const v = r2(n); return (Number.isInteger(v) ? String(v) : v.toFixed(2)); };
const linesTxt = ls => (ls || []).map(l => (Number(l.boxes) < 0 ? 'back to us: ' + boxTxt(-l.boxes) : boxTxt(l.boxes)) + ' ' + (l.name || '?')).join(', ');

// Running balance (balance sheet). Returns rows in date order with the balance after each counted entry.
function acctSheet(acct) {
  const es = acctEntries(acct.id);
  let bal = (acct.start_balance === null || acct.start_balance === undefined || acct.start_balance === '') ? null : Number(acct.start_balance);
  const start = acct.start_date || null;
  const rows = [];
  for (const e of es) {
    const before = !!(start && acct.start_balance !== null && acct.start_balance !== undefined && acct.start_balance !== '' && e.date <= start);
    const row = { e, counted: false, debit: null, credit: null, bal: null };
    if (e.kind === 'balance_edit' || e.kind === 'statement') {
      const skip = e.kind === 'statement' ? before : (start && e.date < start);
      if (!skip) { bal = Number(e.new_balance); row.counted = true; row.bal = bal; }
    } else if (!before) {
      const ot = entryOrderTotal(e);
      if (acct.mode !== 'payments_only' && ot) row.debit = ot;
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
const balTxt = b => b === null || b === undefined ? 'Not set' : amtTxt(b);
const balCls = b => b === null || b === undefined ? 'muted' : (b < 0 ? 'neg' : '');
function acctWire() { $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h)); }
function acctNotReady() { $app.innerHTML = '<p class="card">Accounts are not set up yet.</p>'; }

async function viewAccounts(a, b, c) {
  a = noQ(a); b = noQ(b); c = noQ(c);
  try { await acctLoad(); } catch (e) { if (acctMissing(e)) return acctNotReady(); throw e; }
  if (a === 'wholesale' || a === 'retail') return viewAcctList(a);
  if (a === 'acct') return viewAcctHome(b);
  if (a === 'new') return viewAcctEntry(b, c);
  if (a === 'activity') return viewAcctActivity(b);
  if (a === 'payments') return viewAcctPayments(b);
  if (a === 'orders') return viewAcctOrders(b);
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
  const list = A.accts.filter(a => a.type === type);
  const mc = type === 'wholesale' ? mainCollected() : null;
  $app.innerHTML = '<h2>' + title + '</h2>' +
    (mc ? '<div class="card"><div class="muted">Money collected for Main (all wholesale accounts, all payments on file)</div><div style="font-size:26px;font-weight:700">' + amtTxt(mc.total) + '</div><div class="chips"><button class="chip" data-h="#/accounts/main">By account</button></div></div>' : '') +
    '<button class="big" data-h="#/accounts/new/' + esc(list[0] ? list[0].id : '') + '">New Entry</button>' +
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
    '<div class="card"><div class="muted">Overall</div><div style="font-size:30px;font-weight:700">' + amtTxt(mc.total) + '</div></div>' +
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
  const s = acctSheet(a); const es = acctEntries(a.id);
  const paid = r2(es.reduce((t, e) => t + entryPaid(e), 0));
  const boxes = r2(es.reduce((t, e) => t + entryBoxes(e), 0));
  const seen = acctPricesSeen(a);
  $app.innerHTML = '<h2>' + esc(a.name) + '</h2><p class="muted">' + (a.type === 'wholesale' ? 'Wholesale (Main\'s account)' : 'Retail') + (a.mode === 'payments_only' ? ' · payments only, orders do not change the balance' : '') + '</p>' +
    '<div class="card"><div class="muted">Current balance</div><div class="' + balCls(s.balance) + '" style="font-size:30px;font-weight:700">' + balTxt(s.balance) + '</div>' +
    (a.start_date ? '<div class="muted">Balance sheet starts ' + esc(shortDate(a.start_date)) + ' at ' + balTxt(a.start_balance) + (a.start_source ? ' (' + esc(a.start_source) + ')' : '') + '</div>' : '<div class="muted">No starting balance yet. Use Edit on New Entry to set one.</div>') + '</div>' +
    '<div class="card"><div class="row"><span>Payments made (all on file)</span><b>' + amtTxt(paid) + '</b></div><div class="row"><span>Boxes delivered (all on file)</span><b>' + boxTxt(boxes) + '</b></div>' +
    '<div class="row"><span>Prices seen</span><span>' + (ACCT_CATS.filter(c => seen[c]).map(c => esc(c) + ' ' + amtTxt(seen[c].price)).join(' · ') || 'none yet') + '</span></div></div>' +
    (a.notes ? '<p class="muted">' + esc(a.notes) + '</p>' : '') +
    '<button class="big" data-h="#/accounts/new/' + esc(a.id) + '">+ Add Entry (New Entry)</button>' +
    '<button class="big alt" data-h="#/accounts/activity/' + esc(a.id) + '">Account Activity</button>' +
    '<button class="big alt" data-h="#/accounts/payments/' + esc(a.id) + '">Payments Made</button>' +
    '<button class="big alt" data-h="#/accounts/orders/' + esc(a.id) + '">Orders (Boxes)</button>' +
    '<button class="big alt" data-h="#/accounts/edit/' + esc(a.id) + '">Account details / Delete</button>' +
    '<p><button class="big alt" data-h="#/accounts/' + esc(a.type) + '">Back to ' + (a.type === 'wholesale' ? 'Wholesale' : 'Retail') + ' Accounts</button></p>';
  acctWire();
}

const editBtn = (a, e) => '<div class="chips"><button class="chip edit" data-h="#/accounts/new/' + esc(a.id) + '/' + esc(e.id) + '">Edit</button></div>';
const memoHtml = e => e.notes ? '<div class="memo' + (/possible duplicate|not paid yet|no supporting/i.test(e.notes) ? ' flag' : '') + '">Memo: ' + esc(e.notes) + '</div>' : '';
const addBtn = (a, back) => '<button class="big" data-h="#/accounts/new/' + esc(a.id) + '?back=' + back + '">+ Add Entry</button>';
function entrySummary(e) {
  if (e.kind === 'balance_edit') return 'Balance edited: ' + balTxt(e.old_balance) + ' to ' + amtTxt(e.new_balance);
  if (e.kind === 'statement') return 'Statement balance ' + amtTxt(e.new_balance);
  const bits = [];
  if ((e.lines || []).length) bits.push((e.kind === 'trade' ? 'Exchange: ' : '') + linesTxt(e.lines) + ' (' + boxTxt(entryBoxes(e)) + ' bxs)');
  if (entryPaid(e) > 0) bits.push('Paid ' + amtTxt(entryPaid(e)) + ' to ' + paidToLabel(e));
  if (e.where) bits.push(e.where);
  if (!bits.length && e.notes) bits.push(e.notes);
  return bits.join(' · ');
}
function viewAcctActivity(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Account Activity');
  const s = acctSheet(a);
  const counted = s.rows.filter(r => r.counted).reverse();
  const before = s.rows.filter(r => !r.counted).reverse();
  const row = r => '<div class="card"><div class="row"><span class="muted">' + esc(nice(r.e.date)) + '</span>' + (r.bal !== null ? '<b class="' + (r.bal < 0 ? 'neg' : '') + '">' + amtTxt(r.bal) + '</b>' : '') + '</div>' +
    '<div>' + esc(entrySummary(r.e)) + '</div>' +
    ((r.debit || r.credit) ? '<div class="muted">' + (r.debit ? 'Debit ' + amtTxt(r.debit) + ' ' : '') + (r.credit ? 'Credit ' + amtTxt(r.credit) : '') + '</div>' : '') +
    memoHtml(r.e) + editBtn(a, r.e) + '</div>';
  $app.innerHTML = '<h2>' + esc(a.name) + ': Account Activity</h2>' +
    '<div class="card"><div class="row"><span>Current balance</span><b class="' + balCls(s.balance) + '">' + balTxt(s.balance) + '</b></div>' +
    (a.start_date ? '<div class="row"><span>Start ' + esc(shortDate(a.start_date)) + '</span><span>' + balTxt(a.start_balance) + '</span></div>' : '') + '</div>' +
    '<p class="muted">Newest first. Only entries after the start date change the balance.</p>' +
    addBtn(a, 'activity') +
    (counted.map(row).join('') || '<p class="card">No entries after the start date yet.</p>') +
    (before.length ? '<h3>Before the start (not in the balance)</h3>' + before.map(row).join('') : '') +
    acctBackBtn(a);
  acctWire();
}
function viewAcctPayments(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Payments Made');
  const ps = acctEntries(a.id).filter(e => entryPaid(e) > 0).reverse();
  const total = r2(ps.reduce((t, e) => t + entryPaid(e), 0));
  const split = {}; ps.forEach(e => { const k = paidToLabel(e); split[k] = r2((split[k] || 0) + entryPaid(e)); });
  $app.innerHTML = '<h2>' + esc(a.name) + ': Payments Made</h2>' +
    '<div class="card"><div class="muted">Total paid (every payment on file)</div><div style="font-size:30px;font-weight:700">' + amtTxt(total) + '</div><div class="muted">' + ps.length + ' payment' + (ps.length === 1 ? '' : 's') + '</div>' +
    Object.entries(split).map(([k, v]) => '<div class="row"><span class="muted">Paid to ' + esc(k) + '</span><span>' + amtTxt(v) + '</span></div>').join('') + '</div>' +
    addBtn(a, 'payments') + ps.map(e => '<div class="card"><div class="row"><span class="muted">' + esc(nice(e.date)) + '</span><b>' + amtTxt(entryPaid(e)) + '</b></div><div>Paid to ' + esc(paidToLabel(e)) + '</div>' + memoHtml(e) + editBtn(a, e) + '</div>').join('') +
    (ps.length ? '' : '<p class="card">No payments yet.</p>') + acctBackBtn(a);
  acctWire();
}
function viewAcctOrders(id) {
  const a = acctById(id); if (!a) return acctGone();
  setHead('Orders (Boxes)');
  const os = acctEntries(a.id).filter(e => (e.lines || []).length);
  const byP = {}, byC = {};
  let total = 0;
  os.forEach(e => e.lines.forEach(l => { const n = Number(l.boxes || 0); byP[l.name || '?'] = r2((byP[l.name || '?'] || 0) + n); const c = l.cat || 'Not known'; byC[c] = r2((byC[c] || 0) + n); total = r2(total + n); }));
  $app.innerHTML = '<h2>' + esc(a.name) + ': Orders (Boxes)</h2>' +
    '<div class="card"><div class="muted">Boxes delivered (all on file, exchanges net)</div><div style="font-size:30px;font-weight:700">' + boxTxt(total) + '</div>' +
    Object.entries(byC).map(([k, v]) => '<div class="row"><span>' + esc(k) + '</span><span>' + boxTxt(v) + '</span></div>').join('') + '</div>' +
    '<details class="card"><summary>By product</summary>' + Object.entries(byP).sort((x, y) => y[1] - x[1]).map(([k, v]) => '<div class="row"><span>' + esc(k) + '</span><span>' + boxTxt(v) + '</span></div>').join('') + '</details>' +
    addBtn(a, 'orders') + os.slice().reverse().map(e => { const ot = entryOrderTotal(e);
      return '<div class="card"><div class="row"><span class="muted">' + esc(nice(e.date)) + '</span><b>' + boxTxt(entryBoxes(e)) + ' bxs</b></div><div>' + (e.kind === 'trade' ? 'Exchange: ' : '') + esc(linesTxt(e.lines)) + '</div>' +
        '<div class="muted">' + [ot ? 'Order ' + amtTxt(ot) : 'no price', e.where, e.who_collects && e.who_collects !== "Don't know" ? 'collects: ' + e.who_collects : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
        memoHtml(e) + editBtn(a, e) + '</div>'; }).join('') +
    (os.length ? '' : '<p class="card">No orders yet.</p>') + acctBackBtn(a);
  acctWire();
}

// ---------- New Entry (one page: account, balance, payment, price clues, order, post text) ----------
function viewAcctEntry(id, entryId) {
  if (!A.accts.length) { setHead('New Entry'); $app.innerHTML = '<p class="card">Add an account first.</p><button class="big alt" data-h="#/accounts/add/wholesale">+ Add Account</button>'; return acctWire(); }
  const a = acctById(id) || A.accts[0];
  const old = entryId ? A.entries.find(e => e.id === entryId && e.acct === a.id) : null;
  const backTo = ['activity', 'payments', 'orders'].includes(parts4()) ? parts4() : 'activity';
  if (entryId && !old) { toast('That entry is no longer there.'); return go('#/accounts/acct/' + a.id); }
  setHead(old ? 'Edit Entry' : 'New Entry');
  const seen = acctPricesSeen(a);
  const balNow = acctSheet(a).balance;
  // balance before this entry (when editing, leave it out)
  const balBefore = old ? (() => { const keep = A.entries; A.entries = keep.filter(e => e.id !== old.id); const b = acctSheet(a).balance; A.entries = keep; return b; })() : balNow;
  const lines = old ? JSON.parse(JSON.stringify(old.lines || [])) : [];
  const isEdit = !!old;
  const opt = (v, cur) => '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>';
  const groups = ['wholesale', 'retail'].map(t => '<optgroup label="' + (t === 'wholesale' ? 'Wholesale' : 'Retail') + '">' + A.accts.filter(x => x.type === t).map(x => '<option value="' + esc(x.id) + '"' + (x.id === a.id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</optgroup>').join('');
  const prodOpts = famGroups(S.products).map(g => '<optgroup label="' + esc(g.fam) + '">' + g.items.map(p => '<option value="' + p.id + '">' + esc(p.display_name) + '</option>').join('') + '</optgroup>').join('') + '<option value="">Not known</option>';
  $app.innerHTML = '<h2>' + (isEdit ? 'Edit Entry (' + esc(nice(old.date)) + ')' : 'New Entry') + '</h2>' +
    '<label>Account</label><select id="ae-acct"' + (isEdit ? ' disabled' : '') + '>' + groups + '</select>' +
    '<div class="card"><div class="muted">Current balance' + (a.mode === 'payments_only' ? ' (payments only)' : '') + '</div><div class="row"><b class="' + balCls(balNow) + '" style="font-size:26px">' + balTxt(balNow) + '</b><button class="chip" id="ae-editbal">Edit</button></div></div>' +
    '<label>Date</label><input type="date" id="ae-date" value="' + esc(old ? old.date : todayRegina()) + '"><div class="muted">Today by default. Change it to add an older post; the lists stay in date order.</div>' +
    '<label>Payment received ($)</label><input type="text" id="ae-pay" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + (old && old.payment ? esc(r2(old.payment)) : '') + '">' +
    '<label>Paid to</label><select id="ae-paidto">' + PAID_TO.map(v => opt(v, old ? (old.paid_to || "Don't know") : "Don't know")).join('') + '</select>' +
    '<input type="text" id="ae-paidother" placeholder="Name (e.g. Alex)" autocomplete="off" value="' + esc(old ? old.paid_to_other || '' : '') + '" style="margin-top:8px">' +
    (a.type === 'wholesale' ? '<label>Who collects for these boxes</label><select id="ae-who">' + WHO_COLLECTS.map(v => opt(v, old ? (old.who_collects || "Don't know") : "Don't know")).join('') + '</select>' : '') +
    '<label>Delivered to (optional)</label><input type="text" id="ae-where" autocomplete="off" placeholder="e.g. Sask Inn" value="' + esc(old ? old.where || '' : '') + '">' +
    '<label>Price per box clues (optional)</label><div class="calc">' + ACCT_CATS.map(c => '<label>' + c + ' <input type="text" inputmode="decimal" class="ae-clue" data-c="' + c + '" placeholder="' + (seen[c] ? esc(seen[c].price) : '?') + '" value="' + esc(old && old.clues && old.clues[c] ? old.clues[c] : '') + '"></label>').join('') + '</div>' +
    '<label>Memo / notes</label><textarea id="ae-notes" rows="3" style="width:100%">' + esc(old ? old.notes || '' : '') + '</textarea>' +
    (old && old.source ? '<p class="muted">Source: ' + esc(old.source) + '</p>' : '') +
    '<h3>Order (if there is one)</h3>' +
    '<select id="ae-prod">' + prodOpts + '</select>' +
    '<div class="calc" style="margin-top:8px"><label>Boxes <input type="text" id="ae-bx" inputmode="decimal" placeholder="0"></label><label>+ cartons <input type="text" id="ae-ct" inputmode="numeric" placeholder="0"></label><label>$/box <input type="text" id="ae-pr" inputmode="decimal" placeholder="?"></label><button class="chip" id="ae-add">Add</button></div>' +
    '<div id="ae-lines"></div>' +
    '<label><input type="checkbox" id="ae-trade"' + (old && old.kind === 'trade' ? ' checked' : '') + '> This is an exchange (boxes back to us are typed as negative boxes)</label>' +
    '<div class="card" id="ae-math"></div>' +
    '<h3>Telegram post</h3><textarea id="ae-post" rows="9" style="width:100%" readonly></textarea><button class="chip" id="ae-copy">Copy post</button>' +
    '<p><button class="big alt" data-h="#/accounts/' + backTo + '/' + esc(a.id) + '">Back to ' + esc(a.name) + '</button></p>' +
    (isEdit ? '<p style="margin-top:24px"><button class="big danger" id="ae-del">Delete entry</button></p>' : '') +
    '<div style="height:90px"></div><div class="savebar"><div class="tot" id="ae-tot"></div><button id="ae-save">' + (isEdit ? 'Save changes' : 'Save entry') + '</button></div>';
  const el = x => document.getElementById(x);
  acctWire();
  if (!isEdit) el('ae-acct').onchange = () => go('#/accounts/new/' + el('ae-acct').value);
  const catOf = pid => { const p = productById(pid); return p.family || null; };
  const fillPrice = () => { const c = catOf(el('ae-prod').value); const clue = c && document.querySelector('.ae-clue[data-c="' + c + '"]').value.trim(); el('ae-pr').value = clue || (c && seen[c] ? seen[c].price : ''); };
  el('ae-prod').onchange = fillPrice; fillPrice();
  const showOther = () => { el('ae-paidother').style.display = el('ae-paidto').value === 'Other' ? '' : 'none'; };
  el('ae-paidto').onchange = () => { showOther(); upd(); }; showOther();
  const orderTotal = () => lines.length && lines.every(l => l.price !== null && l.price !== '' && l.price !== undefined) ? r2(lines.reduce((s, l) => s + l.boxes * l.price, 0)) : null;
  const postText = () => {
    const pay = parseMoney(el('ae-pay').value); const ot = orderTotal(); const bx = r2(lines.reduce((s, l) => s + l.boxes, 0));
    const out = [a.name, nice(el('ae-date').value || todayRegina()), ''];
    if (lines.length) { if (el('ae-trade').checked) out.push('Exchange'); lines.forEach(l => out.push((l.boxes < 0 ? 'Back to us ' + boxTxt(-l.boxes) : boxTxt(l.boxes)) + ' ' + l.name + (l.price ? ' @ ' + amtTxt(l.price) : ''))); out.push(boxTxt(bx) + ' bxs'); if (ot) out.push('Order total ' + amtTxt(ot)); }
    if (el('ae-where').value.trim()) out.push(el('ae-where').value.trim());
    if (lines.length && !el('ae-trade').checked) out.push(pay > 0 ? 'Delivered' : 'Delivered / On Account');
    if (pay > 0) out.push('Received ' + amtTxt(pay) + (el('ae-paidto').value !== "Don't know" ? ' (paid to ' + (el('ae-paidto').value === 'Other' ? (el('ae-paidother').value.trim() || 'Other') : el('ae-paidto').value) + ')' : ''));
    const nb = newBal();
    if (balBefore !== null && (pay > 0 || (ot && a.mode !== 'payments_only'))) out.push('Balance ' + amtTxt(nb));
    if (el('ae-notes').value.trim()) out.push(el('ae-notes').value.trim());
    return out.join('\n');
  };
  const newBal = () => { if (balBefore === null) return null; const pay = parseMoney(el('ae-pay').value) || 0; const ot = a.mode === 'payments_only' ? 0 : (orderTotal() || 0); return r2(balBefore + ot - pay); };
  const drawLines = () => {
    el('ae-lines').innerHTML = lines.map((l, i) => '<div class="row"><span>' + (l.boxes < 0 ? 'back ' : '') + boxTxt(Math.abs(l.boxes)) + ' ' + esc(l.name) + (l.price ? ' @ ' + amtTxt(l.price) + ' = ' + amtTxt(l.boxes * l.price) : ' · no price') + '</span><button class="chip" data-rm="' + i + '">Remove</button></div>').join('');
    el('ae-lines').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { lines.splice(Number(b.dataset.rm), 1); drawLines(); upd(); });
  };
  const upd = () => {
    const pay = parseMoney(el('ae-pay').value) || 0; const ot = orderTotal(); const bx = r2(lines.reduce((s, l) => s + l.boxes, 0));
    const nb = newBal();
    el('ae-math').innerHTML = '<div class="row"><span>Boxes</span><b>' + boxTxt(bx) + '</b></div>' +
      '<div class="row"><span>Order total</span><b>' + (lines.length ? (ot === null ? 'price missing' : amtTxt(ot)) : '-') + '</b></div>' +
      (balBefore === null ? '<div class="muted">No balance set yet, so no balance math.</div>' :
        '<div class="row"><span>Old balance</span><span>' + amtTxt(balBefore) + '</span></div>' +
        (a.mode === 'payments_only' ? '<div class="muted">Payments-only account: the order does not change the balance.</div>' : '<div class="row"><span>+ Order</span><span>' + amtTxt(ot || 0) + '</span></div>') +
        '<div class="row"><span>- Payment</span><span>' + amtTxt(pay) + '</span></div><div class="row"><span>New balance</span><b>' + amtTxt(nb) + '</b></div>');
    el('ae-tot').innerHTML = nb === null ? '' : 'New balance <b>' + amtTxt(nb) + '</b>';
    el('ae-post').value = postText();
  };
  drawLines(); upd();
  ['ae-pay', 'ae-date', 'ae-where', 'ae-notes', 'ae-paidother'].forEach(x => el(x).oninput = upd);
  el('ae-trade').onchange = upd;
  document.querySelectorAll('.ae-clue').forEach(i => i.oninput = () => { fillPrice(); upd(); });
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
    el('ae-bx').value = ''; el('ae-ct').value = ''; drawLines(); upd();
  };
  el('ae-copy').onclick = async () => { try { await navigator.clipboard.writeText(el('ae-post').value); toast('Post copied'); } catch (e) { el('ae-post').select(); toast('Select the text and copy it.'); } };
  el('ae-editbal').onclick = async () => {
    const v = prompt('New balance for ' + a.name + ' (use - for a credit). Current: ' + balTxt(balNow), balNow === null ? '' : String(balNow));
    if (v === null) return;
    const t = String(v).trim().replace(/[$,\s]/g, ''); if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return toast('Type a number, like 3740 or -500.');
    const why = prompt('Why is the balance changing? (optional)', '') || '';
    if (!confirm('Change ' + a.name + "'s balance from " + balTxt(balNow) + ' to ' + amtTxt(Number(t)) + '? The change is kept in Account Activity.')) return;
    const e = { id: 'e' + acctRand(), acct: a.id, date: todayRegina(), kind: 'balance_edit', old_balance: balNow, new_balance: r2(Number(t)), notes: why, lines: [], by: S.name, at: new Date().toISOString(), source: 'app' };
    try {
      if (!a.start_date) { const na = Object.assign({}, a, { start_date: e.date, start_balance: e.new_balance, start_source: 'set in the app by ' + S.name }); await acctPut('acct:' + a.id, na); }
      await acctPut('acctentry:' + a.id + ':' + e.id, e); await acctLog('balance_edit', a.id, { balance: balNow }, e);
      toast('Balance changed'); route();
    } catch (err) { fail(err); }
  };
  const snap = () => JSON.stringify([el('ae-date').value, el('ae-pay').value, el('ae-paidto').value, el('ae-paidother').value, el('ae-where').value, el('ae-notes').value, lines, [...document.querySelectorAll('.ae-clue')].map(i => i.value)]);
  const start = snap();
  leaveGuard = () => snap() === start || confirm("You haven't saved this entry. Leave without saving?");
  el('ae-save').onclick = async () => {
    const dt = el('ae-date').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    const payRaw = el('ae-pay').value.trim(); const pay = payRaw === '' ? 0 : parseMoney(payRaw);
    if (isNaN(pay)) return toast('Payment must be a number (up to 2 decimals).');
    const clues = {}; let badClue = false;
    document.querySelectorAll('.ae-clue').forEach(i => { const v = i.value.trim(); if (v) { const n = parseMoney(v); if (isNaN(n)) badClue = true; else clues[i.dataset.c] = n; } });
    if (badClue) return toast('Price clues must be numbers.');
    const notes = el('ae-notes').value.trim();
    if (!pay && !lines.length && !notes && !Object.keys(clues).length && !el('ae-where').value.trim()) return toast('Nothing to save yet.');
    const linesChanged = old && JSON.stringify(old.lines || []) !== JSON.stringify(lines);
    const e = Object.assign({}, old || { id: 'e' + acctRand(), acct: a.id, by: S.name, at: new Date().toISOString(), source: 'app' }, {
      date: dt, lines, order_total: old && !linesChanged ? (old.order_total ?? null) : null, payment: pay || null, paid_to: el('ae-paidto').value, paid_to_other: el('ae-paidto').value === 'Other' ? el('ae-paidother').value.trim() : '',
      who_collects: el('ae-who') ? el('ae-who').value : null, where: el('ae-where').value.trim(), clues, notes, kind: el('ae-trade').checked ? 'trade' : (old && ['statement', 'balance_edit'].includes(old.kind) ? old.kind : (old && old.kind === 'trade' ? null : (old ? old.kind || null : null)))
    });
    if (old) { e.edited_by = S.name; e.edited_at = new Date().toISOString(); }
    const dup = !old && A.entries.find(x => x.acct === a.id && x.date === dt && Number(x.payment || 0) === Number(pay || 0) && entryBoxes(x) === r2(lines.reduce((s, l) => s + l.boxes, 0)));
    if (dup && !confirm('An entry with the same date, payment and boxes is already saved. Save this one too?')) return;
    if (!confirm((old ? 'Save changes to this entry for ' : 'Save this entry for ') + a.name + ' on ' + nice(dt) + '?')) return;
    try {
      el('ae-save').disabled = true;
      await acctPut('acctentry:' + a.id + ':' + e.id, e);
      if (old) await acctLog('entry_edit', a.id, old, e);
      toast(old ? 'Entry updated' : 'Entry saved'); leaveGuard = null; go('#/accounts/' + backTo + '/' + a.id);
    } catch (err) { el('ae-save').disabled = false; fail(err); }
  };
  if (isEdit) el('ae-del').onclick = async () => {
    if (!confirm('Delete this entry for ' + a.name + ' on ' + nice(old.date) + '? A copy is kept in the change log.')) return;
    try { await q(sb.from('app_settings').delete().eq('key', 'acctentry:' + a.id + ':' + old.id)); await acctLog('entry_delete', a.id, old, null); toast('Entry deleted'); leaveGuard = null; go('#/accounts/' + backTo + '/' + a.id); }
    catch (err) { fail(err); }
  };
}

// ---------- Add / edit / delete account ----------
function viewAcctForm(id, type) {
  const a = id ? acctById(id) : null;
  if (id && !a) return acctGone();
  setHead(a ? 'Account details' : 'Add Account');
  const t = a ? a.type : (type === 'retail' ? 'retail' : 'wholesale');
  $app.innerHTML = '<h2>' + (a ? esc(a.name) : 'Add Account') + '</h2>' +
    '<label>Name</label><input type="text" id="af-name" autocomplete="off" value="' + esc(a ? a.name : '') + '">' +
    '<label>Type</label><select id="af-type"><option value="wholesale"' + (t === 'wholesale' ? ' selected' : '') + '>Wholesale (Main\'s account)</option><option value="retail"' + (t === 'retail' ? ' selected' : '') + '>Retail</option></select>' +
    '<label>Balance</label><select id="af-mode"><option value="normal">Orders and payments</option><option value="payments_only"' + (a && a.mode === 'payments_only' ? ' selected' : '') + '>Payments only (orders do not change the balance)</option></select>' +
    '<label>Starting balance ($, optional; use - for a credit)</label><input type="text" id="af-bal" inputmode="decimal" autocomplete="off" value="' + (a && a.start_balance !== null && a.start_balance !== undefined ? esc(a.start_balance) : '') + '">' +
    '<label>Balance as of (date)</label><input type="date" id="af-date" value="' + esc(a && a.start_date ? a.start_date : todayRegina()) + '">' +
    '<label>Where the starting balance came from</label><input type="text" id="af-src" autocomplete="off" value="' + esc(a ? a.start_source || '' : '') + '">' +
    '<label>Notes</label><textarea id="af-notes" rows="3" style="width:100%">' + esc(a ? a.notes || '' : '') + '</textarea>' +
    '<p><button class="big alt" data-h="' + (a ? '#/accounts/acct/' + esc(a.id) : '#/accounts/' + t) + '">Back</button></p>' +
    (a ? '<p style="margin-top:24px"><button class="big danger" id="af-del">Delete account</button></p>' : '') +
    '<div style="height:90px"></div><div class="savebar"><div class="tot"></div><button id="af-save">' + (a ? 'Save changes' : 'Add account') + '</button></div>';
  acctWire();
  const el = x => document.getElementById(x);
  el('af-save').onclick = async () => {
    const name = el('af-name').value.trim(); if (!name) return toast('Type a name.');
    if (A.accts.some(x => x.name.toLowerCase() === name.toLowerCase() && (!a || x.id !== a.id))) return toast('There is already an account with that name.');
    const braw = el('af-bal').value.trim().replace(/[$,\s]/g, '');
    if (braw && !/^-?\d+(\.\d{1,2})?$/.test(braw)) return toast('Starting balance must be a number.');
    const na = Object.assign({}, a || { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + acctRand().slice(-4), created_by: S.name, created_at: new Date().toISOString() }, {
      name, type: el('af-type').value, mode: el('af-mode').value, start_balance: braw === '' ? null : r2(Number(braw)), start_date: braw === '' ? null : el('af-date').value,
      start_source: el('af-src').value.trim(), notes: el('af-notes').value.trim() });
    if (!confirm((a ? 'Save changes to ' : 'Add the account ') + name + '?')) return;
    try { await acctPut('acct:' + na.id, na); if (a) await acctLog('account_edit', na.id, a, na); toast(a ? 'Account saved' : 'Account added'); go('#/accounts/acct/' + na.id); }
    catch (err) { fail(err); }
  };
  if (a) el('af-del').onclick = async () => {
    const es = acctEntries(a.id);
    const typed = prompt('Delete ' + a.name + ' and its ' + es.length + ' entries? A copy is kept in the change log. Type the account name to confirm.', '');
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== a.name.toLowerCase()) return toast('The name did not match. Nothing was deleted.');
    try {
      await acctLog('account_delete', a.id, { account: a, entries: es }, null);
      await q(sb.from('app_settings').delete().like('key', 'acctentry:' + a.id + ':%'));
      await q(sb.from('app_settings').delete().eq('key', 'acct:' + a.id));
      toast('Account deleted'); go('#/accounts/' + a.type);
    } catch (err) { fail(err); }
  };
}
