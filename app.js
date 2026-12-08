/* Inventory app, stage 1. Plain JS, no build step. */
const APP_VERSION = '20261207o';
const C = window.APP_CONFIG;
const sb = supabase.createClient(C.url, C.key, { auth: { persistSession: true, autoRefreshToken: true } });
const $app = document.getElementById('app');
const S = { user: null, name: '', products: [], allProducts: [], locations: [], people: {} };

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const f2 = n => (n === null || n === undefined || n === '') ? '' : r2(n).toFixed(2);
const money = n => '$' + r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const sgn = n => (n > 0 ? '+' : '') + f2(n);
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nice = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const locName = id => (S.locations.find(l => l.id == id) || {}).display_name || '?';
const who = v => S.people[v] || v || '';
function toast(msg, ms = 2500) { const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, ms); }
function setHead(title, home = true) { document.getElementById('title').textContent = title; document.getElementById('homeBtn').hidden = !home; document.getElementById('who').textContent = S.name; }
let leaveGuard = null;
let revertingHash = false;
let routeHash = location.hash || '#/';
function go(h) {
  if (leaveGuard && !leaveGuard()) return false;
  leaveGuard = null;
  location.hash = h;
  return true;
}
document.getElementById('homeBtn').onclick = () => go('#/');
function formSnap() {
  const grid = [...$app.querySelectorAll('.grid input')].map(el => {
    const n = numVal(el);
    return isNaN(n) ? 'bad:' + (el.value || '') : String(n);
  }).join('|');
  const note = (document.getElementById('note')?.value || '').trim();
  return grid + '#' + note;
}
function watchUnsaved(kind, loc) {
  const start = formSnap();
  leaveGuard = () => {
    if (formSnap() === start) return true;
    return confirm(loc ? `You haven't saved this ${kind} for ${loc}. Leave without saving?` : `You haven't saved this ${kind}. Leave without saving?`);
  };
}
function fail(e) { console.error(e); toast('Problem: ' + (e.message || e), 6000); }
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
function famGroups(list) { const out = []; let cur = null; for (const p of list) { if (!cur || cur.fam !== p.family) { cur = { fam: p.family, items: [] }; out.push(cur); } cur.items.push(p); } return out; }
function numVal(el) { const v = (el.value || '').trim().replace(',', '.'); if (v === '') return 0; const n = Number(v); return isFinite(n) && n >= 0 ? n : NaN; }

// ---------- data ----------
async function loadRef() {
  const [p, l, ppl] = await Promise.all([
    q(sb.from('products').select('*').order('sort_order')),
    q(sb.from('locations').select('*').order('sort_order')),
    q(sb.from('people').select('*')),
  ]);
  S.allProducts = p; S.products = p.filter(x => x.active); S.locations = l; S.people = {};
  ppl.forEach(x => S.people[x.user_id] = x.display_name);
  S.name = S.people[S.user.id] || S.user.user_metadata?.display_name || S.user.email.split('@')[0];
}
const productById = id => S.allProducts.find(x => x.id == id) || S.products.find(x => x.id == id) || {};
const activeLocs = () => S.locations.filter(l => l.active);

// ---------- login ----------
function viewLogin() {
  setHead('Inventory', false);
  let pick = null;
  $app.innerHTML = `<h2>Sign in</h2><p class="muted">Tap your name, then type your password.</p>
    <div class="chips">${C.people.map((p, i) => `<button class="chip" data-i="${i}">${esc(p.name)}</button>`).join('')}</div>
    <p><input type="password" id="pw" placeholder="Password" autocomplete="current-password"></p>
    <button class="big" id="go">Sign in</button><p id="msg" class="err"></p>`;
  $app.querySelectorAll('.chip').forEach(b => b.onclick = () => { pick = C.people[b.dataset.i]; $app.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('pw').focus(); });
  const doIt = async () => {
    const msg = document.getElementById('msg'); msg.textContent = '';
    if (!pick) { msg.textContent = 'Tap your name first.'; return; }
    const { error } = await sb.auth.signInWithPassword({ email: pick.email, password: document.getElementById('pw').value });
    if (error) { msg.textContent = 'That password did not work.'; return; }
    await start();
  };
  document.getElementById('go').onclick = doIt;
  document.getElementById('pw').onkeydown = e => { if (e.key === 'Enter') doIt(); };
}

// ---------- home ----------
async function viewHome() {
  lastHomeRefresh = Date.now();
  setHead('Inventory', false);
  let now = null; try { now = (await q(sb.from('current_expected').select('*')))[0]; } catch (e) { fail(e); }
  const todayDate = today();
  let todayCountLocs = [];
  try { todayCountLocs = await q(sb.from('counts').select('location_id').eq('count_date', todayDate)); } catch (e) { fail(e); }
  const countedToday = id => todayCountLocs.some(c => c.location_id == id);
  $app.innerHTML = `
    ${now && now.last_count_date ? `<div class="card"><div class="muted">Expected on hand now</div><div style="font-size:30px;font-weight:700">${f2(now.expected_now)} boxes</div>
      <div class="muted">Last full count ${nice(now.last_count_date)}: ${f2(now.last_count_total)} &middot; in ${sgn(now.stock_in_since)} &middot; out ${f2(now.out_since)}</div></div>` : ''}
    <h2>Count</h2>
    ${activeLocs().map(l => countedToday(l.id)
      ? `<button class="big counted" data-h="#/counted/${l.id}">Update - ${esc(l.display_name)}</button>`
      : `<button class="big" data-h="#/count/${l.id}">Begin - ${esc(l.display_name)}</button>`).join('')}
    <h2>Other</h2>
    <button class="big alt" data-h="#/restock">New Delivery</button>
    <button class="big alt" data-h="#/summary">Count Summary</button>
    <button class="big alt" data-h="#/current">Current Box Count</button>
    <button class="big alt" data-h="#/moved">Boxes Moved</button>
    <button class="big alt" data-h="#/days">Daily Estimates</button>
    <button class="big alt" data-h="#/deliveries">Delivery History</button>
    <button class="big alt" data-h="#/value">Current Value</button>
    <button class="big alt" data-h="#/past">Past Entries (view or fix)</button>
    <button class="big alt" data-h="#/places">Storages (add or rename)</button>
    <button class="big alt" data-h="#/password">Change Password</button>
    <p style="margin-top:30px"><button class="chip" id="out">Sign Out</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('out').onclick = async () => { await sb.auth.signOut(); S.user = null; viewLogin(); };
}

// ---------- product grid (count + restock) ----------
function gridHtml(values) {
  return `<table class="grid"><thead><tr><th>Product</th><th>Boxes</th><th>Loose cartons</th></tr></thead><tbody>
  ${famGroups(S.products).map(g => `<tr class="fam"><td colspan="3">${esc(g.fam)}</td></tr>` + g.items.map(p => {
    const v = values[p.id] || {};
    return `<tr><td class="name">${esc(p.display_name)}${p.cartons_per_box !== 50 ? ` <span class="muted">(${p.cartons_per_box}/case)</span>` : ''}</td>
      <td class="num"><input data-p="${p.id}" data-k="b" inputmode="decimal" enterkeyhint="next" value="${v.b ? esc(+v.b) : ''}" aria-label="${esc(p.display_name)} boxes"></td>
      <td class="num"><input data-p="${p.id}" data-k="c" inputmode="numeric" pattern="[0-9]*" enterkeyhint="next" value="${v.c ? esc(v.c) : ''}" aria-label="${esc(p.display_name)} loose cartons"></td></tr>`;
  }).join('')).join('')}</tbody></table>`;
}
function readGrid() {
  const lines = {}; let bad = null;
  $app.querySelectorAll('.grid input').forEach(el => {
    const n = numVal(el); if (isNaN(n)) bad = el;
    if (el.dataset.k === 'c' && n % 1 !== 0) bad = el;
    const id = +el.dataset.p; lines[id] = lines[id] || { product_id: id, boxes: 0, loose_cartons: 0 };
    if (el.dataset.k === 'b') lines[id].boxes = n; else lines[id].loose_cartons = n;
  });
  return { lines: Object.values(lines), bad };
}
function gridTotal() {
  const { lines } = readGrid(); let t = 0;
  for (const l of lines) {
    const p = productById(l.product_id);
    if (!isNaN(l.boxes)) t += l.boxes;
    if (!isNaN(l.loose_cartons)) t += l.loose_cartons / (p.cartons_per_box || 50);
  }
  return r2(t);
}
function wireGrid(onChange) {
  const ins = [...$app.querySelectorAll('.grid input')];
  ins.forEach((el, i) => {
    el.addEventListener('input', onChange);
    el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); (ins[i + 1] || el).focus(); } });
    el.addEventListener('focus', () => el.select());
  });
}
function dateChips(cur, extra = []) {
  const t = today(); const y = new Date(Date.now() - 864e5); const yd = new Date(y.getTime() - y.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return `<div class="chips" id="dchips"><button class="chip ${cur === t ? 'on' : ''}" data-d="${t}">Today</button><button class="chip ${cur === yd ? 'on' : ''}" data-d="${yd}">Yesterday</button></div>
    <input type="date" id="dpick" value="${cur}">`;
}

// ---------- count page ----------

// ---------- clear-out of finished cycles (Walker, Dec 7 2026) ----------
// "I really don't care about old estimates. Just the physical counts and today's current box estimate."
// When a complete count (every active place) exists, the daily retail/wholesale/promo/trade move rows dated before it are
// deleted. Counts, reloads/restocks (restock_in, any date) and the estimates dated on/after the count are never touched.
// The delete trigger copies each removed row into audit_log. Old daily_estimates rows cannot be deleted from the app
// (only the nightly import's secret key can); the app already ignores them and the next nightly run clears them.
const DAILY_OUT_TYPES = ['retail_out', 'wholesale_out', 'promo_out', 'trade_in', 'trade_out'];
async function clearFinishedCycles(savedDate) {
  try {
    const comp = await q(sb.from('complete_count_dates').select('count_date'));
    const latest = comp.map(c => c.count_date).sort().pop();
    if (!latest || (savedDate && savedDate !== latest)) return;
    await q(sb.from('movements').delete().lt('move_date', latest).in('move_type', DAILY_OUT_TYPES));
  } catch (e) { console.warn('clear-out skipped', e); }
}

async function viewCount(locId, date) {
  date = date || today(); const loc = S.locations.find(l => l.id == locId); if (!loc) return go('#/');
  setHead('Count ' + loc.display_name);
  const existing = (await q(sb.from('counts').select('id, counted_by, counted_at, updated_by, updated_at, count_lines(product_id, boxes, loose_cartons)').eq('count_date', date).eq('location_id', loc.id)))[0];
  const vals = {}; (existing?.count_lines || []).forEach(l => vals[l.product_id] = { b: l.boxes, c: l.loose_cartons });
  const held = (existing?.count_lines || []).filter(l => !S.products.some(p => p.id == l.product_id) && (+l.boxes || +l.loose_cartons))
    .map(l => ({ product_id: l.product_id, boxes: +l.boxes || 0, loose_cartons: +l.loose_cartons || 0 }));
  let heldBoxes = 0;
  for (const l of held) { const p = productById(l.product_id); heldBoxes += l.boxes + l.loose_cartons / (p.cartons_per_box || 50); }
  heldBoxes = r2(heldBoxes);
  $app.innerHTML = `<h2>${esc(loc.display_name)} count</h2>
    <p class="muted">Count date</p>${dateChips(date)}
    ${existing ? `<p class="card">This count was already saved${existing.counted_by ? ' by ' + esc(existing.counted_by) : ''}. You are fixing it; saving replaces it.${existing.updated_by ? ` <span class="muted">Last change by ${esc(who(existing.updated_by))}, ${new Date(existing.updated_at).toLocaleString('en-CA')}.</span>` : ''}</p>` : `<p class="muted">Type whole boxes and any loose cartons. Leave blank for none.</p>`}
    ${heldBoxes ? `<p class="muted">This saved count also includes ${f2(heldBoxes)} boxes of products no longer on the list. Those amounts are kept as they were.</p>` : ''}
    ${gridHtml(vals)}
    ${existing ? `<p style="margin-top:24px"><button class="big danger" id="del">Delete this count</button></p>` : ''}
    <div class="savebar"><div class="tot" id="tot"></div><button id="save">Save count</button></div>`;
  const upd = () => document.getElementById('tot').innerHTML = `<b>${f2(r2(gridTotal() + heldBoxes))}</b> boxes at ${esc(loc.display_name)}`;
  wireGrid(upd); upd();
  watchUnsaved('count', loc.display_name);
  const changeDate = d => go(`#/count/${loc.id}/${d}`);
  $app.querySelectorAll('#dchips .chip').forEach(b => b.onclick = () => changeDate(b.dataset.d));
  document.getElementById('dpick').onchange = e => { if (!e.target.value) return; if (!changeDate(e.target.value)) e.target.value = date; };
  document.getElementById('save').onclick = async () => {
    const { lines, bad } = readGrid(); if (bad) { bad.focus(); return toast('Check that number (whole cartons only, no minus).'); }
    try {
      document.getElementById('save').disabled = true;
      await q(sb.rpc('save_count', { p_date: date, p_location: loc.id, p_lines: lines.concat(held), p_counted_by: S.name }));
      await clearFinishedCycles(date);
      toast('Saved ' + loc.display_name + ' count: ' + f2(r2(gridTotal() + heldBoxes)) + ' boxes'); leaveGuard = null; go('#/summary/' + date);
    } catch (e) { fail(e); document.getElementById('save').disabled = false; }
  };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => {
    if (!confirm(`Delete the ${loc.display_name} count for ${nice(date)}?`)) return;
    try { await q(sb.from('counts').delete().eq('id', existing.id)); toast('Count deleted'); leaveGuard = null; go('#/past'); } catch (e) { fail(e); }
  };
}


// ---------- read-only count summary (today's already-saved count) ----------
async function viewCounted(locId, date) {
  date = date || today(); const loc = S.locations.find(l => l.id == locId); if (!loc) return go('#/');
  setHead(loc.display_name);
  const existing = (await q(sb.from('counts').select('id, counted_by, counted_at, updated_by, updated_at, count_lines(product_id, boxes, loose_cartons)').eq('count_date', date).eq('location_id', loc.id)))[0];
  if (!existing) return go('#/');
  const vals = {}; (existing.count_lines || []).forEach(l => vals[l.product_id] = { b: +l.boxes || 0, c: +l.loose_cartons || 0 });
  const held = (existing.count_lines || []).filter(l => !S.products.some(p => p.id == l.product_id) && (+l.boxes || +l.loose_cartons))
    .map(l => ({ product_id: l.product_id, boxes: +l.boxes || 0, loose_cartons: +l.loose_cartons || 0 }));
  let total = 0;
  const rows = famGroups(S.products).map(g => {
    const items = g.items.filter(p => (vals[p.id]?.b || vals[p.id]?.c));
    if (!items.length) return '';
    return `<tr class="fam"><td colspan="3">${esc(g.fam)}</td></tr>` + items.map(p => {
      const v = vals[p.id];
      total += (v.b || 0) + (v.c || 0) / (p.cartons_per_box || 50);
      return `<tr><td class="name">${esc(p.display_name)}${p.cartons_per_box !== 50 ? ` <span class="muted">(${p.cartons_per_box}/case)</span>` : ''}</td>
        <td class="num">${v.b ? f2(v.b) : ''}</td>
        <td class="num">${v.c ? v.c : ''}</td></tr>`;
    }).join('');
  }).join('');
  let heldRows = '';
  for (const l of held) {
    const p = productById(l.product_id);
    total += l.boxes + l.loose_cartons / (p.cartons_per_box || 50);
    heldRows += `<tr><td class="name">${esc(p.display_name || ('Product ' + l.product_id))}</td><td class="num">${l.boxes ? f2(l.boxes) : ''}</td><td class="num">${l.loose_cartons || ''}</td></tr>`;
  }
  total = r2(total);
  const by = existing.counted_by;
  const last = existing.updated_by && existing.updated_by !== 'system' && existing.updated_by !== 'seed' ? ' &middot; last change ' + esc(who(existing.updated_by)) : '';
  $app.innerHTML = `<h2>${esc(loc.display_name)} count</h2>
    <div class="card">
      <div class="muted">Counted ${nice(date)}</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      ${by ? `<div class="muted">${by === 'seed' ? 'From the spreadsheet' : 'Counted by ' + esc(by)}${last}</div>` : ''}
    </div>
    <button class="big" id="edit">Edit this count</button>
    <table class="grid plain"><thead><tr><th>Product</th><th>Boxes</th><th>Loose cartons</th></tr></thead><tbody>
    ${rows}
    ${heldRows ? `<tr class="fam"><td colspan="3">No longer on the list</td></tr>${heldRows}` : ''}
    <tr class="total"><td>Total</td><td class="num" colspan="2">${f2(total)}</td></tr>
    </tbody></table>`;
  document.getElementById('edit').onclick = () => go(`#/count/${loc.id}/${date}`);
}

// ---------- restock page ----------
async function viewRestock(date) {
  // Deliveries have no location (Walker, Dec 7 2026, t1966u): one delivery per date, saved with location blank.
  date = date || today();
  setHead('New Delivery');
  const rows = await q(sb.from('movements').select('id, product_id, whole_boxes, loose_cartons, quantity_boxes, note').eq('source', 'app').eq('move_type', 'restock_in').eq('move_date', date).is('location_id', null));
  const vals = {}; rows.forEach(r => vals[r.product_id] = { b: r.whole_boxes ?? r.quantity_boxes, c: r.loose_cartons || 0 });
  $app.innerHTML = `<h2>New Delivery</h2>
    <p class="muted">Date it came in</p>${dateChips(date)}
    ${rows.length ? `<p class="card">A delivery for this date was already saved. Saving replaces it.</p>` : ''}
    <p><input type="text" id="note" placeholder="Note (optional, e.g. who brought it)" value="${esc(rows[0]?.note || '')}"></p>
    ${gridHtml(vals)}
    ${rows.length ? `<p style="margin-top:24px"><button class="big danger" id="del">Delete this delivery</button></p>` : ''}
    <div class="savebar"><div class="tot" id="tot"></div><button id="save">Save delivery</button></div>`;
  const upd = () => document.getElementById('tot').innerHTML = `<b>${f2(gridTotal())}</b> boxes in`;
  wireGrid(upd); upd();
  watchUnsaved('delivery');
  $app.querySelectorAll('#dchips .chip').forEach(b => b.onclick = () => go(`#/restock/${b.dataset.d}`));
  document.getElementById('dpick').onchange = e => { if (!e.target.value) return; if (!go(`#/restock/${e.target.value}`)) e.target.value = date; };
  document.getElementById('save').onclick = async () => {
    const { lines, bad } = readGrid(); if (bad) { bad.focus(); return toast('Check that number (whole cartons only, no minus).'); }
    if (!gridTotal() && !rows.length) return toast('Nothing typed yet.');
    try {
      document.getElementById('save').disabled = true;
      await q(sb.rpc('save_restock', { p_date: date, p_location: null, p_lines: lines, p_note: document.getElementById('note').value || null }));
      toast('Saved delivery: ' + f2(gridTotal()) + ' boxes'); leaveGuard = null; go('#/');
    } catch (e) { fail(e); document.getElementById('save').disabled = false; }
  };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => {
    if (!confirm('Delete this delivery?')) return;
    try { await q(sb.rpc('save_restock', { p_date: date, p_location: null, p_lines: [] })); toast('Delivery deleted'); leaveGuard = null; go('#/past'); } catch (e) { fail(e); }
  };
}

// ---------- summary ----------
async function viewSummary(date) {
  setHead('Count summary');
  const [lines, counts, moves] = await Promise.all([
    q(sb.from('count_line_boxes').select('count_date, location_id, product_id, decimal_boxes')),
    q(sb.from('counts').select('count_date, location_id, counted_by')),
    q(sb.from('movements').select('move_date, product_id, stock_delta, move_type')),
  ]);
  const dates = [...new Set(counts.map(c => c.count_date))].sort().reverse();
  if (!dates.length) { $app.innerHTML = '<p>No counts saved yet.</p>'; return; }
  date = date && dates.includes(date) ? date : dates[0];
  const nActive = activeLocs().length;
  const complete = d => new Set(counts.filter(c => c.count_date === d).map(c => c.location_id)).size >= nActive;
  const prev = dates.filter(d => d < date && complete(d))[0] || null;
  const locsHere = S.locations.filter(l => l.active || counts.some(c => c.count_date === date && c.location_id === l.id));
  const counted = {}, prevBy = {}, mv = {}; let mvTot = 0, mvIn = 0, mvOut = 0;
  lines.filter(l => l.count_date === date).forEach(l => { counted[l.product_id] = counted[l.product_id] || {}; counted[l.product_id][l.location_id] = (counted[l.product_id][l.location_id] || 0) + +l.decimal_boxes; });
  if (prev) {
    lines.filter(l => l.count_date === prev).forEach(l => prevBy[l.product_id] = (prevBy[l.product_id] || 0) + +l.decimal_boxes);
    moves.filter(m => m.move_date >= prev && m.move_date < date).forEach(m => { mv[m.product_id] = (mv[m.product_id] || 0) + +m.stock_delta; mvTot += +m.stock_delta; if (+m.stock_delta > 0) mvIn += +m.stock_delta; else mvOut += +m.stock_delta; });
  }
  const locTot = {}; let total = 0;
  for (const pid in counted) for (const lid in counted[pid]) { locTot[lid] = (locTot[lid] || 0) + counted[pid][lid]; total += counted[pid][lid]; }
  const prevTotal = Object.values(prevBy).reduce((a, b) => a + b, 0);
  const expected = prev ? r2(prevTotal + mvTot) : null;
  // Finished cycles' daily outs are cleared once a newer complete count exists (Walker, Dec 7 2026), so the old
  // expected/difference can no longer be worked out. Only compare while the outs of that period are still stored.
  const cmp = !!prev && mvOut < 0;
  const missing = activeLocs().filter(l => !counts.some(c => c.count_date === date && c.location_id === l.id));
  $app.innerHTML = `
    <div class="chips">${dates.slice(0, 8).map(d => `<button class="chip ${d === date ? 'on' : ''}" data-d="${d}">${nice(d).replace(/, \d{4}$/, '')}</button>`).join('')}</div>
    <h2>${nice(date)}</h2>
    ${missing.length ? `<p class="card err">Not counted yet for this date: ${missing.map(l => esc(l.display_name)).join(', ')}. The total below is only part of the stock.</p>` : ''}
    <div class="card">
      ${locsHere.map(l => { const c = counts.find(x => x.count_date === date && x.location_id === l.id); return `<div class="row"><span>${esc(l.display_name)}${c?.counted_by ? ` <span class="muted">by ${esc(c.counted_by)}</span>` : ''}</span><b>${c ? f2(locTot[l.id] || 0) : '&mdash;'}</b></div>`; }).join('')}
      <div class="row" style="font-size:20px"><span><b>Counted total</b></span><b>${f2(total)}</b></div>
      ${cmp ? `<div class="row"><span>Expected <span class="muted">(${nice(prev)} count ${f2(prevTotal)}, in ${sgn(mvIn)}, out ${f2(mvOut)})</span></span><b>${f2(expected)}</b></div>
      <div class="row" style="font-size:20px"><span><b>Difference</b> <span class="muted">(counted minus expected)</span></span><b class="${r2(total - expected) < 0 ? 'neg' : r2(total - expected) > 0 ? 'pos' : ''}">${sgn(total - expected)}</b></div>`
      : `<div class="row"><span class="muted">${prev ? 'No expected figure: the daily moves between ' + esc(nice(prev)) + ' and this count are no longer kept. The physical counts are.' : 'No earlier full count to compare with.'}</span></div>`}
    </div>
    <h3>By product</h3>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th>${locsHere.map(l => `<th>${esc(l.display_name)}</th>`).join('')}<th>Counted</th>${cmp ? '<th>Expected</th><th>Diff</th>' : ''}</tr></thead><tbody>
    ${famGroups(S.allProducts).map(g => `<tr class="fam"><td colspan="${locsHere.length + (cmp ? 4 : 2)}">${esc(g.fam)}</td></tr>` + g.items.map(p => {
      const c = counted[p.id] || {}; const sum = Object.values(c).reduce((a, b) => a + b, 0);
      const ex = cmp ? (prevBy[p.id] || 0) + (mv[p.id] || 0) : null; const d = cmp ? r2(sum - ex) : null;
      if (!sum && !(cmp && r2(ex))) return '';
      return `<tr><td class="name">${esc(p.display_name)}</td>${locsHere.map(l => `<td class="num">${c[l.id] ? f2(c[l.id]) : ''}</td>`).join('')}<td class="num"><b>${f2(sum)}</b></td>${cmp ? `<td class="num">${f2(ex)}</td><td class="num ${d < 0 ? 'neg' : d > 0 ? 'pos' : ''}">${d ? sgn(d) : '0.00'}</td>` : ''}</tr>`;
    }).join('')).join('')}
    <tr class="total"><td>Total</td>${locsHere.map(l => `<td class="num">${f2(locTot[l.id] || 0)}</td>`).join('')}<td class="num">${f2(total)}</td>${cmp ? `<td class="num">${f2(expected)}</td><td class="num">${sgn(total - expected)}</td>` : ''}</tr>
    </tbody></table></div>
    <p class="muted">Boxes in decimals: 1 box = 50 cartons (Slims 30). Moves dated on a count day are treated as after that morning's count.</p>`;
  $app.querySelectorAll('[data-d]').forEach(b => b.onclick = () => go('#/summary/' + b.dataset.d));
}

// ---------- current count (read-only) ----------
const dayNoYear = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const monDay = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
async function viewCurrent() {
  setHead('Current Box Count');
  let rows = [], comp = [];
  let estimatesOk = true;
  try {
    [rows, comp] = await Promise.all([
      q(sb.from('daily_estimates').select('est_date, product_id, estimate_boxes, basis_count_date').order('est_date')),
      q(sb.from('complete_count_dates').select('count_date')),
    ]);
  } catch (e) {
    if (/daily_estimates|schema cache|does not exist/i.test(e.message || '')) {
      estimatesOk = false;
      try { comp = await q(sb.from('complete_count_dates').select('count_date')); } catch (e2) { throw e2; }
    } else throw e;
  }
  const latestCount = comp.map(c => c.count_date).sort().pop() || '';
  const cycle = estimatesOk ? rows.filter(r => r.est_date >= latestCount) : [];
  const dates = [...new Set(cycle.map(r => r.est_date))].sort().reverse();
  const qty = {};
  let basisLine = '';
  if (dates.length) {
    const date = dates[0];
    cycle.filter(r => r.est_date === date).forEach(r => { qty[r.product_id] = Number(r.estimate_boxes); });
    const basis = (cycle.find(r => r.est_date === date) || {}).basis_count_date || latestCount;
    basisLine = `Estimate after the ${dayNoYear(date)} close, from the ${monDay(basis)} count.`;
  } else if (latestCount) {
    const lines = await q(sb.from('count_line_boxes').select('product_id, decimal_boxes').eq('count_date', latestCount));
    lines.forEach(r => { qty[r.product_id] = Number(r.decimal_boxes); });
    basisLine = `From the ${dayNoYear(latestCount)} complete count. No estimate after that count yet.`;
  } else {
    $app.innerHTML = '<p class="card">No complete count or daily estimate yet, so there is no current count to show.</p>';
    return;
  }
  // Every active product (including zeros). Keep a retired product only if it still has boxes, so the total is not short.
  const show = p => p.active || r2(qty[p.id] || 0);
  const groups = famGroups(S.allProducts.filter(show));
  let total = 0;
  const body = groups.map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    total += sum;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  total = r2(total);
  $app.innerHTML = `
    <div class="card">
      <div class="muted">Estimated on hand</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      <div class="muted">${esc(basisLine)}</div>
    </div>
    <table class="grid plain"><thead><tr><th>Product</th><th>Boxes</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(total)}</td></tr>
    </tbody></table>
    <p class="muted">Boxes in decimals: 1 box = 50 cartons (Slims 30). Overall only, not by place. Read-only.</p>`;
}

// ---------- current value ----------
const FAMILIES = ['Regular', 'Real', 'PT', 'Crush', 'Slims'];
async function loadCategoryCosts() {
  const fallback = { ...(C.categoryCosts || {}) };
  try {
    const rows = await q(sb.from('category_costs').select('family, cost_per_box'));
    const out = { ...fallback };
    rows.forEach(r => { out[r.family] = r.cost_per_box == null ? null : Number(r.cost_per_box); });
    return out;
  } catch (e) {
    if (/category_costs|schema cache|does not exist|PGRST/i.test(e.message || '')) return fallback;
    console.warn('category_costs', e);
    return fallback;
  }
}
async function viewValue() {
  setHead('Current value');
  const costs = await loadCategoryCosts();
  const byFam = {};
  FAMILIES.forEach(f => { byFam[f] = 0; });
  let basis = '', date = '';
  const latestEst = (await q(sb.from('daily_estimates').select('est_date').order('est_date', { ascending: false }).limit(1)))[0];
  if (latestEst) {
    date = latestEst.est_date;
    const lines = await q(sb.from('daily_estimates').select('product_id, estimate_boxes').eq('est_date', date));
    lines.forEach(r => {
      const f = (productById(r.product_id) || {}).family;
      if (!f) return;
      if (!(f in byFam)) byFam[f] = 0;
      byFam[f] = r2(byFam[f] + Number(r.estimate_boxes));
    });
    basis = 'Estimate for ' + shortDate(date);
  } else {
    const comp = await q(sb.from('complete_count_dates').select('count_date').order('count_date', { ascending: false }).limit(1));
    if (!comp.length) { $app.innerHTML = '<p class="card">No complete count yet, so there is nothing to value.</p>'; return; }
    date = comp[0].count_date;
    const lines = await q(sb.from('count_line_boxes').select('family, decimal_boxes').eq('count_date', date));
    lines.forEach(r => {
      if (!(r.family in byFam)) byFam[r.family] = 0;
      byFam[r.family] = r2(byFam[r.family] + Number(r.decimal_boxes));
    });
    basis = 'From ' + shortDate(date) + ' count';
  }
  const families = FAMILIES.concat(Object.keys(byFam).filter(f => !FAMILIES.includes(f)));
  let totalVal = 0, totalBoxes = 0, unpriced = [];
  const rows = families.map(f => {
    const boxes = r2(byFam[f] || 0);
    totalBoxes = r2(totalBoxes + boxes);
    const cost = (f in costs) ? costs[f] : null;
    const hasPrice = cost != null && cost !== '';
    const val = hasPrice ? r2(boxes * cost) : null;
    if (hasPrice) totalVal = r2(totalVal + val);
    else unpriced.push(f);
    return `<tr><td class="name">${esc(f)}</td><td class="num">${f2(boxes)}</td><td class="num">${hasPrice ? money(cost) : 'no price yet'}</td><td class="num">${hasPrice ? money(val) : '—'}</td></tr>`;
  }).join('');
  $app.innerHTML = `
    <div class="card">
      <div class="muted">${esc(basis)}</div>
      <div style="font-size:30px;font-weight:700">${money(totalVal)}</div>
      <div class="muted">Total value of product on hand</div>
    </div>
    <table class="grid plain"><thead><tr><th>Category</th><th>Boxes</th><th>Cost</th><th>Value</th></tr></thead><tbody>
    ${rows}
    <tr class="total"><td>Total</td><td class="num">${f2(totalBoxes)}</td><td></td><td class="num">${money(totalVal)}</td></tr>
    </tbody></table>
    ${unpriced.length ? `<p class="muted">${esc(unpriced.join(', '))} ${unpriced.length === 1 ? 'has' : 'have'} no price yet, so ${unpriced.length === 1 ? 'it is' : 'they are'} left out of the total.</p>` : ''}`;
}


// ---------- boxes moved between complete counts (read-only) ----------
// Walker, Dec 7 2026: finished-cycle daily estimates and daily retail/wholesale
// moves will eventually be deleted. Only counts and reloads are kept.
// Boxes moved for a finished cycle = opening complete count + reloads in that cycle
//   − closing complete count.
// Current open cycle = opening complete count + reloads since that count
//   − today's current figure, the same number the Current count page shows.
// Counts are mornings, so a reload dated on a count date is after that count
// and belongs to the cycle that starts that day.
function buildCycles(completeDates) {
  const dates = [...new Set(completeDates)].sort();
  const cycles = [];
  if (!dates.length) return cycles;
  cycles.push({ start: dates[dates.length - 1], end: null, open: true });
  for (let i = dates.length - 2; i >= 0; i--) {
    cycles.push({ start: dates[i], end: dates[i + 1], open: false });
  }
  return cycles;
}

function cycleLabel(c) {
  const start = monDay(c.start) + ' count';
  if (c.open) return start + ' \u2013 now';
  return start + ' \u2013 ' + monDay(c.end) + ' count';
}

// Found-product reload: product found during a complete count and already inside that count. The ledger counts it in the
// cycle that CLOSES on that count, so on Boxes moved a restock_in dated on a complete count date whose note starts with
// "Found product reload" is treated as the day before (the cycle that ends that day). Other reloads dated on a count date
// stay in the cycle that starts that day (they arrived after the morning count).
// Accepts the stored wording "Found product reload" and the newer display wording "Found product delivery".
const FOUND_RELOAD_NOTE = /^found product (reload|delivery)/i;
function reloadCycleDate(m, completeDates) {
  if (FOUND_RELOAD_NOTE.test((m.note || '').trim()) && completeDates.includes(m.move_date)) {
    const d = new Date(m.move_date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  return m.move_date;
}

function inCycleWindow(cycle, date) {
  if (date < cycle.start) return false;
  if (cycle.end && date >= cycle.end) return false;
  return true;
}

function addQty(map, id, n) {
  map[id] = (map[id] || 0) + Number(n || 0);
}

async function loadMovedData() {
  const [comp, lines, reloads] = await Promise.all([
    q(sb.from('complete_count_dates').select('count_date')),
    q(sb.from('count_line_boxes').select('count_date, product_id, decimal_boxes')),
    q(sb.from('movements').select('move_date, product_id, quantity_boxes, note').eq('move_type', 'restock_in')),
  ]);
  let estimates = [];
  try {
    estimates = await q(sb.from('daily_estimates').select('est_date, product_id, estimate_boxes, basis_count_date').order('est_date'));
  } catch (e) {
    if (!/daily_estimates|schema cache|does not exist/i.test(e.message || '')) throw e;
  }
  const counted = {};
  lines.forEach(r => {
    counted[r.count_date] = counted[r.count_date] || {};
    addQty(counted[r.count_date], r.product_id, r.decimal_boxes);
  });
  return { comp: comp.map(c => c.count_date), counted, reloads, estimates };
}

// Same current figure as #/current: latest daily estimate on/after the latest complete count,
// otherwise the latest complete count itself.
function currentFigure(estimates, counted, latestCount) {
  const qty = {};
  const cycle = estimates.filter(r => r.est_date >= latestCount);
  const dates = [...new Set(cycle.map(r => r.est_date))].sort().reverse();
  if (dates.length) {
    const date = dates[0];
    cycle.filter(r => r.est_date === date).forEach(r => { qty[r.product_id] = Number(r.estimate_boxes); });
    return { qty, fromEstimate: true, estDate: date };
  }
  const lines = counted[latestCount] || {};
  Object.keys(lines).forEach(id => { qty[id] = Number(lines[id]); });
  return { qty, fromEstimate: false, estDate: null };
}

function movedByProduct(data, cycle, current) {
  const opening = data.counted[cycle.start] || {};
  const closing = cycle.open ? current.qty : (data.counted[cycle.end] || {});
  const reloads = {};
  data.reloads.forEach(m => {
    if (!inCycleWindow(cycle, reloadCycleDate(m, data.comp))) return;
    addQty(reloads, m.product_id, m.quantity_boxes);
  });
  const ids = new Set([...Object.keys(opening), ...Object.keys(closing), ...Object.keys(reloads)]);
  const qty = {};
  ids.forEach(id => {
    qty[id] = Number(opening[id] || 0) + Number(reloads[id] || 0) - Number(closing[id] || 0);
  });
  const reloadTotal = r2(Object.values(reloads).reduce((a, n) => a + Number(n), 0));
  return { qty, reloadTotal };
}

async function viewMoved(start) {
  setHead('Boxes moved');
  const data = await loadMovedData();
  const cycles = buildCycles(data.comp);
  if (start === 'start') return viewSinceStart();
  if (!cycles.length) {
    $app.innerHTML = '<p class="card">No complete count yet, so there is no cycle to show.</p>';
    return;
  }
  const latestCount = cycles[0].start;
  const current = currentFigure(data.estimates, data.counted, latestCount);
  const sumQty = qty => r2(Object.keys(qty).reduce((a, id) => {
    const p = S.allProducts.find(x => String(x.id) === String(id));
    if (p && !p.active && !r2(qty[id])) return a;
    return a + Number(qty[id] || 0);
  }, 0));

  if (!start) {
    const buttons = cycles.map(c => {
      const { qty } = movedByProduct(data, c, current);
      const total = sumQty(qty);
      const small = c.open
        ? `<small>${f2(total)} boxes moved so far</small>`
        : `<small>${f2(total)} boxes moved</small>`;
      return `<button class="big alt" data-h="#/moved/${c.start}">${esc(cycleLabel(c))}${small}</button>`;
    }).join('');
    $app.innerHTML = `<h2>Boxes moved</h2>
      <p class="muted">Opening complete count + deliveries \u2212 closing complete count. The current cycle uses the Current count figure, so far. Tap a cycle.</p>
      ${buttons}
      <button class="big alt" data-h="#/moved/start">Since the start<small>${f2(await sinceStartTotal())} boxes moved &middot; incomplete until delivery history is backfilled</small></button>`;
    $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
    return;
  }
  const cycle = cycles.find(c => c.start === start);
  if (!cycle) return go('#/moved');
  const { qty } = movedByProduct(data, cycle, current);
  const show = p => p.active || r2(qty[p.id] || 0);
  const groups = famGroups(S.allProducts.filter(show));
  let total = 0;
  const body = groups.map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    total += sum;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  total = r2(total);
  const how = cycle.open
    ? 'So far: opening complete count + deliveries \u2212 the Current count figure.'
    : 'Opening complete count + deliveries \u2212 closing complete count.';
  $app.innerHTML = `
    <div class="card">
      <div class="muted">${esc(cycleLabel(cycle))}${cycle.open ? ' &middot; so far' : ''}</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      <div class="muted">${how}</div>
    </div>
    <table class="grid plain"><thead><tr><th>Product</th><th>Boxes moved${cycle.open ? ' so far' : ''}</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(total)}</td></tr>
    </tbody></table>
    <p class="muted">Uses saved counts and deliveries, not daily retail or wholesale move records. Read-only.</p>
    <p><button class="big alt" data-h="#/moved">Back to All Cycles</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// ---------- past entries ----------
async function viewPast() {
  setHead('Past entries');
  const [counts, tots, drows] = await Promise.all([
    q(sb.from('counts').select('id, count_date, location_id, counted_by, updated_by, updated_at').order('count_date', { ascending: false })),
    q(sb.from('count_totals').select('*')),
    loadDeliveryRows(),
  ]);
  const tot = (d, l) => (tots.find(t => t.count_date === d && t.location_id === l) || {}).total_boxes;
  // One Deliveries section (Walker approved Dec 7 2026): every delivery, app-entered and older, grouped and sorted
  // exactly like Delivery History (newest first), same short format. Tap opens the delivery's edit screen.
  const deliveries = groupDeliveries(drows);
  // A complete count date (every active place counted) is one button, e.g. "Dec 6 count", opening all places together.
  // A date that is not complete keeps one button per place.
  const nActive = activeLocs().length;
  const completeDates = new Set([...new Set(counts.map(c => c.count_date))].filter(d => new Set(counts.filter(c => c.count_date === d).map(c => c.location_id)).size >= nActive));
  const seen = new Set();
  const countButtons = counts.map(c => {
    if (completeDates.has(c.count_date)) {
      if (seen.has(c.count_date)) return '';
      seen.add(c.count_date);
      const all = r2(counts.filter(x => x.count_date === c.count_date).reduce((a, x) => a + Number(tot(x.count_date, x.location_id) || 0), 0));
      return `<button class="big alt" data-h="#/pastcount/${c.count_date}">${esc(monDay(c.count_date))} count<small>All places &middot; ${f2(all)} boxes</small></button>`;
    }
    return `<button class="big alt" data-h="#/count/${c.location_id}/${c.count_date}">${nice(c.count_date)} &middot; ${esc(locName(c.location_id))} &middot; ${f2(tot(c.count_date, c.location_id) || 0)}<small>${c.counted_by==='seed' ? 'From the spreadsheet' : (c.counted_by ? 'Counted by ' + esc(c.counted_by) : '')}${c.counted_by!=='seed' && c.updated_by && c.updated_by!=='system' && c.updated_by!=='seed' ? ' &middot; last change ' + esc(who(c.updated_by)) : ''}</small></button>`;
  }).join('');
  $app.innerHTML = `<h2>Counts</h2><p class="muted">Tap one to view or fix it.</p>
    ${countButtons || '<p>None yet.</p>'}
    <h2>Deliveries</h2>
    ${deliveries.map(d => `<button class="big alt" data-h="#/deliveries/view/${deliveryKeyParam(d.key)}/past">${esc(nice(d.date))} &middot; ${f2(d.total)} boxes
        <small>${esc(d.lines.map(l => `${f2(l.boxes)} ${productName(l.product_id)}`).join(', '))}</small>
        ${shortSourceLabel(d) ? `<small>${esc(shortSourceLabel(d))}</small>` : ''}</button>`).join('')
      || '<p class="muted">None yet.</p>'}`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// ---------- Daily Estimates (was Day's moves; current cycle only) ----------
// Walker approved Dec 7 2026 (t1953u). Each day since the latest complete count that has daily move records, newest first.
// The clear-out deletes daily move records dated before the latest complete count, so after a new count this list is empty
// until the next day's records come in.
const DAY_RETAIL_TYPES = ['retail_out', 'promo_out'];
const DAY_WHOLESALE_TYPES = ['wholesale_out'];
async function loadDayMoves() {
  const [comp, moves, customers] = await Promise.all([
    q(sb.from('complete_count_dates').select('count_date')),
    q(sb.from('movements').select('move_date, product_id, move_type, quantity_boxes, customer_id').in('move_type', DAY_RETAIL_TYPES.concat(DAY_WHOLESALE_TYPES, ['trade_in', 'trade_out']))),
    q(sb.from('customers').select('id, display_name')),
  ]);
  const latest = comp.map(c => c.count_date).sort().pop() || null;
  const rows = latest ? moves.filter(m => m.move_date >= latest) : [];
  return { latest, rows, customers };
}
function custName(customers, id) {
  const c = customers.find(x => x.id == id);
  if (!c) return null;
  return /^ankle guy$/i.test(c.display_name) ? 'Ankle Guy' : c.display_name;
}
async function viewDays(date) {
  const { latest, rows, customers } = await loadDayMoves();
  if (date) return viewDayDetail(date, latest, rows, customers);
  setHead("Daily Estimates");
  const byDay = {};
  rows.forEach(m => {
    byDay[m.move_date] = byDay[m.move_date] || { r: 0, w: 0 };
    if (DAY_RETAIL_TYPES.includes(m.move_type)) byDay[m.move_date].r += +m.quantity_boxes;
    else if (DAY_WHOLESALE_TYPES.includes(m.move_type)) byDay[m.move_date].w += +m.quantity_boxes;
  });
  const days = Object.keys(byDay).sort().reverse();
  $app.innerHTML = `<h2>Daily Estimates</h2>
    <p class="muted">Days since the ${latest ? esc(monDay(latest)) : 'latest'} count, newest first. Tap a day.</p>
    ${days.map(d => `<button class="big alt" data-h="#/days/${d}">${esc(nice(d))}<small>Retail ${f2(byDay[d].r)} &middot; Wholesale ${f2(byDay[d].w)} &middot; Total ${f2(byDay[d].r + byDay[d].w)} boxes</small></button>`).join('')
      || `<p class="card">No daily estimates yet since the ${latest ? esc(monDay(latest)) : 'latest'} count.</p>`}`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
async function viewDayDetail(date, latest, rows, customers) {
  setHead("Daily Estimates");
  if (latest && date < latest) {
    $app.innerHTML = `<p class="card">That day is before the ${esc(monDay(latest))} count, so its daily moves are no longer kept.</p><p><button class="big alt" data-h="#/days">Daily Estimates</button></p>`;
    $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
    return;
  }
  const day = rows.filter(m => m.move_date === date);
  const ret = {}, wh = {}; const custs = {};
  day.forEach(m => {
    if (DAY_RETAIL_TYPES.includes(m.move_type)) addQty(ret, m.product_id, m.quantity_boxes);
    else if (DAY_WHOLESALE_TYPES.includes(m.move_type)) {
      addQty(wh, m.product_id, m.quantity_boxes);
      const n = custName(customers, m.customer_id);
      if (n) { custs[n] = custs[n] || 0; custs[n] += +m.quantity_boxes; }
    }
  });
  const groups = famGroups(S.allProducts);
  let tR = 0, tW = 0;
  const body = groups.map(g => {
    const gR = r2(g.items.reduce((a, p) => a + (ret[p.id] || 0), 0));
    const gW = r2(g.items.reduce((a, p) => a + (wh[p.id] || 0), 0));
    tR += gR; tW += gW;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(gR)}</td><td class="num">${f2(gW)}</td><td class="num">${f2(gR + gW)}</td></tr>` +
      g.items.map(p => {
        const r = r2(ret[p.id] || 0), w = r2(wh[p.id] || 0);
        return `<tr><td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td><td class="num">${r ? f2(r) : ''}</td><td class="num">${w ? f2(w) : ''}</td><td class="num"><b>${r2(r + w) ? f2(r + w) : ''}</b></td></tr>`;
      }).join('');
  }).join('');
  tR = r2(tR); tW = r2(tW);
  const names = Object.keys(custs).sort();
  $app.innerHTML = `
    <div class="card">
      <div class="muted">${esc(nice(date))}</div>
      <div style="font-size:30px;font-weight:700">${f2(tR + tW)} boxes</div>
      <div class="muted">Retail ${f2(tR)} &middot; Wholesale ${f2(tW)}</div>
    </div>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th><th>Retail</th><th>Wholesale</th><th>Total</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(tR)}</td><td class="num">${f2(tW)}</td><td class="num">${f2(tR + tW)}</td></tr>
    </tbody></table></div>
    <h3>Wholesale customers</h3>
    <div class="card">${names.map(n => `<div class="row"><span>${esc(n)}</span><b>${f2(custs[n])}</b></div>`).join('') || '<p class="muted">No wholesale that day.</p>'}</div>
    <p><button class="big alt" data-h="#/days">All days</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// One complete count date, all places together (opened from Past entries). Per-place view/edit stays reachable.
async function viewPastCount(date) {
  if (!date) return go('#/past');
  setHead(monDay(date) + ' count');
  const [counts, lines] = await Promise.all([
    q(sb.from('counts').select('count_date, location_id, counted_by').eq('count_date', date)),
    q(sb.from('count_line_boxes').select('location_id, product_id, decimal_boxes').eq('count_date', date)),
  ]);
  if (!counts.length) return go('#/past');
  const locs = S.locations.filter(l => l.active || counts.some(c => c.location_id === l.id)).slice().sort((a, b) => a.sort_order - b.sort_order);
  const cell = {}; const locTot = {}; let total = 0;
  lines.forEach(r => {
    cell[r.product_id] = cell[r.product_id] || {};
    cell[r.product_id][r.location_id] = (cell[r.product_id][r.location_id] || 0) + Number(r.decimal_boxes);
    locTot[r.location_id] = (locTot[r.location_id] || 0) + Number(r.decimal_boxes);
    total += Number(r.decimal_boxes);
  });
  total = r2(total);
  const groups = famGroups(S.allProducts);
  const body = groups.map(g => {
    const sums = locs.map(l => r2(g.items.reduce((a, p) => a + ((cell[p.id] || {})[l.id] || 0), 0)));
    const gsum = r2(sums.reduce((a, n) => a + n, 0));
    return `<tr class="fam"><td>${esc(g.fam)}</td>${sums.map(n => `<td class="num">${n ? f2(n) : ''}</td>`).join('')}<td class="num">${f2(gsum)}</td></tr>` +
      g.items.map(p => {
        const c = cell[p.id] || {};
        const row = locs.reduce((a, l) => a + (c[l.id] || 0), 0);
        return `<tr><td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td>${locs.map(l => `<td class="num">${c[l.id] ? f2(c[l.id]) : ''}</td>`).join('')}<td class="num"><b>${f2(row)}</b></td></tr>`;
      }).join('');
  }).join('');
  $app.innerHTML = `
    <div class="card">
      <div class="muted">${esc(nice(date))} &middot; complete count</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      ${locs.map(l => `<div class="row"><span>${esc(l.display_name)}</span><b>${counts.some(c => c.location_id === l.id) ? f2(locTot[l.id] || 0) : '&mdash;'}</b></div>`).join('')}
    </div>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th>${locs.map(l => `<th>${esc(l.display_name)}</th>`).join('')}<th>Total</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td>${locs.map(l => `<td class="num">${counts.some(c => c.location_id === l.id) ? f2(locTot[l.id] || 0) : '&mdash;'}</td>`).join('')}<td class="num">${f2(total)}</td></tr>
    </tbody></table></div>
    <p class="muted">Boxes in decimals: 1 box = 50 cartons (Slims 30). Read-only.</p>
    <h3>View or fix one place</h3>
    ${locs.filter(l => counts.some(c => c.location_id === l.id)).map(l => `<button class="big alt" data-h="#/counted/${l.id}/${date}">${esc(l.display_name)} &middot; ${f2(locTot[l.id] || 0)}</button>`).join('')}
    <p><button class="big alt" data-h="#/past">Past entries</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// ---------- places ----------
async function viewPlaces() {
  setHead('Storages');
  $app.innerHTML = `<h2>Storages</h2><p class="muted">Renaming or retiring a storage keeps all its past counts.</p>
    ${S.locations.map(l => `<div class="card"><div class="row"><b>${esc(l.display_name)}</b><span class="muted">${l.active ? 'In use' : 'Retired'}</span></div>
      <div class="chips"><button class="chip" data-r="${l.id}">Rename</button><button class="chip" data-a="${l.id}">${l.active ? 'Retire' : 'Use again'}</button></div></div>`).join('')}
    <button class="big" id="add">Add a place</button>`;
  $app.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
    const l = S.locations.find(x => x.id == b.dataset.r); const n = prompt('New name for ' + l.display_name, l.display_name);
    if (!n || n.trim() === l.display_name) return;
    try { await q(sb.from('locations').update({ display_name: n.trim() }).eq('id', l.id)); await loadRef(); viewPlaces(); } catch (e) { fail(e); }
  });
  $app.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    const l = S.locations.find(x => x.id == b.dataset.a);
    if (l.active && !confirm('Retire ' + l.display_name + '? It will no longer get a count page.')) return;
    try { await q(sb.from('locations').update({ active: !l.active }).eq('id', l.id)); await loadRef(); viewPlaces(); } catch (e) { fail(e); }
  });
  document.getElementById('add').onclick = async () => {
    const n = prompt('Name of the new place (e.g. Garage 2)'); if (!n || !n.trim()) return;
    const code = n.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_') + '_' + Date.now().toString(36).toUpperCase();
    const so = Math.max(0, ...S.locations.map(l => l.sort_order)) + 1;
    try { await q(sb.from('locations').insert({ code, display_name: n.trim(), sort_order: so })); await loadRef(); viewPlaces(); } catch (e) { fail(e); }
  };
}


// ---------- change password ----------
function viewPassword() {
  setHead('Change password');
  $app.innerHTML = `<h2>Change password</h2>
    <p class="muted">This changes the password for the person signed in now. Use at least 8 characters.</p>
    <p><label for="new-password">New password</label><input type="password" id="new-password" autocomplete="new-password"></p>
    <p><label for="confirm-password">Type it again</label><input type="password" id="confirm-password" autocomplete="new-password"></p>
    <button class="big" id="save-password">Save password</button>
    <p id="pw-msg"></p>`;
  document.getElementById('save-password').onclick = async () => {
    const a = document.getElementById('new-password').value;
    const b = document.getElementById('confirm-password').value;
    const msg = document.getElementById('pw-msg');
    msg.className = ''; msg.textContent = '';
    if (a.length < 8) { msg.className = 'err'; msg.textContent = 'Use at least 8 characters.'; return; }
    if (a !== b) { msg.className = 'err'; msg.textContent = 'Those two passwords did not match. Type them again.'; return; }
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) { msg.className = 'err'; msg.textContent = error.message || 'The password could not be saved.'; return; }
    document.getElementById('new-password').value = '';
    document.getElementById('confirm-password').value = '';
    msg.textContent = 'Password saved';
  };
}

// ---------- router ----------

// ---------- Deliveries (Walker approved Dec 7 2026, t1959u) ----------
// Deliveries are the restock_in rows in movements (restocks / reloads). The DB type is unchanged.
// One delivery = the per-product rows that share a date and a delivery group.
// Optional details (group, source note, cost, amount paid) use additive columns from
// supabase/migrations/009_delivery_details.sql when they exist. Until then they are kept in a hidden
// marker at the end of movements.note, and the optional start date is kept on this device.
const DELIVERY_META_RE = /\s*\[\[delivery(?: ([^\]]*))?\]\]\s*$/;
let deliveryCols = null;      // true when movements has delivery_group/source_note/cost/amount_paid
let settingsTable = null;     // true when app_settings exists
const missingThing = e => /does not exist|schema cache|PGRST20[0-9]|42703/i.test((e && (e.message || '')) + ' ' + (e && (e.code || '')));

async function detectDeliveryStorage() {
  if (deliveryCols === null) {
    try { await q(sb.from('movements').select('delivery_group, source_note, cost, amount_paid').limit(1)); deliveryCols = true; }
    catch (e) { if (missingThing(e)) deliveryCols = false; else throw e; }
  }
  if (settingsTable === null) {
    try { await q(sb.from('app_settings').select('key').limit(1)); settingsTable = true; }
    catch (e) { if (missingThing(e)) settingsTable = false; else throw e; }
  }
}
function parseDeliveryMeta(note) {
  const s = String(note || '');
  const m = s.match(DELIVERY_META_RE);
  const meta = {};
  if (m && m[1]) {
    m[1].split('|').forEach(part => {
      const i = part.indexOf('='); if (i < 0) return;
      const k = part.slice(0, i).trim();
      try { meta[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { meta[k] = part.slice(i + 1).trim(); }
    });
  }
  return { note: m ? s.slice(0, m.index) : s, meta };
}
function buildDeliveryNote(note, meta) {
  const parts = Object.keys(meta).filter(k => meta[k] !== '' && meta[k] !== null && meta[k] !== undefined)
    .map(k => `${k}=${encodeURIComponent(String(meta[k]))}`);
  const base = String(note || '').trim();
  return parts.length ? (base ? base + '\n' : '') + `[[delivery ${parts.join(' | ')}]]` : (base || null);
}
const deliverySelect = () => 'id, move_date, product_id, quantity_boxes, location_id, source, note' + (deliveryCols ? ', delivery_group, source_note, cost, amount_paid' : '');
async function loadDeliveryRows() {
  await detectDeliveryStorage();
  const rows = await q(sb.from('movements').select(deliverySelect()).eq('move_type', 'restock_in').order('move_date', { ascending: false }).order('id'));
  return rows.map(r => {
    const { note, meta } = parseDeliveryMeta(r.note);
    const pick = (col, key) => (deliveryCols && r[col] !== null && r[col] !== undefined && r[col] !== '') ? r[col] : (meta[key] ?? '');
    return {
      id: r.id, date: r.move_date, product_id: r.product_id, boxes: Number(r.quantity_boxes), location_id: r.location_id,
      source: r.source, rawNote: r.note, note,
      group: String(pick('delivery_group', 'g') || ''),
      sourceNote: String(pick('source_note', 'src') || ''),
      cost: pick('cost', 'cost'), paid: pick('amount_paid', 'paid'),
    };
  });
}
// Group rows into deliveries. Rows without a group marker (older rows) are grouped by date + note + location.
function groupDeliveries(rows) {
  const map = new Map();
  rows.forEach(r => {
    const key = r.group ? 'g:' + r.group : 'n:' + r.date + '|' + (r.location_id ?? '') + '|' + r.note;
    if (!map.has(key)) map.set(key, { key: 'id' + r.id, group: r.group, date: r.date, location_id: r.location_id, note: r.note, sourceNote: r.sourceNote, lines: [] });
    const d = map.get(key);
    d.lines.push(r);
    if (!d.sourceNote && r.sourceNote) d.sourceNote = r.sourceNote;
  });
  const list = [...map.values()];
  list.forEach(d => {
    d.total = r2(d.lines.reduce((a, l) => a + l.boxes, 0));
    const costs = d.lines.filter(l => l.cost !== '' && l.cost !== null).map(l => Number(l.cost));
    const paids = d.lines.filter(l => l.paid !== '' && l.paid !== null).map(l => Number(l.paid));
    d.cost = costs.length ? r2(costs.reduce((a, n) => a + n, 0)) : null;
    d.paid = paids.length ? r2(paids.reduce((a, n) => a + n, 0)) : null;
  });
  list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return list;
}
const deliveryKeyParam = key => encodeURIComponent(key);
function newDeliveryGroup() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
const productName = id => (productById(id) || {}).display_name || ('Product ' + id);

// Write one delivery (list of product lines). existing = rows of the delivery being edited (replaced), or [].
async function saveDelivery(head, lines, existing) {
  await detectDeliveryStorage();
  const group = (existing.find(r => r.group) || {}).group || newDeliveryGroup();
  const meta = {};
  if (!deliveryCols) { meta.g = group; if (head.sourceNote) meta.src = head.sourceNote; }
  const rows = lines.map(l => {
    const m = { ...meta };
    if (!deliveryCols) { if (l.cost !== '') m.cost = l.cost; if (l.paid !== '') m.paid = l.paid; }
    const row = {
      move_date: head.date, product_id: l.product_id, move_type: 'restock_in', quantity_boxes: l.boxes, stock_delta: l.boxes,
      location_id: l.location_id ?? head.location_id ?? null, source: l.source || 'delivery', note: buildDeliveryNote(head.note, m),
    };
    if (deliveryCols) {
      row.delivery_group = group; row.source_note = head.sourceNote || null;
      row.cost = l.cost === '' ? null : Number(l.cost); row.amount_paid = l.paid === '' ? null : Number(l.paid);
    }
    return row;
  });
  // Keep the original source of edited older rows when the whole delivery is re-saved? No: rows are re-inserted.
  const inserted = await q(sb.from('movements').insert(rows).select('id'));
  if (existing.length) {
    try { await q(sb.from('movements').delete().in('id', existing.map(r => r.id))); }
    catch (e) {
      // roll back the new rows so the delivery is not doubled
      try { await q(sb.from('movements').delete().in('id', inserted.map(r => r.id))); } catch (e2) { /* ignore */ }
      throw e;
    }
  }
  return inserted.length;
}

async function viewDeliveries(sub, key, from) {
  if (sub === 'new') return viewDeliveryEdit(null);
  if (sub === 'view') return viewDeliveryRead(decodeURIComponent(key || ''), from);
  if (sub === 'edit') return viewDeliveryEdit(decodeURIComponent(key || ''), from);
  if (sub === 'import') return viewDeliveryImport();
  setHead('Delivery History');
  const rows = await loadDeliveryRows();
  const list = groupDeliveries(rows);
  const total = r2(list.reduce((a, d) => a + d.total, 0));
  const start = await getStartDate();
  $app.innerHTML = `<h2>Delivery History</h2>
    <p class="muted">Every delivery saved in the app, newest first. Tap one to see it.</p>
    <div class="card"><div class="row"><span>All deliveries</span><b>${f2(total)} boxes</b></div><div class="row"><span>Deliveries</span><b>${list.length}</b></div></div>
    <button class="big" data-h="#/deliveries/new">Add a delivery</button>
    <button class="big alt" data-h="#/deliveries/import">Paste / CSV import</button>
    <button class="big alt" id="export">Download CSV (for Google Sheets)</button>
    ${list.map(d => `<button class="big alt" data-h="#/deliveries/view/${deliveryKeyParam(d.key)}">${esc(nice(d.date))} &middot; ${f2(d.total)} boxes
        <small>${esc(d.lines.map(l => `${f2(l.boxes)} ${productName(l.product_id)}`).join(', '))}</small>
        ${shortSourceLabel(d) ? `<small>${esc(shortSourceLabel(d))}</small>` : ''}</button>`).join('')
      || '<p class="muted">No deliveries yet.</p>'}
    <h3>Start date for "Since the start"</h3>
    <div class="card">
      <p class="muted">Optional. Blank = from the very beginning (opening stock 0).${settingsTable ? '' : ' Saved on this device only until the settings table is added.'}</p>
      <input type="date" id="start-date" value="${esc(start || '')}">
      <p><button class="chip" id="save-start">Save start date</button> <button class="chip" id="clear-start">Clear</button></p>
    </div>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('export').onclick = () => exportDeliveriesCsv(rows);
  document.getElementById('save-start').onclick = async () => { await setStartDate(document.getElementById('start-date').value || ''); toast('Start date saved'); };
  document.getElementById('clear-start').onclick = async () => { await setStartDate(''); document.getElementById('start-date').value = ''; toast('Start date cleared'); };
}
// Short source label for the Delivery History list (Walker, Dec 7 2026, t1964u): the source note if set,
// otherwise "Found product" when the stored note starts with "Found product reload". Never the long note.
// Display only: stored note text is not changed.
function shortSourceLabel(d) {
  if (d.sourceNote) return d.sourceNote;
  if (/^found product reload/i.test(String(d.note || '').trim())) return 'Found product';
  return '';
}
function shortNote(n) { const s = String(n || '').replace(/\s+/g, ' '); return s.length > 90 ? s.slice(0, 88) + '…' : s; }

// Start date setting
async function getStartDate() {
  await detectDeliveryStorage();
  if (settingsTable) {
    const r = (await q(sb.from('app_settings').select('value').eq('key', 'deliveries_start_date')))[0];
    return (r && r.value) || '';
  }
  try { return localStorage.getItem('deliveries_start_date') || ''; } catch (e) { return ''; }
}
async function setStartDate(v) {
  await detectDeliveryStorage();
  if (settingsTable) { await q(sb.from('app_settings').upsert({ key: 'deliveries_start_date', value: v || null })); return; }
  try { if (v) localStorage.setItem('deliveries_start_date', v); else localStorage.removeItem('deliveries_start_date'); } catch (e) { /* ignore */ }
}

function csvCell(v) { const s = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function exportDeliveriesCsv(rows) {
  const sorted = rows.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  const head = ['date', 'product', 'boxes', 'location', 'source note', 'note', 'cost', 'amount paid'];
  const lines = [head.join(',')].concat(sorted.map(r => [r.date, productName(r.product_id), f2(r.boxes), '', r.sourceNote, r.note, r.cost === '' ? '' : r.cost, r.paid === '' ? '' : r.paid].map(csvCell).join(',')));
  const blob = new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'deliveries.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Read-only delivery view (Walker, Dec 7 2026, t1967u): styled like the Current count page.
// Only products with boxes > 0, grouped by category with category totals and an overall total. No notes, no inputs,
// no delete/save. Bottom: Edit (opens the edit form) + Back.
async function viewDeliveryRead(key, from) {
  const suffix = from === 'past' ? '/past' : '';
  const backHash = from === 'past' ? '#/past' : '#/deliveries';
  const backLabel = from === 'past' ? 'Past entries' : 'Back to Delivery History';
  setHead('Delivery History');
  const rows = await loadDeliveryRows();
  const d = groupDeliveries(rows).find(x => x.key === key);
  if (!d) { toast('That delivery was not found.'); return go(backHash); }
  const qty = {};
  d.lines.forEach(l => { qty[l.product_id] = (qty[l.product_id] || 0) + l.boxes; });
  const items = S.allProducts.filter(p => r2(qty[p.id] || 0) > 0);
  // products not in the product list (shouldn't happen) still counted in the total
  const known = new Set(items.map(p => p.id));
  let total = 0;
  const body = famGroups(items).map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    total += sum;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  Object.keys(qty).forEach(id => { if (![...known].some(k => String(k) === String(id))) total += Number(qty[id]); });
  total = r2(total);
  const src = shortSourceLabel(d);
  $app.innerHTML = `
    <div class="card">
      <div class="muted">Delivery</div>
      <div style="font-size:24px;font-weight:700">${esc(nice(d.date))}</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      ${src ? `<div class="muted">${esc(src)}</div>` : ''}
    </div>
    <table class="grid plain"><thead><tr><th>Product</th><th>Boxes</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(total)}</td></tr>
    </tbody></table>
    <p class="muted">Read-only. Tap Edit to change this delivery.</p>
    <p><button class="big" data-h="#/deliveries/edit/${deliveryKeyParam(d.key)}${suffix}">Edit</button></p>
    <p><button class="big alt" data-h="${backHash}">${backLabel}</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// Add / edit one delivery
async function viewDeliveryEdit(key, from) {
  // Opened from Past entries (Walker approved Dec 7 2026): back / after save / after delete returns to Past entries.
  const backHash = from === 'past' ? '#/past' : '#/deliveries';
  const backLabel = from === 'past' ? 'Past entries' : 'Back to Delivery History';
  const suffix = from === 'past' ? '/past' : '';
  setHead('Delivery History');
  const rows = await loadDeliveryRows();
  const d = key ? groupDeliveries(rows).find(x => x.key === key) : null;
  // Editing an existing delivery: the Back button returns to its read-only view (t1967u). After save / delete: back to the list. New delivery: back to the list.
  const editBackHash = d ? `#/deliveries/view/${deliveryKeyParam(d.key)}${suffix}` : backHash;
  const editBackLabel = d ? 'Back to delivery' : backLabel;
  if (key && !d) { toast('That delivery was not found.'); return go(backHash); }
  const vals = {}; const extra = {};
  if (d) d.lines.forEach(l => { vals[l.product_id] = (vals[l.product_id] || 0) + l.boxes; extra[l.product_id] = { cost: l.cost, paid: l.paid }; });
  const date = d ? d.date : today();
  $app.innerHTML = `<h2>${d ? 'Edit delivery' : 'Add a delivery'}</h2>
    <p class="muted">Date of the delivery (any past date)</p>
    <input type="date" id="dl-date" value="${esc(date)}">
    <p class="muted">Source note (optional, e.g. Habeeb's notes, Main's records)</p>
    <p><input type="text" id="dl-src" value="${esc(d ? d.sourceNote : '')}" placeholder="Where this info came from"></p>
    <p class="muted">Boxes per product. Cost and amount paid are optional, per product line.</p>
    <table class="grid"><thead><tr><th>Product</th><th>Boxes</th><th>Cost</th><th>Paid</th></tr></thead><tbody>
    ${famGroups(S.allProducts.filter(p => p.active || vals[p.id])).map(g => `<tr class="fam"><td colspan="4">${esc(g.fam)}</td></tr>` + g.items.map(p => `<tr>
      <td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td>
      <td class="num"><input data-p="${p.id}" data-k="b" inputmode="decimal" value="${vals[p.id] ? esc(r2(vals[p.id])) : ''}" aria-label="${esc(p.display_name)} boxes"></td>
      <td class="num"><input data-p="${p.id}" data-k="cost" inputmode="decimal" value="${extra[p.id] && extra[p.id].cost !== '' ? esc(extra[p.id].cost) : ''}" aria-label="${esc(p.display_name)} cost"></td>
      <td class="num"><input data-p="${p.id}" data-k="paid" inputmode="decimal" value="${extra[p.id] && extra[p.id].paid !== '' ? esc(extra[p.id].paid) : ''}" aria-label="${esc(p.display_name)} paid"></td></tr>`).join('')).join('')}
    </tbody></table>
    ${d ? `<p style="margin-top:24px"><button class="big danger" id="dl-del">Delete this delivery</button></p>` : ''}
    <p><button class="big alt" data-h="${editBackHash}">${editBackLabel}</button></p>
    <div style="height:90px"></div>
    <div class="savebar"><div class="tot" id="dl-tot"></div><button id="dl-save">Save delivery</button></div>`;
  const readLines = () => {
    const m = {}; let bad = null;
    $app.querySelectorAll('.grid input').forEach(el => {
      const n = numVal(el); if (isNaN(n)) { bad = bad || el; return; }
      m[el.dataset.p] = m[el.dataset.p] || { b: 0, cost: '', paid: '' };
      if (el.dataset.k === 'b') m[el.dataset.p].b = n; else if ((el.value || '').trim() !== '') m[el.dataset.p][el.dataset.k] = n;
    });
    const lines = Object.keys(m).filter(pid => m[pid].b > 0).map(pid => ({ product_id: +pid, boxes: r2(m[pid].b), cost: m[pid].cost, paid: m[pid].paid }));
    const orphan = Object.keys(m).filter(pid => !(m[pid].b > 0) && (m[pid].cost !== '' || m[pid].paid !== ''));
    return { lines, bad, orphan };
  };
  const upd = () => { const { lines } = readLines(); document.getElementById('dl-tot').innerHTML = `<b>${f2(lines.reduce((a, l) => a + l.boxes, 0))}</b> boxes`; };
  $app.querySelectorAll('.grid input').forEach(el => el.oninput = upd); upd();
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('dl-save').onclick = async () => {
    const { lines, bad, orphan } = readLines();
    if (bad) { bad.focus(); return toast('Check that number (no minus).'); }
    const dt = document.getElementById('dl-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    if (!lines.length) return toast('Type boxes for at least one product.');
    if (orphan.length) return toast('A cost or paid amount is typed on a product with no boxes.');
    if (d && !confirm(`Replace this delivery (${nice(d.date)}, ${f2(d.total)} boxes) with the new values?`)) return;
    // The notes field was removed from the edit form (Walker, Dec 7 2026, t1967u): keep the stored note exactly as it is.
    const head = { date: dt, location_id: null, sourceNote: document.getElementById('dl-src').value.trim(), note: d ? (d.lines[0].rawNote ?? d.note ?? '') : '' };
    // keep each product line's original source (seed / app / delivery) and stored location when editing (t1966u: never change stored locations)
    lines.forEach(l => { const o = d && d.lines.find(x => x.product_id === l.product_id); if (o) { l.source = o.source; l.location_id = o.location_id ?? null; } });
    try {
      document.getElementById('dl-save').disabled = true;
      await saveDelivery(head, lines, d ? d.lines : []);
      toast(d ? 'Delivery updated' : 'Delivery saved'); go(backHash);
    } catch (e) { fail(e); document.getElementById('dl-save').disabled = false; }
  };
  const del = document.getElementById('dl-del');
  if (del) del.onclick = async () => {
    if (!confirm(`Delete this delivery (${nice(d.date)}, ${f2(d.total)} boxes)? This cannot be undone.`)) return;
    try { await q(sb.from('movements').delete().in('id', d.lines.map(l => l.id)).eq('move_type', 'restock_in')); toast('Delivery deleted'); go(backHash); } catch (e) { fail(e); }
  };
}

// ---------- bulk paste / CSV import ----------
const normName = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const PRODUCT_ALIASES = {
  'brown cf': 'CF - Brown', 'the brown cf': 'CF - Brown', 'canadian cf': 'CF - Brown',
  'brown cl': 'CL - Brown', 'the brown cl': 'CL - Brown', 'canadian cl': 'CL - Brown',
  'dumont': 'dM Original', 'dumont original': 'dM Original', 'dm': 'dM Original',
  'playfair menthol': 'PFM', 'playfair full': 'PFF', 'playfair light': 'PFL',
  'rolled gold light': 'RGL', 'rolled gold full': 'RGF', 'goose blue': 'GB', 'goose red': 'GR',
  'discount': 'Discount Lights',
};
function findProduct(name) {
  const n = normName(name); if (!n) return null;
  const all = S.allProducts;
  let p = all.find(x => normName(x.display_name) === n) || all.find(x => normName(x.code) === n);
  if (!p) { const aliasKey = Object.keys(PRODUCT_ALIASES).find(k => normName(k) === n); if (aliasKey) p = all.find(x => x.display_name === PRODUCT_ALIASES[aliasKey]); }
  return p || null;
}
function findLocation(name) {
  const n = normName(name); if (!n) return { id: null };
  const l = S.locations.find(x => normName(x.display_name) === n || normName(x.code) === n);
  return l ? { id: l.id } : { error: true };
}
function parseDelimited(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n').replace(/^\ufeff/, '');
  const first = t.split('\n').find(l => l.trim()) || '';
  const delim = (first.match(/\t/g) || []).length >= (first.match(/,/g) || []).length && first.includes('\t') ? '\t' : ',';
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
function parseDeliveryDate(s) {
  const t = String(s || '').trim().replace(/^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\.?,?\s+/i, '');
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3] || '2026'}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return null;
}
const IMPORT_COLS = { date: ['date'], product: ['product', 'item'], boxes: ['boxes', 'quantity', 'qty'], location: ['location', 'place'], note: ['note', 'notes'], source: ['source', 'source note'], cost: ['cost'], paid: ['paid', 'amount paid', 'paid amount'] };
function mapHeader(cells) {
  const map = {};
  cells.forEach((c, i) => {
    const n = normName(c);
    Object.keys(IMPORT_COLS).forEach(k => { if (IMPORT_COLS[k].includes(n) && !(k in map)) map[k] = i; });
  });
  return ('date' in map && 'product' in map && 'boxes' in map) ? map : null;
}
function validateImport(text) {
  const raw = parseDelimited(text);
  if (!raw.length) return { rows: [], errors: ['Nothing pasted.'] };
  let map = mapHeader(raw[0]); let body = raw;
  if (map) body = raw.slice(1); else map = { date: 0, product: 1, boxes: 2, note: 3, cost: 4, paid: 5 };   // no header: new order without location (t1966u)
  const out = []; const errors = [];
  body.forEach((cells, idx) => {
    const get = k => (k in map && cells[map[k]] !== undefined) ? String(cells[map[k]]).trim() : '';
    const line = idx + (body === raw ? 1 : 2);
    const r = { line, dateText: get('date'), productText: get('product'), boxesText: get('boxes'), locationText: get('location'), note: get('note'), sourceNote: get('source'), costText: get('cost').replace(/[$,]/g, ''), paidText: get('paid').replace(/[$,]/g, ''), problems: [] };
    r.date = parseDeliveryDate(r.dateText); if (!r.date) r.problems.push(`bad date "${r.dateText}"`);
    const p = findProduct(r.productText); if (p) r.product_id = p.id; else r.problems.push(`unknown product "${r.productText}"`);
    const b = Number(r.boxesText); if (r.boxesText === '' || !isFinite(b) || b <= 0) r.problems.push(`bad boxes "${r.boxesText}"`); else r.boxes = r2(b);
    r.location_id = null;   // deliveries have no location (t1966u); a location column in the paste is ignored
    for (const k of ['cost', 'paid']) { const v = r[k + 'Text']; if (v !== '') { const n = Number(v); if (!isFinite(n) || n < 0) r.problems.push(`bad ${k} "${v}"`); else r[k] = r2(n); } else r[k] = ''; }
    if (r.problems.length) errors.push(`Line ${line}: ${r.problems.join(', ')}`);
    out.push(r);
  });
  return { rows: out, errors };
}
async function viewDeliveryImport() {
  setHead('Delivery History');
  $app.innerHTML = `<h2>Paste / CSV import</h2>
    <p class="muted">Paste rows from a sheet or CSV. Columns: date, product, boxes, note, cost, paid (a header row is optional; "source" or "source note" is also read; an old "location" column is ignored). Dates like 2026-11-27 or Nov 27. Nothing is saved until you confirm.</p>
    <textarea id="imp-text" rows="8" style="width:100%" placeholder="date,product,boxes,note,cost,paid&#10;2026-11-15,CO,20,,,"></textarea>
    <p><input type="file" id="imp-file" accept=".csv,text/csv,text/plain"></p>
    <button class="big alt" id="imp-preview">Preview</button>
    <div id="imp-out"></div>
    <p><button class="big alt" data-h="#/deliveries">Back to Delivery History</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('imp-file').onchange = async e => { const f = e.target.files[0]; if (f) document.getElementById('imp-text').value = await f.text(); };
  document.getElementById('imp-preview').onclick = () => {
    const { rows, errors } = validateImport(document.getElementById('imp-text').value);
    const ok = rows.filter(r => !r.problems.length);
    const total = r2(ok.reduce((a, r) => a + r.boxes, 0));
    document.getElementById('imp-out').innerHTML = `
      ${errors.length ? `<div class="card err"><b>${errors.length} line(s) with problems. Fix them and preview again. Nothing will be saved.</b><br>${errors.map(esc).join('<br>')}</div>` : ''}
      <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Line</th><th>Date</th><th>Product</th><th>Boxes</th><th>Source</th><th>Cost</th><th>Paid</th></tr></thead><tbody>
      ${rows.map(r => `<tr${r.problems.length ? ' class="bad"' : ''}><td>${r.line}</td><td>${esc(r.date || r.dateText)}</td><td>${esc(r.product_id ? productName(r.product_id) : r.productText)}</td><td class="num">${r.boxes !== undefined ? f2(r.boxes) : esc(r.boxesText)}</td><td>${esc(r.sourceNote)}</td><td class="num">${r.cost !== '' ? money(r.cost) : ''}</td><td class="num">${r.paid !== '' ? money(r.paid) : ''}</td></tr>`).join('')}
      <tr class="total"><td colspan="3">Good lines: ${ok.length}</td><td class="num">${f2(total)}</td><td colspan="3"></td></tr>
      </tbody></table></div>
      ${!errors.length && ok.length ? `<button class="big" id="imp-save">Save ${ok.length} line(s) as deliveries</button>` : ''}`;
    const sv = document.getElementById('imp-save');
    if (sv) sv.onclick = async () => {
      if (!confirm(`Save ${ok.length} line(s), ${f2(total)} boxes, as deliveries?`)) return;
      try {
        sv.disabled = true;
        // one delivery per date + note + source
        const groups = new Map();
        ok.forEach(r => { const k = [r.date, r.note, r.sourceNote].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
        let n = 0;
        for (const lines of groups.values()) {
          const h = lines[0];
          n += await saveDelivery({ date: h.date, location_id: null, note: h.note, sourceNote: h.sourceNote }, lines.map(r => ({ product_id: r.product_id, boxes: r.boxes, cost: r.cost, paid: r.paid })), []);
        }
        toast(`Saved ${n} delivery line(s)`); go('#/deliveries');
      } catch (e) { fail(e); sv.disabled = false; }
    };
  };
}

// ---------- Since the start (on Boxes moved) ----------
async function viewSinceStart() {
  setHead('Boxes moved');
  const data = await loadMovedData();
  const cycles = buildCycles(data.comp);
  const latestCount = cycles.length ? cycles[0].start : null;
  const current = currentFigure(data.estimates, data.counted, latestCount);
  const rows = await loadDeliveryRows();
  const start = await getStartDate();
  const del = {};
  rows.filter(r => !start || r.date >= start).forEach(r => addQty(del, r.product_id, r.boxes));
  const ids = new Set([...Object.keys(del), ...Object.keys(current.qty)]);
  const qty = {}, dl = {}, oh = {};
  ids.forEach(id => { dl[id] = Number(del[id] || 0); oh[id] = Number(current.qty[id] || 0); qty[id] = dl[id] - oh[id]; });
  const groups = famGroups(S.allProducts);
  let tD = 0, tO = 0;
  const body = groups.map(g => {
    const gD = r2(g.items.reduce((a, p) => a + (dl[p.id] || 0), 0));
    const gO = r2(g.items.reduce((a, p) => a + (oh[p.id] || 0), 0));
    tD += gD; tO += gO;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(gD)}</td><td class="num">${f2(gO)}</td><td class="num">${f2(gD - gO)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}${p.active ? '' : ' <span class="muted">(retired)</span>'}</td><td class="num">${dl[p.id] ? f2(dl[p.id]) : ''}</td><td class="num">${oh[p.id] ? f2(oh[p.id]) : ''}</td><td class="num"><b>${r2((dl[p.id] || 0) - (oh[p.id] || 0)) ? f2((dl[p.id] || 0) - (oh[p.id] || 0)) : ''}</b></td></tr>`).join('');
  }).join('');
  tD = r2(tD); tO = r2(tO);
  $app.innerHTML = `
    <div class="card">
      <div class="muted">Since the start${start ? ' (' + esc(monDay(start)) + ')' : ''} &middot; opening stock 0</div>
      <div style="font-size:30px;font-weight:700">${f2(tD - tO)} boxes</div>
      <div class="muted">All deliveries ${f2(tD)} &minus; on hand now ${f2(tO)} (the Current count figure)</div>
      <p class="err" style="margin-bottom:0"><b>Incomplete until delivery history is backfilled.</b></p>
    </div>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th><th>Deliveries</th><th>On hand now</th><th>Boxes moved</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(tD)}</td><td class="num">${f2(tO)}</td><td class="num">${f2(tD - tO)}</td></tr>
    </tbody></table></div>
    <p class="muted">Counts are checkpoints. Read-only.</p>
    <p><button class="big alt" data-h="#/deliveries">Delivery History</button></p>
    <p><button class="big alt" data-h="#/moved">Back to All Cycles</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
async function sinceStartTotal() {
  const data = await loadMovedData();
  const cycles = buildCycles(data.comp);
  const current = currentFigure(data.estimates, data.counted, cycles.length ? cycles[0].start : null);
  const rows = await loadDeliveryRows();
  const start = await getStartDate();
  const d = rows.filter(r => !start || r.date >= start).reduce((a, r) => a + r.boxes, 0);
  const o = Object.values(current.qty).reduce((a, n) => a + Number(n || 0), 0);
  return r2(d - o);
}

async function route() {
  routeHash = location.hash || '#/';
  if (!S.user) return viewLogin();
  const [, page, a, b] = (location.hash || '#/').split('/');
  const parts = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  try {
    // Product display names (and the rest of the reference lists) can change on the server
    // while the app stays open; always reload them before drawing a page.
    try { await loadRef(); } catch (e) { fail(e); }
    if (page === 'counted') await viewCounted(a, b);
    else if (page === 'count') await viewCount(a, b);
    else if (page === 'restock') await viewRestock(a, b);
    else if (page === 'summary') await viewSummary(a);
    else if (page === 'estimates') { location.replace(location.pathname + location.search + '#/days' + (a ? '/' + a : '')); return; }   // old Daily estimates page removed (Dec 7 2026); renamed page is #/days
    else if (page === 'current') await viewCurrent();
    else if (page === 'value') await viewValue();
    else if (page === 'moved') await viewMoved(a);
    else if (page === 'past') await viewPast();
    else if (page === 'pastcount') await viewPastCount(a);
    else if (page === 'days') await viewDays(a);
    else if (page === 'deliveries') await viewDeliveries(a, b, parts[4]);
    else if (page === 'places') await viewPlaces();
    else if (page === 'password') viewPassword();
    else await viewHome();
  } catch (e) { fail(e); $app.innerHTML = `<p class="err">Could not load this page.</p><button class="big" onclick="location.reload()">Try again</button>`; }
}
async function start() {
  const { data } = await sb.auth.getSession();
  S.user = data.session?.user || null;
  if (!S.user) return viewLogin();
  route();
}
window.addEventListener('hashchange', () => {
  if (revertingHash) { revertingHash = false; return; }
  if (leaveGuard && !leaveGuard()) {
    revertingHash = true;
    location.hash = routeHash;
    return;
  }
  leaveGuard = null;
  routeHash = location.hash || '#/';
  route();
});
sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_OUT') { S.user = null; viewLogin(); } });
start();

// Reload a stale Home Screen / cached copy when a new deploy is out.
// Future deploys must bump APP_VERSION, version.json, and the ?v= in index.html together.
async function checkAppVersion() {
  try {
    const r = await fetch('version.json?t=' + Date.now() + '-' + Math.random(), { cache: 'no-store' });
    if (!r.ok) return;
    const newV = (await r.json()).v;
    if (!newV || newV === APP_VERSION) return;
    if (sessionStorage.getItem('reloadedForVersion') === newV) return;
    sessionStorage.setItem('reloadedForVersion', newV);
    location.replace(location.pathname + '?v=' + encodeURIComponent(newV) + location.hash);
  } catch (e) { /* ignore; keep the loaded copy */ }
}
function isHomeHash() {
  const h = location.hash;
  return !h || h === '#' || h === '#/';
}
let lastHomeRefresh = 0;
async function refreshHomeIfForeground() {
  if (!S.user) return;
  if (!isHomeHash()) return;
  const now = Date.now();
  if (now - lastHomeRefresh < 500) return;
  try { await viewHome(); } catch (e) { fail(e); }
}
function onComeToFront() {
  checkAppVersion();
  refreshHomeIfForeground();
}
checkAppVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onComeToFront(); });
window.addEventListener('pageshow', onComeToFront);
