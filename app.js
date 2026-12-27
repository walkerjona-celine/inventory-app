/* Inventory app, stage 1. Plain JS, no build step. */
const APP_VERSION = 'v20261227c';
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
function hideToast() {
  const t = document.getElementById('toast');
  if (!t) return;
  clearTimeout(t._h);
  t._h = 0;
  t.hidden = true;
}
function bindToastTap() {
  const t = document.getElementById('toast');
  if (!t || t._tapDismiss) return;
  t._tapDismiss = true;
  t.addEventListener('click', hideToast);
}
function toast(msg, ms = 5000) {
  const t = document.getElementById('toast');
  if (!t) return;
  bindToastTap();
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(hideToast, ms);
  if (window.WarningHorn) {
    try { WarningHorn.playIfFailedSave(msg); } catch (e) { /* the toast still shows */ }
  }
}
function setHead(title, home = true) { document.getElementById('title').textContent = title; document.getElementById('homeBtn').hidden = !home; document.getElementById('who').textContent = S.name; }
let leaveGuard = null;
let revertingHash = false;
let routeHash = location.hash || '#/';
const LAST_VIEW_KEY = 'depot.lastView';
const LAST_DSP_TAB_KEY = 'depot.dsp.tab';
function isBlankAppHash(hash) {
  if (window.DspLogic && DspLogic.isBlankAppHash) return DspLogic.isBlankAppHash(hash);
  const h = String(hash || '');
  return !h || h === '#' || h === '#/';
}
function normalizeAppHash(hash) {
  if (window.DspLogic && DspLogic.normalizeAppHash) return DspLogic.normalizeAppHash(hash);
  let h = String(hash || '').trim();
  if (!h || h === '#' || h === '#/') return '#/';
  if (h.charAt(0) !== '#') h = '#' + h;
  if (h === '#dispatch' || h.indexOf('#dispatch/') === 0) h = '#/' + h.slice(1);
  return h;
}
function dispatchTabFromHash(hash) {
  if (window.DspLogic && DspLogic.dispatchTabFromHash) return DspLogic.dispatchTabFromHash(hash);
  const parts = normalizeAppHash(hash).replace(/^#\/?/, '').split('/');
  if (parts[0] !== 'dispatch') return '';
  const tab = String(parts[1] || '').split('?')[0];
  return ['feed', 'map', 'customers', 'meets'].indexOf(tab) >= 0 ? tab : '';
}
function hashForDispatchTab(tab) {
  if (window.DspLogic && DspLogic.hashForDispatchTab) return DspLogic.hashForDispatchTab(tab);
  const id = tab === 'import' ? 'customers' : String(tab || 'feed');
  if (!id || id === 'feed' || ['map', 'customers', 'meets'].indexOf(id) < 0) return '#/dispatch';
  return '#/dispatch/' + id;
}
function readSavedView() {
  try { return normalizeAppHash(localStorage.getItem(LAST_VIEW_KEY) || ''); } catch (e) { return '#/'; }
}
function persistViewStorage(hash, tab) {
  const next = normalizeAppHash(hash);
  try {
    localStorage.setItem(LAST_VIEW_KEY, next);
    if (next.indexOf('#/dispatch') === 0) {
      const keepTab = tab || dispatchTabFromHash(next) || localStorage.getItem(LAST_DSP_TAB_KEY) || 'feed';
      localStorage.setItem(LAST_DSP_TAB_KEY, keepTab === 'import' ? 'customers' : keepTab);
    }
  } catch (e) { /* private mode still keeps the hash for this open */ }
  return next;
}
function persistViewHash(hash, tab) {
  const next = persistViewStorage(hash, tab);
  const want = next === '#/' ? '' : next;
  const have = location.hash || '';
  if ((want || '') !== have && !(next === '#/' && isBlankAppHash(have))) {
    history.replaceState(null, '', location.pathname + location.search + want);
  }
  routeHash = next;
  return next;
}
function persistDispatchTab(tab) {
  const hash = hashForDispatchTab(tab);
  return persistViewHash(hash, tab === 'import' ? 'customers' : (tab || 'feed'));
}
function restoreLastViewHash() {
  const current = location.hash || '';
  let saved = '#/';
  try { saved = localStorage.getItem(LAST_VIEW_KEY) || ''; } catch (e) { saved = ''; }
  const next = (window.DspLogic && DspLogic.restoreAppHash)
    ? DspLogic.restoreAppHash(current, saved)
    : ((!isBlankAppHash(current) && normalizeAppHash(current) !== '#/') ? normalizeAppHash(current) : ((saved && !isBlankAppHash(saved)) ? normalizeAppHash(saved) : '#/'));
  if (next && next !== '#/' && isBlankAppHash(current)) {
    history.replaceState(null, '', location.pathname + location.search + next);
  } else if (!isBlankAppHash(current)) {
    persistViewHash(current);
  }
  routeHash = location.hash || next || '#/';
  return routeHash;
}
window.persistDispatchTab = persistDispatchTab;
window.restoreLastViewHash = restoreLastViewHash;
restoreLastViewHash();
function go(h) {
  if (leaveGuard && !leaveGuard()) return false;
  leaveGuard = null;
  persistViewStorage(h);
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
  const cust = (document.getElementById('tr-cust')?.value || '').trim();
  return grid + '#' + note + '#' + cust;
}
function watchUnsaved(kind, loc) {
  const start = formSnap();
  leaveGuard = () => {
    if (formSnap() === start) return true;
    const ask = loc ? `You haven't saved this ${kind} for ${loc}. Leave without saving?` : `You haven't saved this ${kind}. Leave without saving?`;
    return (window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn(ask) : confirm(ask);
  };
}
function fail(e) { console.error(e); toast('Problem: ' + (e.message || e), 6000); }
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
function famGroups(list) { const out = []; let cur = null; for (const p of list) { if (!cur || cur.fam !== p.family) { cur = { fam: p.family, items: [] }; out.push(cur); } cur.items.push(p); } return out; }
function numVal(el) { const v = (el.value || '').trim().replace(',', '.'); if (v === '') return 0; const n = Number(v); return isFinite(n) && n >= 0 ? n : NaN; }

// ---------- data ----------
async function loadProductAliasState(products) {
  S.productAliasStore = {};
  S.productAliasCol = Array.isArray(products) && products.some(row => Object.prototype.hasOwnProperty.call(row, 'aliases'));
  if (!S.productAliasCol) {
    try {
      await q(sb.from('products').select('id, aliases').limit(1));
      S.productAliasCol = true;
    } catch (e) { S.productAliasCol = false; }
  }
  try {
    const key = (window.ProductCatalog && ProductCatalog.aliasKey) ? ProductCatalog.aliasKey() : 'products:aliases';
    const rows = await q(sb.from('app_settings').select('key,value').eq('key', key));
    S.productAliasStore = window.ProductCatalog ? ProductCatalog.parseStore(rows[0] && rows[0].value) : {};
  } catch (e) {
    S.productAliasStore = {};
  }
}
function builtinAliasList(p) {
  const PC = window.ProductCatalog;
  let raw = [];
  if (window.DspContacts && DspContacts.aliasesForProduct) raw = DspContacts.aliasesForProduct(p.display_name, p.code);
  else {
    Object.keys(PRODUCT_ALIASES).forEach(k => { if (PRODUCT_ALIASES[k] === p.display_name) raw.push(k); });
  }
  return PC ? PC.extraAliases(raw, p.display_name, p.code) : raw;
}
function attachProductAliases(list) {
  const PC = window.ProductCatalog;
  return (list || []).map(p => {
    const saved = PC ? PC.savedAliasesFor(p, S.productAliasStore || {}, !!S.productAliasCol) : null;
    const aliasList = saved != null ? saved : builtinAliasList(p);
    return Object.assign({}, p, { aliasList, aliasesSaved: saved != null });
  });
}
async function loadRef() {
  const [p, l, ppl] = await Promise.all([
    q(sb.from('products').select('*').order('sort_order')),
    q(sb.from('locations').select('*').order('sort_order')),
    q(sb.from('people').select('*')),
  ]);
  await loadProductAliasState(p);
  const attached = attachProductAliases(p);
  S.allProducts = attached; S.products = attached.filter(x => x.active); S.locations = l; S.people = {};
  ppl.forEach(x => S.people[x.user_id] = x.display_name);
  S.name = S.people[S.user.id] || S.user.user_metadata?.display_name || S.user.email.split('@')[0];
  if (typeof dspRememberAuthor === 'function') dspRememberAuthor(S.name, S.user && S.user.id);
}
const productById = id => S.allProducts.find(x => x.id == id) || S.products.find(x => x.id == id) || {};
const activeLocs = () => S.locations.filter(l => l.active);

// ---------- login ----------
function loginPeople() {
  const base = (C.people || []).map(p => ({ name: p.name, email: p.email }));
  let extra = [];
  try { extra = JSON.parse(localStorage.getItem('depot.people.v1') || '[]'); } catch (e) { extra = []; }
  const seen = new Set(base.map(p => String(p.email || '').toLowerCase()));
  (extra || []).forEach(p => {
    if (!p || !p.email || seen.has(String(p.email).toLowerCase())) return;
    seen.add(String(p.email).toLowerCase());
    base.push({ name: p.name || p.email, email: p.email });
  });
  return base;
}
function viewLogin() {
  setHead('Depot', false);
  const people = loginPeople();
  let pick = null;
  let other = false;
  $app.innerHTML = `<h2>Sign in</h2><p class="muted">Tap your name, then type your password.</p>
    <div class="chips">${people.map((p, i) => `<button class="chip" data-i="${i}">${esc(p.name)}</button>`).join('')}
    <button class="chip" id="someone" type="button">Someone else</button></div>
    <p id="em-wrap" hidden><input type="email" id="em" placeholder="Email" autocomplete="username"></p>
    <p><input type="password" id="pw" placeholder="Password" autocomplete="current-password"></p>
    <button class="big" id="go">Sign in</button><p id="msg" class="err"></p>`;
  const chips = [...$app.querySelectorAll('.chip[data-i]')];
  chips.forEach(b => b.onclick = () => {
    other = false;
    pick = people[b.dataset.i];
    chips.forEach(x => x.classList.toggle('on', x === b));
    document.getElementById('someone').classList.remove('on');
    document.getElementById('em-wrap').hidden = true;
    document.getElementById('pw').focus();
  });
  document.getElementById('someone').onclick = () => {
    other = true;
    pick = null;
    chips.forEach(x => x.classList.remove('on'));
    document.getElementById('someone').classList.add('on');
    document.getElementById('em-wrap').hidden = false;
    document.getElementById('em').focus();
  };
  const doIt = async () => {
    const msg = document.getElementById('msg'); msg.textContent = '';
    let email = '';
    if (other) {
      email = (document.getElementById('em').value || '').trim();
      if (!email) { msg.textContent = 'Type the email for this login.'; return; }
    } else {
      if (!pick) { msg.textContent = 'Tap your name first.'; return; }
      email = pick.email;
    }
    const { error } = await sb.auth.signInWithPassword({ email, password: document.getElementById('pw').value });
    if (error) { msg.textContent = 'That password did not work.'; return; }
    await start();
  };
  document.getElementById('go').onclick = doIt;
  document.getElementById('pw').onkeydown = e => { if (e.key === 'Enter') doIt(); };
}

// ---------- home ----------
// Home buttons (Dec 8 2026; Main Money Received added Dec 10 2026; Wholesale and Retail Accounts added Dec 12 2026, see accounts.js; Dispatch and Access added Dec 21 2026).
// Inventory opens the inventory menu, Retail Night End opens its own menu (Night End History, Monthly Totals, Cycle Totals; Dec 9 2026).
// A Dispatcher or Driver login only gets the sections saved for them. Lee and Habeeb stay Full / Admin unless Access says otherwise.
async function viewHome() {
  lastHomeRefresh = Date.now();
  persistViewHash('#/');
  setHead('Depot', false);
  if (window.dspTeardown) dspTeardown();
  try { if (window.DepotAccess) await DepotAccess.load(); } catch (e) { /* home still opens */ }
  const access = window.DepotAccess && DepotAccess.access;
  const buttons = window.DspLogic ? DspLogic.homeButtons(access) : [
    { label: 'Retail Night End', hash: '#/retail' },
    { label: 'Inventory', hash: '#/inventory' },
    { label: 'Box Count Tiers', hash: '#/boxtiers' },
    { label: 'Paid to Main', hash: '#/mainpay' },
    { label: 'Wholesale Accounts', hash: '#/accounts/wholesale' },
    { label: 'Retail Accounts', hash: '#/accounts/retail' },
  ];
  const showAccess = window.DepotAccess && DepotAccess.canSee('access');
  const showPassword = window.DepotAccess && !DepotAccess.canSee('inventory');
  const canOwe = !window.DepotAccess || DepotAccess.canSee('dispatch');
  const oweTile = canOwe && window.PeopleWhoOwe ? PeopleWhoOwe.homeTileHtml() : '';
  const oweAfter = buttons.some(b => b.hash === '#/retail') ? '#/retail' : '#/dispatch';
  $app.innerHTML = buttons.map(b => {
      const btn = b.hash === '#/dispatch'
        ? `<div class="home-dispatch-wrap"><button class="big" data-h="${b.hash}">${esc(b.label)}</button><span class="home-unread-badge" id="home-dispatch-badge" hidden></span></div>`
        : `<button class="big" data-h="${b.hash}">${esc(b.label)}</button>`;
      return btn + (b.hash === oweAfter ? oweTile : '');
    }).join('')
    + (canOwe && oweTile && !buttons.some(b => b.hash === oweAfter) ? oweTile : '')
    + (showAccess ? '<button class="big alt" data-h="#/access">Access</button>' : '')
    + (showPassword ? '<button class="big alt" data-h="#/password">Change Password</button>' : '')
    + '<div class="home-foot" id="home-foot"><button class="chip" id="out">Sign Out</button><button type="button" class="chip" id="home-night"></button></div>';
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  if (window.DspPush && DspPush.refreshHomeUnread) DspPush.refreshHomeUnread();
  document.getElementById('out').onclick = async () => {
    await sb.auth.signOut();
    S.user = null;
    S.name = '';
    if (typeof dspClearAuthorCache === 'function') dspClearAuthorCache();
    if (window.PaymentAlerts && PaymentAlerts.stop) PaymentAlerts.stop();
    viewLogin();
  };
  paintHomeNight();
  const nightBtn = document.getElementById('home-night');
  if (nightBtn) nightBtn.onclick = () => {
    const next = !(window.depotNightOn ? window.depotNightOn() : document.body.classList.contains('night'));
    if (window.applyNight) window.applyNight(next);
    else {
      document.body.classList.toggle('night', next);
      try { localStorage.setItem('depot.night', next ? '1' : '0'); } catch (e) { /* keep the toggle for this page */ }
    }
    paintHomeNight();
  };
}
function paintHomeNight() {
  const btn = document.getElementById('home-night');
  if (!btn) return;
  const on = window.depotNightOn ? window.depotNightOn() : document.body.classList.contains('night');
  btn.textContent = on ? 'Light' : 'Dark';
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.setAttribute('aria-label', on ? 'Switch to light mode' : 'Switch to dark mode');
  btn.title = on ? 'Light' : 'Dark';
}

// ---------- inventory menu (the former Home buttons, same order and labels) ----------
async function viewInventoryMenu() {
  lastHomeRefresh = Date.now();
  setHead('Inventory');
  const todayDate = today();
  let todayCountLocs = [];
  try { todayCountLocs = await q(sb.from('counts').select('location_id').eq('count_date', todayDate)); } catch (e) { fail(e); }
  const countedToday = id => todayCountLocs.some(c => c.location_id == id);
  $app.innerHTML = `
    <h2>New Count</h2>
    ${activeLocs().map(l => countedToday(l.id)
      ? `<button class="big counted" data-h="#/counted/${l.id}">Update - ${esc(l.display_name)}</button>`
      : `<button class="big" data-h="#/count/${l.id}">Begin - ${esc(l.display_name)}</button>`).join('')}
    <h2>Other</h2>
    <button class="big alt" data-h="#/deliveries">Deliveries &amp; Returns</button>
    <button class="big alt" data-h="#/current">Current Box Count</button>
    <button class="big alt" data-h="#/summary">Count History</button>
    <button class="big alt" data-h="#/moved">Boxes Moved</button>
    <button class="big alt" data-h="#/days">Daily Estimates</button>
    <button class="big alt" data-h="#/trades">Trades</button>
    <button class="big alt" data-h="#/value">Current Value</button>
    <button class="big alt" data-h="#/places">Storages (add or rename)</button>
    <p class="prod-edit-entry"><button type="button" class="prod-edit-link" id="prod-edit-open">Product list</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  const open = document.getElementById('prod-edit-open');
  if (open) open.onclick = () => {
    if (!confirm('Open the product list? You can review names, short codes, and abbreviations. Editing stays locked until you tap Unlock.')) return;
    go('#/products');
  };
}

// ---------- Retail Night End (read-only copy of every day's posted Night End, Dec 8 2026) ----------
// Records are written only by scripts/nightend_import.py; the app only reads them.
// Day notes are stored separately in app_settings (ne:notes:YYYY-MM-DD) and never change post_text.
const NIGHTEND_FIRST_DAY = '2026-12-01';
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nightendMissingTable = e => /retail_night_ends|schema cache|does not exist|PGRST205/i.test(e.message || '');
const notesMissingTable = e => /app_settings|schema cache|does not exist|PGRST20/i.test((e && e.message) || '');
const NENotes = () => window.NightEndNotes;
function notesWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
async function loadNightEndNotes() {
  const N = NENotes();
  if (!N) return {};
  try {
    const rows = await q(sb.from('app_settings').select('key,value').like('key', N.likePattern()).limit(5000));
    return N.indexByDate(rows);
  } catch (e) { if (notesMissingTable(e)) return {}; throw e; }
}
async function loadNightEndNote(date) {
  const N = NENotes();
  if (!N || !N.isDate(date)) return null;
  try {
    const rows = await q(sb.from('app_settings').select('key,value').eq('key', N.key(date)));
    return N.parse(rows[0] && rows[0].value, date);
  } catch (e) { if (notesMissingTable(e)) return null; throw e; }
}
async function saveNightEndNote(date, text) {
  const N = NENotes();
  if (!N || !N.isDate(date)) throw new Error('That date is not valid.');
  if (N.isEmptyText(text)) {
    await q(sb.from('app_settings').delete().eq('key', N.key(date)));
    return null;
  }
  const rec = N.build(date, text, new Date().toISOString(), S.name || 'Owner');
  await q(sb.from('app_settings').upsert({ key: N.key(date), value: N.serialize(rec), updated_at: rec.updated_at }));
  return rec;
}
function notesBadgeHtml(has) { return has ? ' <span class="ne-notes-badge">Notes</span>' : ''; }
function nightEndDayButton(d, rec, notes) {
  const has = !!(notes && notes[d]);
  const badge = notesBadgeHtml(has);
  if (rec) {
    return `<button class="big alt ne-day" data-h="#/nightend/${d}">${esc(nice(d))}${badge}<small>Total Collected ${money(rec.total_collected)} \u00b7 Retail boxes out ${f2(rec.retail_boxes_out)}</small></button>`;
  }
  return `<button class="big alt ne-day ne-missing" data-h="#/nightend/${d}">${esc(nice(d))}${badge}<small>No Night End \u00b7 Notes can still be saved</small></button>`;
}
async function viewNightEnds(date) {
  // Old Notes list lived at #/nightend/notes. Day notes now sit under each Night End History day.
  if (date === 'notes') {
    persistViewHash('#/nightend');
    history.replaceState(null, '', location.pathname + location.search + '#/nightend');
    routeHash = '#/nightend';
    return viewNightEnds();
  }
  if (date) {
    setHead('Retail Night End');
    return viewNightEnd(date);
  }
  setHead('Night End History');
  let recs = [];
  let notes = {};
  let nightEndsReady = true;
  try {
    recs = await q(sb.from('retail_night_ends').select('business_date, total_collected, retail_boxes_out').order('business_date', { ascending: false }));
  } catch (e) {
    if (!nightendMissingTable(e)) throw e;
    nightEndsReady = false;
  }
  try { notes = await loadNightEndNotes(); } catch (e) { fail(e); }
  const byDate = {}; recs.forEach(r => { byDate[r.business_date] = r; });
  const last = [today(), ...recs.map(r => r.business_date), ...Object.keys(notes)].sort().pop();
  const first = [NIGHTEND_FIRST_DAY, ...recs.map(r => r.business_date), ...Object.keys(notes)].sort()[0];
  const days = [];
  for (let d = last; d >= first; d = addDays(d, -1)) days.push(d);
  $app.innerHTML = `<h2>Night End History</h2>
    <p class="muted">Every day's report and notes</p>
    ${nightEndsReady ? '' : `<p class="card">The Retail Night End records are not set up yet. Notes can still be saved for each day.</p>`}` +
    days.map(d => nightEndDayButton(d, byDate[d], notes)).join('') +
    `<p><button class="big alt" data-h="#/retail">Back to Retail Night End menu</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
function notesSectionHtml(date, note, editing) {
  const N = NENotes();
  const saved = N && N.hasNotes(note);
  const meta = saved && (note.updated_by || note.updated_at)
    ? `<p class="muted ne-notes-meta">${esc([note.updated_by, notesWhen(note.updated_at)].filter(Boolean).join(' \u00b7 '))}</p>`
    : '';
  const body = editing
    ? `<textarea id="ne-notes-text" class="ne-notes-text" rows="7" placeholder="Money movement, anomalies, or anything after Night End">${esc(saved ? note.text : '')}</textarea>
       <div class="ne-notes-acts">
         <button type="button" class="big" id="ne-notes-save">Save notes</button>
         <button type="button" class="big alt" id="ne-notes-cancel">Cancel</button>
       </div>`
    : `${saved ? `<div class="card ne-notes-body">${esc(note.text)}</div>${meta}` : `<p class="card muted">No notes yet.</p>`}
       <button type="button" class="big alt" id="ne-notes-edit">${saved ? 'Edit notes' : 'Add notes'}</button>`;
  return `<section class="ne-notes" aria-label="Notes">
    <h3>Notes</h3>
    <p class="muted">These notes stay separate from the Night End report.</p>
    ${body}
  </section>`;
}
function bindNotesEditor(date, note, editing) {
  const editBtn = document.getElementById('ne-notes-edit');
  const cancelBtn = document.getElementById('ne-notes-cancel');
  const saveBtn = document.getElementById('ne-notes-save');
  const box = document.getElementById('ne-notes-text');
  if (editBtn) editBtn.onclick = () => paintNightEnd(date, window._nePost, note, true);
  if (cancelBtn) cancelBtn.onclick = () => { leaveGuard = null; paintNightEnd(date, window._nePost, note, false); };
  if (saveBtn && box) {
    const start = box.value;
    leaveGuard = () => {
      if (box.value === start) return true;
      const ask = 'You haven\'t saved these notes. Leave without saving?';
      return (window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn(ask) : confirm(ask);
    };
    saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      try {
        const saved = await saveNightEndNote(date, box.value);
        leaveGuard = null;
        toast(saved ? 'Notes saved' : 'Notes cleared');
        paintNightEnd(date, window._nePost, saved, false);
      } catch (e) { fail(e); saveBtn.disabled = false; }
    };
  } else leaveGuard = null;
}
function paintNightEnd(date, rec, note, editing) {
  window._nePost = rec;
  $app.innerHTML = `<h2>${esc(nice(date))}</h2>
    ${rec ? `<div class="card ne-post">${esc(rec.post_text)}</div>` : `<p class="card">No Night End for this day.</p>`}
    ${notesSectionHtml(date, note, editing)}
    <p><button class="big alt" data-h="#/nightend">Back to Night End History</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  bindNotesEditor(date, note, editing);
  if (editing) {
    const box = document.getElementById('ne-notes-text');
    if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  }
}
async function viewNightEnd(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return go('#/nightend');
  let r = null;
  try { r = (await q(sb.from('retail_night_ends').select('business_date, post_text').eq('business_date', date)))[0] || null; }
  catch (e) { if (!nightendMissingTable(e)) throw e; }
  let note = null;
  try { note = await loadNightEndNote(date); } catch (e) { fail(e); }
  paintNightEnd(date, r, note, false);
}


// ---------- Monthly Totals Ledger and Cycle Totals Ledger (Dec 13 2026) ----------
// Display only. Every figure is worked out live from the saved Retail Night End records, the complete physical counts,
// reloads and the current count figure each time the page opens; nothing is saved as a snapshot.
const LEDGER_CATS = ['Regular', 'Real', 'PT', 'Crush', 'Slims'];
function ledgerSum(rows) {
  const t = { days: rows.length, before: 0, expenses: 0, after: 0, etransfer: 0, cost: 0, profit: 0, boxes: 0, cat: {} };
  LEDGER_CATS.forEach(c => t.cat[c] = 0);
  rows.forEach(r => {
    t.before += Number(r.expected_before_expenses || 0);
    t.expenses += Number(r.cash_expenses_total || 0);
    t.after += Number(r.expected_after_expenses || 0);
    t.etransfer += Number(r.e_transfer || 0);
    t.cost += Number(r.stock_cost || 0);
    t.profit += r.estimated_profit != null ? Number(r.estimated_profit) : Number(r.total_collected || 0) - Number(r.stock_cost || 0) - Number(r.cash_expenses_total || 0);
    t.boxes += Number(r.retail_boxes_out || 0);
    t.cat.Regular += Number(r.retail_regular || 0); t.cat.Real += Number(r.retail_real || 0); t.cat.PT += Number(r.retail_pt || 0);
    t.cat.Crush += Number(r.retail_crush || 0); t.cat.Slims += Number(r.retail_slims || 0);
  });
  return t;
}
const lm = v => '<span class="' + (v < 0 ? 'neg' : '') + '">' + money(v) + '</span>';
function ledgerTableHtml(lines, firstHead, showCogs) {
  const head = '<tr><th class="pin">' + firstHead + '</th><th>Cash before expenses</th><th>Expenses</th><th>Cash after expenses</th><th>E-transfer</th>' + LEDGER_CATS.map(c => '<th>' + c + '</th>').join('') + '<th>Boxes out</th><th>Stock cost</th><th>Profit</th>' + (showCogs ? '<th>Count-based cost of goods</th>' : '') + '</tr>';
  const cells = (t, cogs) => '<td class="num">' + lm(t.before) + '</td><td class="num">' + lm(t.expenses) + '</td><td class="num">' + lm(t.after) + '</td><td class="num">' + lm(t.etransfer) + '</td>' + LEDGER_CATS.map(c => '<td class="num">' + f2(t.cat[c]) + '</td>').join('') + '<td class="num">' + f2(t.boxes) + '</td><td class="num">' + lm(t.cost) + '</td><td class="num">' + lm(t.profit) + '</td>' + (showCogs ? '<td class="num">' + cogs + '</td>' : '') + '</tr>';
  const body = lines.map(l => '<tr class="tap" data-h="' + l.href + '"><td class="pin">' + esc(l.label) + (l.sofar ? ' <span class="up">so far</span>' : '') + (l.daily ? '' : '<small class="muted ldays">' + l.days + ' day' + (l.days === 1 ? '' : 's') + '</small>') + '</td>' + cells(l.t, l.cogs)).join('');
  const all = ledgerSum(lines.flatMap(l => l.rows));
  const cogsTot = showCogs ? (lines.some(l => l.cogsNum != null) ? lm(r2(lines.reduce((a, l) => a + (l.cogsNum || 0), 0))) : '') : '';
  return '<div class="tscroll"><table class="grid plain ledger sheet">' + head + (body || '<tr><td colspan="' + (showCogs ? 14 : 13) + '" class="muted">No Night Ends yet.</td></tr>') + '<tr class="total"><td class="pin">Total</td>' + cells(all, cogsTot) + '</table></div>';
}
// Day-by-day ledger for one month or one cycle (Dec 14 2026): one line per day with every figure from that day's
// Retail Night End post, and a Total row at the bottom. Display only, read live from the saved Night End records.
const DAY_COLS = [
  ['Cash before expenses', 'expected_before_expenses', 'm'], ['Expenses', 'cash_expenses_total', 'm'],
  ['Cash after expenses', 'expected_after_expenses', 'm'], ['E-transfer', 'e_transfer', 'm'],
  ['Cash + E-transfer', 'cash_plus_etransfer', 'm'], ['Cash picked up', 'cash_picked_up_total', 'm'],
  ['Regular', 'retail_regular', 'b'], ['Real', 'retail_real', 'b'], ['PT', 'retail_pt', 'b'], ['Crush', 'retail_crush', 'b'],
  ['Slims', 'retail_slims', 'b'], ['Retail boxes out', 'retail_boxes_out', 'b'],
  ['Retail stock cost', 'stock_cost', 'm'], ['Profit', 'estimated_profit', 'm'], ['Total Collected', 'total_collected', 'm'], ['Owed', 'owed_total', 'm']];
const dayVal = (r, k) => k === 'estimated_profit' && r[k] == null
  ? Number(r.total_collected || 0) - Number(r.stock_cost || 0) - Number(r.cash_expenses_total || 0)
  : Number(r[k] || 0);
function dayLedgerHtml(rows, title, backHref, backText, note) {
  const mine = rows.slice().sort((a, b) => a.business_date < b.business_date ? -1 : 1);
  const fmt = (v, t) => t === 'm' ? lm(r2(v)) : f2(v);
  const head = '<tr><th class="pin">Date</th>' + DAY_COLS.map(c => '<th>' + c[0] + '</th>').join('') + '</tr>';
  const body = mine.map(r => '<tr class="tap" data-h="#/nightend/' + r.business_date + '"><td class="pin">' + esc(shortDate(r.business_date)) + '</td>' +
    DAY_COLS.map(c => '<td class="num">' + fmt(dayVal(r, c[1]), c[2]) + '</td>').join('') + '</tr>').join('');
  const tot = '<tr class="total"><td class="pin">Total<small class="muted ldays">' + mine.length + ' day' + (mine.length === 1 ? '' : 's') + '</small></td>' +
    DAY_COLS.map(c => '<td class="num">' + fmt(mine.reduce((a, r) => a + dayVal(r, c[1]), 0), c[2]) + '</td>').join('') + '</tr>';
  return '<h2>' + esc(title) + '</h2>' + (note || '') +
    '<div class="tscroll freeze"><table class="grid plain ledger sheet">' + head + (body || '<tr><td colspan="' + (DAY_COLS.length + 1) + '" class="muted">No Night Ends yet.</td></tr>') + tot + '</table></div>' +
    '<p class="muted">Retail only, one line per day from the saved Night End posts, oldest at top. Profit = Total Collected - retail stock cost - cash expenses. Swipe the table sideways to see every column. Tap a day to open its Night End.</p>' +
    '<p><button class="big alt" data-h="' + backHref + '">' + backText + '</button></p>';
}
const ledgerBtn = (href, label, sofar, rows) => '<button class="big alt" data-h="' + href + '">' + esc(label) + (sofar ? ' (so far)' : '') +
  '<small>' + rows.length + ' day' + (rows.length === 1 ? '' : 's') + ' \u00b7 Total Collected ' + money(rows.reduce((a, r) => a + Number(r.total_collected || 0), 0)) + '</small></button>';
async function viewMonthLedger(ym) {
  setHead('Monthly Totals Ledger');
  const rows = await loadNightEndRows();
  if (ym && !/^\d{4}-\d{2}$/.test(ym)) return go('#/monthledger');
  if (ym) {
    const mine = rows.filter(r => r.business_date.startsWith(ym));
    if (!mine.length) return go('#/monthledger');
    $app.innerHTML = dayLedgerHtml(mine, monthName(ym) + (ym === today().slice(0, 7) ? ' (so far)' : ''), '#/monthledger', 'Back to Monthly Totals Ledger');
  } else {
    const months = [...new Set(rows.map(r => r.business_date.slice(0, 7)))].sort();
    $app.innerHTML = '<h2>Monthly Totals Ledger</h2><p class="muted">Tap a month to open its ledger, one line per day with a total at the bottom.</p>' +
      (months.map(m => ledgerBtn('#/monthledger/' + m, monthName(m), m === today().slice(0, 7), rows.filter(r => r.business_date.startsWith(m)))).join('') || '<p class="card">No Night Ends yet.</p>') +
      '<p><button class="big alt" data-h="#/retail">Back to Retail Night End menu</button></p>';
  }
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
// Count-based cost of goods for one cycle: (opening complete count + reloads - returns) - closing count, at the stock rates.
// The open cycle uses the current count figure as its closing count, the same as Boxes Moved.
async function cycleCountCogs(cycle) {
  const [data, costs] = await Promise.all([loadMovedData(), loadCategoryCosts()]);
  const current = await currentFigureLive(data, data.cycles.length ? data.cycles[0].start : cycle.start);
  const { qty } = movedByProduct(data, cycle, current);
  let total = 0; const unpriced = [];
  Object.keys(qty).forEach(id => {
    const f = (S.allProducts.find(x => String(x.id) === String(id)) || productById(id) || {}).family;
    const p = f ? costs[f] : null;
    if (p == null || p === '') { if (Math.abs(Number(qty[id])) >= 0.05 && f) unpriced.push(f); return; }
    total += Number(qty[id] || 0) * Number(p);
  });
  return { total: r2(total), unpriced: [...new Set(unpriced)] };
}
async function viewCycleLedger(key) {
  setHead('Cycle Totals Ledger');
  const [{ cycles }, rows] = await Promise.all([loadCycles(), loadNightEndRows()]);
  const groups = cyclesWithNightEnds(cycles, rows).slice().reverse();   // oldest first
  if (key) {
    const g = groups.find(x => x.key === key);
    if (!g) return go('#/cycleledger');
    let note = g.cycle ? '' : '<p class="muted">These days are before the first complete physical count.</p>';
    $app.innerHTML = dayLedgerHtml(g.rows, g.label + (g.cycle && g.cycle.open ? ' (so far)' : ''), '#/cycleledger', 'Back to Cycle Totals Ledger', note);
    if (g.cycle) {
      try {
        const c = await cycleCountCogs(g.cycle);
        $app.querySelector('.tscroll').insertAdjacentHTML('afterend', '<p class="card">Count-based cost of goods for this cycle' + (g.cycle.open ? ' (so far)' : '') + ': <b>' + money(c.total) + '</b>' +
          (c.unpriced.length ? ' <span class="muted">(' + esc(c.unpriced.join(', ')) + ' not priced)</span>' : '') +
          '<br><small class="muted">(opening count + deliveries - returns) - closing count, at the stock rates; covers all boxes moved, retail and wholesale.</small></p>');
      } catch (e) { /* the day ledger still shows */ }
    }
  } else {
    $app.innerHTML = '<h2>Cycle Totals Ledger</h2><p class="muted">One button per inventory cycle between complete physical counts. Tap a cycle to open its ledger, one line per day with a total at the bottom.</p>' +
      (groups.map(g => ledgerBtn('#/cycleledger/' + g.key, g.label, !!(g.cycle && g.cycle.open), g.rows)).join('') || '<p class="card">No Night Ends yet.</p>') +
      '<p><button class="big alt" data-h="#/retail">Back to Retail Night End menu</button></p>';
  }
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// ---------- Retail Night End menu, Monthly Totals, Cycle Totals (Dec 9 2026, retail money only) ----------
// Everything here is plain addition of the saved daily Night End records. Nothing wholesale, nothing estimated on the
// monthly side. Stock figures (boxes moved, wholesale) live only on Boxes Moved, which is built on real physical counts.
async function viewRetailMenu() {
  setHead('Retail Night End');
  $app.innerHTML = `
    <button class="big" data-h="#/nightend">Night End History<small>Every day's report and notes</small></button>
    <button class="big" data-h="#/monthly">Monthly Totals<small>Retail money added up by month</small></button>
    <button class="big" data-h="#/monthledger">Monthly Totals Ledger<small>One line per month</small></button>
    <button class="big" data-h="#/cycletotals">Cycle Totals<small>Retail money added up between physical counts</small></button>
    <button class="big" data-h="#/cycleledger">Cycle Totals Ledger<small>One line per inventory cycle</small></button>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

const NE_FIELDS = 'business_date, total_collected, e_transfer, cash_expenses_total, cash_picked_up_total, retail_boxes_out, retail_regular, retail_real, retail_pt, retail_crush, retail_slims, stock_cost, post_text, expected_before_expenses, expected_after_expenses, estimated_profit, cash_plus_etransfer, opening_cash, wholesale_boxes_out, owed_total';
async function loadNightEndRows() {
  try { return await q(sb.from('retail_night_ends').select(NE_FIELDS).order('business_date', { ascending: false })); }
  catch (e) { if (!nightendMissingTable(e)) throw e; return []; }
}
// Adds up a list of Night End rows. Cash = Total Collected minus e-transfer. Retail profit = Total Collected minus cost of goods
// (cash expenses are shown on their own line and are NOT subtracted again).
function sumNightEnds(rows) {
  const t = { days: rows.length, tradeAdj: 0, collected: 0, etransfer: 0, cash: 0, expenses: 0, pickedUp: 0, boxes: 0, cost: 0, cat: { Regular: 0, Real: 0, PT: 0, Crush: 0, Slims: 0 } };
  rows.forEach(r => {
    t.collected += Number(r.total_collected || 0);
    t.etransfer += Number(r.e_transfer || 0);
    t.expenses += Number(r.cash_expenses_total || 0);
    t.pickedUp += Number(r.cash_picked_up_total || 0);
    t.boxes += Number(r.retail_boxes_out || 0);
    t.cost += Number(r.stock_cost || 0);
    t.tradeAdj += tradeMemoAmount(r.post_text);
    t.cat.Regular += Number(r.retail_regular || 0); t.cat.Real += Number(r.retail_real || 0); t.cat.PT += Number(r.retail_pt || 0);
    t.cat.Crush += Number(r.retail_crush || 0); t.cat.Slims += Number(r.retail_slims || 0);
  });
  t.cash = t.collected - t.etransfer;
  t.profit = t.collected - t.cost;
  t.avg = t.days ? t.collected / t.days : 0;
  return t;
}
const catLine = cat => FAMILIES.map(f => `${f} ${f2(cat[f])}`).join(' \u00b7 ');
function totalsHtml(t, heading, sub) {
  const row = (k, v, cls = '') => `<div class="row"><span>${k}</span><b class="${cls}">${v}</b></div>`;
  return `<div class="card"><div class="muted">${esc(sub)}</div>
      <div style="font-size:30px;font-weight:700">${money(t.collected)}</div><div class="muted">Total Collected</div></div>
    <div class="card">
      ${row('Cash', money(t.cash))}${row('E-transfer', money(t.etransfer))}${row('Cash expenses', money(t.expenses))}${row('Cash picked up', money(t.pickedUp))}
    </div>
    <div class="card">
      ${row('Retail boxes out', f2(t.boxes))}
      <div class="muted" style="padding:4px 0 8px">${esc(catLine(t.cat))}</div>
      ${row('Retail cost of goods', money(t.cost))}${row('Retail profit', money(t.profit), t.profit < 0 ? 'neg' : 'pos')}
      <div class="muted">Retail profit = Total Collected \u2212 Retail cost of goods. Cash expenses are not taken off again.</div>
    </div>
    `;
}
const monthName = ym => new Date(ym + '-15T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

async function viewMonthly(ym) {
  setHead('Monthly Totals');
  const rows = await loadNightEndRows();
  const months = [...new Set(rows.map(r => r.business_date.slice(0, 7)))].sort().reverse();
  if (ym && !/^\d{4}-\d{2}$/.test(ym)) return go('#/monthly');
  if (!ym) {
    $app.innerHTML = `<h2>Monthly Totals</h2><p class="muted">Retail only, added up from the daily Night Ends. Tap a month.</p>` +
      (months.map(m => {
        const t = sumNightEnds(rows.filter(r => r.business_date.startsWith(m)));
        return `<button class="big alt" data-h="#/monthly/${m}">${esc(monthName(m))}${m === today().slice(0, 7) ? ' (so far)' : ''}<small>Total Collected ${money(t.collected)}</small></button>`;
      }).join('') || '<p class="card">No Night Ends yet.</p>') +
      `<p><button class="big alt" data-h="#/retail">Back to Retail Night End menu</button></p>`;
    $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
    return;
  }
  const mine = rows.filter(r => r.business_date.startsWith(ym)).sort((a, b) => a.business_date < b.business_date ? -1 : 1);
  if (!mine.length) return go('#/monthly');
  const t = sumNightEnds(mine);
  $app.innerHTML = `<h2>${esc(monthName(ym))}${ym === today().slice(0, 7) ? ' (so far)' : ''}</h2>` +
    totalsHtml(t, '', `Retail only \u00b7 ${shortDate(mine[0].business_date)} to ${shortDate(mine[mine.length - 1].business_date)}`) +
    `<p><button class="big" id="dl">Download</button></p>
     <p class="muted">Download saves this month as a spreadsheet file (CSV): one row per day plus a totals row.</p>
     <p><button class="big alt" data-h="#/monthly">Back to All Months</button></p>`;
  document.getElementById('dl').onclick = () => downloadCsv('retail-' + ym + '.csv', nightEndCsv(mine));
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

function nightEndCsv(rows) {
  const head = ['Date', 'Total Collected', 'Cash', 'E-transfer', 'Cash expenses', 'Cash picked up', 'Retail boxes out', 'Regular', 'Real', 'PT', 'Crush', 'Slims', 'Retail cost of goods', 'Retail profit'];
  const line = (label, t) => [label, t.collected, t.cash, t.etransfer, t.expenses, t.pickedUp, t.boxes, t.cat.Regular, t.cat.Real, t.cat.PT, t.cat.Crush, t.cat.Slims, t.cost, t.profit].map((v, i) => i === 0 ? v : r2(v).toFixed(2));
  const cell = v => /[",\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v;
  const out = [head, ...rows.map(r => line(r.business_date, sumNightEnds([r]))), line('Total', sumNightEnds(rows))];
  return out.map(l => l.map(cell).join(',')).join('\r\n') + '\r\n';
}
async function downloadCsv(name, text) {
  const blob = new Blob([text], { type: 'text/csv' });
  try {
    const file = new File([blob], name, { type: 'text/csv' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function viewCycleTotals(key) {
  setHead('Cycle Totals');
  const [{ cycles }, rows] = await Promise.all([loadCycles(), loadNightEndRows()]);
  const groups = cyclesWithNightEnds(cycles, rows);   // newest first
  if (!key) {
    $app.innerHTML = `<h2>Cycle Totals</h2><p class="muted">Retail only, added up from the daily Night Ends between complete physical counts. Tap a cycle.</p>` +
      (groups.map(g => `<button class="big alt" data-h="#/cycletotals/${g.key}">${esc(g.label)}<small>Total Collected ${money(sumNightEnds(g.rows).collected)}</small></button>`).join('') || '<p class="card">No Night Ends yet.</p>') +
      `<p><button class="big alt" data-h="#/retail">Back to Retail Night End menu</button></p>`;
    $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
    return;
  }
  const g = groups.find(x => x.key === key);
  if (!g) return go('#/cycletotals');
  const mine = g.rows.slice().sort((a, b) => a.business_date < b.business_date ? -1 : 1);
  const t = sumNightEnds(mine);
  const span = mine.length ? `${shortDate(mine[0].business_date)} to ${shortDate(mine[mine.length - 1].business_date)}` : 'no Night Ends yet';
  $app.innerHTML = `<h2>${esc(g.label)}</h2>` +
    totalsHtml(t, '', `Retail only \u00b7 ${span}`) +
    (g.cycle ? `<p class="muted">A Night End belongs to the cycle that its morning count opens: a count date's own Night End is in the cycle that starts that day.</p>`
      : `<p class="muted">These days are before the first complete physical count, so there are no stock figures for them.</p>`) +
    `<p><button class="big alt" data-h="#/cycletotals">Back to All Cycles</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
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

// ---------- clear-out of finished cycles (Lee, Dec 7 2026) ----------
// "I really don't care about old estimates. Just the physical counts and today's current box estimate."
// When a complete count (every active place) exists, the daily retail/wholesale/promo/trade move rows dated before it are
// deleted. Counts, reloads/restocks (restock_in, any date) and the estimates dated on/after the count are never touched.
// The delete trigger copies each removed row into audit_log. Old daily_estimates rows cannot be deleted from the app
// (only the nightly import's secret key can); the app already ignores them and the next nightly run clears them.
const DAILY_OUT_TYPES = ['retail_out', 'wholesale_out', 'promo_out', 'trade_in', 'trade_out'];   // trades dated before the latest full count are deleted (Lee, Dec 10 2026); a trade on the count day stays (counts are mornings)
async function clearFinishedCycles(savedDate) {
  try {
    const comp = await q(sb.from('complete_count_dates').select('count_date'));
    const latest = comp.map(c => c.count_date).sort().pop();
    if (!latest || (savedDate && savedDate !== latest)) return;
    await q(sb.from('movements').delete().lt('move_date', latest).in('move_type', DAILY_OUT_TYPES));
  } catch (e) { console.warn('clear-out skipped', e); }
}

async function viewCount(locId, date) {
  date = date || today(); const loc = S.locations.find(l => l.id == locId); if (!loc) return go('#/inventory');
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
    try { await q(sb.from('counts').delete().eq('id', existing.id)); toast('Count deleted'); leaveGuard = null; go('#/summary'); } catch (e) { fail(e); }
  };
}


// ---------- read-only count summary (today's already-saved count) ----------
async function viewCounted(locId, date) {
  date = date || today(); const loc = S.locations.find(l => l.id == locId); if (!loc) return go('#/inventory');
  setHead(loc.display_name);
  const existing = (await q(sb.from('counts').select('id, counted_by, counted_at, updated_by, updated_at, count_lines(product_id, boxes, loose_cartons)').eq('count_date', date).eq('location_id', loc.id)))[0];
  if (!existing) return go('#/inventory');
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
// New Delivery (#/restock[/date] and #/deliveries/new) is the same editor:
// any date up to today, optional free-text source, several deliveries per day, edit / delete in Delivery History.
async function viewRestock(date) { return viewDeliveryEdit(null, null, date || today(), 'new'); }

// ---------- summary ----------
async function viewSummary(date, sub) {
  if (!date) return viewSummaryList();
  if (sub === 'edit') return viewSummaryEdit(date);
  setHead('Count History');
  const [lines, counts, moves] = await Promise.all([
    q(sb.from('count_line_boxes').select('count_date, location_id, product_id, decimal_boxes')),
    q(sb.from('counts').select('count_date, location_id, counted_by')),
    q(sb.from('movements').select('move_date, product_id, stock_delta, move_type')),
  ]);
  const dates = [...new Set(counts.map(c => c.count_date))].sort().reverse();
  if (!dates.includes(date)) return go('#/summary');
  const nActive = activeLocs().length;
  const complete = d => new Set(counts.filter(c => c.count_date === d).map(c => c.location_id)).size >= nActive;
  const prev = dates.filter(d => d < date && complete(d))[0] || null;
  const locsHere = S.locations.filter(l => l.active || counts.some(c => c.count_date === date && c.location_id === l.id));
  const counted = {}, prevBy = {}, mv = {}; let mvTot = 0, mvIn = 0, mvOut = 0;
  lines.filter(l => l.count_date === date).forEach(l => { counted[l.product_id] = counted[l.product_id] || {}; counted[l.product_id][l.location_id] = (counted[l.product_id][l.location_id] || 0) + +l.decimal_boxes; });
  if (prev) {
    lines.filter(l => l.count_date === prev).forEach(l => prevBy[l.product_id] = (prevBy[l.product_id] || 0) + +l.decimal_boxes);
    moves.filter(m => m.move_date >= prev && m.move_date < date).forEach(m => { mv[m.product_id] = (mv[m.product_id] || 0) + +m.stock_delta; mvTot += +m.stock_delta; if (TRADE_TYPES.includes(m.move_type)) return; if (+m.stock_delta > 0) mvIn += +m.stock_delta; else mvOut += +m.stock_delta; });   // trades move stock but are neither in nor out (Dec 10 2026)
  }
  const locTot = {}; let total = 0;
  for (const pid in counted) for (const lid in counted[pid]) { locTot[lid] = (locTot[lid] || 0) + counted[pid][lid]; total += counted[pid][lid]; }
  const prevTotal = Object.values(prevBy).reduce((a, b) => a + b, 0);
  const expected = prev ? r2(prevTotal + mvTot) : null;
  // Finished cycles' daily outs are cleared once a newer complete count exists (Lee, Dec 7 2026), so the old
  // expected/difference can no longer be worked out. Only compare while the outs of that period are still stored.
  const cmp = !!prev && mvOut < 0;
  const missing = activeLocs().filter(l => !counts.some(c => c.count_date === date && c.location_id === l.id));
  // Side-by-side table of all storages (was the Past Entries #/pastcount view), with category totals.
  const locsSorted = locsHere.slice().sort((a, b) => a.sort_order - b.sort_order);
  const isCounted = l => counts.some(c => c.count_date === date && c.location_id === l.id);
  const body = famGroups(S.products).map(g => {   // active products only; retired products are never listed (Dec 10 2026)
    const sums = locsSorted.map(l => r2(g.items.reduce((a, p) => a + ((counted[p.id] || {})[l.id] || 0), 0)));
    const gsum = r2(sums.reduce((a, n) => a + n, 0));
    return `<tr class="fam"><td>${esc(g.fam)}</td>${sums.map(n => `<td class="num">${n ? f2(n) : ''}</td>`).join('')}<td class="num">${f2(gsum)}</td></tr>` +
      g.items.map(p => {
        const c = counted[p.id] || {};
        const row = locsSorted.reduce((a, l) => a + (c[l.id] || 0), 0);
        return `<tr><td class="name">${esc(p.display_name)}</td>${locsSorted.map(l => `<td class="num">${c[l.id] ? f2(c[l.id]) : ''}</td>`).join('')}<td class="num"><b>${f2(row)}</b></td></tr>`;
      }).join('');
  }).join('');
  $app.innerHTML = `
    <h2>${nice(date)}</h2>
    ${missing.length ? `<p class="card err">Not counted yet for this date: ${missing.map(l => esc(l.display_name)).join(', ')}. The total below is only part of the stock.</p>` : ''}
    <div class="card">
      ${locsSorted.map(l => { const c = counts.find(x => x.count_date === date && x.location_id === l.id); return `<div class="row"><span>${esc(l.display_name)}${c?.counted_by ? ` <span class="muted">by ${esc(c.counted_by)}</span>` : ''}</span><b>${c ? f2(locTot[l.id] || 0) : '&mdash;'}</b></div>`; }).join('')}
      <div class="row" style="font-size:20px"><span><b>Counted total</b></span><b>${f2(total)}</b></div>
      ${cmp ? `<div class="row"><span>Expected <span class="muted">(${nice(prev)} count ${f2(prevTotal)}, in ${sgn(mvIn)}, out ${f2(mvOut)})</span></span><b>${f2(expected)}</b></div>
      <div class="row" style="font-size:20px"><span><b>Difference</b> <span class="muted">(counted minus expected)</span></span><b class="${r2(total - expected) < 0 ? 'neg' : r2(total - expected) > 0 ? 'pos' : ''}">${sgn(total - expected)}</b></div>`
      : `<div class="row"><span class="muted">${prev ? 'No expected figure: the daily moves between ' + esc(nice(prev)) + ' and this count are no longer kept. The physical counts are.' : 'No earlier full count to compare with.'}</span></div>`}
    </div>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th>${locsSorted.map(l => `<th>${esc(l.display_name)}</th>`).join('')}<th>Total</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td>${locsSorted.map(l => `<td class="num">${isCounted(l) ? f2(locTot[l.id] || 0) : '&mdash;'}</td>`).join('')}<td class="num">${f2(total)}</td></tr>
    </tbody></table></div>
    <p class="muted">Boxes in decimals: 1 box = 50 cartons (Slims 30). Moves dated on a count day are treated as after that morning's count.</p>
    <p><button class="big" data-h="#/summary/${date}/edit">Edit</button></p>
    <p><button class="big alt" data-h="#/summary">Back to Count History</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}


// Edits to the basis full count (e.g. fixing a line of an earlier count) show up right away (Dec 14 2026).
// Per product: live total of the basis count now, minus the counted_boxes the basis date's snapshot row stored when it was written.
// Added to the latest snapshot quantity. Once the nightly run rewrites the snapshots and refreshes counted_boxes on the basis row,
// the difference is 0, so nothing is counted twice. Products with no basis row count as 0 stored.
async function applyCountEdits(qty, snapRows, allRows) {
  try {
    if (!snapRows.length) return;
    const basis = snapRows[0].basis_count_date;
    if (!basis) return;
    let basisRows = (allRows || []).filter(r => r.est_date === basis && r.counted_boxes !== undefined);
    if (!basisRows.length) basisRows = await q(sb.from('daily_estimates').select('product_id, counted_boxes').eq('est_date', basis));
    if (!basisRows.some(r => r.counted_boxes !== null)) return;   // basis row holds no counted figures: nothing to compare against
    const stored = {};
    basisRows.forEach(r => { stored[r.product_id] = Number(r.counted_boxes || 0); });
    const live = {};
    (await q(sb.from('count_line_boxes').select('product_id, decimal_boxes').eq('count_date', basis))).forEach(l => { live[l.product_id] = (live[l.product_id] || 0) + Number(l.decimal_boxes); });
    new Set([...Object.keys(stored), ...Object.keys(live)]).forEach(pid => {
      const d = r2((live[pid] || 0) - (stored[pid] || 0));
      if (d) qty[pid] = r2((qty[pid] || 0) + d);
    });
  } catch (e) { console.warn('count edits', e); }
}

// ---------- current count (read-only) ----------
const dayNoYear = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const monDay = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
// Fallback when current_expected is unavailable: same "Last full count ..." format, with the latest complete count total and no moves.
async function lastFullCountLine(latestCount) {
  let t = 0;
  try { (await q(sb.from('count_line_boxes').select('decimal_boxes').eq('count_date', latestCount))).forEach(l => { t += Number(l.decimal_boxes); }); } catch (e) { /* ignore */ }
  return `Last full count ${nice(latestCount)}: ${f2(t)} \u00b7 in 0.00 \u00b7 out 0.00`;
}
async function viewCurrent() {
  setHead('Current Box Count');
  let rows = [], comp = [], now = null;
  let estimatesOk = true;
  let tradeNote = '';
  try {
    [rows, comp, now] = await Promise.all([
      q(sb.from('daily_estimates').select('est_date, product_id, estimate_boxes, counted_boxes, basis_count_date, updated_at').order('est_date')),
      q(sb.from('complete_count_dates').select('count_date')),
      q(sb.from('current_expected').select('*')).then(r => r[0] || null).catch(() => null),   // same source as the former Home "Expected on hand now" card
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
    await applyCountEdits(qty, cycle.filter(r => r.est_date === date), rows);
    // Deliveries and app trades saved, edited or deleted after this snapshot was written feed the estimate right away (Dec 10 2026).
    tradeNote = pendingNote(await applyPending(qty, cycle.filter(r => r.est_date === date), latestCount));
    const basis = (cycle.find(r => r.est_date === date) || {}).basis_count_date || latestCount;
    // Former Home card wording (Lee, Dec 7 2026, t1992u/t1993u): same data and formatting (out keeps its minus sign via f2).
    basisLine = now && now.last_count_date
      ? `Last full count ${nice(now.last_count_date)}: ${f2(now.last_count_total)} \u00b7 in ${sgn(now.stock_in_since)} \u00b7 out ${f2(now.out_since)}`
      : await lastFullCountLine(latestCount);
    basisLine = await tradeAdjustedBasis(basisLine, now, latestCount);
  } else if (latestCount) {
    const lines = await q(sb.from('count_line_boxes').select('product_id, decimal_boxes').eq('count_date', latestCount));
    lines.forEach(r => { qty[r.product_id] = Number(r.decimal_boxes); });
    // Newer full count than the newest snapshot: deliveries and trades dated on/after the count (counts are mornings) are added on top.
    tradeNote = pendingNote(await applyPending(qty, [], latestCount));
    // Former Home card wording (Lee, Dec 7 2026, t1992u/t1993u): same data and formatting (out keeps its minus sign via f2).
    basisLine = now && now.last_count_date
      ? `Last full count ${nice(now.last_count_date)}: ${f2(now.last_count_total)} \u00b7 in ${sgn(now.stock_in_since)} \u00b7 out ${f2(now.out_since)}`
      : await lastFullCountLine(latestCount);
  } else {
    $app.innerHTML = '<p class="card">No complete count or daily estimate yet, so there is no current count to show.</p>';
    return;
  }
  // Every active product (including zeros). Retired products are never listed (Dec 10 2026; the four retired placeholder products were deleted from the database).
  const groups = famGroups(S.products);
  const body = groups.map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  total = r2(Object.values(qty).reduce((a, n) => a + Number(n || 0), 0));   // every product id with data, listed or not
  $app.innerHTML = `
    <div class="card">
      <div class="muted">Estimated on hand</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      <div class="muted">${esc(basisLine)}</div>
      ${tradeNote ? `<div class="muted">${esc(tradeNote)}</div>` : ''}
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
    const vq = {}; const vrows = await q(sb.from('daily_estimates').select('est_date, basis_count_date, product_id, estimate_boxes, counted_boxes, updated_at').eq('est_date', date));
    vrows.forEach(r => { vq[r.product_id] = Number(r.estimate_boxes); });
    const vLatest = ((await q(sb.from('complete_count_dates').select('count_date').order('count_date', { ascending: false }).limit(1)))[0] || {}).count_date || '';
    let vStale = false;
    if (vLatest && date < vLatest) {
      vStale = true;
      // A newer full count exists than the newest snapshot (saved before the nightly run): start from that count, plus deliveries/trades after it.
      date = vLatest; lines.length = 0;
      (await q(sb.from('count_line_boxes').select('product_id, decimal_boxes').eq('count_date', vLatest))).forEach(l => { const x = lines.find(y => y.product_id === l.product_id); if (x) x.estimate_boxes = Number(x.estimate_boxes) + Number(l.decimal_boxes); else lines.push({ product_id: l.product_id, estimate_boxes: Number(l.decimal_boxes) }); });
      Object.keys(vq).forEach(k => delete vq[k]); lines.forEach(l => { vq[l.product_id] = Number(l.estimate_boxes); });
      basis = 'From ' + shortDate(vLatest) + ' count';
    }
    if (!vStale) await applyCountEdits(vq, vrows, null);
    await applyPending(vq, vStale ? [] : vrows, vLatest);
    Object.keys(vq).forEach(pid => { const l = lines.find(x => String(x.product_id) === String(pid)); if (l) l.estimate_boxes = vq[pid]; else lines.push({ product_id: +pid, estimate_boxes: vq[pid] }); });
    Object.keys(vq).forEach(pid => {
      const f = (productById(pid) || {}).family;
      if (!f) return;
      if (!(f in byFam)) byFam[f] = 0;
      byFam[f] = r2(byFam[f] + Number(vq[pid] || 0));
    });
    if (!vStale) basis = 'Estimate for ' + shortDate(date);
  } else {
    const comp = await q(sb.from('complete_count_dates').select('count_date').order('count_date', { ascending: false }).limit(1));
    if (!comp.length) { $app.innerHTML = '<p class="card">No complete count yet, so there is nothing to value.</p>'; return; }
    date = comp[0].count_date;
    const lines = await q(sb.from('count_line_boxes').select('product_id, family, decimal_boxes').eq('count_date', date));
    const vq = {};
    lines.forEach(r => { vq[r.product_id] = r2((vq[r.product_id] || 0) + Number(r.decimal_boxes)); });
    await applyPending(vq, [], date);
    Object.keys(vq).forEach(pid => {
      const f = (productById(pid) || {}).family;
      if (!f) return;
      if (!(f in byFam)) byFam[f] = 0;
      byFam[f] = r2(byFam[f] + Number(vq[pid] || 0));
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
// Lee, Dec 7 2026: finished-cycle daily estimates and daily retail/wholesale
// moves will eventually be deleted. Only counts and reloads are kept.
// Boxes moved for a finished cycle = opening complete count + deliveries in that cycle
//   − returns to Main − closing complete count.
// Current open cycle = opening complete count + deliveries since that count
//   − returns to Main − today's current figure, the same number the Current count page shows.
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

// THE shared cycle list (Dec 9 2026): used by Boxes Moved and Cycle Totals. Built only from complete physical counts,
// newest (open) cycle first, so counts backfilled later make new cycles appear on both pages without any other change.
async function loadCycles() {
  const comp = (await q(sb.from('complete_count_dates').select('count_date'))).map(c => c.count_date);
  const cycles = buildCycles(comp);
  cycles.forEach(c => { c.label = cycleLabel(c); });   // the one label used on every page that shows cycles
  return { comp, cycles };
}

// Retail Night End rows grouped by cycle with the same window rule as reloads (inCycleWindow): a count date's own
// Night End belongs to the cycle that count opens (counts are mornings). Rows before the earliest complete count are
// grouped under "Before first count". Newest first.
function cyclesWithNightEnds(cycles, rows) {
  const out = cycles.map(c => ({ key: c.start, label: c.label || cycleLabel(c), cycle: c, rows: rows.filter(r => inCycleWindow(c, r.business_date)) }));
  if (cycles.length) {
    const first = cycles[cycles.length - 1].start;
    const before = rows.filter(r => r.business_date < first);
    if (before.length) out.push({ key: 'before', label: 'Before first count', cycle: null, rows: before });
  } else if (rows.length) {
    out.push({ key: 'before', label: 'Before first count', cycle: null, rows });
  }
  return out;
}

// One label per cycle (Dec 9 2026): the business-day range, then the counts it runs between.
// Counts are mornings, so a closed cycle's last business day is the day before its closing count.
//   closed: "Dec 1 \u2013 Dec 5 (Dec 1 count to Dec 6 count)"    open: "Dec 6 \u2013 now (since Dec 6 count)"
function cycleLabel(c) {
  if (c.open) return `${monDay(c.start)} \u2013 now (since ${monDay(c.start)} count)`;
  return `${monDay(c.start)} \u2013 ${monDay(addDays(c.end, -1))} (${monDay(c.start)} count to ${monDay(c.end)} count)`;
}

// Found-product reload: product found during a complete count and already inside that count. The ledger counts it in the
// cycle that CLOSES on that count, so on Boxes moved a restock_in dated on a complete count date whose note starts with
// "Found product reload" is treated as the day before (the cycle that ends that day). Other reloads dated on a count date
// stay in the cycle that starts that day (they arrived after the morning count). Returns to Main use the same window as
// deliveries: a return dated on a count date belongs to the cycle that starts that day.
// Accepts the stored wording "Found product reload" and the newer display wording "Found product delivery".
const FOUND_RELOAD_NOTE = /^found product (reload|delivery)/i;
function reloadCycleDate(m, completeDates) {
  if ((FOUND_RELOAD_NOTE.test((m.note || '').trim()) || /^found product/i.test((m.source_note || '').trim())) && completeDates.includes(m.move_date)) {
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
  const [{ comp, cycles }, lines, reloads, returns] = await Promise.all([
    loadCycles(),
    q(sb.from('count_line_boxes').select('count_date, product_id, decimal_boxes')),
    q(sb.from('movements').select('move_date, product_id, quantity_boxes, note, source_note').eq('move_type', 'restock_in')),
    loadReturnMoveRows(),
  ]);
  let estimates = [];
  try {
    estimates = await q(sb.from('daily_estimates').select('est_date, product_id, estimate_boxes, counted_boxes, basis_count_date, updated_at, created_at').order('est_date'));
  } catch (e) {
    if (!/daily_estimates|schema cache|does not exist/i.test(e.message || '')) throw e;
  }
  const counted = {};
  lines.forEach(r => {
    counted[r.count_date] = counted[r.count_date] || {};
    addQty(counted[r.count_date], r.product_id, r.decimal_boxes);
  });
  await applyCountEditsToEstimates(estimates, counted);
  return { comp, cycles, counted, reloads, returns, estimates };
}

// Count edits (see applyCountEdits): adjust the latest snapshot rows in place so currentFigure matches #/current.
async function applyCountEditsToEstimates(estimates, counted) {
  try {
    const latest = [...new Set(estimates.map(r => r.est_date))].sort().pop();
    if (!latest) return;
    const snap = estimates.filter(r => r.est_date === latest);
    const basis = snap[0].basis_count_date;
    if (!basis) return;
    const basisRows = estimates.filter(r => r.est_date === basis);
    if (!basisRows.some(r => r.counted_boxes !== null)) return;
    const stored = {};
    basisRows.forEach(r => { stored[r.product_id] = Number(r.counted_boxes || 0); });
    const live = counted[basis] || {};
    const delta = {};
    new Set([...Object.keys(stored), ...Object.keys(live)]).forEach(pid => { delta[pid] = r2(Number(live[pid] || 0) - (stored[pid] || 0)); });
    const seen = new Set();
    snap.forEach(r => { seen.add(String(r.product_id)); if (delta[r.product_id]) r.estimate_boxes = r2(Number(r.estimate_boxes) + delta[r.product_id]); });
    Object.keys(delta).forEach(pid => { if (delta[pid] && !seen.has(String(pid))) { const nr = { est_date: latest, product_id: +pid, estimate_boxes: delta[pid], basis_count_date: basis }; snap.push(nr); estimates.push(nr); } });
  } catch (e) { console.warn('count edits', e); }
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
  const returns = {};
  (data.returns || []).forEach(m => {
    if (!inCycleWindow(cycle, m.move_date)) return;
    addQty(returns, m.product_id, m.quantity_boxes);
  });
  const ids = new Set([...Object.keys(opening), ...Object.keys(closing), ...Object.keys(reloads), ...Object.keys(returns)]);
  const qty = {};
  ids.forEach(id => {
    qty[id] = Number(opening[id] || 0) + Number(reloads[id] || 0) - Number(returns[id] || 0) - Number(closing[id] || 0);
  });
  const reloadTotal = r2(Object.values(reloads).reduce((a, n) => a + Number(n), 0));
  const returnTotal = r2(Object.values(returns).reduce((a, n) => a + Number(n), 0));
  return { qty, reloadTotal, returnTotal };
}

// Open-cycle Boxes Moved uses the same Current count figure as #/current, including
// deliveries, trades, and returns entered since the last nightly snapshot.
async function currentFigureLive(data, latestCount) {
  const current = currentFigure(data.estimates, data.counted, latestCount);
  if (current.fromEstimate) {
    const snap = data.estimates.filter(r => r.est_date === current.estDate);
    await applyPending(current.qty, snap, latestCount);
  } else if (latestCount) {
    await applyPending(current.qty, [], latestCount);
  }
  return current;
}

// Retail / wholesale split for one cycle (Dec 9 2026).
// Retail boxes out = sum of the Retail Night Ends inside the cycle's dates (same window rule as the cycle list).
// Wholesale boxes moved = overall boxes moved (from the counts) minus retail boxes out, per category.
// Wholesale value = wholesale boxes x cost per box (category_costs, or config.js until that table exists).
// A shareholder-price total can be added later; the per-category math is still done below.
// Wholesale deliveries posted per account in one cycle (Dec 14 2026). Wholesale = the account customers only.
// Adds up each wholesale account's delivered entries (not upcoming; exchanges net) dated inside the cycle window,
// then compares the total with count-based wholesale (overall boxes moved - retail boxes out). The gap is boxes not accounted for.
let lastWholesaleMoved = null;
async function wholesalePostedHtml(cycle) {
  try { await acctLoad(); } catch (e) { return ''; }
  const open = cycle.open ? ' so far' : '';
  const accts = A.accts.filter(a => a.type === 'wholesale');
  const lines = accts.map(a => {
    const ds = A.entries.filter(e => e.acct === a.id && entryType(e) === 'delivery' && !isUpcoming(e) && inCycleWindow(cycle, e.date));
    const cat = {}; ds.forEach(e => (e.lines || []).forEach(l => { cat[l.cat || 'Other'] = (cat[l.cat || 'Other'] || 0) + Number(l.boxes || 0); }));
    return { a, n: ds.length, boxes: r2(ds.reduce((t, e) => t + entryBoxes(e), 0)), cat };
  });
  const tot = r2(lines.reduce((t, l) => t + l.boxes, 0));
  const cnt = lastWholesaleMoved;
  const gap = cnt == null ? null : r2(cnt - tot);
  const catTxt = c => Object.keys(c).filter(k => Math.abs(c[k]) >= 0.005).map(k => k + ' ' + f2(c[k])).join(', ');
  return `<h3>Wholesale deliveries posted${open}</h3>
    <div class="card">
      ${lines.map(l => `<div class="row"><span>${esc(l.a.name)}<small class="muted" style="display:block">${l.n ? l.n + ' deliver' + (l.n === 1 ? 'y' : 'ies') + (catTxt(l.cat) ? ' \u00b7 ' + esc(catTxt(l.cat)) : '') : 'No deliveries'}</small></span><b>${f2(l.boxes)}</b></div>`).join('')}
      <div class="row" style="border-top:2px solid #2563eb"><span><b>Total posted</b></span><b>${f2(tot)}</b></div>
      ${cnt == null ? '' : `<div class="row"><span>Wholesale Boxes Moved (Estimated)</span><b>${f2(cnt)}</b></div>
      <div class="row"><span><b>Difference</b></span><b class="${gap < 0 ? 'neg' : ''}">${f2(gap)}</b></div>`}
    </div>
    <p class="muted">Posted = delivered boxes saved on each wholesale account with a date in this cycle (upcoming orders left out, exchanges net). Difference = Wholesale Boxes Moved (Estimated, overall boxes moved from the counts \u2212 retail boxes out) \u2212 total posted. It includes unposted retail (missed promos or samples), unposted deliveries, miscounts and shrinkage. A negative number means more was posted than the counts show moving.</p>`;
}
async function retailWholesaleHtml(cycle, qty) {
  const [rows, costs] = await Promise.all([loadNightEndRows(), loadCategoryCosts()]);
  const ret = sumNightEnds(rows.filter(r => inCycleWindow(cycle, r.business_date)));
  const overall = {}; FAMILIES.forEach(f => { overall[f] = 0; });
  Object.keys(qty).forEach(id => {
    const f = (productById(id) || {}).family;
    if (!f) return;
    overall[f] = (overall[f] || 0) + Number(qty[id] || 0);
  });
  // Costs are still worked out per category (overall - retail, x cost per box) behind the scenes; only the totals are shown.
  const priceOf = f => costs[f];
  let oT = 0, rT = 0, wT = 0;
  const tot = [0]; const unpriced = []; let neg = false;
  FAMILIES.forEach(f => {
    const o = r2(overall[f] || 0), r = r2(ret.cat[f] || 0), w = r2(o - r);
    oT += o; rT += r; wT += w; if (w < -0.05) neg = true;
    const p = priceOf(f);
    if (p != null && p !== '') tot[0] += w * p; else if (Math.abs(w) >= 0.05) unpriced.push(f);   // ignore sub-0.05 rounding leftovers
  });
  // later: a shareholder-price total can be added here the same way, e.g. tot[1] += w * shareholderPriceOf(f)
  lastWholesaleMoved = r2(wT);
  const unpricedNames = [...new Set(unpriced)];
  const open = cycle.open ? ' so far' : '';
  const tradeAdj = r2(ret.tradeAdj || 0);
  if (TRADE_MEMO_ADDS_TO_WHOLESALE) tot[0] += tradeAdj;
  return `<h3>Retail and wholesale${open}</h3>
    <div class="card">
      <div class="row"><span>Overall boxes moved${open}</span><b>${f2(oT)}</b></div>
      <div class="row"><span>Retail boxes out${open}</span><b>${f2(rT)}</b></div>
      <div class="row"><span>Wholesale boxes moved${open}</span><b>${f2(wT)}</b></div>
      <div class="row"><span>Retail cost of goods${open}</span><b>${money(ret.cost)}</b></div>
      <div class="row"><span>Wholesale cost of goods${open}</span><b>${money(tot[0])}</b></div>
      <div class="row"><span>Total cost of goods${open}</span><b>${money(r2(Number(ret.cost) + tot[0]))}</b></div>
    </div>
    <p class="muted">Wholesale = overall boxes moved \u2212 retail boxes out. Retail is from ${ret.days} Night End${ret.days === 1 ? '' : 's'} in this cycle${cycle.open ? ' (through the latest one saved)' : ''}.
    ${unpricedNames.length ? unpricedNames.join(', ') + ' has no price yet, so its boxes are left out of the wholesale cost of goods. ' : ''}${neg ? 'A negative wholesale figure means more retail boxes were posted than the counts show moving; worth checking the counts or posts.' : ''}</p>`;
}

async function viewMoved(start) {
  setHead('Boxes moved');
  const data = await loadMovedData();
  const cycles = data.cycles;   // the shared list from loadCycles()
  if (start === 'start') return viewSinceStart();
  if (!cycles.length) {
    $app.innerHTML = '<p class="card">No complete count yet, so there is no cycle to show.</p>';
    return;
  }
  const latestCount = cycles[0].start;
  const current = await currentFigureLive(data, latestCount);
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
      return `<button class="big alt" data-h="#/moved/${c.start}">${esc(c.label || cycleLabel(c))}${small}</button>`;
    }).join('');
    $app.innerHTML = `<h2>Boxes moved</h2>
      <p class="muted">Opening complete count + deliveries \u2212 returns \u2212 closing complete count. The current cycle uses the Current count figure, so far. Tap a cycle.</p>
      ${buttons}
      <button class="big alt" data-h="#/moved/start">Since the start<small>${f2(await sinceStartTotal())} boxes moved &middot; incomplete until delivery history is backfilled</small></button>`;
    $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
    return;
  }
  const cycle = cycles.find(c => c.start === start);
  if (!cycle) return go('#/moved');
  const { qty } = movedByProduct(data, cycle, current);
  const groups = famGroups(S.products);
  const body = groups.map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  total = r2(Object.values(qty).reduce((a, n) => a + Number(n || 0), 0));   // every product id with data, listed or not
  const how = cycle.open
    ? 'So far: opening complete count + deliveries \u2212 returns \u2212 the Current count figure.'
    : 'Opening complete count + deliveries \u2212 returns \u2212 closing complete count.';
  $app.innerHTML = `
    <div class="card">
      <div class="muted">${esc(cycle.label || cycleLabel(cycle))}</div>
      <div style="font-size:30px;font-weight:700">${f2(total)} boxes</div>
      <div class="muted">${how}</div>
    </div>
    <table class="grid plain"><thead><tr><th>Product</th><th>Boxes moved${cycle.open ? ' so far' : ''}</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(total)}</td></tr>
    </tbody></table>
    ${await retailWholesaleHtml(cycle, qty)}
    ${await wholesalePostedHtml(cycle)}
    <p class="muted">Boxes moved uses saved counts, deliveries, and returns to Main. Retail boxes out comes from the saved Retail Night Ends. Read-only.</p>
    <p><button class="big alt" data-h="#/moved">Back to All Cycles</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// ---------- past entries ----------
// Edit choices for a count date (Lee, Dec 7 2026, t1976u): the count-date page is read-only with one Edit button;
// Edit lists each storage, which opens the existing fix-count form for that storage and date.
async function viewSummaryEdit(date) {
  setHead('Count History');
  const counts = await q(sb.from('counts').select('location_id').eq('count_date', date));
  const locs = S.locations.filter(l => l.active || counts.some(c => c.location_id === l.id)).slice().sort((a, b) => a.sort_order - b.sort_order);
  $app.innerHTML = `<h2>Edit ${esc(nice(date))}</h2><p class="muted">Pick the storage to edit.</p>
    ${locs.map(l => `<button class="big alt" data-h="#/count/${l.id}/${date}">Edit ${esc(l.display_name)}</button>`).join('')}
    <p><button class="big alt" data-h="#/summary/${date}">Back to ${esc(monDay(date))} count</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// Count Summary list (Lee approved Dec 7 2026, t1973u/t1974u): Past Entries merged into Count Summary.
// One button per complete count date (every active storage counted), newest first, in the old Past Entries style.
// Tapping a date opens #/summary/<date> (the side-by-side table of all storages with the summary figures on top).
async function viewSummaryList() {
  setHead('Count History');
  const [counts, tots] = await Promise.all([
    q(sb.from('counts').select('count_date, location_id').order('count_date', { ascending: false })),
    q(sb.from('count_totals').select('*')),
  ]);
  const tot = (d, l) => (tots.find(t => t.count_date === d && t.location_id === l) || {}).total_boxes;
  const nActive = activeLocs().length;
  const dates = [...new Set(counts.map(c => c.count_date))].sort().reverse();
  const completeDates = dates.filter(d => new Set(counts.filter(c => c.count_date === d).map(c => c.location_id)).size >= nActive);
  const buttons = completeDates.map(d => {
    const all = r2(counts.filter(x => x.count_date === d).reduce((a, x) => a + Number(tot(x.count_date, x.location_id) || 0), 0));
    return `<button class="big alt" data-h="#/summary/${d}">${esc(monDay(d))} count<small>All storages &middot; ${f2(all)} boxes</small></button>`;
  }).join('');
  $app.innerHTML = `<h2>Count History</h2><p class="muted">Tap one to view or fix it.</p>
    ${buttons || '<p>None yet.</p>'}`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// ---------- Daily Estimates (was Day's moves; current cycle only) ----------
// Lee approved Dec 7 2026 (t1953u). Each day since the latest complete count that has daily move records, newest first.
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
    byDay[m.move_date] = byDay[m.move_date] || { r: 0, w: 0, t: 0 };
    if (m.move_type === 'trade_in' || m.move_type === 'trade_out') byDay[m.move_date].t += 1;
    else if (DAY_RETAIL_TYPES.includes(m.move_type)) byDay[m.move_date].r += +m.quantity_boxes;
    else if (DAY_WHOLESALE_TYPES.includes(m.move_type)) byDay[m.move_date].w += +m.quantity_boxes;
  });
  const days = Object.keys(byDay).sort().reverse();
  $app.innerHTML = `<h2>Daily Estimates</h2>
    <p class="muted">Days since the ${latest ? esc(monDay(latest)) : 'latest'} count, newest first. Tap a day.</p>
    ${days.map(d => `<button class="big alt" data-h="#/days/${d}">${esc(nice(d))}<small>Retail ${f2(byDay[d].r)} &middot; Wholesale ${f2(byDay[d].w)} &middot; Total ${f2(byDay[d].r + byDay[d].w)} boxes${byDay[d].t ? ' &middot; Trades ' + byDay[d].t + ' line' + (byDay[d].t === 1 ? '' : 's') : ''}</small></button>`).join('')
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
  const ret = {}, wh = {}, trd = {}; const custs = {};
  day.forEach(m => {
    if (m.move_type === 'trade_in') addQty(trd, m.product_id, m.quantity_boxes);
    else if (m.move_type === 'trade_out') addQty(trd, m.product_id, -m.quantity_boxes);
    else if (DAY_RETAIL_TYPES.includes(m.move_type)) addQty(ret, m.product_id, m.quantity_boxes);
    else if (DAY_WHOLESALE_TYPES.includes(m.move_type)) {
      addQty(wh, m.product_id, m.quantity_boxes);
      const n = custName(customers, m.customer_id);
      if (n) { custs[n] = custs[n] || 0; custs[n] += +m.quantity_boxes; }
    }
  });
  const groups = famGroups(S.products);   // active products only (Dec 10 2026)
  let tR = 0, tW = 0;
  // Totals cover every product id with data, so a hidden retired product could never make the headline short.
  new Set([...Object.keys(ret), ...Object.keys(wh)]).forEach(id => { tR += Number(ret[id] || 0); tW += Number(wh[id] || 0); });
  const body = groups.map(g => {
    const gR = r2(g.items.reduce((a, p) => a + (ret[p.id] || 0), 0));
    const gW = r2(g.items.reduce((a, p) => a + (wh[p.id] || 0), 0));
    const gT = r2(g.items.reduce((a, p) => a + (trd[p.id] || 0), 0));
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(gR)}</td><td class="num">${f2(gW)}</td><td class="num">${f2(gR + gW)}</td><td class="num">${r2(gT) ? sgn(gT) : ''}</td></tr>` +
      g.items.map(p => {
        const r = r2(ret[p.id] || 0), w = r2(wh[p.id] || 0), t = r2(trd[p.id] || 0);
        return `<tr><td class="name">${esc(p.display_name)}</td><td class="num">${r ? f2(r) : ''}</td><td class="num">${w ? f2(w) : ''}</td><td class="num"><b>${r2(r + w) ? f2(r + w) : ''}</b></td><td class="num">${t ? sgn(t) : ''}</td></tr>`;
      }).join('');
  }).join('');
  const tT = r2(Object.values(trd).reduce((a, n) => a + Number(n || 0), 0));   // net of all trade lines (usually 0.00)
  tR = r2(tR); tW = r2(tW);
  const names = Object.keys(custs).sort();
  $app.innerHTML = `
    <div class="card">
      <div class="muted">${esc(nice(date))}</div>
      <div style="font-size:30px;font-weight:700">${f2(tR + tW)} boxes</div>
      <div class="muted">Retail ${f2(tR)} &middot; Wholesale ${f2(tW)}</div>
    </div>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th><th>Retail</th><th>Wholesale</th><th>Total</th><th>Trades</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(tR)}</td><td class="num">${f2(tW)}</td><td class="num">${f2(tR + tW)}</td><td class="num">${r2(tT) ? sgn(tT) : ''}</td></tr>
    </tbody></table></div>
    <p class="muted">Trades: boxes that went out (minus) and came in (plus) in swaps with customers. They are not sales or deliveries, so Retail, Wholesale and Total are unchanged; they still move the current count.</p>
    <h3>Wholesale customers</h3>
    <div class="card">${names.map(n => `<div class="row"><span>${esc(n)}</span><b>${f2(custs[n])}</b></div>`).join('') || '<p class="muted">No wholesale that day.</p>'}</div>
    <p><button class="big alt" data-h="#/days">All days</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

// One complete count date, all places together (opened from Past entries). Per-place view/edit stays reachable.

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

// ---------- product list editor (tucked in Inventory; unlock before edits) ----------
let productEditorUnlocked = false;
let productEditorShowArchived = false;
let productEditWarnResolve = null;
let productEditWarnKey = null;
function closeProductEditWarn(ok) {
  const wrap = document.getElementById('pe-warn-wrap');
  if (wrap) wrap.remove();
  document.body.classList.remove('pe-warn-open');
  if (productEditWarnKey) {
    document.removeEventListener('keydown', productEditWarnKey);
    productEditWarnKey = null;
  }
  const resolve = productEditWarnResolve;
  productEditWarnResolve = null;
  if (resolve) resolve(!!ok);
}
function confirmProductEdit() {
  if (productEditorUnlocked) return Promise.resolve(true);
  if (document.getElementById('pe-warn-wrap')) return Promise.resolve(false);
  return new Promise(resolve => {
    productEditWarnResolve = resolve;
    const wrap = document.createElement('div');
    wrap.id = 'pe-warn-wrap';
    wrap.className = 'pe-warn-wrap';
    wrap.innerHTML = `<div class="pe-warn" role="dialog" aria-modal="true" aria-labelledby="pe-warn-title" aria-describedby="pe-warn-body">
      <h2 id="pe-warn-title">Let Celine handle this?</h2>
      <p id="pe-warn-body">It's better to have Celine take care of product list changes so everything stays synced across Dispatch, Night End, and box counts. Only edit here directly if Celine isn't available.</p>
      <div class="pe-warn-acts">
        <button type="button" class="big alt" id="pe-warn-cancel">Cancel</button>
        <button type="button" class="big" id="pe-warn-edit">Edit anyway</button>
      </div>
    </div>`;
    document.body.appendChild(wrap);
    document.body.classList.add('pe-warn-open');
    if (window.WarningHorn) {
      try { WarningHorn.play(); } catch (e) { /* the warning still shows */ }
    }
    wrap.addEventListener('click', e => { if (e.target === wrap) closeProductEditWarn(false); });
    document.getElementById('pe-warn-cancel').onclick = () => closeProductEditWarn(false);
    document.getElementById('pe-warn-edit').onclick = () => closeProductEditWarn(true);
    productEditWarnKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeProductEditWarn(false);
      }
    };
    document.addEventListener('keydown', productEditWarnKey);
    document.getElementById('pe-warn-cancel').focus();
  });
}
function productCategories() {
  const extra = (S.allProducts || []).map(p => p.family).filter(Boolean);
  const base = (window.ProductCatalog && ProductCatalog.CATEGORIES) ? ProductCatalog.CATEGORIES.slice() : FAMILIES.slice();
  extra.forEach(f => { if (base.indexOf(f) < 0) base.push(f); });
  return base;
}
async function saveProductAliasStore(store) {
  const PC = window.ProductCatalog;
  const key = PC.aliasKey();
  await q(sb.from('app_settings').upsert({ key, value: PC.serializeStore(store), updated_at: new Date().toISOString() }));
  S.productAliasStore = store;
}
async function saveProductAliases(productId, aliases) {
  const PC = window.ProductCatalog;
  const store = Object.assign({}, S.productAliasStore || {});
  store[String(productId)] = PC.parseAliasText((aliases || []).join(', '));
  await saveProductAliasStore(store);
  if (S.productAliasCol) {
    try { await q(sb.from('products').update({ aliases: PC.serializeColumn(store[String(productId)]) }).eq('id', productId)); }
    catch (e) { if (!/aliases|schema cache|does not exist|PGRST|42703/i.test((e && e.message) || '')) throw e; }
  }
}
function readProductForm() {
  const familyPick = (document.getElementById('pe-family') || {}).value || '';
  const familyOther = ((document.getElementById('pe-family-other') || {}).value || '').trim();
  return {
    display_name: ((document.getElementById('pe-name') || {}).value || '').trim(),
    code: ((document.getElementById('pe-code') || {}).value || '').trim(),
    family: familyPick === '__other__' ? familyOther : familyPick,
    cartons_per_box: Number(((document.getElementById('pe-cartons') || {}).value || '').trim()),
    aliases: ProductCatalog.parseAliasText((document.getElementById('pe-aliases') || {}).value || ''),
  };
}
function productFormHtml(p, unlocked) {
  const cats = productCategories();
  const family = (p && p.family) || cats[0] || 'Regular';
  const known = cats.indexOf(family) >= 0;
  const aliases = p ? ProductCatalog.aliasText(p.aliasList || []) : '';
  const disabled = unlocked ? '' : 'disabled';
  return `
    <label for="pe-name">Name</label>
    <input type="text" id="pe-name" value="${esc(p ? p.display_name : '')}" ${disabled} autocomplete="off">
    <label for="pe-code">Short code</label>
    <input type="text" id="pe-code" value="${esc(p ? p.code : '')}" ${disabled} autocomplete="off" placeholder="RS">
    <label for="pe-aliases">Aliases / abbreviations</label>
    <textarea id="pe-aliases" rows="3" ${disabled} placeholder="river slim, rs box">${esc(aliases)}</textarea>
    <p class="muted">Separate aliases with commas. Dispatch bubbles and text matching use these.</p>
    <label for="pe-cartons">Cartons per box</label>
    <input type="text" id="pe-cartons" inputmode="numeric" pattern="[0-9]*" value="${esc(p ? p.cartons_per_box : 50)}" ${disabled}>
    <label for="pe-family">Category</label>
    <select id="pe-family" ${disabled}>
      ${cats.map(f => `<option value="${esc(f)}"${known && f === family ? ' selected' : ''}>${esc(f)}</option>`).join('')}
      <option value="__other__"${known ? '' : ' selected'}>Other</option>
    </select>
    <input type="text" id="pe-family-other" value="${known ? '' : esc(family)}" ${disabled} ${known ? 'hidden' : ''} placeholder="New category">`;
}
function bindProductFormBits() {
  const sel = document.getElementById('pe-family');
  const other = document.getElementById('pe-family-other');
  if (sel && other) sel.onchange = () => { other.hidden = sel.value !== '__other__'; };
}
async function viewProductEditor(editId) {
  setHead('Product list');
  const PC = window.ProductCatalog;
  if (!PC) { $app.innerHTML = '<p class="err">Product list helpers did not load.</p>'; return; }
  const editing = editId && editId !== 'new' ? (S.allProducts || []).find(p => String(p.id) === String(editId)) : null;
  if (editId && editId !== 'new' && !editing) { toast('That product is no longer on the list.'); return go('#/products'); }
  if (editId) {
    if (!productEditorUnlocked) {
      const ok = await confirmProductEdit();
      if (!ok) return go('#/products');
      productEditorUnlocked = true;
    }
    $app.innerHTML = `<h2>${editing ? 'Edit product' : 'Add product'}</h2>
      <p class="muted">Changes sync to every phone. Count sheets, box sizes, and Dispatch suggestions use this list.</p>
      <div class="card">${productFormHtml(editing, true)}</div>
      <p id="pe-msg" class="err"></p>
      <button class="big" id="pe-save">${editing ? 'Save product' : 'Add product'}</button>
      <button class="big alt" data-h="#/products">Cancel</button>`;
    bindProductFormBits();
    $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
    document.getElementById('pe-save').onclick = async () => {
      const draft = readProductForm();
      const err = PC.validateProduct(draft, S.allProducts, editing && editing.id);
      const msg = document.getElementById('pe-msg');
      if (err) { msg.textContent = err; return; }
      try {
        document.getElementById('pe-save').disabled = true;
        if (editing) {
          const patch = { display_name: draft.display_name, code: draft.code, family: draft.family, cartons_per_box: draft.cartons_per_box };
          if (draft.family !== editing.family) {
            const others = S.allProducts.filter(p => p.id != editing.id);
            patch.sort_order = PC.nextSortOrder(others, draft.family);
            const bumps = PC.sortBumps(others, draft.family, patch.sort_order);
            for (const b of bumps) await q(sb.from('products').update({ sort_order: b.sort_order }).eq('id', b.id));
          }
          await q(sb.from('products').update(patch).eq('id', editing.id));
          await saveProductAliases(editing.id, draft.aliases);
          toast('Product saved');
        } else {
          const sort = PC.nextSortOrder(S.allProducts, draft.family);
          const bumps = PC.sortBumps(S.allProducts, draft.family, sort);
          for (const b of bumps) await q(sb.from('products').update({ sort_order: b.sort_order }).eq('id', b.id));
          const inserted = await q(sb.from('products').insert({
            code: draft.code, display_name: draft.display_name, family: draft.family,
            cartons_per_box: draft.cartons_per_box, sort_order: sort, active: true,
          }).select('*'));
          const row = Array.isArray(inserted) ? inserted[0] : inserted;
          if (!row || row.id == null) throw new Error('The new product was not saved.');
          await saveProductAliases(row.id, draft.aliases);
          toast('Product added');
        }
        await loadRef();
        go('#/products');
      } catch (e) { fail(e); document.getElementById('pe-save').disabled = false; }
    };
    return;
  }

  const active = PC.activeProducts(S.allProducts);
  const archived = PC.archivedProducts(S.allProducts);
  const card = p => `<div class="card prod-card${p.active === false ? ' archived' : ''}">
      <div class="row"><b>${esc(p.display_name)}</b><span class="muted">${esc(p.code)}</span></div>
      <div class="muted">${esc(p.family)} · ${esc(p.cartons_per_box)} cartons/box${p.active === false ? ' · Archived' : ''}</div>
      <div class="muted">${(p.aliasList || []).length ? esc(PC.aliasText(p.aliasList)) : 'No extra aliases'}</div>
      ${productEditorUnlocked ? `<div class="chips">
        <button class="chip" data-edit="${p.id}">Edit</button>
        ${p.active === false
          ? `<button class="chip" data-restore="${p.id}">Restore</button>`
          : `<button class="chip" data-archive="${p.id}">Archive</button>`}
      </div>` : ''}
    </div>`;
  $app.innerHTML = `<h2>Product list</h2>
    <p class="muted">Names, short codes, aliases, cartons per box, and categories. This list feeds Inventory counts, box sizes, and Dispatch suggestions.</p>
    ${productEditorUnlocked
      ? '<p class="card">Editing is unlocked on this phone until you leave this page.</p>'
      : '<p class="card">Review only. It is better to have Celine take care of product list changes. Tap Unlock only if Celine isn\'t available.</p><button class="big" id="pe-unlock">Unlock editing</button>'}
    <h3>Active products</h3>
    ${active.length ? active.map(card).join('') : '<p class="muted">No active products.</p>'}
    ${productEditorUnlocked ? '<button class="big" id="pe-add">Add a product</button>' : ''}
    <h3>Archived products</h3>
    <p class="muted">Archived products leave count sheets and Dispatch suggestions. Past counts, movements, and Night Ends stay as they are.</p>
    ${archived.length
      ? (productEditorShowArchived || productEditorUnlocked
        ? archived.map(card).join('')
        : `<button class="chip" id="pe-show-arch">Show ${archived.length} archived</button>`)
      : '<p class="muted">None archived.</p>'}
    ${productEditorUnlocked ? '<button class="big alt" id="pe-reset-aliases">Reset aliases to defaults</button><button class="big alt" id="pe-lock">Lock editing</button>' : ''}
    <button class="big alt" data-h="#/inventory">Back to Inventory</button>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  const unlock = document.getElementById('pe-unlock');
  if (unlock) unlock.onclick = async () => {
    if (!await confirmProductEdit()) return;
    productEditorUnlocked = true;
    viewProductEditor();
  };
  const lock = document.getElementById('pe-lock');
  if (lock) lock.onclick = () => { productEditorUnlocked = false; viewProductEditor(); };
  const add = document.getElementById('pe-add');
  if (add) add.onclick = () => go('#/products/new');
  const showArch = document.getElementById('pe-show-arch');
  if (showArch) showArch.onclick = () => { productEditorShowArchived = true; viewProductEditor(); };
  $app.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => go('#/products/' + b.dataset.edit));
  $app.querySelectorAll('[data-archive]').forEach(b => b.onclick = async () => {
    const p = S.allProducts.find(x => x.id == b.dataset.archive);
    if (!p) return;
    if (!confirm('Archive ' + p.display_name + '? It will leave count sheets and Dispatch suggestions. Past counts, movements, and Night Ends stay as they are.')) return;
    try {
      await q(sb.from('products').update({ active: false }).eq('id', p.id));
      await loadRef();
      toast('Product archived');
      viewProductEditor();
    } catch (e) { fail(e); }
  });
  $app.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
    const p = S.allProducts.find(x => x.id == b.dataset.restore);
    if (!p) return;
    if (!confirm('Restore ' + p.display_name + ' to the active product list?')) return;
    try {
      await q(sb.from('products').update({ active: true }).eq('id', p.id));
      await loadRef();
      toast('Product restored');
      viewProductEditor();
    } catch (e) { fail(e); }
  });
  const reset = document.getElementById('pe-reset-aliases');
  if (reset) reset.onclick = async () => {
    if (!confirm('Reset aliases to the built-in defaults? Saved alias edits will be cleared. Product names and codes stay as they are.')) return;
    try {
      await q(sb.from('app_settings').delete().eq('key', PC.aliasKey()));
      if (S.productAliasCol) {
        for (const p of S.allProducts) {
          try { await q(sb.from('products').update({ aliases: null }).eq('id', p.id)); }
          catch (e) { if (!/aliases|schema cache|does not exist|PGRST|42703/i.test((e && e.message) || '')) throw e; }
        }
      }
      await loadRef();
      toast('Aliases reset to defaults');
      viewProductEditor();
    } catch (e) { fail(e); }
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


// Deliveries (and app trades) saved, edited or deleted after the latest nightly snapshot feed the Current Box Count and Current value
// right away (Lee, Dec 10 2026). Snapshots only change in the nightly run, which includes every stored movement dated up to its date.
// So the difference is worked out from the saved rows plus the change log (audit_log keeps each row as it was before it was edited or deleted):
//   + live deliveries/app trades dated after the snapshot date, or created after the snapshot was written
//   - deliveries/app trades deleted after the snapshot was written, if the snapshot held them
//   +/- in-place edits after the snapshot was written (new value minus the value the snapshot held)
// Once the nightly run rewrites the snapshot, everything is inside it and the difference is 0, so nothing is ever counted twice.
const PENDING_TYPES = ['restock_in', 'trade_in', 'trade_out', 'adjustment'];
const tsOf = s => Date.parse(s || '') || 0;
function pendingKind(row) {
  if (!row) return null;
  if (window.DepotReturns && DepotReturns.isReturnRow(row)) return 'return';
  if (!PENDING_TYPES.includes(row.move_type)) return null;
  if (row.move_type === 'restock_in') return 'delivery';
  return row.source === 'app' ? 'trade' : null;
}
// diff = { total, delivery, trade } per product id, plus { deliveryLines, tradeLines, deletedLines }
async function loadPendingChanges(snapRows, latestCount) {
  const out = { byProduct: {}, deliveryLines: 0, tradeLines: 0, returnLines: 0, deliveryBoxes: 0, returnBoxes: 0 };
  const snapDate = snapRows.length ? snapRows[0].est_date : '';
  const basis = latestCount || (snapRows[0] || {}).basis_count_date || snapDate;
  if (!basis) return out;
  const T = Math.max(0, ...snapRows.map(r => tsOf(r.updated_at || r.created_at)));
  const [live, log] = await Promise.all([
    q(sb.from('movements').select('id, move_date, product_id, move_type, stock_delta, source, created_at, updated_at').in('move_type', PENDING_TYPES)),
    q(sb.from('audit_log').select('id, at, action, row_id, old_row, new_row').eq('table_name', 'movements').gt('at', new Date(T).toISOString()).order('at').order('id')),
  ]);
  const inWindow = d => d >= basis && d <= snapDate;
  const add = (row, delta, kind, deleted) => {
    if (!delta) return;
    const pid = row.product_id;
    out.byProduct[pid] = out.byProduct[pid] || { total: 0, delivery: 0, trade: 0, return: 0 };
    out.byProduct[pid].total = r2(out.byProduct[pid].total + delta);
    out.byProduct[pid][kind] = r2(out.byProduct[pid][kind] + delta);
    if (kind === 'delivery') { out.deliveryLines++; out.deliveryBoxes = r2(out.deliveryBoxes + delta); }
    else if (kind === 'return') { out.returnLines++; out.returnBoxes = r2(out.returnBoxes + delta); }
    else out.tradeLines++;
  };
  // Was this row (as it was at time T) part of the snapshot?
  const editsByRow = {};
  log.forEach(e => { (editsByRow[e.row_id] = editsByRow[e.row_id] || []).push(e); });
  const stateAtT = (rowId, fallback) => {
    const ups = (editsByRow[String(rowId)] || []).filter(e => e.action === 'UPDATE' && e.old_row);
    return ups.length ? ups[0].old_row : fallback;   // the row as it was before its first edit after T
  };
  live.forEach(m => {
    const kind = pendingKind(m); if (!kind) return;
    if (m.move_date < basis) return;
    if (m.move_date > snapDate) return add(m, Number(m.stock_delta), kind);
    if (tsOf(m.created_at) > T) return add(m, Number(m.stock_delta), kind);
    if (tsOf(m.updated_at) > T) {
      const old = stateAtT(m.id, m);
      const oldHeld = inWindow(old.move_date) && !!pendingKind(old);
      add(m, Number(m.stock_delta) - (oldHeld ? Number(old.stock_delta) : 0), kind);
    }
  });
  log.filter(e => e.action === 'DELETE' && e.old_row).forEach(e => {
    const old = stateAtT(e.row_id, e.old_row);   // value the snapshot held
    const kind = pendingKind(old); if (!kind) return;
    if (inWindow(old.move_date) && tsOf(old.created_at) <= T) add(old, -Number(old.stock_delta), kind);
  });
  return out;
}
async function applyPending(qty, snapRows, latestCount) {
  try {
    const p = await loadPendingChanges(snapRows, latestCount);
    Object.keys(p.byProduct).forEach(pid => { qty[pid] = r2((qty[pid] || 0) + p.byProduct[pid].total); });
    return p;
  } catch (e) { console.warn('pending deliveries/trades/returns', e); return { byProduct: {}, deliveryLines: 0, tradeLines: 0, returnLines: 0, deliveryBoxes: 0, returnBoxes: 0 }; }
}
function pendingNote(p) {
  const parts = [];
  if (p.deliveryLines) parts.push(`deliveries (${sgn(p.deliveryBoxes)} boxes)`);
  if (p.returnLines) parts.push(`returns (${sgn(p.returnBoxes)} boxes)`);
  if (p.tradeLines) parts.push('trades');
  return parts.length ? `Includes ${parts.join(' and ')} entered since the last nightly update.` : '';
}


// ---------- Trade memo (Lee, Dec 11 2026) ----------
// On a day with a trade, that day's Retail Night End post carries ONE extra last line, e.g.
//   Trade memo: dropped off 5 CS R, picked up 5 CS (Moh Suri). Wholesale stock cost +$1,500.00
//   or one-sided, e.g. "Trade memo: dropped off 1 CS R (Swadesh). Wholesale stock cost +$800.00" (older lines said "5 CS R out, 5 CS in"; the amount is read the same way).
// Amount = value of the boxes we gave minus value of the boxes we got, at the category stock cost rates (negative when the trade gains value).
// The amount lives only in that saved post_text (no extra column, nothing to wipe: full counts clear the trade rows but never the Night End record).
// Retail figures, cash, boxes, stock cost and profit on the Night End are not changed by it.
const tradeMemoAmount = text => {
  let sum = 0;
  String(text || '').split('\n').forEach(line => {
    if (!/^\s*Trade memo:/i.test(line)) return;
    const m = /Wholesale stock cost\s*([+\-\u2212])\s*\$\s*([\d,]+(?:\.\d+)?)/i.exec(line);
    if (m) { sum += (m[1] === '+' ? 1 : -1) * Number(m[2].replace(/,/g, '')); return; }
    // New sentence style (Lee approved Dec 11 2026 9:14 PM): "... Today's trade loss: $1,700.00 (not included in wholesale cost)." (a gain counts as negative)
    const n = /Today's trade (loss|gain):\s*\$\s*([\d,]+(?:\.\d+)?)/i.exec(line);
    if (n) sum += (n[1].toLowerCase() === 'loss' ? 1 : -1) * Number(n[2].replace(/,/g, ''));
  });
  return r2(sum);
};
const signedMoney = n => (r2(n) < 0 ? '-' : '+') + money(Math.abs(r2(n)));
// Counts say how many boxes moved, and a trade already shows up there (the boxes we gave leave the shelf, the boxes we got arrive), so the
// per-cycle wholesale cost worked out from the counts already carries the trade amount. Flip to true only if that ever stops being so.
const TRADE_MEMO_ADDS_TO_WHOLESALE = false;
// lines: [{ product_id, boxes }]. Value = boxes x category cost per box. Returns { out, inn, diff, unpriced: [family names] }.
function tradeValue(out, inn, costs) {
  const unpriced = new Set();
  const val = l => r2(l.reduce((a, x) => {
    const f = (productById(x.product_id) || {}).family; const p = costs[f];
    if (p == null || p === '') { if (f) unpriced.add(f); return a; }
    return a + Number(x.boxes) * Number(p);
  }, 0));
  const o = val(out), i = val(inn);
  return { out: o, inn: i, diff: r2(o - i), unpriced: [...unpriced] };
}
// Result line in plain words (Lee, Dec 11 2026): value out more than value in = we lost; equal = broke even; less = we gained.
// One-sided trade = "(for now)". A later half kept in the note ("later we get: 1 CS" / "later we give: 2 CO") shows under it.
function tradeLater(note, costs) {
  const m = /later we (get|give):\s*([\d.]+)\s+(.+?)\s*$/i.exec(note || '');
  if (!m) return '';
  const p = S.products.find(x => (x.display_name || '').toLowerCase() === m[3].toLowerCase());
  const c = p ? costs[p.family] : null;
  const v = c != null && c !== '' ? ` (${money(Number(m[2]) * Number(c))})` : '';
  return m[1].toLowerCase() === 'get' ? `${esc(m[2] + ' ' + m[3])}${v} still coming back to us` : `${esc(m[2] + ' ' + m[3])}${v} still to give them`;
}
const tradeValueHtml = (v, oneSided, later) => {
  const d = Number(v.diff), now = oneSided ? ' (for now)' : '';
  const res = Math.abs(d) < 0.005 ? `<b style="color:#666">We broke even${now}</b>`
    : d > 0 ? `<b style="color:#b3261e">We lost ${money(d)}${now}</b>`
    : `<b style="color:#1e7d32">We gained ${money(-d)}${now}</b>`;
  return `<div class="row"><span>Value out</span><b>${money(v.out)}</b></div>
  <div class="row"><span>Value in</span><b>${money(v.inn)}</b></div>
  <div class="row"><span>Result</span>${res}</div>
  ${later ? `<div class="muted">${later}</div>` : ''}
  ${v.unpriced.length ? `<div class="muted">${esc(v.unpriced.join(', '))} has no price yet, so it is left out.</div>` : ''}`;
};

// ---------- Trades (Lee, Dec 10 2026) ----------
// A trade swaps boxes with a customer: some products go OUT (minus), others come IN (plus). Stored as movements rows of type
// trade_out / trade_in (source 'app', customer set, stock_delta signed). Not a sale, not a delivery: the Boxes Out, Retail Night End and
// delivery pages never count them, but the nightly estimate and Current Box Count do. Trades entered in the app after the last
// nightly snapshot are added on top of the snapshot on the Current Box Count page until the next nightly run rewrites it.
const TRADE_TYPES = ['trade_in', 'trade_out'];
async function loadTradeRows() {
  return q(sb.from('movements').select('id, move_date, product_id, move_type, quantity_boxes, stock_delta, customer_id, note, source, created_at')
    .in('move_type', TRADE_TYPES).order('move_date', { ascending: false }).order('id'));
}
// Add trades the snapshot does not hold yet (created after the snapshot rows were last written) to qty. Returns a short note or ''.
async function applyPendingTrades(qty, snapRows, latestCount) {
  if (!snapRows.length || !latestCount) return '';
  const snapAt = Math.max(...snapRows.map(r => Date.parse(r.updated_at || r.created_at || 0) || 0));
  if (!snapAt) return '';
  const rows = (await loadTradeRows()).filter(t => t.source === 'app' && t.move_date >= latestCount && Date.parse(t.created_at) > snapAt);
  if (!rows.length) return '';
  rows.forEach(t => { qty[t.product_id] = r2((qty[t.product_id] || 0) + Number(t.stock_delta)); });
  return `Includes ${rows.length} trade line${rows.length === 1 ? '' : 's'} entered since the last nightly update.`;
}
// current_expected counts trade rows as stock in / out. Trades are neither, so take them out of the in / out figures and show them apart.
async function tradeAdjustedBasis(line, now, latestCount) {
  try {
    const t = (await loadTradeRows()).filter(x => x.move_date >= latestCount);
    if (!t.length) return line;
    const tin = r2(t.filter(x => x.move_type === 'trade_in').reduce((a, x) => a + Number(x.quantity_boxes), 0));
    const tout = r2(t.filter(x => x.move_type === 'trade_out').reduce((a, x) => a + Number(x.quantity_boxes), 0));
    return `Last full count ${nice(now.last_count_date)}: ${f2(now.last_count_total)} \u00b7 in ${sgn(Number(now.stock_in_since) - tin)} \u00b7 out ${f2(Number(now.out_since) + tout)} \u00b7 trades +${f2(tin)} / -${f2(tout)}`;
  } catch (e) { console.warn('trades', e); return line; }
}
// Customer name kept in an app trade note ("<Customer> trade X for Y"), used when the typed customer is not in the customers table (Dec 10 2026).
const TRADE_NOTE_RE = /^(.+?) trade .+ for /;
function tradeNoteName(r) {
  if (r.source !== 'app' || r.customer_id) return '';
  const m = TRADE_NOTE_RE.exec(r.note || '');
  return m && m[1] !== 'Other' ? m[1] : '';   // old "Someone else" trades were saved as "Other trade ..." and showed no name
}
function groupTrades(rows, customers) {
  const m = new Map();
  rows.forEach(r => {
    const k = [r.move_date, r.customer_id || '', String(r.created_at || '').slice(0, 19), r.customer_id ? '' : tradeNoteName(r)].join('|');
    if (!m.has(k)) m.set(k, { key: k, date: r.move_date, customer: (customers.find(c => c.id == r.customer_id) || {}).display_name || tradeNoteName(r), source: r.source, note: r.note, out: [], inn: [], ids: [] });
    const g = m.get(k); g.ids.push(r.id);
    (r.move_type === 'trade_out' ? g.out : g.inn).push({ product_id: r.product_id, boxes: Number(r.quantity_boxes) });
  });
  return [...m.values()];
}
const tradeText = l => l.map(x => `${r2(x.boxes)} ${productName(x.product_id)}`).join(', ');
async function viewTrades(sub) {
  if (sub === 'new') return viewTradeNew();
  setHead('Drop Offs & Pick Ups');
  const [rows, customers, costs] = await Promise.all([loadTradeRows(), q(sb.from('customers').select('id, display_name')), loadCategoryCosts()]);
  const groups = groupTrades(rows, customers);

  $app.innerHTML = `<h2>Drop Offs &amp; Pick Ups</h2>
    <p class="muted">An exchange swaps boxes with a customer: some are dropped off, others are picked up. It is not a sale and not a delivery. One side can come on a later day; each side is recorded on the day it moves. Each card shows whether we lost, broke even or gained on the trade in stock value. That day's Night End ends with a Trade memo line saying the same.</p>
    <p><button class="big" data-h="#/trades/new">New Drop Off / Pick Up</button></p>
    ${groups.map(g => `<div class="card"><div class="muted">${esc(nice(g.date))}${g.customer ? ' &middot; ' + esc(g.customer) : ''}</div>
      <div class="row"><span>Dropped off</span><b>${esc(tradeText(g.out) || '-')}</b></div>
      <div class="row"><span>Picked up</span><b>${esc(tradeText(g.inn) || '-')}</b></div>
      ${tradeValueHtml(tradeValue(g.out, g.inn, costs), (g.out.length > 0) !== (g.inn.length > 0), tradeLater(g.note, costs))}
      ${g.note && !/^.+ trade .+ for /.test(g.note) ? `<div class="muted">${esc(g.note)}</div>` : ''}
      ${g.source === 'app' ? `<div class="chips"><button class="chip" data-del="${esc(g.ids.join(','))}">Delete</button></div>` : '<div class="muted">From the nightly import</div>'}</div>`).join('') || '<p class="card">Nothing yet.</p>'}`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  $app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this entry? If the nightly update already counted it, tell Celine so the estimate is redone.')) return;
    try { await q(sb.from('movements').delete().in('id', b.dataset.del.split(',').map(Number)).in('move_type', TRADE_TYPES)); toast('Deleted'); viewTrades(); } catch (e) { fail(e); }
  });
}
async function viewTradeNew() {
  setHead('Drop Offs & Pick Ups');
  const [customers, costs] = await Promise.all([q(sb.from('customers').select('id, display_name, aliases').order('display_name')), loadCategoryCosts()]);
  $app.innerHTML = `<h2>New Drop Off / Pick Up</h2>
    <p class="muted">Date it moved (today or any past date)</p>
    <input type="date" id="tr-date" value="${today()}" max="${today()}">
    <p class="muted">Customer</p>
    <p><input type="text" id="tr-cust" autocomplete="off"></p>
    <p class="muted">Boxes per product. Dropped off = boxes we gave. Picked up = boxes we got. Fill in only one side if the other side comes on another day.</p>
    <table class="grid"><thead><tr><th>Product</th><th>Dropped off</th><th>Picked up</th></tr></thead><tbody>
    ${famGroups(S.products).map(g => `<tr class="fam"><td colspan="3">${esc(g.fam)}</td></tr>` + g.items.map(p => `<tr>
      <td class="name">${esc(p.display_name)}</td>
      <td class="num"><input data-p="${p.id}" data-k="out" inputmode="decimal" aria-label="${esc(p.display_name)} dropped off"></td>
      <td class="num"><input data-p="${p.id}" data-k="in" inputmode="decimal" aria-label="${esc(p.display_name)} picked up"></td></tr>`).join('')).join('')}
    </tbody></table>
    <p class="muted">Memo / Notes</p>
    <p><input type="text" id="note" placeholder=""></p>
    <div class="card" id="tr-val"></div>
    <div class="card calc" id="tr-calc">
      <label for="tr-cartons">Cartons</label>
      <input type="text" id="tr-cartons" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0">
      <span class="calc-out" id="tr-cartons-out">= 0.00 boxes</span>
      <div class="muted calc-hint">Calculator only, not saved. 50 cartons = 1 box.</div>
    </div>
    <p><button class="big alt" data-h="#/trades">Back to Drop Offs &amp; Pick Ups</button></p>
    <div style="height:90px"></div>
    <div class="savebar"><div class="tot" id="tr-tot"></div><button id="tr-save">Save</button></div>`;
  const read = () => {
    const out = {}, inn = {}; let bad = null;
    $app.querySelectorAll('.grid input').forEach(el => {
      const n = numVal(el); if (isNaN(n)) { bad = bad || el; return; }
      if (n > 0) (el.dataset.k === 'out' ? out : inn)[el.dataset.p] = r2(n);
    });
    return { out, inn, bad };
  };
  const upd = () => { const { out, inn } = read(); const o = r2(Object.values(out).reduce((a, n) => a + n, 0)), i = r2(Object.values(inn).reduce((a, n) => a + n, 0)); document.getElementById('tr-tot').innerHTML = `Dropped off <b>${f2(o)}</b> &middot; Picked up <b>${f2(i)}</b>`;
    const lines = d => Object.keys(d).map(pid => ({ product_id: +pid, boxes: d[pid] }));
    document.getElementById('tr-val').innerHTML = tradeValueHtml(tradeValue(lines(out), lines(inn), costs), (lines(out).length > 0) !== (lines(inn).length > 0), ''); };
  $app.querySelectorAll('.grid input').forEach(el => el.oninput = upd); upd();
  // Cartons calculator (display only, Dec 10 2026): 1 carton = 0.02 boxes. Never read by save or the unsaved check.
  const calcIn = document.getElementById('tr-cartons'), calcOut = document.getElementById('tr-cartons-out');
  calcIn.oninput = () => {
    // Whole cartons only: once a decimal point is typed, later digits are ignored until the field is edited back.
    if (/[.,]/.test(calcIn.value)) { calcIn.dataset.whole = calcIn.value.split(/[.,]/)[0].replace(/\D/g, ''); calcIn.dataset.dec = '1'; }
    let digits = calcIn.value.replace(/\D/g, '');
    if (calcIn.dataset.dec === '1') {
      if (digits === '' || digits.length < (calcIn.dataset.whole || '').length) delete calcIn.dataset.dec;   // cleared or deleted back: accept input again
      else digits = calcIn.dataset.whole || '';
    }
    if (calcIn.value !== digits) calcIn.value = digits;
    const n = digits === '' ? 0 : parseInt(digits, 10);
    calcOut.textContent = '= ' + (Math.round(n * 2) / 100).toFixed(2) + ' boxes';
  };
  watchUnsaved('trade');
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('tr-save').onclick = async () => {
    const { out, inn, bad } = read();
    if (bad) { bad.focus(); return toast('Check that number (no minus).'); }
    const dt = document.getElementById('tr-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    if (dt > today()) return toast('The date cannot be in the future.');
    const typed = document.getElementById('tr-cust').value.trim().replace(/\s+/g, ' ');
    if (!typed) { document.getElementById('tr-cust').focus(); return toast('Type the customer.'); }
    const extra = document.getElementById('note').value.trim();
    if (!Object.keys(out).length && !Object.keys(inn).length) return toast('Type boxes for at least one product.');
    if (Object.keys(out).some(pid => inn[pid])) return toast('The same product cannot be both out and in.');
    // Typed customer (Dec 10 2026): link customer_id when it matches an existing customer name or alias; otherwise keep the typed name in the note.
    const norm = x => String(x || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const cust = customers.find(c => norm(c.display_name) === norm(typed))
      || customers.find(c => String(c.aliases || '').split(';').some(a => a.trim() && norm(a) === norm(typed)));
    const name = cust ? cust.display_name : typed;
    const txt = o => Object.keys(o).map(pid => `${o[pid]} ${productName(+pid)}`).join(', ') || 'nothing';
    const note = `${name} trade ${txt(out)} for ${txt(inn)}` + (extra ? '. ' + extra : '');
    if (!confirm(`Save on ${nice(dt)}? Dropped off: ${txt(out)}. Picked up: ${txt(inn)}.`)) return;
    const base = { move_date: dt, source: 'app', customer_id: cust ? cust.id : null, note };
    const rows = Object.keys(out).map(pid => ({ ...base, product_id: +pid, move_type: 'trade_out', quantity_boxes: out[pid], stock_delta: -out[pid] }))
      .concat(Object.keys(inn).map(pid => ({ ...base, product_id: +pid, move_type: 'trade_in', quantity_boxes: inn[pid], stock_delta: inn[pid] })));
    try { document.getElementById('tr-save').disabled = true; await q(sb.from('movements').insert(rows)); toast('Saved'); leaveGuard = null; go('#/trades'); }
    catch (e) { fail(e); document.getElementById('tr-save').disabled = false; }
  };
}

// ---------- Main Money Received (Dec 10 2026) ----------
// Every payment sent to Main (the supplier). Table main_payments (supabase/migrations/011_main_payments.sql): pay_date, amount, memo, source.
// Editing or deleting a payment copies the old row into audit_log (log_change trigger). This replaces the old Main Money Received Telegram channel and sheet tab.
// #/mainpay = menu (Add a Payment, Payment History, Payment History Ledger, Totals); #/mainpay/new; #/mainpay/history; #/mainpay/ledger (added Dec 16 2026); #/mainpay/edit/<id> (?back=ledger returns to the ledger); #/mainpay/totals.
const mainPayMissing = e => /main_payments|schema cache|does not exist|PGRST205|42P01/i.test(((e && e.message) || '') + ' ' + ((e && e.code) || ''));
const todayRegina = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Regina' });
const parseMoney = str => { const t = String(str || '').trim().replace(/[$,\s]/g, ''); return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; };
async function loadMainPayments() {
  return q(sb.from('main_payments').select('id, pay_date, amount, memo').order('pay_date', { ascending: false }).order('id'));
}
function mainPayNotReady() {
  setHead('Paid to Main');
  $app.innerHTML = `<h2>Paid to Main</h2><p class="card">This section is being set up and is not ready yet.</p>`;
}
function viewMainPayMenu() {
  setHead('Paid to Main');
  $app.innerHTML = `
    <button class="big alt" data-h="#/mainpay/new" style="margin-top:14px">Add a Payment</button>
    <button class="big alt" data-h="#/mainpay/history">Payment History</button>
    <button class="big alt" data-h="#/mainpay/ledger">Payment History Ledger</button>
    <button class="big alt" data-h="#/mainpay/totals">Totals</button>
    <p><button class="big alt" data-h="#/">Back to Home</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
async function viewMainPay(sub, id) {
  if (sub === 'new') return viewMainPayNew();
  if (sub === 'edit') return viewMainPayEdit(id);
  if (sub === 'history') return viewMainPayHistory();
  if (sub === 'ledger') return viewMainPayLedger();
  if (sub === 'totals') return viewMainPayTotals();
  return viewMainPayMenu();
}
async function viewMainPayHistory() {
  setHead('Payment History');
  let rows;
  try { rows = await loadMainPayments(); }
  catch (e) { if (!mainPayMissing(e)) throw e; return mainPayNotReady(); }
  $app.innerHTML = `<h2>Payment History</h2>
    <p class="muted">Newest first. Tap Edit to fix or delete a payment.</p>
    ${rows.map(r => `<div class="card"><div class="row"><span class="muted">${esc(nice(r.pay_date))}</span><b>${money(r.amount)}</b></div>
      ${r.memo ? `<div>${esc(r.memo)}</div>` : ''}
      <div class="chips"><button class="chip" data-h="#/mainpay/edit/${esc(r.id)}">Edit</button></div></div>`).join('') || '<p class="card">No payments yet.</p>'}
    <p><button class="big alt" data-h="#/mainpay">Back to Paid to Main</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
async function viewMainPayTotals() {
  setHead('Totals');
  let rows;
  try { rows = await loadMainPayments(); }
  catch (e) { if (!mainPayMissing(e)) throw e; return mainPayNotReady(); }
  const total = r2(rows.reduce((a, r) => a + Number(r.amount), 0));
  $app.innerHTML = `<h2>Totals</h2>
    <div class="card">
      <div class="muted">Total paid to Main to date</div>
      <div style="font-size:30px;font-weight:700">${money(total)}</div>
      <div class="muted">${rows.length} payment${rows.length === 1 ? '' : 's'}</div>
    </div>
    <p><button class="big alt" data-h="#/mainpay">Back to Paid to Main</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
// Payment History Ledger (Dec 16 2026): the same payments as Payment History, as a ledger table, oldest first.
// Columns: Date | Amount | Memo / Notes | Total to date (cumulative total paid to Main after that row) | Edit.
async function viewMainPayLedger() {
  setHead('Payment History Ledger');
  let rows;
  try { rows = await loadMainPayments(); }
  catch (e) { if (!mainPayMissing(e)) throw e; return mainPayNotReady(); }
  const asc = rows.slice().sort((x, y) => String(x.pay_date).localeCompare(String(y.pay_date)) || (Number(x.id) - Number(y.id)) || String(x.id).localeCompare(String(y.id)));
  let run = 0;
  const body = asc.map(r => {
    run = r2(run + Number(r.amount));
    return '<tr><td>' + esc(shortDate(r.pay_date)) + '</td><td class="num">' + money(r.amount) + '</td><td class="mp-memo">' + (r.memo ? esc(r.memo) : '') + '</td><td class="num b">' + money(run) + '</td>' +
      '<td><button class="chip mp-edit" data-h="#/mainpay/edit/' + esc(r.id) + '?back=ledger">Edit</button></td></tr>';
  }).join('');
  $app.innerHTML = '<h2>Payment History Ledger</h2>' +
    '<p class="muted">Oldest first. Total to date is the total paid to Main after that payment. Tap Edit to fix or delete a payment.</p>' +
    '<div class="tscroll"><table class="grid plain ledger mpledger">' +
      '<tr><th>Date</th><th>Amount</th><th class="mp-memo">Memo / Notes</th><th>Total to date</th><th></th></tr>' +
      (body || '<tr><td colspan="5" class="muted">No payments yet.</td></tr>') +
      '<tr class="total"><td>Total</td><td class="num">' + money(run) + '</td><td></td><td class="num">' + money(run) + '</td><td></td></tr>' +
    '</table></div>' +
    '<p class="muted">' + asc.length + ' payment' + (asc.length === 1 ? '' : 's') + '</p>' +
    '<p><button class="big alt" data-h="#/mainpay">Back to Paid to Main</button></p>';
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
// Shared form for a new payment (r = null) and editing one (r = the saved row).
function mainPayForm(r, backLedger = false) {
  const t = todayRegina();
  const editing = !!r;
  const backTo = backLedger ? '#/mainpay/ledger' : '#/mainpay/history';
  const d = editing ? r.pay_date : t;
  setHead(editing ? 'Edit payment' : 'Add a payment');
  $app.innerHTML = `<h2>${editing ? 'Edit payment' : 'Add a payment'}</h2>
    <p class="muted">Date of the payment</p>
    <input type="date" id="mp-date" value="${esc(d)}" max="${t}">
    <p class="muted">Amount ($)</p>
    <p><input type="text" id="mp-amt" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${editing ? esc(r2(r.amount)) : ''}"></p>
    <p class="muted">Memo / Notes</p>
    <p><input type="text" id="mp-memo" autocomplete="off" maxlength="200" placeholder="" value="${editing ? esc(r.memo || '') : ''}"></p>
    <p><button class="big alt" data-h="${editing ? backTo : '#/mainpay'}">${editing ? (backLedger ? 'Back to Payment History Ledger' : 'Back to Payment History') : 'Back to Paid to Main'}</button></p>
    ${editing ? `<p style="margin-top:24px"><button class="big danger" id="mp-del">Delete payment</button></p>` : ''}
    <div style="height:90px"></div>
    <div class="savebar"><div class="tot" id="mp-tot"></div><button id="mp-save">${editing ? 'Save changes' : 'Save payment'}</button></div>`;
  const el = id => document.getElementById(id);
  const snap = () => [el('mp-date').value, el('mp-amt').value.trim(), el('mp-memo').value.trim()].join('|');
  const upd = () => { const a = parseMoney(el('mp-amt').value); el('mp-tot').innerHTML = a > 0 ? `Payment <b>${money(a)}</b>` : ''; };
  el('mp-amt').oninput = upd; upd();
  const start = snap();
  leaveGuard = () => snap() === start || ((window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn("You haven't saved this payment. Leave without saving?") : confirm("You haven't saved this payment. Leave without saving?"));
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  el('mp-save').onclick = async () => {
    const dt = el('mp-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    if (dt > todayRegina()) return toast('A payment cannot be dated in the future.');
    const amt = parseMoney(el('mp-amt').value);
    if (!(amt > 0)) { el('mp-amt').focus(); return toast('Type an amount greater than 0 (numbers only, up to 2 decimals).'); }
    const memo = el('mp-memo').value.trim();
    if (editing && snap() === start) { leaveGuard = null; return go(backTo); }
    if (!confirm(editing ? `Save these changes? Payment of ${money(amt)} to Main on ${nice(dt)}.` : `Save a payment of ${money(amt)} to Main on ${nice(dt)}?`)) return;
    try {
      el('mp-save').disabled = true;
      if (editing) {
        const saved = await q(sb.from('main_payments').update({ pay_date: dt, amount: r2(amt), memo: memo || null }).eq('id', r.id).select('id'));
        if (!saved || !saved.length) { el('mp-save').disabled = false; return toast('This payment could not be changed (it may have been deleted, or there is no permission).'); }
        toast('Payment updated');
      } else {
        await q(sb.from('main_payments').insert({ pay_date: dt, amount: r2(amt), memo: memo || null, source: 'app' }));
        toast('Payment saved');
      }
      leaveGuard = null; go(editing ? backTo : '#/mainpay/history');
    } catch (e) {
      el('mp-save').disabled = false;
      if (mainPayMissing(e)) toast('Paid to Main is not set up yet.'); else fail(e);
    }
  };
  if (editing) el('mp-del').onclick = async () => {
    if (!confirm(`Delete this payment of ${money(r.amount)} on ${nice(r.pay_date)}? A copy is kept in the change history.`)) return;
    try {
      const gone = await q(sb.from('main_payments').delete().eq('id', r.id).select('id'));
      if (!gone || !gone.length) return toast('This payment could not be deleted (it may already be deleted, or there is no permission).');
      toast('Payment deleted'); leaveGuard = null; go(backTo);
    } catch (e) { fail(e); }
  };
}
function viewMainPayNew() { mainPayForm(null); }
async function viewMainPayEdit(id) {
  const backLedger = /\?back=ledger\b/.test(location.hash || '');
  id = String(id || '').split('?')[0];
  let rows;
  try { rows = await q(sb.from('main_payments').select('id, pay_date, amount, memo').eq('id', id)); }
  catch (e) { if (!mainPayMissing(e)) throw e; return mainPayNotReady(); }
  if (!rows.length) { toast('That payment is no longer there.'); return go(backLedger ? '#/mainpay/ledger' : '#/mainpay/history'); }
  mainPayForm(rows[0], backLedger);
}

// ---------- router ----------

// ---------- Deliveries (Lee approved Dec 7 2026, t1959u) ----------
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
  });
  list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return list;
}
const deliveryKeyParam = key => encodeURIComponent(key);
function newDeliveryGroup() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
const productName = id => (productById(id) || {}).display_name || ('Product ' + id);

// Cost and paid were removed from the delivery screens (Dec 10 2026, owner: "Just boxes come in"). They are never shown or
// entered, but a line kept while editing carries its stored cost/paid (columns, or the old note marker) so nothing is wiped.
function keepStoredDeliveryMoney(l, o) {
  if (deliveryCols) {
    if (o.cost !== '' && o.cost !== null && o.cost !== undefined) l.keepCost = Number(o.cost);
    if (o.paid !== '' && o.paid !== null && o.paid !== undefined) l.keepPaid = Number(o.paid);
  } else {
    const { meta } = parseDeliveryMeta(o.rawNote);
    const km = {}; if ('cost' in meta) km.cost = meta.cost; if ('paid' in meta) km.paid = meta.paid;
    if (Object.keys(km).length) l.keepMeta = km;
  }
}
// Write one delivery (list of product lines). existing = rows of the delivery being edited (replaced), or [].
async function saveDelivery(head, lines, existing) {
  await detectDeliveryStorage();
  const group = (existing.find(r => r.group) || {}).group || newDeliveryGroup();
  const meta = {};
  if (!deliveryCols) { meta.g = group; if (head.sourceNote) meta.src = head.sourceNote; }
  const rows = lines.map(l => {
    const m = { ...meta };
    if (!deliveryCols) { if (l.keepMeta && 'cost' in l.keepMeta) m.cost = l.keepMeta.cost; if (l.keepMeta && 'paid' in l.keepMeta) m.paid = l.keepMeta.paid; }
    const row = {
      move_date: head.date, product_id: l.product_id, move_type: 'restock_in', quantity_boxes: l.boxes, stock_delta: l.boxes,
      location_id: l.location_id ?? head.location_id ?? null, source: l.source || 'delivery', note: buildDeliveryNote(head.note, m),
    };
    if (deliveryCols) {
      row.delivery_group = group; row.source_note = head.sourceNote || null;
      // Cost and paid are no longer shown or entered (Dec 10 2026). New lines store nothing; an edited line keeps what was stored.
      // Always sent (null when nothing was stored) so every row of one insert has the same keys.
      row.cost = l.keepCost !== undefined ? l.keepCost : null;
      row.amount_paid = l.keepPaid !== undefined ? l.keepPaid : null;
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

// ---------- Return to Main ----------
// Stored as movements rows: move_type adjustment (already allowed on the live table),
// source "return", positive quantity_boxes, negative stock_delta. Optional cost and
// amount_paid stay empty so credits can be added later without a new shape.
const returnSelect = () => 'id, move_date, product_id, quantity_boxes, whole_boxes, loose_cartons, location_id, source, note, move_type, stock_delta' + (deliveryCols ? ', delivery_group, source_note, cost, amount_paid' : '');
function groupReturnsSafe(rows) {
  if (window.DepotReturns) return DepotReturns.groupReturns(rows);
  return [];
}
async function loadReturnMoveRows() {
  await detectDeliveryStorage();
  const rows = await q(sb.from('movements').select(returnSelect()).eq('source', 'return').order('move_date', { ascending: false }).order('id'));
  return rows.filter(r => !window.DepotReturns || DepotReturns.isReturnRow(r)).map(r => ({
    move_date: r.move_date, product_id: r.product_id, quantity_boxes: Number(r.quantity_boxes),
  }));
}
async function loadReturnRows() {
  await detectDeliveryStorage();
  let rows;
  try {
    rows = await q(sb.from('movements').select(returnSelect()).eq('source', 'return').order('move_date', { ascending: false }).order('id'));
  } catch (e) {
    rows = await q(sb.from('movements').select(returnSelect()).eq('move_type', 'adjustment').order('move_date', { ascending: false }).order('id'));
  }
  return rows.filter(r => window.DepotReturns ? DepotReturns.isReturnRow(r) : r.source === 'return').map(r => {
    const parsed = window.DepotReturns ? DepotReturns.parseReturnMeta(r.note) : { note: r.note, meta: {} };
    const group = (deliveryCols && r.delivery_group) ? String(r.delivery_group) : String(parsed.meta.g || '');
    return {
      id: r.id, date: r.move_date, product_id: r.product_id, boxes: Number(r.quantity_boxes),
      whole_boxes: r.whole_boxes, loose_cartons: r.loose_cartons, location_id: r.location_id,
      source: r.source, rawNote: r.note, note: parsed.note, group,
      cost: deliveryCols ? r.cost : '', paid: deliveryCols ? r.amount_paid : '',
    };
  });
}
async function saveReturn(head, lines, existing) {
  await detectDeliveryStorage();
  const group = (existing.find(r => r.group) || {}).group || (window.DepotReturns ? DepotReturns.newReturnGroup() : ('r' + Date.now().toString(36)));
  const rows = window.DepotReturns
    ? DepotReturns.buildReturnRows(head, lines.map(l => {
        const o = existing.find(x => x.product_id === l.product_id);
        if (o) {
          if (o.cost !== '' && o.cost != null) l.keepCost = Number(o.cost);
          if (o.paid !== '' && o.paid != null) l.keepPaid = Number(o.paid);
        }
        return l;
      }), { group, deliveryCols })
    : [];
  if (!rows.length) throw new Error('Nothing to save.');
  const inserted = await q(sb.from('movements').insert(rows).select('id'));
  if (existing.length) {
    try { await q(sb.from('movements').delete().in('id', existing.map(r => r.id))); }
    catch (e) {
      try { await q(sb.from('movements').delete().in('id', inserted.map(r => r.id))); } catch (e2) { /* ignore */ }
      throw e;
    }
  }
  return inserted.length;
}

async function viewReturnRead(key) {
  const backHash = '#/deliveries';
  setHead('Deliveries & Returns');
  const rows = await loadReturnRows();
  const d = groupReturnsSafe(rows).find(x => x.key === key);
  if (!d) { toast('That return was not found.'); return go(backHash); }
  const qty = {};
  d.lines.forEach(l => { qty[l.product_id] = (qty[l.product_id] || 0) + l.boxes; });
  const items = S.products.filter(p => r2(qty[p.id] || 0) > 0);
  const known = new Set(items.map(p => p.id));
  let total = 0;
  const body = famGroups(items).map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    total += sum;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  Object.keys(qty).forEach(id => { if (![...known].some(k => String(k) === String(id))) total += Number(qty[id]); });
  total = r2(total);
  $app.innerHTML = `
    <div class="card return-card">
      <div class="muted"><span class="ret-badge">Return</span> Return to Main</div>
      <div style="font-size:24px;font-weight:700">${esc(nice(d.date))}</div>
      <div style="font-size:30px;font-weight:700" class="neg">-${f2(total)} boxes</div>
      ${d.note ? `<div class="muted">${esc(d.note)}</div>` : ''}
    </div>
    <table class="grid plain"><thead><tr><th>Product</th><th>Boxes</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num neg">-${f2(total)}</td></tr>
    </tbody></table>
    <p class="muted">Read-only. Tap Edit to change this return.</p>
    <p><button class="big" data-h="#/deliveries/return/edit/${deliveryKeyParam(d.key)}">Edit</button></p>
    <p><button class="big alt" data-h="${backHash}">Back to Deliveries &amp; Returns</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}

async function viewReturnEdit(key) {
  const backHash = '#/deliveries';
  setHead(key ? 'Edit return' : 'Return to Main');
  const rows = await loadReturnRows();
  const d = key ? groupReturnsSafe(rows).find(x => x.key === key) : null;
  if (key && !d) { toast('That return was not found.'); return go(backHash); }
  const vals = {};
  if (d) d.lines.forEach(l => {
    const cur = vals[l.product_id] || { b: 0, c: 0 };
    if (l.whole_boxes != null || l.loose_cartons) {
      cur.b = r2(cur.b + Number(l.whole_boxes || 0));
      cur.c = (cur.c || 0) + Number(l.loose_cartons || 0);
    } else {
      cur.b = r2(cur.b + Number(l.boxes || 0));
    }
    vals[l.product_id] = cur;
  });
  const date = d ? d.date : today();
  const title = d ? 'Edit return' : 'Return to Main';
  const hiddenRetired = Object.keys(vals).filter(pid => !S.products.some(p => String(p.id) === String(pid)) && r2((vals[pid].b || 0) + (vals[pid].c || 0)) > 0);
  const editBackHash = d ? `#/deliveries/return/view/${deliveryKeyParam(d.key)}` : backHash;
  const editBackLabel = d ? 'Back to return' : 'Back to Deliveries & Returns';
  $app.innerHTML = `<h2>${title}</h2>
    <p class="muted">Date the boxes went back (today or any past date)</p>
    <input type="date" id="rt-date" value="${esc(date)}" max="${today()}">
    <p class="muted">Notes (optional)</p>
    <p><textarea id="note" rows="3" placeholder="Optional">${esc(d ? d.note : '')}</textarea></p>
    <p class="muted">Boxes and loose cartons going back. Partial boxes are fine.</p>
    ${gridHtml(vals)}
    ${hiddenRetired.map(pid => `<input type="hidden" data-p="${pid}" data-k="b" value="${esc(r2(vals[pid].b || 0))}"><input type="hidden" data-p="${pid}" data-k="c" value="${esc(vals[pid].c || 0)}">`).join('')}
    ${d ? `<p style="margin-top:24px"><button class="big danger" id="rt-del">Delete this return</button></p>` : ''}
    <p><button class="big alt" data-h="${editBackHash}">${editBackLabel}</button></p>
    <div style="height:90px"></div>
    <div class="savebar"><div class="tot" id="rt-tot"></div><button id="rt-save">Save return</button></div>`;
  const readLines = () => {
    const { lines, bad } = readGrid();
    const byId = {};
    lines.forEach(l => { byId[l.product_id] = { product_id: l.product_id, boxes: l.boxes, loose_cartons: l.loose_cartons }; });
    $app.querySelectorAll('input[type=hidden][data-p]').forEach(el => {
      const id = +el.dataset.p;
      byId[id] = byId[id] || { product_id: id, boxes: 0, loose_cartons: 0 };
      const n = numVal(el); if (isNaN(n)) return;
      if (el.dataset.k === 'b') byId[id].boxes = n; else byId[id].loose_cartons = n;
    });
    const out = [];
    Object.values(byId).forEach(l => {
      const p = productById(l.product_id);
      const boxes = window.DepotReturns ? DepotReturns.lineBoxes(l.boxes, l.loose_cartons, p) : r2(l.boxes + l.loose_cartons / ((p && p.cartons_per_box) || 50));
      if (boxes > 0) out.push({ product_id: l.product_id, boxes, whole_boxes: l.boxes, loose_cartons: l.loose_cartons });
    });
    return { lines: out, bad };
  };
  const upd = () => { const { lines } = readLines(); document.getElementById('rt-tot').innerHTML = `<b class="neg">-${f2(lines.reduce((a, l) => a + l.boxes, 0))}</b> boxes`; };
  wireGrid(upd); upd();
  watchUnsaved('return');
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('rt-save').onclick = async () => {
    const { lines, bad } = readLines();
    if (bad) { bad.focus(); return toast('Check that number (no minus).'); }
    const dt = document.getElementById('rt-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    if (dt > today()) return toast('A return cannot be dated in the future.');
    if (!lines.length) return toast('Type boxes or loose cartons for at least one product.');
    if (d && !confirm(`Replace this return (${nice(d.date)}, ${f2(d.total)} boxes) with the new values?`)) return;
    const head = { date: dt, note: document.getElementById('note').value };
    try {
      document.getElementById('rt-save').disabled = true;
      await saveReturn(head, lines, d ? d.lines : []);
      toast(d ? 'Return updated' : 'Return saved'); leaveGuard = null; go(backHash);
    } catch (e) { fail(e); document.getElementById('rt-save').disabled = false; }
  };
  const del = document.getElementById('rt-del');
  if (del) del.onclick = async () => {
    if (!confirm(`Delete this return (${nice(d.date)}, ${f2(d.total)} boxes)? This cannot be undone.`)) return;
    try { await q(sb.from('movements').delete().in('id', d.lines.map(l => l.id)).eq('source', 'return')); toast('Return deleted'); leaveGuard = null; go(backHash); } catch (e) { fail(e); }
  };
}

async function viewDeliveries(sub, key, from) {
  if (sub === 'new') return viewDeliveryEdit(null);
  if (sub === 'view') return viewDeliveryRead(decodeURIComponent(key || ''), from);
  if (sub === 'edit') return viewDeliveryEdit(decodeURIComponent(key || ''), from);
  if (sub === 'import') return viewDeliveryImport();
  if (sub === 'return') {
    if (key === 'view') return viewReturnRead(decodeURIComponent(from || ''));
    if (key === 'edit') return viewReturnEdit(decodeURIComponent(from || ''));
    return viewReturnEdit(null);
  }
  setHead('Deliveries & Returns');
  const rows = await loadDeliveryRows();
  const list = groupDeliveries(rows);
  const retRows = await loadReturnRows();
  const retList = groupReturnsSafe(retRows);
  const items = (window.DepotReturns ? DepotReturns.historyItems(list, retList) : list.map(d => ({ kind: 'delivery', date: d.date, total: d.total, key: d.key, sourceNote: d.sourceNote, note: d.note })));
  const delTotal = r2(list.reduce((a, d) => a + d.total, 0));
  const retTotal = r2(retList.reduce((a, d) => a + d.total, 0));
  $app.innerHTML = `<h2>Deliveries &amp; Returns</h2>
    <button class="big" data-h="#/deliveries/new">New Delivery</button>
    <button class="big alt" data-h="#/deliveries/return">Return to Main</button>
    <h3>Delivery History</h3>
    <div class="card">
      <div class="row"><span>Deliveries</span><b>+${f2(delTotal)} boxes</b></div>
      <div class="row"><span>Returns to Main</span><b class="neg">-${f2(retTotal)} boxes</b></div>
    </div>
    ${items.map(item => historyRowHtml(item)).join('')
      || '<p class="muted">No deliveries or returns yet.</p>'}
    <button class="big alt" data-h="#/deliveries/import">Paste / CSV import</button>
    <button class="big alt" id="export">Download CSV (for Google Sheets)</button>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('export').onclick = () => exportDeliveriesCsv(rows);
}
function historyRowHtml(item) {
  if (item.kind === 'return') {
    return `<button class="big alt return-row" data-h="#/deliveries/return/view/${deliveryKeyParam(item.key)}"><span class="ret-badge">Return</span>${esc(nice(item.date))}<small class="neg">-${f2(item.total)} boxes${item.note ? ' · ' + esc(shortNote(item.note)) : ''}</small></button>`;
  }
  const src = item.sourceNote || (/^found product (reload|delivery)/i.test(String(item.note || '').trim()) ? 'Found product' : '');
  return `<button class="big alt delivery-row" data-h="#/deliveries/view/${deliveryKeyParam(item.key)}">${esc(nice(item.date))} &middot; +${f2(item.total)} boxes${src ? ' &middot; ' + esc(src) : ''}</button>`;
}
// Short source label for the Delivery History list (Lee, Dec 7 2026, t1964u): the source note if set,
// otherwise "Found product" when the stored note starts with "Found product reload". Never the long note.
// Display only: stored note text is not changed.
function shortSourceLabel(d) {
  if (d.sourceNote) return d.sourceNote;
  if (/^found product (reload|delivery)/i.test(String(d.note || '').trim())) return 'Found product';
  return '';
}
function shortNote(n) { const s = String(n || '').replace(/\s+/g, ' '); return s.length > 90 ? s.slice(0, 88) + '…' : s; }

function csvCell(v) { const s = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function exportDeliveriesCsv(rows) {
  const sorted = rows.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  const head = ['date', 'product', 'boxes', 'location', 'source note', 'note'];
  const lines = [head.join(',')].concat(sorted.map(r => [r.date, productName(r.product_id), f2(r.boxes), '', r.sourceNote, r.note].map(csvCell).join(',')));
  const blob = new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'deliveries.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Read-only delivery view (Lee, Dec 7 2026, t1967u): styled like the Current count page.
// Only products with boxes > 0, grouped by category with category totals and an overall total. No notes, no inputs,
// no delete/save. Bottom: Edit (opens the edit form) + Back.
async function viewDeliveryRead(key, from) {
  // Past Entries no longer lists deliveries (Dec 7 2026, t1973u): old .../past links behave like Delivery History.
  const suffix = '';
  const backHash = '#/deliveries';
  const backLabel = 'Back to Deliveries & Returns';
  setHead('Deliveries & Returns');
  const rows = await loadDeliveryRows();
  const d = groupDeliveries(rows).find(x => x.key === key);
  if (!d) { toast('That delivery was not found.'); return go(backHash); }
  const qty = {};
  d.lines.forEach(l => { qty[l.product_id] = (qty[l.product_id] || 0) + l.boxes; });
  const items = S.products.filter(p => r2(qty[p.id] || 0) > 0);   // active products only (Dec 10 2026)
  // products not in the product list (shouldn't happen) still counted in the total
  const known = new Set(items.map(p => p.id));
  let total = 0;
  const body = famGroups(items).map(g => {
    const sum = r2(g.items.reduce((a, p) => a + (qty[p.id] || 0), 0));
    total += sum;
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(sum)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}</td><td class="num">${f2(qty[p.id] || 0)}</td></tr>`).join('');
  }).join('');
  Object.keys(qty).forEach(id => { if (![...known].some(k => String(k) === String(id))) total += Number(qty[id]); });
  total = r2(total);
  const src = shortSourceLabel(d);
  $app.innerHTML = `
    <div class="card">
      <div class="muted">Delivery</div>
      <div style="font-size:24px;font-weight:700">${esc(nice(d.date))}</div>
      <div style="font-size:30px;font-weight:700">+${f2(total)} boxes</div>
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
async function viewDeliveryEdit(key, from, newDate, mode) {
  // Opened from Past entries (Lee approved Dec 7 2026): back / after save / after delete returns to Past entries.
  // Past Entries no longer lists deliveries (Dec 7 2026, t1973u): old .../past links behave like Delivery History.
  const suffix = '';
  const backHash = '#/deliveries';
  const backLabel = 'Back to Deliveries & Returns';
  setHead('Deliveries & Returns');
  const rows = await loadDeliveryRows();
  const d = key ? groupDeliveries(rows).find(x => x.key === key) : null;
  // Editing an existing delivery: the Back button returns to its read-only view (t1967u). After save / delete: back to the list. New delivery: back to the list.
  const editBackHash = d ? `#/deliveries/view/${deliveryKeyParam(d.key)}${suffix}` : backHash;
  const editBackLabel = d ? 'Back to delivery' : backLabel;
  if (key && !d) { toast('That delivery was not found.'); return go(backHash); }
  const vals = {};
  if (d) d.lines.forEach(l => { vals[l.product_id] = (vals[l.product_id] || 0) + l.boxes; });
  // Add a Missed Delivery (Dec 7 2026): only dates before today; defaults to yesterday.
  const yd = new Date(Date.now() - 864e5); const yesterday = new Date(yd.getTime() - yd.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const isNew = !d;
  const date = d ? d.date : (newDate || yesterday);
  const title = d ? 'Edit delivery' : (mode === 'new' ? 'New Delivery' : 'Add a Missed Delivery');
  const sameDayAt = dt => groupDeliveries(rows).filter(x => x.date === dt);
  const sameDay = isNew ? groupDeliveries(rows).filter(x => x.date === date) : [];
  // A retired product's line on this delivery is not shown, but is carried along (hidden) so saving never drops it (Dec 10 2026).
  const hiddenRetired = Object.keys(vals).filter(pid => !S.products.some(p => String(p.id) === String(pid)) && r2(vals[pid]) > 0);
  $app.innerHTML = `<h2>${title}</h2>
    <p class="muted">Date it came in (today or any past date)</p>
    <input type="date" id="dl-date" value="${esc(date)}" max="${today()}">
    ${sameDay.length ? `<p class="card" id="dl-same">There ${sameDay.length === 1 ? 'is already 1 delivery' : 'are already ' + sameDay.length + ' deliveries'} on this date (${sameDay.map(x => f2(x.total) + ' boxes').join(', ')}). Saving adds another one. To change it, open it in Delivery History.</p>` : ''}
    <p class="muted">Where it came from (optional, any words; for example Edmonton or Found product). It is never our local Main storage.</p>
    <p><input type="text" id="dl-src" list="dl-src-list" value="${esc(d ? d.sourceNote : '')}" placeholder="Optional"><datalist id="dl-src-list"><option value="Edmonton"><option value="Found product"></datalist></p>
    <p class="muted">Boxes per product.</p>
    <table class="grid"><thead><tr><th>Product</th><th>Boxes</th></tr></thead><tbody>
    ${famGroups(S.products).map(g => `<tr class="fam"><td colspan="2">${esc(g.fam)}</td></tr>` + g.items.map(p => `<tr>
      <td class="name">${esc(p.display_name)}</td>
      <td class="num"><input data-p="${p.id}" data-k="b" inputmode="decimal" value="${vals[p.id] ? esc(r2(vals[p.id])) : ''}" aria-label="${esc(p.display_name)} boxes"></td></tr>`).join('')).join('')}
    ${hiddenRetired.map(pid => `<input type="hidden" data-p="${pid}" data-k="b" value="${esc(r2(vals[pid]))}">`).join('')}
    </tbody></table>
    ${d ? `<p style="margin-top:24px"><button class="big danger" id="dl-del">Delete this delivery</button></p>` : ''}
    <p><button class="big alt" data-h="${editBackHash}">${editBackLabel}</button></p>
    <div style="height:90px"></div>
    <div class="savebar"><div class="tot" id="dl-tot"></div><button id="dl-save">Save delivery</button></div>`;
  const readLines = () => {
    const m = {}; let bad = null;
    $app.querySelectorAll('.grid input').forEach(el => {
      const n = numVal(el); if (isNaN(n)) { bad = bad || el; return; }
      m[el.dataset.p] = m[el.dataset.p] || { b: 0 };
      if (el.dataset.k === 'b') m[el.dataset.p].b = n;
    });
    const lines = Object.keys(m).filter(pid => m[pid].b > 0).map(pid => ({ product_id: +pid, boxes: r2(m[pid].b) }));
    return { lines, bad };
  };
  const upd = () => { const { lines } = readLines(); document.getElementById('dl-tot').innerHTML = `<b>${f2(lines.reduce((a, l) => a + l.boxes, 0))}</b> boxes`; };
  $app.querySelectorAll('.grid input').forEach(el => el.oninput = upd); upd();
  watchUnsaved('delivery');
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('dl-save').onclick = async () => {
    const { lines, bad } = readLines();
    if (bad) { bad.focus(); return toast('Check that number (no minus).'); }
    const dt = document.getElementById('dl-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) return toast('Pick a date.');
    if (dt > today()) return toast('A delivery cannot be dated in the future.');
    const srcText = document.getElementById('dl-src').value.trim();
    if (/^main(\s+(storage|depot|depot storage))?$/i.test(srcText)) return toast('Main is our local storage, not a source. Leave the source blank, or type where it really came from (for example Edmonton).');
    if (!lines.length) return toast('Type boxes for at least one product.');
    if (d && !confirm(`Replace this delivery (${nice(d.date)}, ${f2(d.total)} boxes) with the new values?`)) return;
    if (!d) { const dup = sameDayAt(dt).find(x => x.total === r2(lines.reduce((a, l) => a + l.boxes, 0))); if (dup && !confirm(`A delivery of ${f2(dup.total)} boxes is already saved on ${nice(dt)}. Save this one as well?`)) return; }
    // The notes field was removed from the edit form (Lee, Dec 7 2026, t1967u): keep the stored note exactly as it is.
    const head = { date: dt, location_id: null, sourceNote: srcText, note: d ? (d.lines[0].rawNote ?? d.note ?? '') : '' };
    // keep each product line's original source (seed / app / delivery) and stored location when editing (t1966u: never change stored locations)
    // A product added while editing takes the delivery's own source, so a backfilled delivery keeps its backfill marker (source + group).
    lines.forEach(l => { const o = d && d.lines.find(x => x.product_id === l.product_id); if (o) { l.source = o.source; l.location_id = o.location_id ?? null; keepStoredDeliveryMoney(l, o); } else if (d) { l.source = d.lines[0].source; l.location_id = d.lines[0].location_id ?? null; } });
    try {
      document.getElementById('dl-save').disabled = true;
      await saveDelivery(head, lines, d ? d.lines : []);
      toast(d ? 'Delivery updated' : 'Delivery saved'); leaveGuard = null; go(backHash);
    } catch (e) { fail(e); document.getElementById('dl-save').disabled = false; }
  };
  const del = document.getElementById('dl-del');
  if (del) del.onclick = async () => {
    if (!confirm(`Delete this delivery (${nice(d.date)}, ${f2(d.total)} boxes)? This cannot be undone.`)) return;
    try { await q(sb.from('movements').delete().in('id', d.lines.map(l => l.id)).eq('move_type', 'restock_in')); toast('Delivery deleted'); leaveGuard = null; go(backHash); } catch (e) { fail(e); }
  };
}

// ---------- bulk paste / CSV import ----------
const normName = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const PRODUCT_ALIASES = {
  // Renamed Dec 9 2026: "CF - Brown" / "CL - Brown" -> "CF Nexus Style" / "CL Nexus Style" (same products, codes CANADIAN_CF / CANADIAN_CL).
  'cf nexus style': 'CF Nexus Style', 'cfs nexus style': 'CF Nexus Style', 'brown cf': 'CF Nexus Style', 'the brown cf': 'CF Nexus Style',
  'canadian cf': 'CF Nexus Style', 'cf brown': 'CF Nexus Style', 'cf - brown': 'CF Nexus Style',
  'cl nexus style': 'CL Nexus Style', 'nexus style cls': 'CL Nexus Style', 'brown cl': 'CL Nexus Style', 'the brown cl': 'CL Nexus Style',
  'canadian cl': 'CL Nexus Style', 'cl brown': 'CL Nexus Style', 'cl - brown': 'CL Nexus Style',
  'dumont': 'dM Original', 'dumont original': 'dM Original', 'dm': 'dM Original',
  'playfair menthol': 'PFM', 'playfair full': 'PFF', 'playfair light': 'PFL',
  'rolled gold light': 'RGL', 'rolled gold full': 'RGF', 'goose blue': 'GB', 'goose red': 'GR',
  'discount': 'DL', 'discount light': 'DL', 'discount lights': 'DL', 'dl': 'DL', 'discount blue': 'DL',  // DL = Discount Lights = Discount Blue; display name changed to DL Dec 10 2026
  'df': 'DF', 'discount full': 'DF', 'discount fulls': 'DF', 'discount red': 'DF',  // DF = Discount Full = Discount Fulls = Discount Red (added Dec 18 2026, Regular, 50 cartons/box)
};
// CS R / CS R (25 pac) (Lee, Dec 10 2026 12:42 PM CST): new product code CS_REAL (display "CS R") sits right before
// CS_R "CS R (25 pac)". Bare "CS R" means CS_REAL for dates from Dec 10 2026 on, and CS_R (25 pac) before that.
// No date on the row = use today's date. The raw text "CS_R" (underscore), any "25 pac" wording and Miles 25 pacs
// always mean CS_R.
const CS_NEW_FROM = '2026-12-10';
function csOverride(raw, n, date, all) {
  const pac = all.find(x => x.code === 'CS_R'); const nw = all.find(x => x.code === 'CS_REAL');
  if (n.includes('miles') && (n.includes('25') || n === 'cs miles' || n === 'miles')) return pac || null;
  if (n.replace('25pac', '25 pac').includes('25 pac')) return n.startsWith('cs') ? (pac || null) : null;
  if (String(raw || '').trim().toUpperCase() === 'CS_R') return pac || null;
  if (n === 'cs r') {
    const d = date || today();
    if (nw && d >= CS_NEW_FROM) return nw;
    return pac || null;
  }
  return null;
}
function findProduct(name, date) {
  const n = normName(name); if (!n) return null;
  const all = S.products;   // retired products are never matched by the paste/CSV import (Dec 10 2026)
  const cs = csOverride(name, n, date, all); if (cs) return cs;
  let p = all.find(x => normName(x.display_name) === n) || all.find(x => normName(x.code) === n);
  if (!p) p = all.find(x => (x.aliasList || []).some(a => normName(a) === n));
  if (!p) { const aliasKey = Object.keys(PRODUCT_ALIASES).find(k => normName(k) === n); if (aliasKey) p = all.find(x => x.display_name === PRODUCT_ALIASES[aliasKey] && !x.aliasesSaved); }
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
const IMPORT_COLS = { date: ['date'], product: ['product', 'item'], boxes: ['boxes', 'quantity', 'qty'], location: ['location', 'place'], note: ['note', 'notes'], source: ['source', 'source note'], }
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
  if (map) body = raw.slice(1); else map = { date: 0, product: 1, boxes: 2, note: 3 };   // no header: new order without location (t1966u)
  const out = []; const errors = [];
  body.forEach((cells, idx) => {
    const get = k => (k in map && cells[map[k]] !== undefined) ? String(cells[map[k]]).trim() : '';
    const line = idx + (body === raw ? 1 : 2);
    const r = { line, dateText: get('date'), productText: get('product'), boxesText: get('boxes'), locationText: get('location'), note: get('note'), sourceNote: get('source'), problems: [] };
    r.date = parseDeliveryDate(r.dateText); if (!r.date) r.problems.push(`bad date "${r.dateText}"`);
    const p = findProduct(r.productText, r.date); if (p) r.product_id = p.id; else r.problems.push(`unknown product "${r.productText}"`);
    const b = Number(r.boxesText); if (r.boxesText === '' || !isFinite(b) || b <= 0) r.problems.push(`bad boxes "${r.boxesText}"`); else r.boxes = r2(b);
    r.location_id = null;   // deliveries have no location (t1966u); a location column in the paste is ignored
    if (r.problems.length) errors.push(`Line ${line}: ${r.problems.join(', ')}`);
    out.push(r);
  });
  return { rows: out, errors };
}
async function viewDeliveryImport() {
  setHead('Deliveries & Returns');
  $app.innerHTML = `<h2>Paste / CSV import</h2>
    <p class="muted">Paste rows from a sheet or CSV. Columns: date, product, boxes, note (a header row is optional; add a "source" column for where it came from, such as Edmonton, or leave it out; an old "location" column is ignored). Dates like 2026-11-27 or Nov 27. Nothing is saved until you confirm.</p>
    <textarea id="imp-text" rows="8" style="width:100%" placeholder="date,product,boxes,note&#10;2026-11-15,CO,20,"></textarea>
    <p><input type="file" id="imp-file" accept=".csv,text/csv,text/plain"></p>
    <button class="big alt" id="imp-preview">Preview</button>
    <div id="imp-out"></div>
    <p><button class="big alt" data-h="#/deliveries">Back to Deliveries &amp; Returns</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
  document.getElementById('imp-file').onchange = async e => { const f = e.target.files[0]; if (f) document.getElementById('imp-text').value = await f.text(); };
  const existingDates = {};
  try { groupDeliveries(await loadDeliveryRows()).forEach(x => { existingDates[x.date] = (existingDates[x.date] || 0) + x.total; }); } catch (e) { fail(e); }
  document.getElementById('imp-preview').onclick = () => {
    const { rows, errors } = validateImport(document.getElementById('imp-text').value);
    const already = [...new Set(rows.filter(r => r.date && existingDates[r.date]).map(r => r.date))];
    const ok = rows.filter(r => !r.problems.length);
    const total = r2(ok.reduce((a, r) => a + r.boxes, 0));
    document.getElementById('imp-out').innerHTML = `
      ${errors.length ? `<div class="card err"><b>${errors.length} line(s) with problems. Fix them and preview again. Nothing will be saved.</b><br>${errors.map(esc).join('<br>')}</div>` : ''}
      ${already.length ? `<div class="card err"><b>Already in the app on: ${already.map(d => esc(nice(d)) + ' (' + f2(existingDates[d]) + ' boxes)').join(', ')}.</b> Saving adds these as extra deliveries. Remove those lines if they are the same delivery.</div>` : ''}
      <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Line</th><th>Date</th><th>Product</th><th>Boxes</th><th>Source</th></tr></thead><tbody>
      ${rows.map(r => `<tr${r.problems.length ? ' class="bad"' : ''}><td>${r.line}</td><td>${esc(r.date || r.dateText)}</td><td>${esc(r.product_id ? productName(r.product_id) : r.productText)}</td><td class="num">${r.boxes !== undefined ? f2(r.boxes) : esc(r.boxesText)}</td><td>${esc(r.sourceNote)}</td></tr>`).join('')}
      <tr class="total"><td colspan="3">Good lines: ${ok.length}</td><td class="num">${f2(total)}</td><td></td></tr>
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
          n += await saveDelivery({ date: h.date, location_id: null, note: h.note, sourceNote: h.sourceNote }, lines.map(r => ({ product_id: r.product_id, boxes: r.boxes })), []);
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
  const cycles = data.cycles;
  const latestCount = cycles.length ? cycles[0].start : null;
  const current = await currentFigureLive(data, latestCount);
  const rows = await loadDeliveryRows();
  const retRows = await loadReturnRows();
  // Always from the very beginning, opening stock 0 (Lee, Dec 7 2026, t1972u: start-date setting removed).
  const del = {};
  rows.forEach(r => addQty(del, r.product_id, r.boxes));
  retRows.forEach(r => addQty(del, r.product_id, -r.boxes));
  const ids = new Set([...Object.keys(del), ...Object.keys(current.qty)]);
  const qty = {}, dl = {}, oh = {};
  ids.forEach(id => { dl[id] = Number(del[id] || 0); oh[id] = Number(current.qty[id] || 0); qty[id] = dl[id] - oh[id]; });
  const groups = famGroups(S.products);   // active products only (Dec 10 2026)
  let tD = 0, tO = 0;
  // Totals cover every product id with data, so a hidden retired product could never make the headline short.
  ids.forEach(id => { tD += Number(dl[id] || 0); tO += Number(oh[id] || 0); });
  const body = groups.map(g => {
    const gD = r2(g.items.reduce((a, p) => a + (dl[p.id] || 0), 0));
    const gO = r2(g.items.reduce((a, p) => a + (oh[p.id] || 0), 0));
    return `<tr class="fam"><td>${esc(g.fam)}</td><td class="num">${f2(gD)}</td><td class="num">${f2(gO)}</td><td class="num">${f2(gD - gO)}</td></tr>` +
      g.items.map(p => `<tr><td class="name">${esc(p.display_name)}</td><td class="num">${dl[p.id] ? f2(dl[p.id]) : ''}</td><td class="num">${oh[p.id] ? f2(oh[p.id]) : ''}</td><td class="num"><b>${r2((dl[p.id] || 0) - (oh[p.id] || 0)) ? f2((dl[p.id] || 0) - (oh[p.id] || 0)) : ''}</b></td></tr>`).join('');
  }).join('');
  tD = r2(tD); tO = r2(tO);
  $app.innerHTML = `
    <div class="card">
      <div class="muted">Since the start &middot; opening stock 0</div>
      <div style="font-size:30px;font-weight:700">${f2(tD - tO)} boxes</div>
      <div class="muted">All deliveries minus returns ${f2(tD)} &minus; on hand now ${f2(tO)} (the Current count figure)</div>
      <p class="err" style="margin-bottom:0"><b>Incomplete until delivery history is backfilled.</b></p>
    </div>
    <div style="overflow-x:auto"><table class="grid plain"><thead><tr><th>Product</th><th>Deliveries</th><th>On hand now</th><th>Boxes moved</th></tr></thead><tbody>
    ${body}
    <tr class="total"><td>Total</td><td class="num">${f2(tD)}</td><td class="num">${f2(tO)}</td><td class="num">${f2(tD - tO)}</td></tr>
    </tbody></table></div>
    <p class="muted">Counts are checkpoints. Read-only.</p>
    <p><button class="big alt" data-h="#/deliveries">Deliveries &amp; Returns</button></p>
    <p><button class="big alt" data-h="#/moved">Back to All Cycles</button></p>`;
  $app.querySelectorAll('[data-h]').forEach(b => b.onclick = () => go(b.dataset.h));
}
async function sinceStartTotal() {
  const data = await loadMovedData();
  const cycles = data.cycles;
  const current = await currentFigureLive(data, cycles.length ? cycles[0].start : null);
  const rows = await loadDeliveryRows();
  const retRows = await loadReturnRows();
  const d = rows.reduce((a, r) => a + r.boxes, 0) - retRows.reduce((a, r) => a + r.boxes, 0);
  const o = Object.values(current.qty).reduce((a, n) => a + Number(n || 0), 0);
  return r2(d - o);
}

function dispatchOnScreen() {
  return document.body.classList.contains('dsp-on') || !!document.getElementById('dsp-tabs');
}
async function route() {
  restoreLastViewHash();
  routeHash = location.hash || '#/';
  if (!S.user) return viewLogin();
  if (routeHash === '#dispatch' || String(routeHash).indexOf('#dispatch/') === 0) {
    const tab = dispatchTabFromHash(routeHash);
    const next = hashForDispatchTab(tab || 'feed');
    history.replaceState(null, '', location.pathname + location.search + next);
    routeHash = next;
  }
  const [, page, a, b] = (location.hash || '#/').split('/');
  const parts = (location.hash || '#/').split('/');
  if (page !== 'products') { productEditorUnlocked = false; productEditorShowArchived = false; closeProductEditWarn(false); }
  if (window.dspTeardown && page !== 'dispatch') dspTeardown();
  if (window.pwoTeardown && page !== 'owe') pwoTeardown();
  window.scrollTo(0, 0);
  try {
    if (page === 'dispatch') {
      persistViewHash(location.hash || '#/dispatch', a);
      // Paint Dispatch from the saved snapshot first. Home, product lists, and
      // access checks can catch up after the feed is already on screen.
      const drawn = viewDispatch(a);
      Promise.resolve().then(async () => {
        try { await loadRef(); } catch (e) { fail(e); }
        try {
          if (window._dspHandle && window._dspHandle.refreshAuthor) window._dspHandle.refreshAuthor();
        } catch (e) { /* feed still shows any author already stored on the post */ }
        try { if (window.DepotAccess) await DepotAccess.load(); } catch (e) { fail(e); }
        if (window.DepotAccess && !DepotAccess.canSee('dispatch')) {
          toast('That section is not on this login.');
          persistViewHash('#/');
          history.replaceState(null, '', location.pathname + location.search + '#/');
          routeHash = '#/';
          return viewHome();
        }
        const whoEl = document.getElementById('who');
        if (whoEl) whoEl.textContent = S.name;
      });
      await drawn;
      return;
    }
    // Product display names (and the rest of the reference lists) can change on the server
    // while the app stays open; always reload them before drawing a page.
    try { await loadRef(); } catch (e) { fail(e); }
    try { if (window.DepotAccess) await DepotAccess.load(); } catch (e) { fail(e); }
    const sec = window.DspLogic ? DspLogic.pageSection(page, a) : 'home';
    if (sec !== 'home' && window.DepotAccess && !DepotAccess.canSee(sec)) {
      toast('That section is not on this login.');
      persistViewHash('#/');
      history.replaceState(null, '', location.pathname + location.search + '#/');
      routeHash = '#/';
      return viewHome();
    }
    persistViewHash(location.hash || '#/');
    if (page === 'counted') await viewCounted(a, b);
    else if (page === 'count') await viewCount(a, b);
    else if (page === 'restock') await viewRestock(/^\d{4}-\d{2}-\d{2}$/.test(a || '') ? a : null);
    else if (page === 'summary') await viewSummary(a, b);
    else if (page === 'estimates') { location.replace(location.pathname + location.search + '#/days' + (a ? '/' + a : '')); return; }   // old Daily estimates page removed (Dec 7 2026); renamed page is #/days
    else if (page === 'current') await viewCurrent();
    else if (page === 'value') await viewValue();
    else if (page === 'moved') await viewMoved(a);
    else if (page === 'past' || page === 'pastcount') { location.replace(location.pathname + location.search + '#/summary' + (page === 'pastcount' && a ? '/' + a : '')); return; }   // Past Entries merged into Count Summary (Dec 7 2026)
    else if (page === 'days') await viewDays(a);
    else if (page === 'deliveries') await viewDeliveries(a, b, parts[4]);
    else if (page === 'returns') { location.replace(location.pathname + location.search + (a === 'new' || !a ? '#/deliveries/return' : '#/deliveries')); return; }
    else if (page === 'trades') await viewTrades(a);
    else if (page === 'mainpay') await viewMainPay(a, b);
    else if (page === 'accounts') await viewAccounts(a, b, parts[4]);
    else if (page === 'places') await viewPlaces();
    else if (page === 'password') viewPassword();
    else if (page === 'inventory') await viewInventoryMenu();
    else if (page === 'products') await viewProductEditor(a);
    else if (page === 'access') await viewAccess();
    else if (page === 'owe') await viewPeopleWhoOwe();
    else if (page === 'boxtiers') await viewBoxTiers(a);
    else if (page === 'nightend') await viewNightEnds(a);
    else if (page === 'retail') await viewRetailMenu();
    else if (page === 'monthly') await viewMonthly(a);
    else if (page === 'cycletotals') await viewCycleTotals(a);
    else if (page === 'monthledger') await viewMonthLedger(a);
    else if (page === 'cycleledger') await viewCycleLedger(a);
    else await viewHome();
  } catch (e) { fail(e); $app.innerHTML = `<p class="err">Could not load this page.</p><button class="big" onclick="location.reload()">Try again</button>`; }
}
async function start() {
  restoreLastViewHash();
  const { data } = await sb.auth.getSession();
  S.user = data.session?.user || null;
  if (!S.user) {
    if (window.PaymentAlerts && PaymentAlerts.stop) PaymentAlerts.stop();
    return viewLogin();
  }
  if (window.PaymentAlerts && PaymentAlerts.start) PaymentAlerts.start();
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
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'SIGNED_OUT') {
    S.user = null;
    S.name = '';
    if (typeof dspClearAuthorCache === 'function') dspClearAuthorCache();
    if (window.PaymentAlerts && PaymentAlerts.stop) PaymentAlerts.stop();
    viewLogin();
    return;
  }
  // Token refresh and a resumed session must not reboot Home or remount the page.
  if (session && session.user) S.user = session.user;
});
// Later scripts (accounts, box tiers, dispatch) still have to parse. Wait until the
// document is ready so Dispatch is defined before the first route, including a reload
// that opens #/dispatch directly.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();

// Reload a stale Home Screen / cached copy when a new deploy is out.
// Future deploys must bump APP_VERSION, version.json, and the ?v= in index.html together.
async function checkAppVersion() {
  try {
    const r = await fetch('version.json?t=' + Date.now() + '-' + Math.random(), { cache: 'no-store' });
    if (!r.ok) return;
    const newV = (await r.json()).v;
    if (!newV || newV === APP_VERSION) {
      try { localStorage.removeItem('depot.reloadedForVersion'); sessionStorage.removeItem('reloadedForVersion'); } catch (e) { /* keep going */ }
      return;
    }
    let already = '';
    try { already = localStorage.getItem('depot.reloadedForVersion') || sessionStorage.getItem('reloadedForVersion') || ''; } catch (e) { already = ''; }
    if (already === newV) return;
    try {
      localStorage.setItem('depot.reloadedForVersion', newV);
      sessionStorage.setItem('reloadedForVersion', newV);
    } catch (e) { /* still try one reload */ }
    restoreLastViewHash();
    const hash = location.hash || (readSavedView() !== '#/' ? readSavedView() : '');
    location.replace(location.pathname + '?v=' + encodeURIComponent(newV) + hash);
  } catch (e) { /* ignore; keep the loaded copy */ }
}
function isHomeHash() {
  const h = location.hash;
  return !h || h === '#' || h === '#/';
}
let lastHomeRefresh = 0;
async function refreshHomeIfForeground() {
  if (!S.user) return;
  if (dispatchOnScreen()) return;
  restoreLastViewHash();
  if (dispatchOnScreen() || !isHomeHash()) {
    const inv = location.hash === '#/inventory';
    if (!inv) return;
  }
  const inv = location.hash === '#/inventory';
  if (!isHomeHash() && !inv) return;
  const now = Date.now();
  if (now - lastHomeRefresh < 500) return;
  try { await (inv ? viewInventoryMenu() : viewHome()); } catch (e) { fail(e); }
}
function onComeToFront() {
  restoreLastViewHash();
  checkAppVersion();
  refreshHomeIfForeground();
}
checkAppVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onComeToFront(); });
window.addEventListener('pageshow', onComeToFront);
