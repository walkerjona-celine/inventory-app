/* Dispatch feed, customer cards, meet spots, and section access.
   Posts, customers, meet spots, SMS templates, and roles live in app_settings
   (dsp:<id>, dsp:cust:<id>, dsp:meet:<id>, dsp:sms_templates, access:role:<email>, pwo:<id>), the same
   store Accounts already uses, so this works on the current Supabase project with no new table.
   Compressed Dispatch photos live under media:dsp:<id>, which dsp:% queries skip.
   Customer addresses are delivery addresses. Meet pins are saved spots.
   Nothing here writes a base location, a GPS trail, or a history of stops. */

const DSP_MISS = e => /app_settings|schema cache|does not exist|PGRST20/i.test((e && e.message) || '');
function dspEsc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function dspToast(msg) { if (typeof toast === 'function') toast(msg, 5000); }
function applyNight(on) {
  document.body.classList.toggle('night', !!on);
  try { localStorage.setItem('depot.night', on ? '1' : '0'); } catch (e) { /* keep the toggle for this page */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', on ? '#161e2b' : '#2563eb');
}
window.applyNight = applyNight;
window.depotNightOn = function () { return document.body.classList.contains('night'); };
try { if (localStorage.getItem('depot.night') === '1') applyNight(true); } catch (e) { /* private mode */ }

const DepotAccess = {
  records: {},
  known: [],
  email: '',
  access: null,
  storage: true,
  async load() {
    this.known = ((typeof C !== 'undefined' && C.people) || []).map(p => String(p.email || '').toLowerCase());
    this.email = (typeof S !== 'undefined' && S.user && S.user.email || '').toLowerCase();
    try {
      const rows = await q(sb.from('app_settings').select('key,value').like('key', 'access:role:%'));
      const records = {};
      (rows || []).forEach(r => {
        let v; try { v = JSON.parse(r.value); } catch (e) { return; }
        const em = String((v && v.email) || String(r.key || '').replace(/^access:role:/, '')).toLowerCase();
        if (em) records[em] = v;
      });
      this.records = records;
      this.storage = true;
    } catch (e) {
      if (!DSP_MISS(e)) dspToast('Access settings could not be read. Using the usual logins.');
      this.storage = false;
      this.records = this.records || {};
    }
    this.access = DspLogic.effectiveAccess(this.records[this.email] || null, this.email, this.known);
    this.remember();
    return this.access;
  },
  canSee(section) {
    const access = this.access || DspLogic.effectiveAccess(null, this.email, this.known);
    return DspLogic.canSeeSection(access, section);
  },
  remember() {
    const people = [];
    const seen = new Set();
    ((typeof C !== 'undefined' && C.people) || []).forEach(p => {
      const email = String(p.email || '').toLowerCase();
      if (!email || seen.has(email)) return;
      seen.add(email);
      people.push({ name: p.name, email: p.email });
    });
    Object.keys(this.records || {}).forEach(email => {
      if (seen.has(email)) return;
      const rec = this.records[email] || {};
      people.push({ name: rec.name || email, email: rec.email || email });
    });
    try { localStorage.setItem('depot.people.v1', JSON.stringify(people)); } catch (e) { /* sign-in still lists the built-in names */ }
  },
};
window.DepotAccess = DepotAccess;

function accessDirectory() {
  const map = new Map();
  ((typeof C !== 'undefined' && C.people) || []).forEach(p => {
    map.set(String(p.email).toLowerCase(), { email: p.email, name: p.name, builtin: true });
  });
  Object.keys(DepotAccess.records || {}).forEach(email => {
    const rec = DepotAccess.records[email] || {};
    if (!map.has(email)) map.set(email, { email: rec.email || email, name: rec.name || email, builtin: false });
  });
  return [...map.values()];
}

async function viewAccess() {
  if (typeof setHead === 'function') setHead('Access');
  if (!DepotAccess.canSee('access')) {
    dspToast('That section is not on this login.');
    if (typeof viewHome === 'function') return viewHome();
    return;
  }
  paintAccess();
}

function paintAccess() {
  const dir = accessDirectory();
  const root = document.getElementById('app');
  root.innerHTML = `<h2>Access</h2>
    <p class="muted">Full / Admin sees all of Depot. Dispatcher and Driver see only Dispatch. Lee and Habeeb stay Full / Admin until you change them here.</p>
    ${DepotAccess.storage ? '' : '<p class="card">Access can\'t be saved yet because the settings store is missing. The rest of Depot is unchanged.</p>'}
    ${dir.map(personCard).join('')}
    <h2>Add a person</h2>
    <div class="card" id="access-add">
      <label for="access-name">Name</label>
      <input type="text" id="access-name" autocomplete="off" placeholder="Name">
      <label for="access-email">Email</label>
      <input type="email" id="access-email" autocomplete="off" placeholder="name@inventory.local">
      <div class="chips" id="access-add-roles">
        <button type="button" class="chip" data-role="full">Full / Admin</button>
        <button type="button" class="chip" data-role="dispatcher">Dispatcher</button>
        <button type="button" class="chip on" data-role="driver">Driver</button>
      </div>
      <button type="button" class="big" id="access-add-save">Save access</button>
      <p class="muted">Saving access does not create a password. They sign in with Someone else and the password already on their Depot login.</p>
    </div>
    <button type="button" class="big alt" data-h="#/password">Change Password</button>`;
  root.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { if (typeof go === 'function') go(b.dataset.h); });
  root.querySelectorAll('[data-save-email]').forEach(btn => btn.onclick = () => saveAccessCard(btn.dataset.saveEmail));
  root.querySelectorAll('[data-remove-email]').forEach(btn => btn.onclick = () => removeAccess(btn.dataset.removeEmail));
  root.querySelectorAll('.access-card').forEach(card => {
    card.querySelectorAll('[data-role]').forEach(chip => chip.onclick = () => {
      card.querySelectorAll('[data-role]').forEach(x => x.classList.toggle('on', x === chip));
      const custom = chip.dataset.role === 'custom';
      card.querySelector('.access-sections').hidden = !custom;
    });
  });
  const addRoles = document.getElementById('access-add-roles');
  addRoles.querySelectorAll('[data-role]').forEach(chip => chip.onclick = () => {
    addRoles.querySelectorAll('[data-role]').forEach(x => x.classList.toggle('on', x === chip));
  });
  document.getElementById('access-add-save').onclick = addAccessPerson;
}

function personCard(person) {
  const email = String(person.email).toLowerCase();
  const eff = DspLogic.effectiveAccess(DepotAccess.records[email] || null, email, DepotAccess.known);
  const roles = [['full', 'Full / Admin'], ['dispatcher', 'Dispatcher'], ['driver', 'Driver'], ['custom', 'Choose sections']];
  const checks = DspLogic.SECTIONS.map(id => `<label class="access-check"><input type="checkbox" value="${id}" ${eff.sections.indexOf(id) >= 0 ? 'checked' : ''}> ${dspEsc(DspLogic.SECTION_LABELS[id])}</label>`).join('');
  return `<section class="card access-card" data-email="${dspEsc(email)}">
    <h2>${dspEsc(person.name)}</h2>
    <p class="muted">${dspEsc(person.email)}</p>
    <div class="chips">${roles.map(([id, label]) => `<button type="button" class="chip${eff.role === id ? ' on' : ''}" data-role="${id}">${label}</button>`).join('')}</div>
    <div class="access-sections" ${eff.role === 'custom' ? '' : 'hidden'}>${checks}</div>
    <button type="button" class="big" data-save-email="${dspEsc(email)}">Save</button>
    ${person.builtin ? '' : `<button type="button" class="big alt danger" data-remove-email="${dspEsc(email)}">Remove</button>`}
  </section>`;
}

function cardChoice(email) {
  const card = document.querySelector('.access-card[data-email="' + email.replace(/"/g, '') + '"]');
  const role = (card.querySelector('[data-role].on') || {}).dataset.role || 'driver';
  const sections = [...card.querySelectorAll('.access-sections input:checked')].map(el => el.value);
  const name = (card.querySelector('h2') || {}).textContent || email;
  return { role, sections, name };
}

async function saveAccessCard(email) {
  const choice = cardChoice(email);
  await writeAccess(email, choice.name, choice.role, choice.sections);
}
async function addAccessPerson() {
  const name = document.getElementById('access-name').value.trim();
  const email = document.getElementById('access-email').value.trim().toLowerCase();
  if (!name) { dspToast('Type a name.'); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !/^[^@\s]+@[^@\s]+$/.test(email)) { dspToast('Type an email.'); return; }
  if (accessDirectory().some(p => String(p.email).toLowerCase() === email)) { dspToast('That person is already on the list. Save them above.'); return; }
  const role = (document.querySelector('#access-add-roles [data-role].on') || {}).dataset.role || 'driver';
  await writeAccess(email, name, role, role === 'full' ? DspLogic.SECTIONS.slice() : ['dispatch']);
}
async function removeAccess(email) {
  const next = Object.assign({}, DepotAccess.records);
  delete next[email];
  if (DspLogic.fullCount(next, DepotAccess.known) < 1) { dspToast('Keep at least one Full / Admin login.'); return; }
  if (!confirm('Remove this person from Access?')) return;
  try {
    await q(sb.from('app_settings').delete().eq('key', 'access:role:' + email));
    DepotAccess.records = next;
    DepotAccess.remember();
    dspToast('Removed');
    paintAccess();
  } catch (e) { dspToast('Could not remove that person.'); }
}
async function writeAccess(email, name, role, sections) {
  email = String(email || '').toLowerCase();
  const rec = DspLogic.roleRecord(role, sections);
  rec.email = email;
  rec.name = name;
  rec.updated_at = new Date().toISOString();
  rec.updated_by = (typeof S !== 'undefined' && S.name) || '';
  if (rec.role === 'custom' && !rec.sections.length) { dspToast('Choose at least one section.'); return; }
  const next = Object.assign({}, DepotAccess.records);
  next[email] = rec;
  if (DspLogic.fullCount(next, DepotAccess.known) < 1) { dspToast('Keep at least one Full / Admin login.'); return; }
  if (!DepotAccess.storage) { dspToast('Access can\'t be saved yet.'); return; }
  try {
    await q(sb.from('app_settings').upsert({ key: 'access:role:' + email, value: JSON.stringify(rec), updated_at: rec.updated_at }));
    DepotAccess.records = next;
    if (email === DepotAccess.email) DepotAccess.access = DspLogic.effectiveAccess(rec, email, DepotAccess.known);
    DepotAccess.remember();
    dspToast('Access saved');
    paintAccess();
  } catch (e) { dspToast('Could not save access.'); }
}

const DSP_WHO_KEY = 'depot.who';
const DSP_WHO_ID_KEY = 'depot.whoId';
function dspRememberAuthor(name, id) {
  const n = String(name || '').trim();
  const i = String(id || '').trim();
  try {
    if (n) localStorage.setItem(DSP_WHO_KEY, n);
    else localStorage.removeItem(DSP_WHO_KEY);
    if (i) localStorage.setItem(DSP_WHO_ID_KEY, i);
    else localStorage.removeItem(DSP_WHO_ID_KEY);
  } catch (e) { /* private mode still uses the live signed-in name */ }
}
function dspClearAuthorCache() {
  try {
    localStorage.removeItem(DSP_WHO_KEY);
    localStorage.removeItem(DSP_WHO_ID_KEY);
  } catch (e) { /* private mode */ }
}
function dspCachedAuthor() {
  try {
    const cached = String(localStorage.getItem(DSP_WHO_KEY) || '').trim();
    if (!cached) return '';
    const cachedId = String(localStorage.getItem(DSP_WHO_ID_KEY) || '').trim();
    const liveId = (typeof S !== 'undefined' && S.user && S.user.id) ? String(S.user.id) : '';
    if (liveId && cachedId && cachedId !== liveId) return '';
    return cached;
  } catch (e) { return ''; }
}
function dspCurrentAuthorId() {
  if (typeof S !== 'undefined' && S.user && S.user.id) return String(S.user.id);
  try { return String(localStorage.getItem(DSP_WHO_ID_KEY) || '').trim(); } catch (e) { return ''; }
}
function dspCurrentAuthor() {
  if (typeof S !== 'undefined') {
    const live = String(S.name || '').trim();
    if (live) return live;
    const id = S.user && S.user.id;
    if (id && S.people && S.people[id]) {
      const named = String(S.people[id] || '').trim();
      if (named) return named;
    }
  }
  return dspCachedAuthor();
}
function dspAuthorForPost(post) {
  const named = String((post && post.by) || '').trim();
  if (named) return named;
  const id = String((post && post.by_id) || '').trim();
  if (id && typeof S !== 'undefined' && S.people && S.people[id]) {
    const fromPeople = String(S.people[id] || '').trim();
    if (fromPeople) return fromPeople;
  }
  if (id && id === dspCurrentAuthorId()) return dspCurrentAuthor();
  return '';
}
function dspStampAuthor(post) {
  if (!post || typeof post !== 'object') return post;
  const next = Object.assign({}, post);
  if (!String(next.by || '').trim()) {
    const named = dspAuthorForPost(next);
    if (named) next.by = named;
  }
  return next;
}
window.dspRememberAuthor = dspRememberAuthor;
window.dspClearAuthorCache = dspClearAuthorCache;

function dspCoerce(p) {
  const b = DspLogic.blankPost('');
  if (!p || typeof p !== 'object') return b;
  Object.keys(b).forEach(k => { if (p[k] !== undefined && p[k] !== null) b[k] = p[k]; });
  b.id = String(p.id || '');
  b.text = String(p.text || '');
  let status = p.status;
  if (status === 'progress' || status === 'in_progress') status = 'open';
  if (status === 'delivered') status = 'done';
  b.status = ['open', 'circle', 'done', 'scheduled'].indexOf(status) >= 0 ? status : 'open';
  b.outcome = DspLogic.isCloseOutcome(p.outcome) ? p.outcome : '';
  b.first_time = !!p.first_time;
  b.first_manual = !!p.first_manual;
  b.schedule_manual = !!p.schedule_manual;
  b.circle_count = Number(p.circle_count || 0);
  b.scheduled_for = p.scheduled_for || '';
  b.created_at = p.created_at || '';
  b.updated_at = p.updated_at || p.created_at || '';
  b.completed_at = p.completed_at || '';
  b.circle_at = p.circle_at || '';
  b.by = String(p.by || '').trim();
  b.by_id = String(p.by_id || '').trim();
  if (!b.by) b.by = dspAuthorForPost(b);
  b.done_via = p.done_via || '';
  b.surfaced_on = p.surfaced_on || '';
  b.claimed_by = p.claimed_by || '';
  b.claimed_by_id = p.claimed_by_id || '';
  b.kind = p.kind === 'note' || p.is_note ? 'note' : (p.kind || '');
  b.is_note = !!(p.is_note || p.kind === 'note');
  b.time_manual = !!p.time_manual;
  b.photos = DspLogic.isDoneStatus(b.status) ? [] : (window.DspMedia ? DspMedia.coercePhotos(p.photos) : []);
  b.meet_time = DspLogic.normalizeMeetTime(p.meet_time);
  b.meet_time_manual = !!p.meet_time_manual;
  b.meet_spot_id = String(p.meet_spot_id || p.meetSpotId || '');
  return b;
}
function dspOnline() {
  if (typeof window !== 'undefined' && window.__dspForceOffline) return false;
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}
function dspCacheWrite(posts, customers, meets) {
  if (!window.DspSync) return;
  const bag = {};
  if (posts) bag.posts = window.DspSync.slimCachedPosts ? DspSync.slimCachedPosts(posts) : posts;
  if (customers) bag.customers = customers;
  if (meets) bag.meets = meets;
  DspSync.writeCache(bag);
}
function dspInitialTab(model) {
  const fromModel = model && model.tab;
  if (fromModel === 'import') return 'import';
  if (fromModel && ['feed', 'map', 'customers', 'meets'].indexOf(fromModel) >= 0) return fromModel;
  const fromHash = window.DspLogic && DspLogic.dispatchTabFromHash ? DspLogic.dispatchTabFromHash(location.hash) : '';
  if (fromHash) return fromHash;
  try {
    const saved = localStorage.getItem('depot.dsp.tab') || '';
    if (['feed', 'map', 'customers', 'meets'].indexOf(saved) >= 0) return saved;
  } catch (e) { /* private mode opens Feed */ }
  return 'feed';
}
function dspReadBootCache() {
  const cached = window.DspSync ? DspSync.readCache() : { posts: [], customers: [], meets: [] };
  let hadCache = false;
  try { hadCache = localStorage.getItem('depot.dsp.posts') != null; } catch (e) { hadCache = false; }
  return {
    posts: cached.posts || [],
    customers: cached.customers || [],
    meets: cached.meets || [],
    hadCache: hadCache || !!(window.DspSync && DspSync.cacheHasData(cached)),
  };
}
async function dspLoad() {
  const rows = await q(sb.from('app_settings').select('key,value').like('key', 'dsp:%').limit(5000));
  const posts = [];
  (rows || []).forEach(r => {
    if (!DspContacts.isPostKey(r.key)) return;
    let v; try { v = JSON.parse(r.value); } catch (e) { return; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return;
    const post = dspCoerce(v);
    if (!post.id) post.id = String(r.key).slice(4);
    posts.push(post);
    if (DspLogic.isDoneStatus(v.status) && window.DspMedia && DspMedia.photoIds(v.photos).length) {
      post._stripPhotoIds = DspMedia.photoIds(v.photos);
    }
  });
  return posts;
}
async function dspStripDonePhotos(posts) {
  const list = posts || [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const ids = p && p._stripPhotoIds;
    if (!ids || !ids.length) continue;
    delete p._stripPhotoIds;
    try {
      await dspSave(Object.assign({}, p, { photos: [], updated_at: new Date().toISOString() }));
      for (let j = 0; j < ids.length; j++) {
        try { await dspDeleteMedia(ids[j]); } catch (e) { /* post row is already lean */ }
      }
    } catch (e) { /* keep the stripped card even if cleanup waits */ }
  }
  return list;
}
async function dspLoadPrefixed(prefix, coerce) {
  const rows = await q(sb.from('app_settings').select('key,value').like('key', prefix + '%').limit(5000));
  const out = [];
  (rows || []).forEach(r => {
    if (!String(r.key || '').startsWith(prefix)) return;
    let v; try { v = JSON.parse(r.value); } catch (e) { return; }
    const item = coerce(v);
    if (!item.id) item.id = String(r.key).slice(prefix.length);
    out.push(item);
  });
  return out;
}
async function dspLoadCustomers() { return dspLoadPrefixed('dsp:cust:', DspContacts.coerceCustomer); }
async function dspLoadMeets() { return dspLoadPrefixed('dsp:meet:', DspContacts.coerceMeet); }
async function dspLoadMeetSeed() {
  try {
    const rows = await q(sb.from('app_settings').select('key,value').eq('key', DspContacts.meetSeedKey()));
    const row = (rows || [])[0];
    if (!row) return null;
    try { return JSON.parse(row.value); } catch (e) { return { applied: true }; }
  } catch (e) { return null; }
}
async function dspSaveMeetSeed(rec) {
  await q(sb.from('app_settings').upsert({ key: DspContacts.meetSeedKey(), value: JSON.stringify(rec), updated_at: new Date().toISOString() }));
}
async function dspEnsureMeetSeed(meets, storageOk) {
  const seed = storageOk ? await dspLoadMeetSeed() : null;
  const result = DspContacts.seedMeetSpots(meets, seed);
  if (result.skipped) return result.meets;
  if (storageOk) {
    for (const meet of result.added) {
      try { await dspSaveMeet(meet); } catch (e) { /* keep the in-memory seed even if one write fails */ }
    }
    try { await dspSaveMeetSeed({ applied: true, at: new Date().toISOString(), ids: DspContacts.MEET_SEED.map(s => s.id) }); } catch (e) { /* seed still shows on this phone */ }
  }
  return result.meets;
}
async function dspSaveCustomer(card) {
  const rec = DspContacts.coerceCustomer(card);
  rec.updated_at = rec.updated_at || new Date().toISOString();
  await q(sb.from('app_settings').upsert({ key: DspContacts.customerKey(rec.id), value: JSON.stringify(rec), updated_at: rec.updated_at }));
  return rec;
}
async function dspSaveMeet(meet) {
  const rec = DspContacts.coerceMeet(meet);
  rec.updated_at = rec.updated_at || new Date().toISOString();
  await q(sb.from('app_settings').upsert({ key: DspContacts.meetKey(rec.id), value: JSON.stringify(rec), updated_at: rec.updated_at }));
  return rec;
}
async function dspDeleteCustomer(id) {
  await q(sb.from('app_settings').delete().eq('key', DspContacts.customerKey(id)));
}
async function dspDeleteMeet(id) {
  await q(sb.from('app_settings').delete().eq('key', DspContacts.meetKey(id)));
}
async function dspLoadNightEnds() {
  const days = [];
  const add = value => {
    const day = String(value || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && days.indexOf(day) < 0) days.push(day);
  };
  try {
    const rows = await q(sb.from('retail_night_ends').select('business_date').limit(5000));
    (rows || []).forEach(row => add(row && row.business_date));
  } catch (e) { /* Night End table is optional */ }
  return days;
}
async function dspSave(post) {
  const rec = dspStampAuthor(Object.assign({}, post, { photos: DspLogic.isDoneStatus(post && post.status) ? [] : (window.DspMedia ? DspMedia.coercePhotos(post && post.photos) : []) }));
  delete rec._stripPhotoIds;
  await q(sb.from('app_settings').upsert({ key: 'dsp:' + rec.id, value: JSON.stringify(rec), updated_at: new Date().toISOString() }));
}
async function dspSaveMedia(rec) {
  if (!window.DspMedia) return null;
  const clean = DspMedia.coerceMediaRecord(rec, rec && rec.id);
  if (!clean) return null;
  await DspMedia.idbPut(clean);
  await q(sb.from('app_settings').upsert({ key: DspMedia.mediaKey(clean.id), value: DspMedia.mediaValue(clean), updated_at: new Date().toISOString() }));
  return clean;
}
async function dspLoadMedia(id) {
  if (!window.DspMedia || !id) return null;
  const cached = await DspMedia.idbGet(id);
  if (cached) return cached;
  const rows = await q(sb.from('app_settings').select('key,value').eq('key', DspMedia.mediaKey(id)).limit(1));
  const row = (rows || [])[0];
  if (!row) return null;
  const rec = DspMedia.coerceMediaRecord(row.value, id);
  if (rec) await DspMedia.idbPut(rec);
  return rec;
}
async function dspDeleteMedia(id) {
  if (!id) return;
  if (window.DspMedia) await DspMedia.idbDel(id);
  await q(sb.from('app_settings').delete().eq('key', (window.DspMedia ? DspMedia.mediaKey(id) : ('media:dsp:' + id))));
}
function dspSmsTemplatesFallback() {
  const cached = window.DspSync && DspSync.readSmsTemplatesCache ? DspSync.readSmsTemplatesCache() : null;
  if (cached) return cached;
  return window.DspMap && DspMap.defaultSmsTemplates ? DspMap.defaultSmsTemplates() : [];
}
async function dspLoadSmsTemplates() {
  try {
    if (!dspOnline()) return dspSmsTemplatesFallback();
    const key = window.DspMap && DspMap.smsTemplatesKey ? DspMap.smsTemplatesKey() : 'dsp:sms_templates';
    const rows = await q(sb.from('app_settings').select('key,value').eq('key', key));
    const row = (rows || [])[0];
    if (!row || row.value == null || row.value === '') return dspSmsTemplatesFallback();
    let parsed;
    try { parsed = JSON.parse(row.value); } catch (e) { return dspSmsTemplatesFallback(); }
    const list = window.DspMap && DspMap.coerceSmsTemplates
      ? DspMap.coerceSmsTemplates(parsed, { allowEmpty: true })
      : (Array.isArray(parsed) ? parsed : dspSmsTemplatesFallback());
    if (window.DspSync && DspSync.writeSmsTemplatesCache) DspSync.writeSmsTemplatesCache(list);
    return list;
  } catch (e) {
    return dspSmsTemplatesFallback();
  }
}
async function dspSaveSmsTemplates(list) {
  const clean = window.DspMap && DspMap.coerceSmsTemplates
    ? DspMap.coerceSmsTemplates(list, { allowEmpty: true })
    : (Array.isArray(list) ? list : dspSmsTemplatesFallback());
  if (window.DspSync && DspSync.writeSmsTemplatesCache) DspSync.writeSmsTemplatesCache(clean);
  if (!dspOnline()) return clean;
  const key = window.DspMap && DspMap.smsTemplatesKey ? DspMap.smsTemplatesKey() : 'dsp:sms_templates';
  await q(sb.from('app_settings').upsert({ key: key, value: JSON.stringify(clean), updated_at: new Date().toISOString() }));
  return clean;
}

async function dspSaveScan(scanId, rec) {
  if (!window.DspScan || !DspScan.validScanId(scanId) || !rec) return null;
  const key = DspScan.scanKey(scanId);
  const value = JSON.stringify(rec);
  await q(sb.from('app_settings').upsert({ key: key, value: value, updated_at: rec.created_at || new Date().toISOString() }));
  return rec;
}
async function dspLoadScan(scanId) {
  if (!window.DspScan || !DspScan.validScanId(scanId)) return null;
  const rows = await q(sb.from('app_settings').select('key,value').eq('key', DspScan.scanKey(scanId)).limit(1));
  const row = (rows || [])[0];
  if (!row) return null;
  return DspScan.parseScanRecord(row.value);
}

async function dspDelete(id, extra) {
  const photos = window.DspMedia ? DspMedia.photoIds((extra && extra.photos) || (extra && extra.payload && extra.payload.photos) || []) : [];
  await q(sb.from('app_settings').delete().eq('key', 'dsp:' + id));
  for (let i = 0; i < photos.length; i++) {
    try { await dspDeleteMedia(photos[i]); } catch (e) { /* post row is already gone */ }
  }
}

const DspUI = {
  mount(root, model, api) {
    const L = DspLogic;
    const state = {
      posts: (model.posts || []).map(dspCoerce),
      storageOk: model.storageOk !== false,
      night: !!model.night,
      me: model.me || '',
      meId: model.meId || '',
      paused: false,
      frozenIds: null,
      editingId: null,
      parkingId: null,
      editPark: '',
      editParkOrig: '',
      editParkOpen: false,
      composeFirst: false,
      composePark: '',
      composeNote: false,
      composeAt: '',
      composeMeetTime: '',
      editMeetTimeCleared: false,
      nightEnds: Array.isArray(model.nightEnds) ? model.nightEnds.slice() : [],
      pickQuery: '',
      meetPickQuery: '',
      meetPick: null,
      composeCaret: 0,
      composeCaretPlaced: false,
      editCaret: 0,
      editCaretPlaced: false,
      parkOpen: false,
      saving: false,
      destroyed: false,
      dirty: false,
      held: null,
      pendingIds: new Set(),
      didScroll: false,
      holdFeedBottom: false,
      feedScrollProgrammatic: false,
      feedScrollProgrammaticTimer: null,
      postedRevealToken: 0,
      postedRevealId: '',
      postedRevealTimers: [],
      postedRevealViewportOff: null,
      postedRevealUserOff: null,
      lastIso: '',
      timeZone: L.resolveZone({ intlZone: readBrowserZone() }),
      clock: null,
      poll: null,
      resumeTimer: null,
      stopZone: null,
      customers: (model.customers || []).map(DspContacts.coerceCustomer),
      meets: (model.meets || []).map(DspContacts.coerceMeet),
      smsTemplates: window.DspMap && DspMap.coerceSmsTemplates
        ? DspMap.coerceSmsTemplates(model.smsTemplates, { allowEmpty: true })
        : (Array.isArray(model.smsTemplates) ? model.smsTemplates.slice() : (window.DspMap && DspMap.defaultSmsTemplates ? DspMap.defaultSmsTemplates() : [])),
      tab: dspInitialTab(model),
      custQuery: '',
      meetQuery: '',
      meetPlace: { query: '', results: [], status: '', seq: 0, timer: null, target: '' },
      sheet: null,
      importPreview: [],
      importing: false,
      driverFix: null,
      etas: {},
      mapNearest: false,
      mapFuture: false,
      leaflet: null,
      leafletMarkers: [],
      leafletTiles: null,
      driverMarker: null,
      mapPinKey: '',
      pinning: false,
      liveEtas: false,
      liveWatch: null,
      lastFixAt: 0,
      mapStyle: window.DspSync ? DspSync.resolveMapStyle(document.body.classList.contains('night')) : 'classic',
      mapStyleManual: !!(window.DspSync && DspSync.savedMapStyle()),
      composeOpen: false,
      suggestHold: null,
      editSuggestHold: null,
      suggestFromPointer: false,
      suggestFromPointerTimer: 0,
      alerts: {},
      localTouch: {},
      syncing: false,
      offline: !dspOnline(),
      alertsMuted: window.DspSync ? DspSync.alertsMuted() : false,
      primed: false,
      jumpWatch: null,
      datePickerOpen: false,
      dateGuardUntil: 0,
      dateFocusAt: 0,
      sheetCloseAt: 0,
      sheetCloseFallback: 0,
      closePickId: null,
      pasteLockUntil: 0,
      composePhotos: [],
      composeMedia: [],
      scanPick: false,
      scanning: false,
      scanError: '',
      scanMatch: '',
      scanNote: '',
      scanPicker: null,
      scanSource: '',
      scanPostId: '',
      scanPhotoRec: null,
      editScanMatch: '',
      editScanNote: '',
      editPrefill: null,
      scanRetry: null,
      scanDraft: null,
      scanComposeHold: '',
      scanPickerReturn: false,
      editPhotos: [],
      editMedia: [],
      editRemoved: [],
      lightbox: null,
      composeBackdateOpen: false,
      pendingPaid: null,
      meetPickPostId: '',
      tally: null,
      pastDaysOpen: false,
    };
    const leftoverSheet = document.getElementById('dsp-sheet');
    if (leftoverSheet) leftoverSheet.remove();
    root.innerHTML = `<div id="dsp-tabs-wrap"></div>
      <div id="dsp-feed-wrap">
      <div class="dsp-head" id="dsp-head" hidden>
        <span class="dsp-sync-chip" id="dsp-sync-chip" hidden></span>
      </div>
      ${state.storageOk ? '' : '<p class="card">Dispatch can\'t save yet because the settings store is missing. The rest of Depot is unchanged.</p>'}
      <div id="dsp-feed"></div>
      <button type="button" class="dsp-jump" id="dsp-jump" hidden aria-label="↓ Active" title="↓ Active">↓ Active</button>
      <button type="button" class="dsp-jump" id="dsp-top" hidden aria-label="↑ Top" title="↑ Top">↑ Top</button>
      </div>
      <div id="dsp-panel" hidden></div>
      <div class="dsp-compose" id="dsp-compose">
        <div id="dsp-suggest-wrap"></div>
        <div class="dsp-compose-flags" id="dsp-compose-drawer" hidden>
          <button type="button" class="chip" id="dsp-first">New Customer</button>
          <button type="button" class="chip" id="dsp-pick">Pick Customer</button>
          <button type="button" class="chip" id="dsp-park">Future Post</button>
          <button type="button" class="chip" id="dsp-meet">Meet Spot</button>
          <button type="button" class="chip" id="dsp-paste">Paste</button>
          <button type="button" class="chip" id="dsp-scan-drawer">Scan Photo</button>
          <button type="button" class="chip" id="dsp-backdate">Backdate Post</button>
          <label class="dsp-time-field" id="dsp-backdate-field" for="dsp-set-time" hidden>Backdate Post
            <input type="datetime-local" id="dsp-set-time" aria-label="Backdate Post">
          </label>
          <label class="dsp-time-field dsp-meet-time-field" for="dsp-meet-time">Meet time
            <input type="time" id="dsp-meet-time" aria-label="Meet time">
          </label>
        </div>
        <div id="dsp-park-chip" class="dsp-park-chip" hidden></div>
        <div id="dsp-time-chip" class="dsp-park-chip" hidden></div>
        <div id="dsp-meet-time-chip" class="dsp-park-chip" hidden></div>
        <div id="dsp-note-chip" class="dsp-park-chip" hidden></div>
        <div id="dsp-compose-photos" class="dsp-photo-strip" hidden></div>
        <div id="dsp-compose-scan" class="dsp-compose-scan" hidden>
          <button type="button" class="dsp-scan-photo" id="dsp-scan-photo">Scan Photo</button>
          <p id="dsp-scan-status" class="dsp-scan-status" hidden>Scanning photo…</p>
          <p id="dsp-scan-error" class="dsp-scan-error" hidden></p>
          <button type="button" class="chip" id="dsp-scan-retry" hidden>Retry</button>
          <span id="dsp-scan-match" class="dsp-match-chip" hidden></span>
          <button type="button" class="chip" id="dsp-scan-add-contact" hidden>Add Contact</button>
          <p id="dsp-scan-note" class="dsp-scan-note" hidden></p>
          <button type="button" class="chip" id="dsp-scan-again" hidden></button>
        </div>
        <div class="dsp-compose-row">
          <button type="button" class="dsp-plus" id="dsp-plus" aria-label="More composer tools">+</button>
          <button type="button" class="dsp-photo-btn" id="dsp-photo" aria-label="Add photos" title="Add photos"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M9 4.5 7.8 6H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2.8L15 4.5H9zm3 12.2A3.7 3.7 0 1 1 15.7 13 3.7 3.7 0 0 1 12 16.7z"/></svg></button>
          <textarea id="dsp-text" rows="1" placeholder="Paste or type..." autocomplete="off" autocapitalize="sentences" enterkeyhint="send"></textarea>
          <button type="button" class="dsp-post" id="dsp-post">Post</button>
        </div>
        <input type="file" id="dsp-photo-file" class="dsp-file-hidden" accept="image/*" multiple>
        <input type="file" id="dsp-scan-file" class="dsp-file-hidden" accept="image/*">
      </div>`;
    let topClock = document.getElementById('dsp-topclock');
    if (!topClock) {
      topClock = document.createElement('div');
      topClock.id = 'dsp-topclock';
      topClock.className = 'dsp-topclock';
      topClock.innerHTML = '<button type="button" class="dsp-push-alerts dsp-bell" id="dsp-push-alerts" aria-pressed="false" aria-label="Alerts"></button><span id="dsp-clock" title="Local time"></span>';
      const header = document.getElementById('top');
      if (header) header.appendChild(topClock);
    }
    document.body.classList.add('dsp-feed');
    const feed = root.querySelector('#dsp-feed');
    const text = root.querySelector('#dsp-text');

    function nowDate() { return (api.now ? api.now() : new Date()); }
    function partsNow(date) { return L.zoneParts(date || nowDate(), state.timeZone); }
    function todayIso() { return partsNow().iso; }
    function stick() {
      const top = document.getElementById('top');
      const head = root.querySelector('.dsp-head');
      const tabs = root.querySelector('#dsp-tabs-wrap');
      const offset = top ? top.offsetHeight : 0;
      if (tabs && getComputedStyle(tabs).position === 'sticky') tabs.style.top = offset + 'px';
      else if (tabs) tabs.style.top = '';
      if (head) head.style.top = '';
    }
    function paintNight() {
      state.night = document.body.classList.contains('night');
      if (!state.mapStyleManual && window.DspSync) state.mapStyle = DspSync.defaultMapStyle(state.night);
    }
    function liveProducts() {
      return (typeof S !== 'undefined' && Array.isArray(S.products)) ? S.products : [];
    }
    function clearSuggest() {
      const wrap = root.querySelector('#dsp-suggest-wrap');
      if (wrap) wrap.innerHTML = '';
    }
    function currentDraft() {
      return {
        text: text ? String(text.value || '') : '',
        first: !!state.composeFirst,
        park: state.composePark || '',
        note: !!state.composeNote,
        at: state.composeAt || '',
        meetTime: state.composeMeetTime || '',
      };
    }
    function saveDraft() {
      if (!window.DspSync || !window.DspSync.writeDraft) return;
      window.DspSync.writeDraft(currentDraft());
    }
    function clearSavedDraft() {
      if (window.DspSync && window.DspSync.clearDraft) window.DspSync.clearDraft();
    }
    function restoreDraft() {
      if (!text || !window.DspSync || !window.DspSync.readDraft) return;
      const draft = window.DspSync.readDraft();
      if (!String(draft.text || '').trim()) return;
      text.value = draft.text;
      state.composeFirst = !!draft.first;
      state.composePark = draft.park || '';
      state.composeNote = !!draft.note;
      state.composeAt = draft.at || '';
      state.composeMeetTime = L.normalizeMeetTime(draft.meetTime);
      state.composeCaret = String(draft.text || '').length;
      state.composeCaretPlaced = false;
      paintFlags();
      paintParkChip();
      paintTimeChip();
      paintMeetTimeChip();
      growComposer();
    }
    function snapshotHold(el) {
      return el ? { text: String(el.value || ''), caret: el.selectionStart } : { text: '', caret: 0 };
    }
    function rememberComposeCaret() {
      if (!text) return;
      state.composeCaret = text.selectionStart;
      state.composeCaretPlaced = true;
    }
    function rememberEditCaret(el) {
      if (!el) return;
      state.editCaret = el.selectionStart;
      state.editCaretPlaced = true;
    }
    function placeEditCaretAtEnd(ta) {
      if (!ta) return;
      const len = String(ta.value || '').length;
      ta.setSelectionRange(len, len);
      ta.scrollTop = ta.scrollHeight;
      rememberEditCaret(ta);
    }
    function suggestHeld(hold, el) {
      return !!(hold && el && hold.text === String(el.value || '') && hold.caret === el.selectionStart);
    }
    function bindSuggestChips(wrap, el, holdKey, afterInsert) {
      wrap.querySelectorAll('[data-insert]').forEach(btn => {
        let hold = null;
        const apply = e => {
          if (e) {
            e.preventDefault();
            e.stopPropagation();
          }
          const next = DspContacts.applyComposerInsert(el.value, el.selectionStart, btn.dataset.insert, btn.dataset.kind);
          el.value = next.text;
          el.focus();
          el.setSelectionRange(next.caret, next.caret);
          state[holdKey] = snapshotHold(el);
          if (afterInsert) afterInsert();
        };
        // iPhone Safari / Home Screen can skip click after the textarea blurs or the
        // keyboard resizes Edit post. Insert on a clean pointer tap, and keep click
        // as the desktop / accessibility fallback. A click that follows that pointer
        // tap must not insert twice.
        btn.addEventListener('pointerdown', e => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (e.pointerType === 'mouse') e.preventDefault();
          state.suggestFromPointer = false;
          hold = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
        });
        btn.addEventListener('pointermove', e => {
          if (!hold || hold.id !== e.pointerId) return;
          if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12) hold.moved = true;
        });
        btn.addEventListener('pointerup', e => {
          const h = hold;
          hold = null;
          if (!h || h.id !== e.pointerId || h.moved) return;
          apply(e);
          state.suggestFromPointer = true;
          clearTimeout(state.suggestFromPointerTimer);
          state.suggestFromPointerTimer = setTimeout(() => { state.suggestFromPointer = false; }, 400);
        });
        btn.addEventListener('pointercancel', () => { hold = null; });
        btn.addEventListener('click', e => {
          if (state.suggestFromPointer) {
            state.suggestFromPointer = false;
            if (e) {
              e.preventDefault();
              e.stopPropagation();
            }
            return;
          }
          apply(e);
        });
      });
    }
    function paintSuggest() {
      const wrap = root.querySelector('#dsp-suggest-wrap');
      if (!wrap || !text) return;
      if (suggestHeld(state.suggestHold, text)) { wrap.innerHTML = ''; return; }
      state.suggestHold = null;
      const items = DspContacts.suggestComposer(text.value, state.customers, state.meets, text.selectionStart, liveProducts());
      wrap.innerHTML = DspDir.suggestHtml(items);
      bindSuggestChips(wrap, text, 'suggestHold', () => {
        paintSuggest();
        pause();
        growComposer();
        saveDraft();
      });
    }
    function editHost() {
      return document.getElementById('dsp-edit-wrap') || feed;
    }
    function editQuery(sel) {
      return editHost().querySelector(sel);
    }
    function paintEditSuggest() {
      const ta = editQuery('textarea.dsp-edit');
      const wrap = editQuery('#dsp-edit-suggest-wrap');
      if (!wrap) return;
      if (!ta) { wrap.innerHTML = ''; return; }
      if (suggestHeld(state.editSuggestHold, ta)) { wrap.innerHTML = ''; return; }
      state.editSuggestHold = null;
      const items = DspContacts.suggestComposer(ta.value, state.customers, state.meets, ta.selectionStart, liveProducts());
      wrap.innerHTML = DspDir.suggestHtml(items, 'dsp-edit-suggest');
      bindSuggestChips(wrap, ta, 'editSuggestHold', () => {
        paintEditSuggest();
        pause();
      });
    }
    function refreshLiveSuggest() {
      const active = document.activeElement;
      if (active === text) paintSuggest();
      else if (active && active.classList && active.classList.contains('dsp-edit')) paintEditSuggest();
    }
    function paintSyncChip() {
      const chip = root.querySelector('#dsp-sync-chip');
      if (!chip || !window.DspSync) return;
      const queued = DspSync.queueCount();
      const offline = !dspOnline();
      state.offline = offline;
      const label = DspSync.statusLabel({ offline: offline, queued: queued, syncing: state.syncing });
      chip.hidden = !label;
      chip.textContent = label;
      const head = root.querySelector('#dsp-head');
      if (head) head.hidden = !label;
    }
    function paintFlags() {
      const first = root.querySelector('#dsp-first');
      const park = root.querySelector('#dsp-park');
      if (first) first.classList.toggle('on', state.composeFirst);
      if (park) park.classList.toggle('on', state.parkOpen || !!state.composePark);
      const drawer = root.querySelector('#dsp-compose-drawer');
      if (drawer) drawer.hidden = !state.composeOpen;
      const plus = root.querySelector('#dsp-plus');
      if (plus) plus.classList.toggle('on', state.composeOpen);
      const backdate = root.querySelector('#dsp-backdate');
      const backdateField = root.querySelector('#dsp-backdate-field');
      if (backdate) backdate.classList.toggle('on', !!state.composeBackdateOpen || !!state.composeAt);
      if (backdateField) backdateField.hidden = !state.composeBackdateOpen;
    }
    function syncComposePad() {
      const wrap = root.querySelector('#dsp-feed-wrap');
      if (wrap) wrap.style.paddingBottom = '';
    }
    function growComposer() {
      if (!text) return;
      const writing = document.activeElement === text || !!String(text.value || '').trim();
      const compose = root.querySelector('#dsp-compose');
      if (compose) compose.classList.toggle('dsp-compose-writing', writing);
      if (!writing) {
        text.rows = 1;
        text.style.height = '44px';
        syncFeedComposerPad();
        return;
      }
      text.rows = 4;
      text.style.height = 'auto';
      text.style.height = Math.min(Math.max(text.scrollHeight, 112), 160) + 'px';
      paintJump();
      syncFeedComposerPad();
    }
    function shrinkComposer() {
      state.composeOpen = false;
      paintFlags();
      if (text) {
        text.rows = 1;
        text.style.height = '44px';
      }
      const compose = root.querySelector('#dsp-compose');
      if (compose) compose.classList.remove('dsp-compose-writing');
      paintJump();
      syncFeedComposerPad();
    }
    function rectsOverlap(a, b) {
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    }
    function jumpHitsFeedButtons(jump) {
      if (!jump || jump.hidden) return false;
      const jumpBox = jump.getBoundingClientRect();
      const feedBox = feed.getBoundingClientRect();
      const buttons = feed.querySelectorAll('.dsp-actions button');
      for (let i = 0; i < buttons.length; i++) {
        const box = buttons[i].getBoundingClientRect();
        if (box.bottom <= feedBox.top + 1 || box.top >= feedBox.bottom - 1) continue;
        if (rectsOverlap(jumpBox, box)) return true;
      }
      return false;
    }
    function feedCanScroll() {
      return feed.scrollHeight > feed.clientHeight + 8;
    }
    function feedNearBottom() {
      return feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 36;
    }
    function visibleViewportBottom() {
      const frame = visibleFrame();
      return (Number(frame.top) || 0) + (Number(frame.height) || window.innerHeight || 0);
    }
    function composeBar() {
      const compose = root.querySelector('#dsp-compose');
      if (!compose || compose.hidden || getComputedStyle(compose).display === 'none') return null;
      return compose;
    }
    function feedObscuredBottom() {
      if (!feed) return 0;
      const feedBox = feed.getBoundingClientRect();
      const compose = composeBar();
      const composeTop = compose ? compose.getBoundingClientRect().top : feedBox.bottom;
      const visibleBottom = Math.min(feedBox.bottom, composeTop, visibleViewportBottom());
      return Math.max(0, feedBox.bottom - visibleBottom);
    }
    function syncFeedComposerPad() {
      if (!feed) return;
      const obscured = feedObscuredBottom();
      const next = (obscured > 1 ? Math.ceil(obscured + 20) : 16) + 'px';
      if (feed.style.paddingBottom !== next) feed.style.paddingBottom = next;
    }
    function setFeedScrollTop(next) {
      if (!feed) return;
      const max = Math.max(0, feed.scrollHeight - feed.clientHeight);
      const top = Math.max(0, Math.min(max, Number(next) || 0));
      markFeedScrollProgrammatic();
      feed.scrollTop = top;
      if (Math.abs((feed.scrollTop || 0) - top) > 1) {
        try { feed.scrollTo(0, top); } catch (e) { feed.scrollTop = top; }
      }
    }
    function pageScrollRoot() {
      return document.scrollingElement || document.documentElement || document.body;
    }
    function scrollWindowBy(delta) {
      if (!delta) return;
      const rootEl = pageScrollRoot();
      if (!rootEl) return;
      const max = Math.max(0, rootEl.scrollHeight - rootEl.clientHeight);
      if (max <= 1 && Math.abs(window.scrollY || 0) < 1) return;
      const next = Math.max(0, Math.min(max, (rootEl.scrollTop || window.scrollY || 0) + delta));
      rootEl.scrollTop = next;
      window.scrollTo(0, next);
    }
    function pinFeedToBottom() {
      markFeedScrollProgrammatic();
      syncDirVisibleFrame();
      syncFeedComposerPad();
      const max = Math.max(0, feed.scrollHeight - feed.clientHeight);
      setFeedScrollTop(max);
      setFeedScrollTop(feed.scrollHeight);
      if ((window.scrollY || window.pageYOffset || 0) > 0) window.scrollTo(0, 0);
    }
    function feedVisibleLimits() {
      syncFeedComposerPad();
      const feedBox = feed.getBoundingClientRect();
      const compose = composeBar();
      const composeTop = compose ? compose.getBoundingClientRect().top : feedBox.bottom;
      const frame = visibleFrame();
      const frameTop = Number(frame.top) || 0;
      return {
        top: Math.max(feedBox.top, frameTop) + 8,
        bottom: Math.min(feedBox.bottom, composeTop, visibleViewportBottom()) - 12,
      };
    }
    function markFeedScrollProgrammatic() {
      state.feedScrollProgrammatic = true;
      clearTimeout(state.feedScrollProgrammaticTimer);
      state.feedScrollProgrammaticTimer = setTimeout(() => { state.feedScrollProgrammatic = false; }, 220);
    }
    function postedCardFullyVisible(el) {
      if (!el) return false;
      const limits = feedVisibleLimits();
      const r = el.getBoundingClientRect();
      const name = el.querySelector('.dsp-text-name, .dsp-text') || el;
      const status = el.querySelector('button[data-act="status"]') || el.querySelector('.dsp-actions button');
      const nameBox = name.getBoundingClientRect();
      const statusBox = status ? status.getBoundingClientRect() : r;
      return nameBox.top >= limits.top - 2
        && statusBox.bottom <= limits.bottom + 1
        && r.bottom <= limits.bottom + 2
        && r.top >= limits.top - 4;
    }
    function placeJumpPill(jump) {
      const head = root.querySelector('.dsp-head');
      const headH = head && !head.hidden ? head.offsetHeight : 0;
      jump.style.top = (headH + 8) + 'px';
      jump.style.bottom = 'auto';
    }
    function paintJump() {
      const jump = root.querySelector('#dsp-jump');
      const topBtn = root.querySelector('#dsp-top');
      const open = document.getElementById('dsp-active');
      const scroller = feed;
      if (!scroller) return;
      if (!open || state.tab !== 'feed' || state.editingId) {
        if (jump) jump.hidden = true;
        if (topBtn) topBtn.hidden = true;
        return;
      }
      const box = scroller.getBoundingClientRect();
      const hitsFeed = el => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.top <= box.bottom - 8 && r.bottom >= box.top + 8;
      };
      const activeInView = hitsFeed(open) || [...feed.querySelectorAll('article[data-band="active"]')].some(hitsFeed);
      if (jump) {
        jump.hidden = activeInView;
        if (!jump.hidden) {
          placeJumpPill(jump);
          if (jumpHitsFeedButtons(jump)) jump.hidden = true;
        }
      }
      if (topBtn) {
        topBtn.hidden = !activeInView || !feedCanScroll() || scroller.scrollTop <= 24 || (jump && !jump.hidden);
        if (!topBtn.hidden) {
          placeJumpPill(topBtn);
          if (jumpHitsFeedButtons(topBtn)) topBtn.hidden = true;
        }
      }
    }
    function touchLocal(id, updatedAt) {
      if (!id) return;
      state.localTouch[id] = updatedAt || true;
    }
    function keepLocalPosts(mapped) {
      const byId = new Map((mapped || []).map(p => [p.id, p]));
      state.posts.forEach(local => {
        if (!local || !local.id || !state.localTouch[local.id]) return;
        const remote = byId.get(local.id);
        if (!remote || String(local.updated_at || '') >= String(remote.updated_at || '')) byId.set(local.id, local);
      });
      return [...byId.values()];
    }
    function recentLocalIds(mapped) {
      const skip = new Set();
      Object.keys(state.localTouch).forEach(id => {
        const local = state.posts.find(p => p.id === id);
        const remote = (mapped || []).find(p => p.id === id);
        if (!remote) { skip.add(id); return; }
        if (local && String(local.updated_at || '') === String(remote.updated_at || '')) skip.add(id);
        else delete state.localTouch[id];
      });
      return skip;
    }
    function rememberCache() {
      dspCacheWrite(state.posts, state.customers, state.meets);
    }
    async function queueOrSave(kind, payload, idKey, opts) {
      opts = opts || {};
      if (!opts.quiet) {
        rememberCache();
        paintSyncChip();
      }
      if (!state.storageOk) return;
      const run = async () => {
        if (kind === 'post') await api.persist(payload);
        else if (kind === 'post-del') await api.remove(idKey, payload);
        else if (kind === 'media') await api.saveMedia(payload);
        else if (kind === 'media-del') await api.removeMedia(idKey);
        else if (kind === 'customer') await api.saveCustomer(payload);
        else if (kind === 'customer-del') await api.removeCustomer(idKey);
        else if (kind === 'meet') await api.saveMeet(payload);
        else if (kind === 'meet-del') await api.removeMeet(idKey);
      };
      try {
        if (!dspOnline()) throw new Error('offline');
        await run();
      } catch (e) {
        if (window.DspSync) DspSync.enqueue({ kind: kind, payload: payload, idKey: idKey || (payload && payload.id) || '' });
        paintSyncChip();
      }
    }
    async function flushQueue() {
      if (!window.DspSync || !state.storageOk || state.syncing) return;
      const rows = DspSync.readQueue();
      if (!rows.length) { paintSyncChip(); return; }
      if (!dspOnline()) { paintSyncChip(); return; }
      state.syncing = true;
      paintSyncChip();
      const left = [];
      for (const row of rows) {
        try {
          if (row.kind === 'post') await api.persist(row.payload);
          else if (row.kind === 'post-del') await api.remove(row.idKey, row.payload);
          else if (row.kind === 'media') {
            let rec = row.payload;
            if ((!rec || !rec.data) && window.DspMedia) rec = await DspMedia.idbGet(row.idKey || (row.payload && row.payload.id));
            await api.saveMedia(rec);
          }
          else if (row.kind === 'media-del') await api.removeMedia(row.idKey);
          else if (row.kind === 'customer') await api.saveCustomer(row.payload);
          else if (row.kind === 'customer-del') await api.removeCustomer(row.idKey);
          else if (row.kind === 'meet') await api.saveMeet(row.payload);
          else if (row.kind === 'meet-del') await api.removeMeet(row.idKey);
        } catch (e) { left.push(row); }
      }
      DspSync.writeQueue(left);
      state.syncing = false;
      paintSyncChip();
    }
    function stampLabel(iso) {
      if (!iso) return '';
      const p = L.zoneParts(iso, state.timeZone);
      const clock = L.formatMin(p.hour * 60 + p.minute);
      if (p.iso === todayIso()) return clock;
      return (L.dayLabel(p.iso, todayIso()) || p.iso) + ' · ' + clock;
    }
    function syncTimeInput() {
      const input = root.querySelector('#dsp-set-time');
      if (!input || document.activeElement === input) return;
      const next = state.composeAt ? L.localStampValue(state.composeAt, state.timeZone) : '';
      if (input.value !== next) input.value = next;
    }
    function paintTimeChip() {
      const chip = root.querySelector('#dsp-time-chip');
      syncTimeInput();
      if (!chip) return;
      if (!state.composeAt) {
        chip.hidden = true;
        chip.innerHTML = '';
        return;
      }
      chip.hidden = false;
      chip.innerHTML = `<button type="button" class="chip on" id="dsp-time-chip-btn" aria-label="Clear Backdate Post">Backdate Post · ${dspEsc(stampLabel(state.composeAt))} ✕</button>`;
      const btn = chip.querySelector('#dsp-time-chip-btn');
      if (btn) btn.onclick = () => {
        state.composeAt = '';
        paintTimeChip();
        saveDraft();
      };
    }
    function onSetTime() {
      const input = root.querySelector('#dsp-set-time');
      if (!input) return;
      const raw = input.value;
      if (!raw) {
        if (!state.composeAt) return;
        state.composeAt = '';
        paintTimeChip();
        saveDraft();
        return;
      }
      if (state.composeAt && L.localStampValue(state.composeAt, state.timeZone) === raw) return;
      state.composeAt = L.zonedIso(raw, state.timeZone) || '';
      paintTimeChip();
      pause();
      saveDraft();
    }
    function paintMeetTimeChip() {
      const chip = root.querySelector('#dsp-meet-time-chip');
      const input = root.querySelector('#dsp-meet-time');
      if (input && document.activeElement !== input) {
        const next = state.composeMeetTime || '';
        if (input.value !== next) input.value = next;
      }
      if (!chip) return;
      if (!state.composeMeetTime) {
        chip.hidden = true;
        chip.innerHTML = '';
        return;
      }
      chip.hidden = false;
      const label = L.formatMin(L.meetMinutes(state.composeMeetTime));
      chip.innerHTML = `<button type="button" class="chip on" id="dsp-meet-time-chip-btn" aria-label="Clear meet time">Meet time · ${dspEsc(label)} ✕</button>`;
      const btn = chip.querySelector('#dsp-meet-time-chip-btn');
      if (btn) btn.onclick = () => {
        state.composeMeetTime = '';
        paintMeetTimeChip();
        saveDraft();
      };
    }
    function onComposeMeetTime() {
      const input = root.querySelector('#dsp-meet-time');
      if (!input) return;
      state.composeMeetTime = L.normalizeMeetTime(input.value);
      paintMeetTimeChip();
      pause();
      saveDraft();
    }
    function parkChipLabel(iso) {
      if (!iso) return '';
      const today = todayIso();
      if (iso === L.addDays(today, 1)) return 'Tomorrow';
      return L.dayLabel(iso, today);
    }
    function postParkIso(post) {
      const today = todayIso();
      if (post && post.status === 'scheduled' && post.scheduled_for && post.scheduled_for > today) return post.scheduled_for;
      return '';
    }
    function resetEditPark() {
      state.editPark = '';
      state.editParkOrig = '';
      state.editParkOpen = false;
    }
    function editParkNowLabel() {
      return state.editPark ? ('Future Post · ' + parkChipLabel(state.editPark)) : 'Today\'s queue';
    }
    function editParkChipHtml(post) {
      if (L.isDoneStatus(post.status)) return '';
      const iso = state.editPark || '';
      const label = iso ? parkChipLabel(iso) : 'Schedule';
      return `<button type="button" class="chip${iso ? ' on' : ''}" data-act="edit-park" aria-expanded="${state.editParkOpen ? 'true' : 'false'}" aria-label="${iso ? 'Scheduled for ' + dspEsc(label) : 'Schedule'}">${dspEsc(label)}</button>`;
    }
    function editParkBoxHtml(post) {
      if (L.isDoneStatus(post.status)) return '';
      const today = todayIso();
      const iso = state.editPark || '';
      const tomorrow = L.addDays(today, 1);
      return `<div class="dsp-edit-park">
             <p class="dsp-edit-park-now" id="dsp-edit-park-now">${dspEsc(editParkNowLabel())}</p>
             <div class="dsp-edit-parkbox" id="dsp-edit-parkbox"${state.editParkOpen ? '' : ' hidden'}>
               <button type="button" class="chip${iso === tomorrow ? ' on' : ''}" data-act="edit-park-day" data-iso="${tomorrow}">Tomorrow</button>
               <input type="date" class="dsp-edit-park-date" min="${tomorrow}" value="${dspEsc(iso)}" aria-label="Future Post date">
               <button type="button" class="chip${iso ? '' : ' on'}" data-act="edit-unpark">Today</button>
             </div>
           </div>`;
    }
    function paintEditPark() {
      const chip = editQuery('[data-act="edit-park"]');
      const box = editQuery('#dsp-edit-parkbox');
      const now = editQuery('#dsp-edit-park-now');
      const date = editQuery('.dsp-edit-park-date');
      const iso = state.editPark || '';
      const tomorrow = L.addDays(todayIso(), 1);
      if (chip) {
        const label = iso ? parkChipLabel(iso) : 'Schedule';
        chip.textContent = label;
        chip.classList.toggle('on', !!iso);
        chip.setAttribute('aria-expanded', state.editParkOpen ? 'true' : 'false');
        chip.setAttribute('aria-label', iso ? 'Scheduled for ' + label : 'Schedule');
      }
      if (now) now.textContent = editParkNowLabel();
      if (box) box.hidden = !state.editParkOpen;
      if (date && date.value !== iso) date.value = iso;
      const tomorrowBtn = editQuery('[data-act="edit-park-day"]');
      if (tomorrowBtn) tomorrowBtn.classList.toggle('on', iso === tomorrow);
      const todayBtn = editQuery('[data-act="edit-unpark"]');
      if (todayBtn) todayBtn.classList.toggle('on', !iso);
    }
    function setEditPark(iso) {
      const today = todayIso();
      state.editPark = iso && iso > today ? iso : '';
      paintEditPark();
    }
    function bindEditParkDate() {
      const date = editQuery('.dsp-edit-park-date');
      if (!date || date._bound) return;
      date._bound = true;
      const startValue = date.value || '';
      date.addEventListener('focus', () => {
        pause();
        state.datePickerOpen = true;
        state.dateFocusAt = Date.now();
        state.dateGuardUntil = Date.now() + 800;
      });
      date.addEventListener('blur', () => {
        state.datePickerOpen = false;
        state.dateGuardUntil = Date.now() + 400;
      });
      date.addEventListener('change', () => {
        const value = date.value || '';
        if (value && !validParkDate(value)) return;
        if (Date.now() < (state.dateGuardUntil || 0) && value === startValue) return;
        if (state.dateFocusAt && Date.now() - state.dateFocusAt < 350) return;
        setEditPark(value);
      });
    }
    function captureEditDraft() {
      if (!state.editingId) return null;
      const ta = editQuery('textarea.dsp-edit');
      const time = editQuery('.dsp-edit-time');
      const meetTime = editQuery('.dsp-edit-meet-time');
      if (!ta && !time && !meetTime) return null;
      return {
        text: ta ? ta.value : null,
        start: ta ? ta.selectionStart : 0,
        end: ta ? ta.selectionEnd : 0,
        time: time ? time.value : null,
        meetTime: meetTime ? meetTime.value : null,
        meetTimeCleared: !!state.editMeetTimeCleared,
      };
    }
    function paintParkChip() {
      const chip = root.querySelector('#dsp-park-chip');
      if (chip) {
        if (!state.composePark) { chip.hidden = true; chip.innerHTML = ''; }
        else {
          chip.hidden = false;
          chip.innerHTML = `<button type="button" class="chip on" id="dsp-park-chip-btn" aria-label="Remove Future Post date">Future Post · ${dspEsc(parkChipLabel(state.composePark))} ✕</button>`;
          chip.querySelector('#dsp-park-chip-btn').onclick = () => {
            state.composePark = '';
            paintParkChip();
            paintFlags();
            saveDraft();
          };
        }
      }
      const noteChip = root.querySelector('#dsp-note-chip');
      if (!noteChip) return;
      if (!state.composeNote) { noteChip.hidden = true; noteChip.innerHTML = ''; return; }
      noteChip.hidden = false;
      noteChip.innerHTML = `<button type="button" class="chip on" id="dsp-note-chip-btn" aria-label="Remove Note">Note ✕</button>`;
      noteChip.querySelector('#dsp-note-chip-btn').onclick = () => {
        state.composeNote = false;
        paintParkChip();
        paintFlags();
        saveDraft();
      };
    }
    function paintParkBox() {
      paintParkChip();
      document.body.classList.remove('dsp-park-open');
    }
    function validParkDate(value) {
      return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
    }
    function datePickerActive() {
      const active = document.activeElement;
      if (state.datePickerOpen) return true;
      if (state.dateGuardUntil && Date.now() < state.dateGuardUntil) return true;
      return !!(active && (active.id === 'dsp-date' || (active.matches && active.matches('input[type="date"]'))));
    }
    function closePickActive() {
      return !!(state.closePickId || document.getElementById('dsp-close-menu'));
    }
    function sheetLocked() {
      return !!(state.sheet || state.parkOpen || datePickerActive() || closePickActive());
    }
    function bindSheetCard(wrap) {
      const card = wrap && wrap.querySelector('.dsp-sheet');
      if (!card) return;
      // Keep in-sheet clicks from reaching document handlers. Do not swallow
      // touchstart/touchend: iPhone Safari and Home Screen PWAs need those
      // events to reach the document before they will synthesize a click.
      card.addEventListener('click', e => e.stopPropagation());
    }
    function sheetCloseLocked() {
      return !!(state.sheetCloseAt && Date.now() - state.sheetCloseAt < 80);
    }
    function markSheetClose() {
      state.sheetCloseAt = Date.now();
    }
    function runSheetClose(btn, e) {
      if (typeof btn._sheetClose === 'function') btn._sheetClose();
      else if (typeof btn.onclick === 'function' && btn.onclick !== btn._sheetCloseClick) btn.onclick(e);
      else closeSheet();
    }
    function activateSheetClose(btn, e) {
      if (!btn) return;
      if (sheetCloseLocked()) {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      markSheetClose();
      clearTimeout(state.sheetCloseFallback);
      state.sheetCloseFallback = 0;
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      runSheetClose(btn, e);
    }
    function armSheetCloseFallback(btn) {
      if (!btn) return;
      clearTimeout(state.sheetCloseFallback);
      state.sheetCloseFallback = setTimeout(() => {
        state.sheetCloseFallback = 0;
        if (!document.getElementById('dsp-sheet')) return;
        activateSheetClose(btn);
      }, 350);
    }
    function bindSheetCloseButton(btn, closer) {
      if (!btn) return;
      btn._sheetClose = closer;
      btn._sheetCloseClick = e => activateSheetClose(btn, e);
      btn.onclick = btn._sheetCloseClick;
      btn.addEventListener('pointerup', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        armSheetCloseFallback(btn);
      });
    }
    function bindSheetBackdrop(wrap, closer) {
      if (!wrap) return;
      wrap.addEventListener('click', e => {
        if (e.target !== wrap) return;
        if (datePickerActive()) return;
        if (sheetCloseLocked()) return;
        markSheetClose();
        closer();
      });
    }
    function onSheetCloseDoc(e) {
      if (state.destroyed) return;
      const sheet = document.getElementById('dsp-sheet');
      if (!sheet) return;
      const btn = e.target && e.target.closest && e.target.closest('#sheet-close, .dsp-sheet-close');
      if (!btn || !sheet.contains(btn)) return;
      activateSheetClose(btn, e);
    }
    function onSheetClosePointerDoc(e) {
      if (state.destroyed) return;
      const sheet = document.getElementById('dsp-sheet');
      if (!sheet) return;
      const btn = e.target && e.target.closest && e.target.closest('#sheet-close, .dsp-sheet-close');
      if (!btn || !sheet.contains(btn)) return;
      armSheetCloseFallback(btn);
    }
    function onSheetBackdropDoc(e) {
      if (state.destroyed) return;
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap || e.target !== wrap) return;
      if (datePickerActive() || sheetCloseLocked()) return;
      markSheetClose();
      closeSheet();
    }
    function repairSheetAfterResume() {
      if (state.destroyed) return;
      const wrap = document.getElementById('dsp-sheet');
      if (wrap && !state.sheet) {
        wrap.remove();
        state.parkOpen = false;
        syncModalChrome();
        return;
      }
      if (!wrap && state.sheet) {
        state.sheet = null;
        state.parkOpen = false;
        syncModalChrome();
        return;
      }
      if (wrap) {
        placeSheetWindow();
        const closeBtn = wrap.querySelector('#sheet-close, .dsp-sheet-close');
        if (closeBtn && typeof closeBtn.onclick !== 'function') {
          bindSheetCloseButton(closeBtn, () => closeSheet());
        }
        return;
      }
      if (!state.editingId && (document.body.classList.contains('dsp-modal-lock') || document.body.classList.contains('dsp-sheet-open'))) {
        syncModalChrome();
      }
    }
    function openParkSheet(targetId) {
      closeSheet();
      pause();
      state.parkOpen = true;
      state.parkingId = targetId || null;
      const post = targetId ? state.posts.find(p => p.id === targetId) : null;
      state.sheet = { kind: 'park', postId: targetId || '' };
      mountSheet(DspDir.parkSheetHtml({
        today: todayIso(),
        selected: post ? (post.scheduled_for || '') : (state.composePark || ''),
      }));
      bindParkSheet();
      paintFlags();
    }
    function bindParkSheet() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      const finish = () => { state.parkOpen = false; state.datePickerOpen = false; closeSheet(); paintParkChip(); paintFlags(); };
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => {
        if (e.target !== wrap) return;
        if (datePickerActive()) return;
        finish();
      });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = finish;
      if (cancel) cancel.onclick = finish;
      wrap.querySelectorAll('[data-park]').forEach(btn => btn.onclick = () => pickParkDate(btn.dataset.park));
      const date = wrap.querySelector('#dsp-date');
      if (date) {
        const startValue = date.value || '';
        date.addEventListener('focus', () => {
          pause();
          state.datePickerOpen = true;
          state.dateFocusAt = Date.now();
          state.dateGuardUntil = Date.now() + 800;
        });
        date.addEventListener('blur', () => {
          state.datePickerOpen = false;
          state.dateGuardUntil = Date.now() + 400;
        });
        date.addEventListener('change', () => {
          const value = date.value || '';
          if (!validParkDate(value)) return;
          if (Date.now() < (state.dateGuardUntil || 0) && value === startValue) return;
          if (state.dateFocusAt && Date.now() - state.dateFocusAt < 350) return;
          pickParkDate(value);
        });
      }
      const clear = wrap.querySelector('#dsp-park-clear');
      if (clear) clear.onclick = () => pickParkDate('');
    }
    async function pickParkDate(iso) {
      const postId = state.sheet && state.sheet.postId;
      state.parkOpen = false;
      closeSheet();
      if (postId) {
        await onAct(postId, iso ? 'park-day' : 'unpark', iso || '');
        return;
      }
      state.composePark = iso && iso > todayIso() ? iso : '';
      paintParkChip();
      paintFlags();
      saveDraft();
    }
    function pause() {
      if (state.paused) return;
      state.paused = true;
      state.frozenIds = [...feed.querySelectorAll('[data-id]')].map(el => el.dataset.id);
    }
    function resumeSoon() {
      clearTimeout(state.resumeTimer);
      state.resumeTimer = setTimeout(() => {
        const active = document.activeElement;
        const typing = active && (active.id === 'dsp-text' || (active.closest && active.closest('#dsp-feed textarea, #dsp-feed input, #dsp-compose textarea, #dsp-compose input, #dsp-sheet')));
        if (typing || state.editingId || sheetLocked()) return;
        state.paused = false;
        state.frozenIds = null;
        if (state.held) { state.posts = keepPending(state.held); state.held = null; }
        renderFeed({ force: true });
      }, 400);
    }
    function statusPills(post, band) {
      const flags = [];
      if (post.first_time) flags.push('<span class="dsp-badge new">New</span>');
      if (band === 'circle') flags.push('<span class="dsp-badge circle">No Answer</span>');
      if (band === 'scheduled') flags.push(`<span class="dsp-badge future">Future · ${dspEsc(parkChipLabel(post.scheduled_for) || L.dayLabel(post.scheduled_for, todayIso()))}</span>`);
      if (band === 'done') flags.push(`<span class="dsp-badge done">${dspEsc(L.doneOutcomeLabel(post))}</span>`);
      if (band === 'done' && undoLocked(post)) flags.push('<span class="dsp-badge locked">Locked</span>');
      if (L.isNote(post)) flags.push('<span class="dsp-badge note">Note</span>');
      if (post.claimed_by && window.DspSync) flags.push(`<span class="dsp-badge claim">${dspEsc(DspSync.claimLabel(post.claimed_by))}</span>`);
      const alert = state.alerts[post.id];
      if (alert === 'updated') flags.push('<span class="dsp-badge alert">Updated</span>');
      if (alert === 'cancelled') flags.push('<span class="dsp-badge alert">Cancelled</span>');
      return flags.join('');
    }
    function cardHtml(post) {
      const band = L.bandOf(post);
      const parts = post.created_at ? L.zoneParts(post.created_at, state.timeZone) : null;
      const when = parts ? L.formatMin(parts.hour * 60 + parts.minute) : '';
      const notes = band === 'active' ? visibleNotes(post, L.rankNotes(post, partsNow()), L.meetSpotLook(post, partsNow(), !!(window.DspContacts && DspContacts.postMeetSpot(post, state.meets, state.customers)))) : [];
      const alert = state.alerts[post.id];
      const editing = state.editingId === post.id;
      const who = [dspAuthorForPost(post), when].filter(Boolean).join(' · ');
      const editTime = dspEsc(L.localStampValue(post.created_at, state.timeZone));
      const meetHit = (!editing && window.DspContacts) ? DspContacts.postMeetSpot(post, state.meets, state.customers) : null;
      const meetLook = editing ? null : L.meetSpotLook(post, partsNow(), !!meetHit);
      const editMeetTime = dspEsc(state.editMeetTimeCleared && editing ? '' : L.meetTimeInputValue(post, partsNow()));
      const body = editing
        ? `<div class="dsp-edit-top">
             <h2>Edit post</h2>
             <button type="button" class="dsp-sheet-close" id="dsp-edit-close" data-act="cancel" aria-label="Close">×</button>
           </div>
           <div class="dsp-edit-body">
           <textarea class="dsp-edit" rows="4" aria-label="Edit post" autocomplete="off" autocapitalize="sentences"></textarea>
           <div id="dsp-edit-suggest-wrap" class="dsp-edit-suggest-wrap"></div>
           ${photosHtml(post, true)}
           ${state.editScanMatch ? `<span class="dsp-match-chip">${dspEsc(state.editScanMatch)}</span>` : ''}
           ${state.editScanNote ? `<p class="dsp-scan-note">${dspEsc(state.editScanNote)}</p>` : ''}
           ${scanAgainChipHtml('post')}
           <input type="file" class="dsp-edit-photo-file dsp-file-hidden" accept="image/*" multiple>
           <div class="dsp-edit-tools">
             <button type="button" class="chip" data-act="edit-meet">Meet Spot</button>
             <button type="button" class="chip" data-act="edit-photo">Photo</button>
             ${editParkChipHtml(post)}
             <label class="dsp-time-field dsp-edit-time-field"><span class="dsp-edit-time-label">Backdate Post</span>
               <input type="datetime-local" class="dsp-edit-time" aria-label="Backdate Post" value="${editTime}">
             </label>
             <label class="dsp-time-field dsp-edit-meet-time-field"><span class="dsp-edit-time-label">Meet time</span>
               <input type="time" class="dsp-edit-meet-time" aria-label="Meet time" value="${editMeetTime}">
               <button type="button" class="chip dsp-meet-time-clear" data-act="edit-meet-time-clear">Clear</button>
             </label>
           </div>
           ${editParkBoxHtml(post)}
           </div>
           <div class="dsp-actions dsp-actions-slim">
             <button type="button" class="go-save" data-act="save">Save</button>
             <button type="button" class="go-quiet" data-act="cancel">Cancel</button>
           </div>`
        : `${DspDir.cardPhoneIconsHtml(post, state.customers)}
           ${DspDir.cardBodyHtml(post, state.customers, state.meets, meetLook ? `<div class="dsp-meet-banner tone-${dspEsc(meetLook.tone || 'blue')}${meetLook.urgent ? ' urgent' : ''}"><span class="dsp-badge meet${meetLook.urgent ? ' urgent' : ''}">${dspEsc(meetLook.badge)}</span></div>` : '')}
           ${photosHtml(post, false)}
           ${scanCardActionsHtml(post, band)}
           ${notes.length && !L.isNote(post) ? `<p class="dsp-notes">${dspEsc(notes.join(' · '))}</p>` : ''}
           <p class="dsp-meta">${dspEsc(who)}${statusPills(post, band)}</p>
           ${actionsHtml(post, band)}`;
      const dialog = editing ? ' id="dsp-edit-dialog" role="dialog" aria-modal="true" aria-label="Edit post"' : '';
      const meetClass = meetLook ? (' ' + (meetLook.meet ? 'meet-spot' : 'meet-time') + ' tone-' + (meetLook.tone || 'blue') + (meetLook.urgent ? ' meet-urgent' : '')) : '';
      const hasPhone = !editing && DspDir.collectPostPhones(post, state.customers).length;
      return `<article class="dsp-card ${band}${post.first_time ? ' first' : ''}${alert ? ' dsp-alert' : ''}${L.isNote(post) ? ' note' : ''}${editing ? ' dsp-editing' : ''}${meetClass}${hasPhone ? ' has-phone' : ''}"${dialog} data-id="${dspEsc(post.id)}" data-band="${band}"${meetLook && meetLook.meet ? ' data-meet="1"' : ''}${meetLook && meetLook.timed && !meetLook.meet ? ' data-meet-time="1"' : ''}${meetLook ? ' data-tone="' + dspEsc(meetLook.tone || 'blue') + '"' : ''}${meetLook && meetLook.urgent ? ' data-meet-urgent="1"' : ''}>
        ${body}
      </article>`;
    }
    function circleLine(post) {
      const n = Number(post.circle_count || 0);
      const tries = n <= 1 ? '1 try' : n + ' tries';
      if (!post.circle_at) return 'No Answer · ' + tries;
      const p = L.zoneParts(post.circle_at, state.timeZone);
      return 'No Answer · ' + L.formatMin(p.hour * 60 + p.minute) + ' · ' + tries;
    }
    function postTextHtml(post) {
      return DspDir.postTextHtml(post, state.customers, state.meets, { card: true });
    }
    function visibleNotes(post, notes, meetLook) {
      return (notes || []).filter(note => {
        const m = String(note || '').match(/^By (.+?)(?: · past due)?$/);
        if (!m) return true;
        return !L.timeAlreadyShown(post, m[1], meetLook);
      });
    }
    async function loadPhoto(id) {
      if (!id || !window.DspMedia) return null;
      const cached = DspMedia.cachedPhoto(id) || await DspMedia.idbGet(id);
      if (cached) return cached;
      if (!api.loadMedia) return null;
      try { return await api.loadMedia(id); } catch (e) { return DspMedia.idbGet(id); }
    }
    function hydratePhotos(scope) {
      const rootEl = scope || document;
      if (!rootEl || !rootEl.querySelectorAll) return;
      rootEl.querySelectorAll('img[data-photo-id]').forEach(img => {
        const id = img.getAttribute('data-photo-id');
        const cached = window.DspMedia ? DspMedia.cachedPhoto(id) : null;
        if (cached && cached.data) { img.src = cached.data; return; }
        loadPhoto(id).then(rec => {
          if (!rec || !rec.data || state.destroyed) return;
          document.querySelectorAll('img[data-photo-id="' + String(id).replace(/"/g, '') + '"]').forEach(el => { el.src = rec.data; });
          if (state.holdFeedBottom) pinFeedToBottom();
          if (state.lightbox) paintLightbox();
        });
      });
    }
    function paintComposePhotos() {
      const wrap = root.querySelector('#dsp-compose-photos');
      if (!wrap) return;
      const photos = state.composePhotos || [];
      wrap.hidden = !photos.length;
      wrap.innerHTML = photos.map(composePhotoThumbHtml).join('');
      hydratePhotos(wrap);
      paintComposeScan();
    }
    function paintComposeScan() {
      const status = root.querySelector('#dsp-scan-status');
      const err = root.querySelector('#dsp-scan-error');
      const retry = root.querySelector('#dsp-scan-retry');
      const match = root.querySelector('#dsp-scan-match');
      const addContact = root.querySelector('#dsp-scan-add-contact');
      const note = root.querySelector('#dsp-scan-note');
      const again = root.querySelector('#dsp-scan-again');
      const scanBtn = root.querySelector('#dsp-scan-photo');
      if (scanBtn) scanBtn.disabled = !!state.scanning;
      if (status) status.hidden = !state.scanning;
      if (err) {
        err.hidden = !state.scanError;
        err.textContent = state.scanError || '';
      }
      if (retry) retry.hidden = !state.scanError;
      if (match) {
        match.hidden = !state.scanMatch;
        match.textContent = state.scanMatch || '';
      }
      if (addContact) {
        const showAdd = !!(window.DspScan && state.scanDraft && DspScan.contactNeedsSave(state.scanDraft, state.customers) && state.scanSource === 'compose');
        addContact.hidden = !showAdd;
      }
      if (note) {
        note.hidden = !state.scanNote;
        note.textContent = state.scanNote || '';
      }
      if (again) {
        const label = window.DspScan ? DspScan.pickAnotherLabel(state.scanPicker) : '';
        again.hidden = !label || state.scanSource !== 'compose';
        again.textContent = label;
      }
      const wrap = root.querySelector('#dsp-compose-scan');
      const photos = (state.composePhotos || []).length;
      const busy = !!(state.scanning || state.scanError || state.scanMatch || state.scanNote || (again && !again.hidden) || (addContact && !addContact.hidden));
      if (wrap) wrap.hidden = !photos && !busy;
      if (scanBtn) scanBtn.hidden = !photos && !state.scanning;
    }
    function scanAgainChipHtml(which) {
      if (!window.DspScan || state.scanSource !== which) return '';
      const label = DspScan.pickAnotherLabel(state.scanPicker);
      if (!label) return '';
      return `<button type="button" class="chip dsp-scan-again" data-act="scan-again">${dspEsc(label)}</button>`;
    }
    function scanCardActionsHtml(post, band) {
      const photos = window.DspMedia ? DspMedia.coercePhotos(post && post.photos) : [];
      if (!photos.length || band === 'done') return '';
      return `<div class="dsp-photo-actions"><button type="button" class="chip dsp-scan-btn" data-act="scan-photo">Scan</button></div>`;
    }
    function openPhotoPicker(which) {
      const input = which === 'edit'
        ? (editQuery('.dsp-edit-photo-file') || document.querySelector('#dsp-edit-wrap .dsp-edit-photo-file'))
        : root.querySelector('#dsp-photo-file');
      if (input) input.click();
    }
    function bindEditPhotoFile() {
      const input = editQuery('.dsp-edit-photo-file') || document.querySelector('#dsp-edit-wrap .dsp-edit-photo-file');
      if (!input || input._bound) return;
      input._bound = true;
      input.onchange = () => onPhotoFiles(input.files, 'edit').finally(() => { input.value = ''; });
    }
    async function onPhotoFiles(fileList, which) {
      const files = [...(fileList || [])].filter(file => {
        if (!file) return false;
        if (!file.type) return true;
        return /^image\//.test(file.type) || /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(file.name || '');
      });
      if (!files.length) return;
      const current = which === 'edit' ? state.editPhotos : state.composePhotos;
      const room = (window.DspMedia ? DspMedia.MAX_PHOTOS : 8) - current.length;
      if (room <= 0) { dspToast('A post can hold 8 photos.'); return; }
      const picked = files.slice(0, room);
      for (let i = 0; i < picked.length; i++) {
        try {
          const rec = await DspMedia.compressImage(picked[i]);
          const ref = { id: rec.id, w: rec.w, h: rec.h };
          if (which === 'edit') {
            state.editPhotos = DspMedia.coercePhotos(state.editPhotos.concat([ref]));
            state.editMedia = state.editMedia.concat([rec]);
          } else {
            state.composePhotos = DspMedia.coercePhotos(state.composePhotos.concat([ref]));
            state.composeMedia = state.composeMedia.concat([rec]);
          }
        } catch (e) { dspToast('That photo could not be added.'); }
      }
      if (which === 'edit') renderFeed({ force: true, keepFrozen: true });
      else paintComposePhotos();
      if (state.scanPick && which !== 'edit') {
        state.scanPick = false;
        const rec = (state.composeMedia || [])[(state.composeMedia || []).length - 1];
        if (rec) await startPhotoScan({ source: 'compose', photo: rec });
      }
    }
    async function savePendingMedia(list) {
      const rows = list || [];
      for (let i = 0; i < rows.length; i++) {
        const rec = rows[i];
        if (!rec || !rec.id) continue;
        if (window.DspMedia) await DspMedia.idbPut(rec);
        await queueOrSave('media', rec, rec.id);
      }
    }
    async function dropRemovedMedia(ids) {
      const list = ids || [];
      for (let i = 0; i < list.length; i++) {
        const id = list[i];
        if (!id) continue;
        if (window.DspMedia) await DspMedia.idbDel(id);
        await queueOrSave('media-del', null, id);
      }
    }
    function closeLightbox() {
      const el = document.getElementById('dsp-lightbox');
      if (el) el.remove();
      document.body.classList.remove('dsp-lightbox-open');
      state.lightbox = null;
      document.removeEventListener('keydown', onLightboxKey);
    }
    function onLightboxKey(e) {
      if (!state.lightbox) return;
      if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
    }
    function stepLightbox(dir) {
      if (!state.lightbox || !state.lightbox.ids.length) return;
      const n = state.lightbox.ids.length;
      state.lightbox.index = (state.lightbox.index + dir + n) % n;
      paintLightbox();
    }
    function paintLightbox() {
      const wrap = document.getElementById('dsp-lightbox');
      if (!wrap || !state.lightbox) return;
      const id = state.lightbox.ids[state.lightbox.index];
      const img = wrap.querySelector('img');
      const label = wrap.querySelector('.dsp-lightbox-count');
      const cached = window.DspMedia ? DspMedia.cachedPhoto(id) : null;
      if (img) {
        img.alt = 'Dispatch photo';
        if (cached && cached.data) img.src = cached.data;
        else {
          img.removeAttribute('src');
          loadPhoto(id).then(rec => {
            if (rec && rec.data && state.lightbox && state.lightbox.ids[state.lightbox.index] === id) img.src = rec.data;
          });
        }
      }
      if (label) label.textContent = state.lightbox.ids.length > 1 ? ((state.lightbox.index + 1) + ' / ' + state.lightbox.ids.length) : '';
      const prev = wrap.querySelector('[data-lightbox="prev"]');
      const next = wrap.querySelector('[data-lightbox="next"]');
      if (prev) prev.hidden = state.lightbox.ids.length < 2;
      if (next) next.hidden = state.lightbox.ids.length < 2;
    }
    function openLightbox(photoId, ids) {
      const list = (ids && ids.length) ? ids.filter(Boolean) : [photoId];
      if (!photoId || !list.length) return;
      closeLightbox();
      state.lightbox = { ids: list, index: Math.max(0, list.indexOf(photoId)) };
      const wrap = document.createElement('div');
      wrap.id = 'dsp-lightbox';
      wrap.className = 'dsp-lightbox';
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.setAttribute('aria-label', 'Photo');
      wrap.innerHTML = `<button type="button" class="dsp-lightbox-close" data-lightbox="close" aria-label="Close">×</button>
        <button type="button" class="dsp-lightbox-nav prev" data-lightbox="prev" aria-label="Previous photo">‹</button>
        <img alt="Dispatch photo">
        <button type="button" class="dsp-lightbox-nav next" data-lightbox="next" aria-label="Next photo">›</button>
        <p class="dsp-lightbox-count"></p>`;
      wrap.addEventListener('click', e => {
        const act = e.target.closest && e.target.closest('[data-lightbox]');
        if (e.target === wrap || (act && act.dataset.lightbox === 'close')) { closeLightbox(); return; }
        if (act && act.dataset.lightbox === 'prev') { stepLightbox(-1); return; }
        if (act && act.dataset.lightbox === 'next') { stepLightbox(1); }
      });
      document.body.appendChild(wrap);
      document.body.classList.add('dsp-lightbox-open');
      document.addEventListener('keydown', onLightboxKey);
      paintLightbox();
    }
    function photosHtml(post, editing) {
      const photos = editing ? (state.editPhotos || []) : ((window.DspMedia && DspMedia.coercePhotos(post && post.photos)) || []);
      if (!photos.length) return '';
      const thumbs = editing ? photos.map(editPhotoThumbHtml) : photos.map(cardPhotoThumbHtml);
      return `<div class="dsp-photo-strip">${thumbs.join('')}</div>`;
    }
    function photoThumbHtml(photo) {
      const id = dspEsc(photo.id);
      const cached = window.DspMedia ? DspMedia.cachedPhoto(photo.id) : null;
      const src = cached && cached.data ? ` src="${String(cached.data).replace(/"/g, '')}"` : '';
      const w = photo.w || 80;
      const h = photo.h || 80;
      return `<button type="button" class="dsp-photo-thumb" data-photo-open="${id}" aria-label="View photo"><img alt="" data-photo-id="${id}"${src} width="${w}" height="${h}"></button>`;
    }
    function composePhotoThumbHtml(photo) {
      return `<div class="dsp-photo-item">${photoThumbHtml(photo)}<button type="button" class="dsp-photo-remove" data-compose-photo-del="${dspEsc(photo.id)}" aria-label="Remove photo">×</button></div>`;
    }
    function cardPhotoThumbHtml(photo) {
      return `<div class="dsp-photo-item">${photoThumbHtml(photo)}<button type="button" class="dsp-photo-remove" data-act="photo-del" data-photo="${dspEsc(photo.id)}" aria-label="Remove photo">×</button></div>`;
    }
    function editPhotoThumbHtml(photo) {
      return `<div class="dsp-photo-item">${photoThumbHtml(photo)}<button type="button" class="dsp-photo-remove" data-act="photo-del" data-photo="${dspEsc(photo.id)}" aria-label="Remove photo">×</button></div>`;
    }
    function undoLocked(post) {
      return L.undoLocked(post, todayIso(), state.timeZone, state.nightEnds);
    }
    function actionsHtml(post, band) {
      const more = '<button type="button" class="dsp-more" data-act="more" aria-label="More">•••</button>';
      if (L.isNote(post)) {
        return `<div class="dsp-actions dsp-actions-slim">${more}</div>`;
      }
      if (band === 'done') {
        if (undoLocked(post)) return `<div class="dsp-actions dsp-actions-slim">${more}</div>`;
        return `<div class="dsp-actions dsp-actions-slim"><button type="button" class="go-quiet" data-act="reopen">Undo</button>${more}</div>`;
      }
      return `<div class="dsp-actions dsp-actions-slim"><button type="button" class="go-done dsp-status" data-act="status" aria-haspopup="listbox" aria-expanded="false">Status ▾</button>${more}</div>`;
    }
    function parkPanel(post) {
      const today = todayIso();
      let html = '<div class="dsp-parkbox">';
      for (let i = 1; i <= 7; i++) {
        const iso = L.addDays(today, i);
        const label = i === 1 ? 'Tomorrow' : L.dayLabel(iso, today);
        html += `<button type="button" class="chip${post.scheduled_for === iso ? ' on' : ''}" data-act="park-day" data-iso="${iso}">${dspEsc(label)}</button>`;
      }
      html += `<input type="date" class="dsp-park-date" value="${post.scheduled_for || ''}" aria-label="Future Post date">`;
      html += '<button type="button" class="chip" data-act="unpark">Today\'s queue</button></div>';
      return html;
    }
    function reveal(el) {
      if (!el) return;
      syncDirVisibleFrame();
      const limits = feedVisibleLimits();
      const viewH = limits.bottom - limits.top;
      let r = el.getBoundingClientRect();
      markFeedScrollProgrammatic();
      let delta = 0;
      if (r.height <= viewH + 2) {
        if (r.bottom > limits.bottom) delta = r.bottom - limits.bottom;
        else if (r.top < limits.top) delta = r.top - limits.top;
      } else if (r.bottom > limits.bottom) {
        delta = r.bottom - limits.bottom;
      } else if (r.top < limits.top) {
        delta = r.top - limits.top;
      }
      if (delta) setFeedScrollTop(feed.scrollTop + delta);
      r = el.getBoundingClientRect();
      if (r.height <= viewH + 2 && r.top < limits.top) setFeedScrollTop(feed.scrollTop + (r.top - limits.top));
      r = el.getBoundingClientRect();
      if (r.bottom > limits.bottom + 1) {
        setFeedScrollTop(feed.scrollTop + (r.bottom - limits.bottom));
        r = el.getBoundingClientRect();
        if (r.bottom > limits.bottom + 1) scrollWindowBy(r.bottom - limits.bottom);
      } else if (r.top < limits.top - 1) {
        setFeedScrollTop(feed.scrollTop + (r.top - limits.top));
        r = el.getBoundingClientRect();
        if (r.top < limits.top - 1) scrollWindowBy(r.top - limits.top);
      }
      r = el.getBoundingClientRect();
      if (r.bottom > limits.bottom + 1 || (r.height <= viewH + 2 && r.top < limits.top - 1)) {
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* keep the scrollTop path */ }
        const nextLimits = feedVisibleLimits();
        r = el.getBoundingClientRect();
        if (r.bottom > nextLimits.bottom) setFeedScrollTop(feed.scrollTop + (r.bottom - nextLimits.bottom));
        r = el.getBoundingClientRect();
        if (r.height <= (nextLimits.bottom - nextLimits.top) + 2 && r.top < nextLimits.top) {
          setFeedScrollTop(feed.scrollTop + (r.top - nextLimits.top));
        }
      }
    }
    function cancelPostedReveal() {
      state.postedRevealToken = (state.postedRevealToken || 0) + 1;
      state.postedRevealId = '';
      (state.postedRevealTimers || []).forEach(id => clearTimeout(id));
      state.postedRevealTimers = [];
      if (state.postedRevealViewportOff) {
        state.postedRevealViewportOff();
        state.postedRevealViewportOff = null;
      }
      if (state.postedRevealUserOff) {
        state.postedRevealUserOff();
        state.postedRevealUserOff = null;
      }
    }
    function showPostedCard(postId) {
      if (!postId || state.destroyed) return;
      const el = feed.querySelector('[data-id="' + String(postId).replace(/"/g, '') + '"]');
      if (!el) return;
      syncDirVisibleFrame();
      syncFeedComposerPad();
      reveal(el);
      const band = el.dataset.band;
      if (band === 'active' || band === 'circle') {
        const last = [...feed.querySelectorAll('article[data-band="' + band + '"]')].pop();
        if (last === el) {
          const before = feed.scrollTop;
          pinFeedToBottom();
          if (!postedCardFullyVisible(el)) {
            setFeedScrollTop(before);
            reveal(el);
          }
        }
      }
      if (!postedCardFullyVisible(el)) reveal(el);
    }
    function scheduleShowPostedCard(postId) {
      if (!postId) return;
      cancelPostedReveal();
      const token = (state.postedRevealToken || 0) + 1;
      state.postedRevealToken = token;
      state.postedRevealId = postId;
      const run = () => {
        if (state.destroyed || state.postedRevealToken !== token) return;
        syncDirVisibleFrame();
        showPostedCard(postId);
      };
      run();
      requestAnimationFrame(() => {
        run();
        requestAnimationFrame(run);
      });
      state.postedRevealTimers = [120, 280, 450, 700, 1000, 1400].map(ms => setTimeout(run, ms));
      const onViewport = () => run();
      window.addEventListener('resize', onViewport);
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', onViewport);
        window.visualViewport.addEventListener('scroll', onViewport);
      }
      const stopViewport = () => {
        window.removeEventListener('resize', onViewport);
        if (window.visualViewport) {
          window.visualViewport.removeEventListener('resize', onViewport);
          window.visualViewport.removeEventListener('scroll', onViewport);
        }
      };
      const onUserScrollIntent = () => {
        if (state.postedRevealToken !== token) return;
        if (state.feedScrollProgrammatic) return;
        cancelPostedReveal();
      };
      feed.addEventListener('scroll', onUserScrollIntent, { passive: true });
      feed.addEventListener('wheel', onUserScrollIntent, { passive: true });
      const stopUser = () => {
        feed.removeEventListener('scroll', onUserScrollIntent);
        feed.removeEventListener('wheel', onUserScrollIntent);
      };
      state.postedRevealViewportOff = stopViewport;
      state.postedRevealUserOff = stopUser;
      state.postedRevealTimers.push(setTimeout(() => {
        if (state.postedRevealToken !== token) return;
        run();
        stopViewport();
        stopUser();
        if (state.postedRevealViewportOff === stopViewport) state.postedRevealViewportOff = null;
        if (state.postedRevealUserOff === stopUser) state.postedRevealUserOff = null;
        state.postedRevealId = '';
      }, 1800));
    }
    function overlayQueued(posts, customers, meets) {
      if (!window.DspSync) return { posts: posts, customers: customers, meets: meets };
      let nextPosts = (posts || []).slice();
      let nextCust = (customers || []).slice();
      let nextMeets = (meets || []).slice();
      DspSync.readQueue().forEach(row => {
        if (row.kind === 'post' && row.payload) {
          const rec = dspCoerce(row.payload);
          const i = nextPosts.findIndex(p => p.id === rec.id);
          if (i >= 0) nextPosts[i] = rec;
          else nextPosts.push(rec);
        } else if (row.kind === 'post-del') {
          nextPosts = nextPosts.filter(p => p.id !== row.idKey);
        } else if (row.kind === 'customer' && row.payload) {
          const rec = DspContacts.coerceCustomer(row.payload);
          const i = nextCust.findIndex(c => c.id === rec.id);
          if (i >= 0) nextCust[i] = rec;
          else nextCust.push(rec);
        } else if (row.kind === 'customer-del') {
          nextCust = nextCust.filter(c => c.id !== row.idKey);
        } else if (row.kind === 'meet' && row.payload) {
          const rec = DspContacts.coerceMeet(row.payload);
          const i = nextMeets.findIndex(m => m.id === rec.id);
          if (i >= 0) nextMeets[i] = rec;
          else nextMeets.push(rec);
        } else if (row.kind === 'meet-del') {
          nextMeets = nextMeets.filter(m => m.id !== row.idKey);
        }
      });
      return { posts: nextPosts, customers: nextCust, meets: nextMeets };
    }
    function customersAreaTab(tab) {
      return tab === 'customers' || tab === 'import';
    }
    function clearCustomerSearch() {
      state.custQuery = '';
    }
    function paintTabs() {
      if (!customersAreaTab(state.tab)) clearCustomerSearch();
      const wrap = root.querySelector('#dsp-tabs-wrap');
      if (wrap) wrap.innerHTML = DspDir.tabsHtml(state.tab);
      if (typeof persistDispatchTab === 'function') persistDispatchTab(state.tab);
      const feedWrap = root.querySelector('#dsp-feed-wrap');
      const panel = root.querySelector('#dsp-panel');
      const onFeed = state.tab === 'feed';
      if (feedWrap) feedWrap.hidden = !onFeed;
      if (panel) panel.hidden = onFeed;
      document.body.classList.toggle('dsp-dir', !onFeed);
      document.body.classList.toggle('dsp-feed', onFeed);
      if (!onFeed) {
        saveDraft();
        paintPanel();
      } else {
        dropLeaflet();
        syncDirVisibleFrame();
        if (text && !String(text.value || '').trim()) restoreDraft();
        if (text && String(text.value || '').trim()) growComposer();
      }
      if (state.tab !== 'map' && state.liveEtas) stopLiveEtas();
      stick();
      paintJump();
      syncModalChrome();
    }
    function paintPanel() {
      const panel = root.querySelector('#dsp-panel');
      if (!panel) return;
      if (state.tab === 'map') {
        paintMapPanel();
        pinMissingStops();
        return;
      }
      dropLeaflet();
      if (state.tab === 'customers') panel.innerHTML = DspDir.customersHtml(state);
      else if (state.tab === 'meets') panel.innerHTML = DspDir.meetsHtml(state);
      else if (state.tab === 'import') panel.innerHTML = DspDir.importHtml(state);
      bindPanel();
      if (state.tab === 'meets') restoreMeetPlaceBox('tab');
    }
    function mapPinKey() {
      return DspMap.openStops(state.posts, state.customers, state.meets, { future: !!state.mapFuture })
        .filter(s => s.hasPin)
        .map(s => s.id + ':' + s.lat + ':' + s.lng + ':' + ((s.post && s.post.claimed_by) || ''))
        .join('|');
    }
    async function pinMissingStops() {
      if (state.pinning || state.destroyed || !window.DspMap || !DspMap.pinOpenStops) return;
      state.pinning = true;
      try {
        const changed = await DspMap.pinOpenStops(state.posts, state.customers, state.meets);
        if (!changed || state.destroyed) return;
        if (state.tab === 'map') paintMapPanel();
        else if (state.tab === 'feed' && !state.paused && !state.editingId && !sheetLocked()) renderFeed({ force: true });
      } catch (e) { /* keep the stops already on screen */ }
      finally { state.pinning = false; }
    }
    function mapScrollRoot() {
      return document.querySelector('body.dsp-dir main') || document.getElementById('app');
    }
    function paintMapPanel() {
      const panel = root.querySelector('#dsp-panel');
      if (!panel) return;
      const scroller = mapScrollRoot();
      const y = scroller ? scroller.scrollTop : 0;
      const canvas = document.getElementById('dsp-map-canvas');
      const keep = !!(canvas && state.leaflet && panel.contains(canvas));
      if (!keep) {
        dropLeaflet();
        panel.innerHTML = DspDir.mapHtml(state);
        bindPanel();
        paintLeaflet({ fit: true });
        if (scroller) scroller.scrollTop = y;
        return;
      }
      syncMapChrome();
      paintMapStops();
      paintLeaflet({ fit: false });
      if (scroller) scroller.scrollTop = y;
    }
    function syncMapChrome() {
      const live = document.getElementById('dsp-live-eta');
      if (live) {
        live.textContent = state.liveEtas ? 'GPS / Live ETAs: On' : 'GPS / Live ETAs: Off';
        live.classList.toggle('on', !!state.liveEtas);
      }
      const nearest = document.getElementById('dsp-nearest');
      if (nearest) nearest.classList.toggle('on', !!state.mapNearest);
      const future = document.getElementById('dsp-map-future');
      if (future) future.classList.toggle('on', !!state.mapFuture);
      const styleSel = document.getElementById('dsp-map-style');
      if (styleSel && styleSel.value !== state.mapStyle) styleSel.value = state.mapStyle;
      const note = document.getElementById('dsp-eta-note');
      const tools = document.querySelector('#dsp-map .dsp-map-tools');
      if (state.liveEtas && !note && tools) {
        tools.insertAdjacentHTML('afterend', '<p class="muted dsp-eta-note" id="dsp-eta-note">Updates drive times on this phone only — never saved</p>');
      } else if (!state.liveEtas && note) note.remove();
    }
    function paintMapStops() {
      const box = document.getElementById('dsp-map-stops');
      if (!box) return;
      const html = DspDir.mapStopsHtml(state);
      if (box.dataset.html === html) { bindMapStopActs(); return; }
      box.innerHTML = html;
      box.dataset.html = html;
      bindMapStopActs();
    }
    function dropLeaflet() {
      if (state.leaflet) {
        try { state.leaflet.remove(); } catch (e) { /* map node already gone */ }
      }
      state.leaflet = null;
      state.leafletMarkers = [];
      state.leafletTiles = null;
      state.driverMarker = null;
      state.mapPinKey = '';
    }
    function applyMapTiles(map, canvas) {
      const fallback = document.getElementById('dsp-map-fallback');
      const style = window.DspSync ? DspSync.mapStyle(state.mapStyle) : { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '&copy; OpenStreetMap', maxZoom: 19 };
      if (state.leafletTiles) {
        try { map.removeLayer(state.leafletTiles); } catch (e) { /* tiles already gone */ }
      }
      const tiles = window.L.tileLayer(style.url, {
        maxZoom: style.maxZoom || 19,
        attribution: style.attribution || '',
      });
      tiles.on('tileerror', () => {
        canvas.classList.add('dsp-map-offline');
        if (fallback) fallback.textContent = 'Map tiles did not load. Active stops are listed below.';
      });
      tiles.addTo(map);
      state.leafletTiles = tiles;
      canvas.classList.toggle('dsp-map-dark', !!(style && style.darkTiles));
    }
    function syncDriverMarker(map) {
      if (!map || !window.L) return;
      if (!state.liveEtas || !state.driverFix) {
        if (state.driverMarker) {
          try { map.removeLayer(state.driverMarker); } catch (e) { /* marker already gone */ }
          state.driverMarker = null;
        }
        return;
      }
      const latlng = [state.driverFix.lat, state.driverFix.lng];
      if (state.driverMarker) {
        state.driverMarker.setLatLng(latlng);
        return;
      }
      state.driverMarker = window.L.circleMarker(latlng, {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: '#1f6feb',
        fillOpacity: 1,
      }).addTo(map);
    }
    function paintLeaflet(opts) {
      opts = opts || {};
      const canvas = document.getElementById('dsp-map-canvas');
      const fallback = document.getElementById('dsp-map-fallback');
      if (!canvas) return;
      const stops = DspMap.openStops(state.posts, state.customers, state.meets, { future: !!state.mapFuture }).filter(s => s.hasPin);
      const pinKey = mapPinKey();
      if (!window.L || !window.L.map) {
        canvas.hidden = true;
        if (fallback) fallback.textContent = 'Map tiles are unavailable. Active stops are listed below.';
        return;
      }
      canvas.hidden = false;
      try {
        let map = state.leaflet;
        const canvasAlive = map && canvas._leaflet_id && map._container === canvas;
        if (!canvasAlive) {
          dropLeaflet();
          map = window.L.map(canvas, { zoomControl: true, attributionControl: true, keyboard: false });
          canvas.tabIndex = -1;
          state.leaflet = map;
          applyMapTiles(map, canvas);
          opts.fit = true;
        } else if (opts.swapTiles) {
          applyMapTiles(map, canvas);
        }
        if (state.mapPinKey !== pinKey || !state.leafletMarkers.length) {
          (state.leafletMarkers || []).forEach(marker => {
            try { map.removeLayer(marker); } catch (e) { /* marker already gone */ }
          });
          const markers = [];
          stops.forEach(stop => {
            const color = window.DspSync ? DspSync.claimColor(stop.post && stop.post.claimed_by) : '#4F8AC9';
            const icon = window.L.divIcon({
              className: 'dsp-pin',
              html: '<span class="dsp-pin-dot" style="background:' + color + '"></span>',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            });
            const marker = window.L.marker([stop.lat, stop.lng], { icon: icon }).addTo(map);
            const eta = state.etas[stop.id] ? DspMap.etaLabel(state.etas[stop.id]) : '';
            const claimed = stop.post && stop.post.claimed_by && window.DspSync ? DspSync.claimLabel(stop.post.claimed_by) : '';
            marker.bindPopup(`<strong>${dspEsc(stop.customerName || 'Active stop')}</strong><br>${dspEsc(claimed)}<br>${dspEsc(eta)}<br>${DspDir.stopToolsHtml(stop, state.etas[stop.id])}`);
            markers.push(marker);
          });
          state.leafletMarkers = markers;
          state.mapPinKey = pinKey;
          if (opts.fit !== false) {
            if (stops.length) {
              const bounds = window.L.latLngBounds(stops.map(s => [s.lat, s.lng]));
              map.fitBounds(bounds.pad(0.2));
            } else {
              map.setView([52.1332, -106.6700], 12);
            }
          }
        } else {
          (state.leafletMarkers || []).forEach((marker, i) => {
            const stop = stops[i];
            if (!stop || !marker.setPopupContent) return;
            const eta = state.etas[stop.id] ? DspMap.etaLabel(state.etas[stop.id]) : '';
            const claimed = stop.post && stop.post.claimed_by && window.DspSync ? DspSync.claimLabel(stop.post.claimed_by) : '';
            marker.setPopupContent(`<strong>${dspEsc(stop.customerName || 'Active stop')}</strong><br>${dspEsc(claimed)}<br>${dspEsc(eta)}<br>${DspDir.stopToolsHtml(stop, state.etas[stop.id])}`);
          });
        }
        syncDriverMarker(map);
        const scroller = mapScrollRoot();
        const y = scroller ? scroller.scrollTop : 0;
        setTimeout(() => {
          try { map.invalidateSize(); } catch (e) { /* layout still settling */ }
          if (scroller) scroller.scrollTop = y;
        }, 80);
        if (fallback) fallback.textContent = 'Map shows only active stops. Finished stops leave the map right away.';
      } catch (e) {
        canvas.hidden = true;
        if (fallback) fallback.textContent = 'Map tiles are unavailable. Active stops are listed below.';
      }
    }
    function paintLiveEtas() {
      if (state.tab === 'map') {
        paintMapStops();
        if (state.leaflet) {
          paintLeaflet({ fit: false });
        }
      }
    }
    async function refreshEtas() {
      if (!state.driverFix) return;
      const stops = DspMap.openStops(state.posts, state.customers, state.meets, { future: !!state.mapFuture });
      const next = {};
      stops.forEach(stop => {
        if (!stop.hasPin) return;
        next[stop.id] = DspMap.fallbackEta(state.driverFix, { lat: stop.lat, lng: stop.lng });
      });
      state.etas = next;
      paintLiveEtas();
      for (const stop of stops) {
        if (!stop.hasPin) continue;
        next[stop.id] = await DspMap.osrmEta(state.driverFix, { lat: stop.lat, lng: stop.lng });
      }
      state.etas = next;
      paintLiveEtas();
    }
    function applyLiveFix(lat, lng, at) {
      if (!state.liveEtas || state.destroyed) return false;
      const next = { lat: Number(lat), lng: Number(lng) };
      if (!Number.isFinite(next.lat) || !Number.isFinite(next.lng)) return false;
      const now = at || Date.now();
      if (!DspMap.acceptLiveFix(state.driverFix, next, state.lastFixAt, now)) return false;
      state.driverFix = next;
      state.lastFixAt = now;
      refreshEtas();
      return true;
    }
    function stopLiveEtas() {
      state.liveEtas = false;
      if (state.liveWatch != null && navigator.geolocation && navigator.geolocation.clearWatch) {
        try { navigator.geolocation.clearWatch(state.liveWatch); } catch (e) { /* watch already gone */ }
      }
      state.liveWatch = null;
      state.driverFix = null;
      state.etas = {};
      state.lastFixAt = 0;
      if (state.leaflet) syncDriverMarker(state.leaflet);
    }
    function startLiveEtas() {
      if (!navigator.geolocation) { dspToast('Location is not available on this phone.'); return; }
      state.liveEtas = true;
      const onFix = pos => {
        if (!state.liveEtas || state.destroyed || !pos || !pos.coords) return;
        applyLiveFix(pos.coords.latitude, pos.coords.longitude);
      };
      navigator.geolocation.getCurrentPosition(onFix, () => dspToast('Could not read a location.'), { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
      if (navigator.geolocation.watchPosition) {
        try {
          state.liveWatch = navigator.geolocation.watchPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 });
        } catch (e) { /* one-shot still updates this phone */ }
      }
    }
    function toggleLiveEtas() {
      if (state.liveEtas) {
        stopLiveEtas();
        if (state.tab === 'map') paintMapPanel();
        return;
      }
      startLiveEtas();
      if (state.tab === 'map') paintMapPanel();
    }
    function closeClosePick(opts) {
      opts = opts || {};
      const menu = document.getElementById('dsp-close-menu');
      if (menu) menu.remove();
      const openBtn = feed.querySelector('.dsp-status[aria-expanded="true"]');
      if (openBtn) openBtn.setAttribute('aria-expanded', 'false');
      const wasOpen = !!state.closePickId;
      state.closePickId = null;
      if (!wasOpen || opts.keepPaused) return;
      if (state.sheet || state.editingId) return;
      const active = document.activeElement;
      const typing = active && (active.id === 'dsp-text' || (active.closest && active.closest('#dsp-feed textarea, #dsp-feed input, #dsp-compose textarea, #dsp-compose input, #dsp-sheet')));
      if (typing) return;
      state.paused = false;
      state.frozenIds = null;
      if (state.held) { state.posts = keepPending(state.held); state.held = null; }
      if (!state.destroyed && state.tab === 'feed') renderFeed({ force: true });
    }
    function placeCloseMenu(menu, btn) {
      const rect = btn.getBoundingClientRect();
      const menuW = Math.min(280, window.innerWidth - 16);
      menu.style.width = menuW + 'px';
      const menuH = menu.offsetHeight;
      let left = rect.right - menuW;
      if (left < 8) left = 8;
      if (left + menuW > window.innerWidth - 8) left = Math.max(8, window.innerWidth - menuW - 8);
      let top = rect.bottom + 4;
      if (top + menuH > window.innerHeight - 8) top = Math.max(8, rect.top - menuH - 4);
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
    }
    function toggleClosePick(postId) {
      if (state.closePickId === postId) {
        closeClosePick();
        return;
      }
      if (state.sheet) closeSheet();
      closeClosePick({ keepPaused: true });
      const card = feed.querySelector('[data-id="' + String(postId).replace(/"/g, '') + '"]');
      const btn = card && card.querySelector('.dsp-status');
      if (!btn) return;
      pause();
      state.closePickId = postId;
      btn.setAttribute('aria-expanded', 'true');
      const menu = document.createElement('div');
      menu.id = 'dsp-close-menu';
      menu.className = 'dsp-close-menu';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', 'Status');
      const outcomes = (L.CLOSE_OUTCOMES || []).slice();
      const paidAt = outcomes.indexOf('Paid');
      if (paidAt > 0) { outcomes.splice(paidAt, 1); outcomes.unshift('Paid'); }
      menu.innerHTML = outcomes.map(item => `<button type="button" class="dsp-close-opt${item === 'Paid' ? ' primary' : ''}" role="option" data-outcome="${dspEsc(item)}">${dspEsc(item)}</button>`).join('');
      document.body.appendChild(menu);
      placeCloseMenu(menu, btn);
      menu.addEventListener('click', e => {
        const opt = e.target.closest('.dsp-close-opt');
        if (!opt) return;
        e.preventDefault();
        e.stopPropagation();
        const outcome = opt.dataset.outcome || '';
        const id = state.closePickId;
        closeClosePick({ keepPaused: true });
        if (id && outcome) onAct(id, 'close', outcome);
      });
    }
    function onClosePickDocClick(e) {
      if (!state.closePickId) return;
      if (e.target.closest && (e.target.closest('#dsp-close-menu') || e.target.closest('.dsp-status'))) return;
      closeClosePick();
    }
    function onClosePickKey(e) {
      if (e.key !== 'Escape' || state.destroyed) return;
      if (state.closePickId || document.getElementById('dsp-close-menu')) {
        e.preventDefault();
        closeClosePick();
        return;
      }
      if (state.sheet || document.getElementById('dsp-sheet')) {
        e.preventDefault();
        closeSheet();
        return;
      }
      if (!state.editingId) return;
      if (datePickerActive()) return;
      e.preventDefault();
      cancelEdit();
    }
    function isStandaloneDisplay() {
      try {
        if (window.navigator && window.navigator.standalone) return true;
        if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
      } catch (e) { /* browser chrome still reports the layout viewport */ }
      return false;
    }
    function visibleFrame() {
      const fake = window.__dspVisibleFrame;
      if (fake && typeof fake.height === 'number' && typeof fake.width === 'number') {
        return {
          top: Number(fake.top) || 0,
          left: Number(fake.left) || 0,
          width: Number(fake.width),
          height: Number(fake.height),
        };
      }
      const vv = window.visualViewport;
      if (vv) {
        let top = Number(vv.offsetTop) || 0;
        let left = Number(vv.offsetLeft) || 0;
        let width = Number(vv.width) || window.innerWidth;
        let height = Number(vv.height) || window.innerHeight;
        const layoutH = window.innerHeight || height;
        const layoutW = window.innerWidth || width;
        // iOS Home Screen PWAs with viewport-fit=cover can under-report
        // visualViewport by the safe-area inset, and can leave offsetTop
        // stuck after a keyboard, tel:, or sms: switch. Prefer the layout
        // viewport when the keyboard is clearly closed.
        if (isStandaloneDisplay()) {
          const gap = layoutH - height;
          if (top === 0 && gap > 0 && gap <= 90) height = layoutH;
          if (top > 0 && gap <= 90 && height + top >= layoutH - 2) top = 0;
          if (width < layoutW && layoutW - width <= 90) width = layoutW;
        }
        return { top: top, left: left, width: width, height: height };
      }
      return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
    }
    function syncVisibleViewportVar() {
      const frame = visibleFrame();
      const height = Math.max(0, Number(frame.height) || 0);
      const top = Math.max(0, Number(frame.top) || 0);
      document.documentElement.style.setProperty('--dsp-vvh', height + 'px');
      document.documentElement.style.setProperty('--dsp-vv-top', top + 'px');
    }
    function placeOverlay(el) {
      if (!el) return;
      const frame = visibleFrame();
      syncVisibleViewportVar();
      el.style.position = 'fixed';
      el.style.top = Math.max(0, Number(frame.top) || 0) + 'px';
      el.style.left = '0px';
      el.style.right = '0px';
      el.style.bottom = 'auto';
      el.style.width = 'auto';
      el.style.height = Math.max(0, Number(frame.height) || 0) + 'px';
    }
    function placeEditWindow() {
      const wrap = document.getElementById('dsp-edit-wrap');
      if (!wrap) return;
      placeOverlay(wrap);
      wrap.classList.toggle('dsp-edit-tight', visibleFrame().height < 520);
    }
    function keepEditCaretVisible(ta) {
      if (!ta) return;
      ta.style.height = 'auto';
      const nextH = Math.max(120, ta.scrollHeight);
      ta.style.height = nextH + 'px';
      const caret = ta.selectionStart || 0;
      const before = String(ta.value || '').slice(0, caret);
      const lines = before.split('\n').length;
      const lineH = parseFloat(getComputedStyle(ta).lineHeight) || 22;
      const caretTop = (lines - 1) * lineH;
      const viewH = ta.clientHeight || nextH;
      if (caretTop < ta.scrollTop + 8) ta.scrollTop = Math.max(0, caretTop - 8);
      else if (caretTop + lineH > ta.scrollTop + viewH - 8) ta.scrollTop = caretTop + lineH - viewH + 8;
      const body = ta.closest('.dsp-edit-body');
      const frame = visibleFrame();
      const box = ta.getBoundingClientRect();
      const caretView = box.top + (caretTop - ta.scrollTop);
      if (body) {
        if (caretView < frame.top + 12) body.scrollTop -= (frame.top + 12 - caretView);
        else if (caretView + lineH > frame.top + frame.height - 12) body.scrollTop += (caretView + lineH - (frame.top + frame.height - 12));
      }
    }
    function placeSheetWindow() {
      const wrap = document.getElementById('dsp-sheet');
      placeOverlay(wrap);
      if (wrap) wrap.classList.toggle('dsp-sheet-tight', visibleFrame().height < 520);
      fitAddressSuggestLists({ reveal: false });
    }
    function lockPageScroll() {
      if (state.pageScrollLocked) return;
      state.pageScrollLocked = true;
      state.pageScrollY = window.scrollY || window.pageYOffset || 0;
      document.documentElement.classList.add('dsp-modal-lock');
      document.body.classList.add('dsp-modal-lock');
      document.body.style.top = '-' + state.pageScrollY + 'px';
    }
    function unlockPageScroll() {
      if (!state.pageScrollLocked) return;
      const y = state.pageScrollY || 0;
      state.pageScrollLocked = false;
      document.documentElement.classList.remove('dsp-modal-lock');
      document.body.classList.remove('dsp-modal-lock');
      document.body.style.top = '';
      window.scrollTo(0, y);
    }
    function bindEditViewport() {
      if (state.editViewportBound) return;
      state.editViewportBound = true;
      state.onEditViewport = () => {
        if (state.destroyed) return;
        if (state.editingId) {
          placeEditWindow();
          keepEditCaretVisible(editQuery('textarea.dsp-edit'));
        }
        if (document.getElementById('dsp-sheet')) placeSheetWindow();
        else fitAddressSuggestLists({ reveal: false });
      };
      window.addEventListener('resize', state.onEditViewport);
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', state.onEditViewport);
        window.visualViewport.addEventListener('scroll', state.onEditViewport);
      }
    }
    function unbindEditViewport() {
      if (!state.editViewportBound) return;
      window.removeEventListener('resize', state.onEditViewport);
      if (window.visualViewport && state.onEditViewport) {
        window.visualViewport.removeEventListener('resize', state.onEditViewport);
        window.visualViewport.removeEventListener('scroll', state.onEditViewport);
      }
      state.editViewportBound = false;
      state.onEditViewport = null;
    }
    function unmountEditPortal() {
      const wrap = document.getElementById('dsp-edit-wrap');
      if (wrap) wrap.remove();
    }
    function onEditWrapClick(e) {
      const wrap = document.getElementById('dsp-edit-wrap');
      if (!wrap || !state.editingId) return;
      if (e.target === wrap || (e.target && e.target.id === 'dsp-edit-backdrop')) {
        cancelEdit();
        return;
      }
      const photoBtn = e.target.closest && e.target.closest('[data-photo-open]');
      if (photoBtn && wrap.contains(photoBtn) && !(e.target.closest && e.target.closest('[data-act="photo-del"]'))) {
        e.preventDefault();
        openLightbox(photoBtn.dataset.photoOpen, (state.editPhotos || []).map(p => p.id));
        return;
      }
      const btn = e.target.closest && e.target.closest('button');
      if (!btn || !wrap.contains(btn)) return;
      if (btn.closest('.dsp-suggest') || !btn.dataset.act) return;
      onAct(state.editingId, btn.dataset.act, btn.dataset.outcome || btn.dataset.iso || btn.dataset.photo || '');
    }
    function portalEditWindow() {
      if (!state.editingId) {
        unmountEditPortal();
        return;
      }
      const card = feed.querySelector('.dsp-card.dsp-editing') || document.querySelector('#dsp-edit-wrap .dsp-card.dsp-editing');
      const backdrop = feed.querySelector('#dsp-edit-backdrop') || document.getElementById('dsp-edit-backdrop');
      if (!card) {
        unmountEditPortal();
        return;
      }
      let wrap = document.getElementById('dsp-edit-wrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'dsp-edit-wrap';
        wrap.className = 'dsp-edit-wrap';
        document.body.appendChild(wrap);
        wrap.addEventListener('click', onEditWrapClick);
      }
      if (backdrop && backdrop.parentNode !== wrap) wrap.appendChild(backdrop);
      if (card.parentNode !== wrap) wrap.appendChild(card);
      bindEditParkDate();
      placeEditWindow();
    }
    function syncModalChrome() {
      const sheetOpen = !!document.getElementById('dsp-sheet');
      const editOpen = !!state.editingId;
      document.body.classList.toggle('dsp-edit-open', editOpen);
      document.body.classList.toggle('dsp-sheet-open', sheetOpen);
      const compose = root.querySelector('#dsp-compose');
      if (compose) {
        const hide = state.tab !== 'feed' || editOpen || sheetOpen;
        compose.hidden = hide;
        if ('inert' in compose) compose.inert = hide;
        if (hide) compose.setAttribute('aria-hidden', 'true');
        else compose.removeAttribute('aria-hidden');
      }
      if (editOpen) portalEditWindow();
      else unmountEditPortal();
      if (editOpen || sheetOpen) {
        lockPageScroll();
        bindEditViewport();
        if (editOpen) placeEditWindow();
        if (sheetOpen) placeSheetWindow();
        syncDirVisibleFrame();
      } else {
        unbindEditViewport();
        unlockPageScroll();
        syncDirVisibleFrame();
      }
    }
    function mountSheet(html) {
      const leftover = document.getElementById('dsp-sheet');
      if (leftover) leftover.remove();
      document.body.insertAdjacentHTML('beforeend', html);
      syncModalChrome();
    }
    function cancelEdit() {
      if (!state.editingId) return;
      state.editingId = null;
      state.editSuggestHold = null;
      state.editPhotos = [];
      state.editMedia = [];
      state.editRemoved = [];
      state.editMeetTimeCleared = false;
      state.editPrefill = null;
      state.editScanMatch = '';
      state.editScanNote = '';
      resetEditPark();
      state.paused = false;
      state.frozenIds = null;
      renderFeed({ force: true });
    }
    function closeSheet() {
      const fromScan = !!(state.sheet && state.sheet.fromScan);
      const scanReturn = (state.sheet && state.sheet.scanReturn) || '';
      closeClosePick({ keepPaused: true });
      const old = document.getElementById('dsp-sheet');
      if (old) old.remove();
      state.sheet = null;
      state.parkOpen = false;
      state.datePickerOpen = false;
      syncModalChrome();
      if (fromScan && text && state.scanComposeHold && !String(text.value || '').trim()) {
        text.value = state.scanComposeHold;
        growComposer();
        saveDraft();
      }
      if (!state.editingId) {
        const active = document.activeElement;
        const typing = active && (active.id === 'dsp-text' || (active.closest && active.closest('#dsp-feed textarea, #dsp-feed input, #dsp-compose textarea, #dsp-compose input')));
        if (!typing) {
          state.paused = false;
          state.frozenIds = null;
          if (state.held) { state.posts = keepPending(state.held); state.held = null; }
          if (!state.destroyed && state.tab === 'feed') renderFeed({ force: true });
        }
      }
      if (fromScan) {
        paintComposeScan();
        if (scanReturn === 'picker' && state.scanPickerReturn && state.scanPicker) {
          state.scanPickerReturn = false;
          openScanPicker();
        }
      }
    }
    function openUndoSheet(postId) {
      const post = state.posts.find(p => p.id === postId);
      if (!post || undoLocked(post)) return;
      closeClosePick({ keepPaused: true });
      closeSheet();
      pause();
      state.sheet = { kind: 'undo', postId: postId };
      mountSheet(DspDir.undoSheetHtml());
      if (window.WarningHorn) {
        try { WarningHorn.play(); } catch (e) { /* the Send back to Active sheet still shows */ }
      }
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const cancel = () => closeSheet();
      const closeBtn = document.getElementById('sheet-close');
      const cancelBtn = document.getElementById('undo-cancel');
      if (closeBtn) closeBtn.onclick = cancel;
      if (cancelBtn) cancelBtn.onclick = cancel;
      const confirmBtn = document.getElementById('undo-confirm');
      if (confirmBtn) confirmBtn.onclick = () => {
        closeSheet();
        onAct(postId, 'reopen-go');
      };
    }
    function beginInsert(postId, place) {
      const stamp = L.insertCreatedAt(state.posts, postId, place);
      if (!stamp) { dspToast('That post has no time to insert around.'); return; }
      state.composeAt = stamp;
      state.composeOpen = true;
      state.composeBackdateOpen = true;
      state.paused = false;
      state.frozenIds = null;
      paintFlags();
      paintTimeChip();
      saveDraft();
      if (text) {
        text.focus();
        growComposer();
      }
    }
    function openPostSheet(postId) {
      const post = state.posts.find(p => p.id === postId);
      if (!post) return;
      closeSheet();
      pause();
      const band = L.bandOf(post);
      const mine = (state.meId && post.claimed_by_id === state.meId) || (state.me && post.claimed_by === state.me);
      const stop = DspMap.resolveStop(post, state.customers, state.meets);
      state.sheet = { kind: 'post', postId: postId };
      mountSheet(DspDir.postActionsSheetHtml(post, {
        band: band,
        mine: mine,
        stopTools: band !== 'done' ? DspDir.stopToolsHtml(stop, state.etas[post.id], { sheet: true }) : '',
        savePin: band !== 'done' ? DspDir.savePinHtml(post, state.customers, state.meets) : '',
        hasMeet: !!(window.DspContacts && DspContacts.postMeetSpot(post, state.meets, state.customers)),
      }));
      bindPostSheet(postId);
    }
    function bindPostSheet(postId) {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      wrap.querySelectorAll('[data-act]').forEach(btn => {
        btn.onclick = () => {
          const act = btn.dataset.act;
          if (act === 'save-pin-cust' || act === 'save-pin-meet') {
            closeSheet();
            savePostPin(postId, btn);
            return;
          }
          closeSheet();
          onAct(postId, act, btn.dataset.outcome || btn.dataset.iso || '');
        };
      });
    }
    function openCustomerSheet(draft, opts) {
      closeSheet();
      pause();
      state.sheet = {
        kind: 'customer',
        draft: DspContacts.coerceCustomer(draft),
        fromScan: !!(opts && opts.fromScan),
        scanReturn: (opts && opts.scanReturn) || '',
      };
      mountSheet(DspDir.customerSheetHtml(state.sheet.draft, state.meets));
      bindSheet();
    }
    function openMeetSheet(draft, opts) {
      const fromPick = !!(opts && opts.fromPick);
      const meetPick = fromPick ? state.meetPick : null;
      closeSheet();
      pause();
      state.sheet = { kind: 'meet', draft: DspContacts.coerceMeet(draft), fromPick: fromPick, meetPick: meetPick };
      if (fromPick && meetPick) state.meetPick = meetPick;
      mountSheet(DspDir.meetSheetHtml(state.sheet.draft));
      bindSheet();
    }
    function readCustomerSheet() {
      const draft = DspContacts.coerceCustomer(state.sheet && state.sheet.draft);
      draft.first_name = (document.getElementById('sheet-first') || {}).value || '';
      draft.last_name = (document.getElementById('sheet-last') || {}).value || '';
      draft.company = (document.getElementById('sheet-company') || {}).value || '';
      draft.email = (document.getElementById('sheet-email') || {}).value || '';
      draft.phones = [...document.querySelectorAll('#sheet-phones .dsp-phone-row')].map(row => ({
        number: (row.querySelector('.sheet-phone-num') || {}).value || '',
        type: (row.querySelector('.sheet-phone-type') || {}).value || 'Mobile',
      }));
      draft.addresses = [...document.querySelectorAll('#sheet-addresses .dsp-addr-row')].map(row => {
        const text = ((row.querySelector('.sheet-addr-text') || {}).value || '').trim();
        const pin = DspMap.parsePin((row.querySelector('.sheet-addr-pin') || {}).value || '')
          || DspMap.parsePin(text);
        const address = DspContacts.blankAddress(text, (row.querySelector('.sheet-addr-label') || {}).value || 'Home');
        if (pin) { address.lat = pin.lat; address.lng = pin.lng; }
        return (text || pin) ? address : null;
      }).filter(Boolean);
      draft.referred_by = (document.getElementById('sheet-referred') || {}).value || '';
      draft.usual_meet_id = (document.getElementById('sheet-usual') || {}).value || '';
      draft.usual_meet = draft.usual_meet_id;
      draft.notes = (document.getElementById('sheet-notes') || {}).value || '';
      draft.aliases = (state.sheet && state.sheet.draft && state.sheet.draft.aliases) || [];
      return DspContacts.coerceCustomer(draft);
    }
    function readMeetSheet() {
      const draft = DspContacts.coerceMeet(state.sheet && state.sheet.draft);
      draft.name = (document.getElementById('sheet-meet-name') || {}).value || '';
      draft.aliases = DspContacts.asList((document.getElementById('sheet-meet-aliases') || {}).value || '');
      draft.address = (document.getElementById('sheet-meet-address') || {}).value || '';
      const pasted = DspMap.parsePin((document.getElementById('sheet-meet-pin') || {}).value || '')
        || DspMap.parsePin(draft.address);
      const lat = (document.getElementById('sheet-meet-lat') || {}).value;
      const lng = (document.getElementById('sheet-meet-lng') || {}).value;
      draft.lat = lat === '' ? (pasted ? pasted.lat : null) : Number(lat);
      draft.lng = lng === '' ? (pasted ? pasted.lng : null) : Number(lng);
      if (pasted && (lat === '' || lng === '')) { draft.lat = pasted.lat; draft.lng = pasted.lng; }
      const kind = document.querySelector('#sheet-pin-kind [data-pin].on');
      draft.pin_exact = !kind || kind.dataset.pin !== 'approx';
      draft.notes = (document.getElementById('sheet-meet-notes') || {}).value || '';
      return DspContacts.coerceMeet(draft);
    }
    async function persistCustomer(card) {
      const rec = DspContacts.coerceCustomer(card);
      if (!rec.id) rec.id = DspContacts.newId();
      if (!rec.created_at) rec.created_at = new Date().toISOString();
      rec.updated_at = new Date().toISOString();
      rec.updated_by = dspCurrentAuthor() || state.me;
      const idx = state.customers.findIndex(c => c.id === rec.id);
      if (idx >= 0) state.customers[idx] = rec;
      else state.customers.push(rec);
      await queueOrSave('customer', rec);
      return rec;
    }
    async function persistMeet(meet) {
      const rec = DspContacts.coerceMeet(meet);
      if (!rec.id) rec.id = DspContacts.newId();
      if (!rec.created_at) rec.created_at = new Date().toISOString();
      rec.updated_at = new Date().toISOString();
      const idx = state.meets.findIndex(m => m.id === rec.id);
      if (idx >= 0) state.meets[idx] = rec;
      else state.meets.push(rec);
      await queueOrSave('meet', rec);
      return rec;
    }
    function bindSheet() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      const save = document.getElementById('sheet-save');
      if (save) save.onclick = async () => {
        try {
          await waitMapsResolve();
          if (state.sheet && state.sheet.kind === 'customer') {
            const rec = readCustomerSheet();
            if (!String(rec.name || rec.first_name || rec.company || '').trim()) { dspToast('Type a name.'); return; }
            const fromScan = !!state.sheet.fromScan;
            await persistCustomer(rec);
            dspToast('Customer saved');
            if (fromScan) {
              const savedName = rec.name || rec.first_name || '';
              state.scanMatch = window.DspScan ? DspScan.savedContactLabel(savedName) : ('Saved contact: ' + savedName);
            }
            closeSheet();
            if (fromScan) return;
          } else if (state.sheet && state.sheet.kind === 'meet') {
            const rec = readMeetSheet();
            if (!String(rec.name || '').trim()) { dspToast('Type a meet spot name.'); return; }
            const fromPick = !!state.sheet.fromPick;
            if (fromPick && state.sheet.meetPick) state.meetPick = state.sheet.meetPick;
            await persistMeet(rec);
            dspToast('Meet spot saved');
            closeSheet();
            if (fromPick) {
              insertMeetSpot(DspContacts.meetSpotInsertText(rec));
              return;
            }
            paintTabs();
            if (state.tab === 'feed') renderFeed({ force: true });
            return;
          }
          if (!(state.sheet && state.sheet.kind === 'customer' && state.sheet.fromScan)) {
            closeSheet();
            paintTabs();
            if (state.tab === 'feed') renderFeed({ force: true });
          }
        } catch (e) { dspToast('Could not save that.'); }
      };
      const kind = document.getElementById('sheet-pin-kind');
      if (kind) kind.querySelectorAll('[data-pin]').forEach(btn => btn.onclick = () => {
        kind.querySelectorAll('[data-pin]').forEach(x => x.classList.toggle('on', x === btn));
      });
      const here = document.getElementById('sheet-meet-here');
      if (here) here.onclick = () => fillPinFromPhone('meet');
      const custHere = document.getElementById('sheet-cust-here');
      if (custHere) custHere.onclick = () => fillPinFromPhone('customer');
      const addPhone = document.getElementById('sheet-phone-add');
      if (addPhone) addPhone.onclick = () => {
        const box = document.getElementById('sheet-phones');
        if (!box) return;
        box.insertAdjacentHTML('beforeend', DspDir.phoneRowHtml({ number: '', type: 'Mobile' }, box.children.length));
        bindCustomerRowActs();
      };
      const addAddr = document.getElementById('sheet-address-add');
      if (addAddr) addAddr.onclick = () => {
        const box = document.getElementById('sheet-addresses');
        if (!box) return;
        box.insertAdjacentHTML('beforeend', DspDir.addressRowHtml({ text: '', label: 'Home' }, box.children.length));
        bindCustomerRowActs();
        bindAddressAutocomplete(document.getElementById('dsp-sheet'));
        bindMapsLinkPaste(document.getElementById('dsp-sheet'));
      };
      bindCustomerRowActs();
      bindAddressAutocomplete(wrap);
      bindMeetPinSync();
      bindMapsLinkPaste(wrap);
    }
    function bindMeetPinSync() {
      const pinEl = document.getElementById('sheet-meet-pin');
      if (!pinEl || pinEl._bound) return;
      pinEl._bound = true;
      pinEl.addEventListener('input', () => {
        const pin = DspMap.parsePin(pinEl.value || '');
        if (!pin) return;
        const latEl = document.getElementById('sheet-meet-lat');
        const lngEl = document.getElementById('sheet-meet-lng');
        if (latEl) latEl.value = String(pin.lat);
        if (lngEl) lngEl.value = String(pin.lng);
      });
    }
    function mapsStatusEl(kind, addrRow) {
      if (kind === 'meet') return document.getElementById('sheet-meet-maps-status');
      return addrRow ? addrRow.querySelector('.dsp-maps-status') : null;
    }
    function setMapsStatus(kind, addrRow, text) {
      const el = mapsStatusEl(kind, addrRow);
      if (!el) return;
      const msg = String(text || '').trim();
      el.hidden = !msg;
      el.textContent = msg;
    }
    function pinText(pin) {
      return pin ? (pin.lat + ', ' + pin.lng) : '';
    }
    function fillCustomerPin(addrRow, pin) {
      const pinEl = (addrRow && addrRow.querySelector('.sheet-addr-pin')) || document.getElementById('sheet-pin');
      if (pinEl && pin) pinEl.value = pinText(pin);
    }
    function fillMeetPin(pin) {
      if (!pin) return;
      const latEl = document.getElementById('sheet-meet-lat');
      const lngEl = document.getElementById('sheet-meet-lng');
      const pinEl = document.getElementById('sheet-meet-pin');
      if (latEl) latEl.value = String(pin.lat);
      if (lngEl) lngEl.value = String(pin.lng);
      if (pinEl) pinEl.value = pinText(pin);
    }
    function streetLooksLikeMapsPaste(value) {
      const raw = String(value || '').trim();
      if (!raw) return true;
      return !!(DspMap.mapsLinkIn(raw) || DspMap.isShortMapsLink(raw) || DspMap.mapsUrlIn(raw));
    }
    function applyResolvedMapsPlace(opts) {
      const kind = opts.kind;
      const addrRow = opts.addrRow;
      const pin = DspMap.finitePin(opts.lat, opts.lng);
      if (!pin) return;
      const address = String(opts.address || '').trim() || pinText(pin);
      const fromStreet = !!opts.fromStreet;
      if (kind === 'meet') {
        fillMeetPin(pin);
        const street = document.getElementById('sheet-meet-address');
        if (street && (fromStreet || streetLooksLikeMapsPaste(street.value))) street.value = address;
      } else {
        fillCustomerPin(addrRow, pin);
        const street = addrRow && addrRow.querySelector('.sheet-addr-text');
        if (street && (fromStreet || streetLooksLikeMapsPaste(street.value))) street.value = address;
      }
    }
    async function invokeResolveMapsLink(url) {
      if (typeof window.__dspResolveMapsLink === 'function') return window.__dspResolveMapsLink(url);
      const base = (typeof C !== 'undefined' && C.url) ? String(C.url).replace(/\/$/, '') : '';
      if (!base) throw new Error('missing');
      const session = (typeof sb !== 'undefined' && sb.auth && sb.auth.getSession) ? await sb.auth.getSession() : null;
      const token = session && session.data && session.data.session && session.data.session.access_token;
      const headers = { 'Content-Type': 'application/json', apikey: (C && C.key) || '' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch(base + '/functions/v1/resolve-maps-link', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ url: url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data || data.ok === false) {
        const err = new Error((data && data.error) || 'resolve');
        err.payload = data;
        throw err;
      }
      return data;
    }
    async function resolveMapsPaste(input, opts) {
      if (!input || !window.DspMap) return;
      const kind = (opts && opts.kind) || 'customer';
      const addrRow = (opts && opts.addrRow) || input.closest('.dsp-addr-row');
      const fromStreet = !!(opts && opts.fromStreet);
      const raw = String(input.value || '').trim();
      if (!raw) { setMapsStatus(kind, addrRow, ''); return; }

      const localPin = DspMap.parsePin(raw);
      if (localPin) {
        if (kind === 'meet') fillMeetPin(localPin);
        else fillCustomerPin(addrRow, localPin);
        if (fromStreet) {
          const named = DspMap.placeNameFromMapsUrl(raw);
          input.value = named || pinText(localPin);
        } else if (DspMap.mapsLinkIn(raw) && !/^-?\d/.test(raw)) {
          input.value = pinText(localPin);
        }
        setMapsStatus(kind, addrRow, '');
        return;
      }

      const needsResolve = DspMap.mapsLinkNeedsResolve(raw) || DspMap.isShortMapsLink(raw);
      if (!needsResolve) { setMapsStatus(kind, addrRow, ''); return; }
      const url = DspMap.extractShortMapsUrl(raw) || DspMap.mapsUrlIn(raw) || raw;
      const seq = (input._mapsSeq = (input._mapsSeq || 0) + 1);
      setMapsStatus(kind, addrRow, 'Resolving maps link...');
      try {
        const found = await invokeResolveMapsLink(url);
        if (seq !== input._mapsSeq) return;
        if (!found || found.lat == null || found.lng == null) throw new Error('resolve');
        applyResolvedMapsPlace({
          kind: kind,
          addrRow: addrRow,
          fromStreet: fromStreet,
          lat: found.lat,
          lng: found.lng,
          address: found.address,
        });
        if (!fromStreet) input.value = pinText({ lat: found.lat, lng: found.lng });
        setMapsStatus(kind, addrRow, '');
      } catch (e) {
        if (seq !== input._mapsSeq) return;
        const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
        setMapsStatus(kind, addrRow, offline
          ? 'Could not resolve that maps link. Check the connection and try again.'
          : 'Could not resolve that maps link. Paste lat, lng or a full maps URL with coordinates.');
      }
    }
    function bindMapsLinkField(input, opts) {
      if (!input || input._mapsBound) return;
      input._mapsBound = true;
      const run = () => { resolveMapsPaste(input, opts); };
      input.addEventListener('paste', () => { setTimeout(run, 0); });
      input.addEventListener('change', run);
      input.addEventListener('blur', run);
      input.addEventListener('input', () => {
        clearTimeout(input._mapsTimer);
        const raw = String(input.value || '').trim();
        if (!(DspMap.mapsLinkNeedsResolve(raw) || DspMap.isShortMapsLink(raw) || (opts.fromStreet && DspMap.mapsLinkIn(raw)))) return;
        input._mapsTimer = setTimeout(run, 180);
      });
    }
    async function waitMapsResolve() {
      const started = Date.now();
      while (Date.now() - started < 5000) {
        const busy = [...document.querySelectorAll('.dsp-maps-status')].some(el => !el.hidden && /Resolving maps link/.test(el.textContent || ''));
        if (!busy) return;
        await new Promise(resolve => setTimeout(resolve, 40));
      }
    }
    function bindMapsLinkPaste(wrap) {
      if (!wrap) return;
      wrap.querySelectorAll('.dsp-addr-row').forEach(row => {
        bindMapsLinkField(row.querySelector('.sheet-addr-text'), { kind: 'customer', addrRow: row, fromStreet: true });
        bindMapsLinkField(row.querySelector('.sheet-addr-pin'), { kind: 'customer', addrRow: row, fromStreet: false });
      });
      bindMapsLinkField(document.getElementById('sheet-meet-address'), { kind: 'meet', fromStreet: true });
      bindMapsLinkField(document.getElementById('sheet-meet-pin'), { kind: 'meet', fromStreet: false });
    }
    function hideAddressSuggest(lookup) {
      if (!lookup) return;
      const input = lookup.querySelector('input');
      if (input) {
        input._addrSeq = (input._addrSeq || 0) + 1;
        clearTimeout(input._addrTimer);
      }
      const list = lookup.querySelector('.dsp-addr-suggest');
      const status = lookup.querySelector('.dsp-addr-status');
      if (list) { list.hidden = true; list.innerHTML = ''; list._results = []; list.style.maxHeight = ''; }
      if (status) { status.hidden = true; status.textContent = ''; }
      lookup._touching = false;
      lookup._ptr = null;
    }
    function visibleSuggestLists() {
      return [...document.querySelectorAll('.dsp-addr-suggest')].filter(list => {
        if (!list || list.hidden) return false;
        const box = list.closest('.dsp-meet-map');
        if (box && box.hidden) return false;
        return list.getClientRects().length > 0;
      });
    }
    function keyboardViewportShort() {
      const frame = visibleFrame();
      return (Number(frame.height) || 0) < (window.innerHeight || 0) - 40 || (Number(frame.top) || 0) > 0;
    }
    function syncDirVisibleFrame() {
      syncVisibleViewportVar();
      const frame = visibleFrame();
      const top = Math.max(0, Number(frame.top) || 0);
      const height = Math.max(0, Number(frame.height) || window.innerHeight || 0);
      const modalLock = document.body.classList.contains('dsp-modal-lock');
      const feedOn = document.body.classList.contains('dsp-feed') && state.tab === 'feed';
      if (feedOn && !modalLock) {
        document.body.classList.add('dsp-vv-short');
        document.body.style.top = top + 'px';
        document.body.style.height = height + 'px';
        if ((window.scrollY || window.pageYOffset || 0) > 0) window.scrollTo(0, 0);
        return;
      }
      const dir = document.body.classList.contains('dsp-dir');
      const modal = !!(document.getElementById('dsp-sheet') || state.editingId);
      const short = dir && !modal && keyboardViewportShort();
      document.body.classList.toggle('dsp-vv-short', short);
      if (short) {
        document.body.style.height = height + 'px';
        return;
      }
      if (!modalLock) {
        document.body.style.height = '';
        document.body.style.top = '';
      }
    }
    function clearDirVisibleFrame() {
      document.body.classList.remove('dsp-vv-short');
      document.documentElement.style.removeProperty('--dsp-vv-top');
      if (!document.body.classList.contains('dsp-modal-lock')) {
        document.body.style.height = '';
        document.body.style.top = '';
      }
    }
    function revealSuggestPane(list) {
      if (!list) return;
      const frame = visibleFrame();
      const frameTop = Number(frame.top) || 0;
      const frameBottom = frameTop + (Number(frame.height) || 0);
      const anchor = list.closest('.dsp-addr-lookup') || list.closest('.dsp-meet-map') || list;
      const target = (anchor.querySelector && (anchor.querySelector('input') || anchor.querySelector('h3'))) || list;
      const sheet = list.closest('.dsp-sheet');
      if (sheet) {
        const sheetBox = sheet.getBoundingClientRect();
        const targetBox = target.getBoundingClientRect();
        const room = Math.min(sheetBox.bottom, frameBottom) - targetBox.bottom;
        if (room < 160) sheet.scrollTop += (targetBox.top - sheetBox.top - 10);
        return;
      }
      syncDirVisibleFrame();
      const main = document.querySelector('body.dsp-on.dsp-dir main');
      const targetBox = target.getBoundingClientRect();
      const paneTop = main ? main.getBoundingClientRect().top : frameTop;
      const paneBottom = main ? Math.min(main.getBoundingClientRect().bottom, frameBottom) : frameBottom;
      const room = paneBottom - targetBox.bottom;
      const delta = targetBox.top - paneTop - 10;
      if (targetBox.top < paneTop + 8 || room < 160) {
        if (main && main.scrollHeight > main.clientHeight + 1) main.scrollTop += delta;
        else window.scrollBy(0, delta);
      }
    }
    function suggestListClipped(list) {
      if (!list) return false;
      const frame = visibleFrame();
      const frameBottom = (Number(frame.top) || 0) + (Number(frame.height) || 0);
      const box = list.getBoundingClientRect();
      const sheet = list.closest('.dsp-sheet');
      const sheetBottom = sheet ? sheet.getBoundingClientRect().bottom : frameBottom;
      return box.top > frameBottom - 120 || box.bottom > Math.min(frameBottom, sheetBottom) + 2 || box.height < 120;
    }
    function fitSuggestList(list) {
      if (!list) return;
      const frame = visibleFrame();
      const frameBottom = (Number(frame.top) || 0) + (Number(frame.height) || 0);
      const sheet = list.closest('.dsp-sheet');
      const pane = sheet || document.querySelector('body.dsp-on.dsp-dir main');
      const paneBox = pane ? pane.getBoundingClientRect() : { bottom: frameBottom };
      const listTop = list.getBoundingClientRect().top;
      const limit = Math.min(frameBottom - 10, (Number(paneBox.bottom) || frameBottom) - 8);
      const maxH = Math.max(132, Math.floor(limit - listTop));
      const next = maxH + 'px';
      if (list.style.maxHeight !== next) list.style.maxHeight = next;
    }
    function fitAddressSuggestLists(opts) {
      syncDirVisibleFrame();
      const reveal = !!(opts && opts.reveal);
      visibleSuggestLists().forEach(list => {
        if (reveal || suggestListClipped(list)) revealSuggestPane(list);
        fitSuggestList(list);
      });
    }
    function lookupScrollPos(lookup) {
      const list = lookup && lookup.querySelector('.dsp-addr-suggest');
      const sheet = lookup && lookup.closest('.dsp-sheet');
      return (list ? list.scrollTop : 0) + (sheet ? sheet.scrollTop : 0) + (window.scrollY || window.pageYOffset || 0);
    }
    function pointerPoint(e) {
      if (!e) return { x: 0, y: 0 };
      if (e.touches && e.touches[0]) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
      if (e.changedTouches && e.changedTouches[0]) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
      return { x: e.clientX || 0, y: e.clientY || 0 };
    }
    function markLookupTouch(lookup, e) {
      if (!lookup) return;
      const pt = pointerPoint(e);
      lookup._touching = true;
      lookup._ptr = {
        x: pt.x,
        y: pt.y,
        scroll: lookupScrollPos(lookup),
        moved: false,
      };
    }
    function trackLookupMove(lookup, e) {
      if (!lookup || !lookup._ptr) return;
      const pt = pointerPoint(e);
      const dx = pt.x - lookup._ptr.x;
      const dy = pt.y - lookup._ptr.y;
      if (Math.hypot(dx, dy) >= 10) lookup._ptr.moved = true;
      if (Math.abs(lookupScrollPos(lookup) - lookup._ptr.scroll) > 0) lookup._ptr.moved = true;
    }
    function endLookupTouch(lookup) {
      if (!lookup) return;
      clearTimeout(lookup._touchTimer);
      lookup._touchTimer = setTimeout(() => { lookup._touching = false; }, 420);
    }
    function genuineSuggestTap(lookup) {
      const ptr = lookup && lookup._ptr;
      if (!ptr) return true;
      if (ptr.moved) return false;
      if (Math.abs(lookupScrollPos(lookup) - ptr.scroll) > 0) return false;
      return true;
    }
    function bindAddressOutsideClose() {
      if (document._dspAddrOutsideBound) return;
      document._dspAddrOutsideBound = true;
      document.addEventListener('pointerdown', e => {
        document.querySelectorAll('.dsp-addr-lookup').forEach(lookup => {
          if (lookup.contains(e.target)) return;
          hideAddressSuggest(lookup);
        });
      }, true);
    }
    function bindSuggestList(list, input, lookup) {
      if (!list || list._pickBound) return;
      list._pickBound = true;
      const start = e => { markLookupTouch(lookup, e); };
      const move = e => { trackLookupMove(lookup, e); };
      const end = () => { endLookupTouch(lookup); };
      list.addEventListener('pointerdown', start);
      list.addEventListener('touchstart', start, { passive: true });
      list.addEventListener('pointermove', move);
      list.addEventListener('touchmove', move, { passive: true });
      list.addEventListener('pointerup', end);
      list.addEventListener('pointercancel', end);
      list.addEventListener('touchend', end);
      list.addEventListener('touchcancel', end);
      list.addEventListener('scroll', () => {
        if (lookup._ptr) lookup._ptr.moved = true;
        lookup._touching = true;
        endLookupTouch(lookup);
      });
      list.addEventListener('click', e => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-place-hit]') : null;
        if (!btn || !list.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!genuineSuggestTap(lookup)) return;
        if (lookup._picking) return;
        const results = list._results || [];
        const hit = results[Number(btn.dataset.placeHit)];
        if (!hit) return;
        lookup._picking = true;
        applyAddressHit(input, lookup, hit);
        setTimeout(() => { lookup._picking = false; }, 250);
      });
    }
    function bindAddressAutocomplete(wrap) {
      if (!wrap) return;
      bindAddressOutsideClose();
      wrap.querySelectorAll('.dsp-addr-lookup input').forEach(input => {
        if (input._addrBound) return;
        input._addrBound = true;
        const lookup = input.closest('.dsp-addr-lookup');
        const list = lookup && lookup.querySelector('.dsp-addr-suggest');
        bindSuggestList(list, input, lookup);
        input.addEventListener('input', () => {
          input._addrSeq = (input._addrSeq || 0) + 1;
          const seq = input._addrSeq;
          clearTimeout(input._addrTimer);
          const query = String(input.value || '').trim();
          if (query.length < 3) { hideAddressSuggest(lookup); return; }
          if (window.DspMap && (DspMap.mapsLinkIn(query) || DspMap.isShortMapsLink(query) || DspMap.mapsUrlIn(query))) {
            hideAddressSuggest(lookup);
            return;
          }
          input._addrTimer = setTimeout(() => {
            if (seq !== input._addrSeq) return;
            runAddressSuggest(input, lookup, seq);
          }, 300);
        });
        input.addEventListener('keydown', e => {
          if (e.key === 'Escape') hideAddressSuggest(lookup);
        });
      });
      const sheet = wrap.classList && wrap.classList.contains('dsp-sheet') ? wrap : wrap.closest('.dsp-sheet');
      if (sheet && !sheet._addrScrollBound) {
        sheet._addrScrollBound = true;
        sheet.addEventListener('scroll', () => {
          sheet._addrScrolling = true;
          clearTimeout(sheet._addrScrollTimer);
          sheet._addrScrollTimer = setTimeout(() => { sheet._addrScrolling = false; }, 420);
          sheet.querySelectorAll('.dsp-addr-lookup').forEach(lookup => {
            if (lookup._ptr) lookup._ptr.moved = true;
            lookup._touching = true;
            endLookupTouch(lookup);
          });
          fitAddressSuggestLists({ reveal: false });
        }, { passive: true });
        sheet.addEventListener('touchstart', () => {
          const open = sheet.querySelector('.dsp-addr-suggest:not([hidden])');
          if (open) sheet._addrTouching = true;
        }, { passive: true });
      }
    }
    async function runAddressSuggest(input, lookup, seq) {
      if (!input || !lookup || !window.DspMap || !DspMap.searchPlaces) return;
      const status = lookup.querySelector('.dsp-addr-status');
      const list = lookup.querySelector('.dsp-addr-suggest');
      const query = String(input.value || '').trim();
      if (query.length < 3) { hideAddressSuggest(lookup); return; }
      if (window.DspMap && (DspMap.mapsLinkIn(query) || DspMap.isShortMapsLink(query) || DspMap.mapsUrlIn(query))) {
        hideAddressSuggest(lookup);
        return;
      }
      if (status) { status.hidden = false; status.textContent = 'Searching…'; }
      let found;
      try { found = await DspMap.searchPlaces(query); }
      catch (e) { found = { results: [], status: 'offline' }; }
      if (seq !== input._addrSeq) return;
      if (String(input.value || '').trim() !== query) return;
      const results = (found && found.results) || [];
      if (!results.length) {
        if (list) { list.hidden = true; list.innerHTML = ''; }
        if (status) {
          status.hidden = false;
          status.textContent = DspMap.placeSearchStatus(found && found.status);
        }
        return;
      }
      if (status) { status.hidden = true; status.textContent = ''; }
      if (!list) return;
      list.hidden = false;
      list.innerHTML = DspDir.placeResultsHtml(results);
      list._results = results;
      bindSuggestList(list, input, lookup);
      fitAddressSuggestLists({ reveal: true });
    }
    function meetPlaceDraft(hit, typed) {
      const name = String((hit && hit.name) || typed || '').trim();
      const draft = DspContacts.blankMeet(name);
      draft.address = String((hit && (hit.address || hit.streetLine)) || '').trim();
      if (hit && hit.lat != null && hit.lng != null) {
        draft.lat = Number(hit.lat);
        draft.lng = Number(hit.lng);
        draft.pin_exact = true;
      }
      return draft;
    }
    function meetPlaceBox(target) {
      if (target === 'pick') return null;
      return document.getElementById('dsp-meet-map');
    }
    function meetPlaceQuery(target) {
      if (target === 'pick') return '';
      return String(state.meetQuery || '').trim();
    }
    function renderMeetPlaceBox(target) {
      const box = meetPlaceBox(target);
      if (!box) return;
      const query = meetPlaceQuery(target);
      const place = state.meetPlace || {};
      if (query.length < 3 || place.target !== target || place.query !== query) {
        box.hidden = true;
        return;
      }
      const status = box.querySelector('.dsp-meet-map-status');
      const list = box.querySelector('.dsp-meet-map-list');
      const results = place.results || [];
      box.hidden = false;
      if (!results.length) {
        if (list) list.innerHTML = '';
        if (status) {
          status.hidden = false;
          status.textContent = place.status === 'searching' ? 'Searching…' : (DspMap.placeSearchStatus(place.status) || '');
        }
        return;
      }
      if (status) { status.hidden = true; status.textContent = ''; }
      if (!list) return;
      list.innerHTML = DspDir.meetPlaceResultsHtml(results);
      list._results = results;
      bindMeetPlaceHits(list, target);
      fitAddressSuggestLists({ reveal: true });
    }
    function restoreMeetPlaceBox(target) {
      const query = meetPlaceQuery(target);
      if (query.length < 3) {
        const box = meetPlaceBox(target);
        if (box) box.hidden = true;
        return;
      }
      if (state.meetPlace && state.meetPlace.target === target && state.meetPlace.query === query) {
        renderMeetPlaceBox(target);
        return;
      }
      scheduleMeetPlaceSearch(target);
    }
    function bindMeetPlaceHits(list, target) {
      if (!list || list._meetPlaceBound) return;
      list._meetPlaceBound = true;
      list.addEventListener('click', e => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-meet-place-hit]') : null;
        if (!btn || !list.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        const results = list._results || [];
        const hit = results[Number(btn.dataset.meetPlaceHit)];
        if (!hit) return;
        const typed = meetPlaceQuery(target);
        openMeetSheet(meetPlaceDraft(hit, typed), null);
      });
    }
    function scheduleMeetPlaceSearch(target) {
      if (target === 'pick') return;
      const query = meetPlaceQuery(target);
      const place = state.meetPlace || (state.meetPlace = { query: '', results: [], status: '', seq: 0, timer: null, target: '' });
      clearTimeout(place.timer);
      place.seq = (place.seq || 0) + 1;
      const seq = place.seq;
      place.target = target;
      if (query.length < 3) {
        place.query = query;
        place.results = [];
        place.status = '';
        renderMeetPlaceBox(target);
        return;
      }
      if (place.query === query && place.target === target && (place.results || []).length) {
        renderMeetPlaceBox(target);
        return;
      }
      place.query = query;
      place.results = [];
      place.status = 'searching';
      renderMeetPlaceBox(target);
      place.timer = setTimeout(() => { runMeetPlaceSearch(target, query, seq); }, 300);
    }
    async function runMeetPlaceSearch(target, query, seq) {
      if (!window.DspMap || !DspMap.searchPlaces) return;
      let found;
      try { found = await DspMap.searchPlaces(query); }
      catch (e) { found = { results: [], status: 'offline' }; }
      const place = state.meetPlace || {};
      if (seq !== place.seq) return;
      if (meetPlaceQuery(target) !== query) return;
      place.query = query;
      place.target = target;
      place.results = (found && found.results) || [];
      place.status = (found && found.status) || (place.results.length ? 'ok' : 'none');
      renderMeetPlaceBox(target);
    }
    function applyAddressHit(input, lookup, hit) {
      if (!input || !hit) return;
      input._addrSeq = (input._addrSeq || 0) + 1;
      clearTimeout(input._addrTimer);
      if (hit.address) input.value = hit.address;
      const meet = input.id === 'sheet-meet-address';
      if (meet) {
        const nameEl = document.getElementById('sheet-meet-name');
        if (nameEl && !String(nameEl.value || '').trim() && DspMap.isBusinessPlaceName && DspMap.isBusinessPlaceName(hit)) {
          nameEl.value = hit.name;
        }
        const latEl = document.getElementById('sheet-meet-lat');
        const lngEl = document.getElementById('sheet-meet-lng');
        const pinEl = document.getElementById('sheet-meet-pin');
        if (latEl) latEl.value = String(hit.lat);
        if (lngEl) lngEl.value = String(hit.lng);
        if (pinEl) pinEl.value = hit.lat + ', ' + hit.lng;
        const kind = document.getElementById('sheet-pin-kind');
        if (kind) kind.querySelectorAll('[data-pin]').forEach(btn => btn.classList.toggle('on', btn.dataset.pin === 'exact'));
      } else {
        const row = input.closest('.dsp-addr-row');
        const pin = row && row.querySelector('.sheet-addr-pin');
        if (pin) pin.value = hit.lat + ', ' + hit.lng;
      }
      hideAddressSuggest(lookup);
    }
    function bindCustomerRowActs() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      wrap.querySelectorAll('.sheet-phone-remove').forEach(btn => {
        btn.onclick = () => {
          const row = btn.closest('.dsp-phone-row');
          const box = document.getElementById('sheet-phones');
          if (!row || !box) return;
          if (box.children.length <= 1) {
            const num = row.querySelector('.sheet-phone-num');
            if (num) num.value = '';
            return;
          }
          row.remove();
        };
      });
      wrap.querySelectorAll('.sheet-addr-remove').forEach(btn => {
        btn.onclick = () => {
          const row = btn.closest('.dsp-addr-row');
          const box = document.getElementById('sheet-addresses');
          if (!row || !box) return;
          if (box.children.length <= 1) {
            const text = row.querySelector('.sheet-addr-text');
            const pin = row.querySelector('.sheet-addr-pin');
            if (text) text.value = '';
            if (pin) pin.value = '';
            return;
          }
          row.remove();
        };
      });
      wrap.querySelectorAll('.sheet-addr-here').forEach(btn => {
        btn.onclick = () => fillPinFromPhone('customer', btn.closest('.dsp-addr-row'));
      });
    }
    function fillPinFromPhone(kind, addrRow) {
      if (!navigator.geolocation) { dspToast('Location is not available on this phone.'); return; }
      navigator.geolocation.getCurrentPosition(pos => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (kind === 'meet') {
          const latEl = document.getElementById('sheet-meet-lat');
          const lngEl = document.getElementById('sheet-meet-lng');
          const pinEl = document.getElementById('sheet-meet-pin');
          if (latEl) latEl.value = String(lat);
          if (lngEl) lngEl.value = String(lng);
          if (pinEl) pinEl.value = lat + ', ' + lng;
          dspToast('Pin filled. Save to keep it on this meet spot.');
        } else {
          const pinEl = (addrRow && addrRow.querySelector('.sheet-addr-pin')) || document.getElementById('sheet-pin');
          if (pinEl) pinEl.value = lat + ', ' + lng;
          dspToast('Pin filled. Save to keep it on this customer card.');
        }
      }, () => dspToast('Could not read a location.'), { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
    }
    function insertComposerText(insert) {
      const value = String(insert || '');
      text.value = value;
      text.focus();
      text.setSelectionRange(value.length, value.length);
      rememberComposeCaret();
      paintSuggest();
      pause();
      growComposer();
      saveDraft();
    }
    function applyMeetInsertTo(el, insert, placed, caret, after) {
      if (!el) return;
      const resolved = DspContacts.resolvePostCustomer(el.value, state.customers);
      const customer = resolved && resolved.customer;
      const next = DspContacts.applyMeetSpotInsert(el.value, caret, insert, {
        placed: !!placed,
        replace: true,
        meets: state.meets,
        customer: customer,
      });
      el.value = next.text;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
      if (after) after();
    }
    function insertMeetSpot(insert) {
      const pick = state.meetPick || { target: 'compose', placed: state.composeCaretPlaced, caret: state.composeCaret };
      if (pick.target === 'card' && state.meetPickPostId) {
        applyMeetToPost(state.meetPickPostId, insert);
        return;
      }
      if (pick.target === 'edit') {
        const ta = editQuery('textarea.dsp-edit');
        applyMeetInsertTo(ta, insert, pick.placed, pick.caret, () => {
          rememberEditCaret(ta);
          state.editSuggestHold = snapshotHold(ta);
          paintEditSuggest();
          pause();
        });
        return;
      }
      applyMeetInsertTo(text, insert, pick.placed, pick.caret, () => {
        rememberComposeCaret();
        state.suggestHold = snapshotHold(text);
        paintSuggest();
        pause();
        growComposer();
        saveDraft();
      });
    }
    async function applyMeetToPost(postId, insert) {
      const post = state.posts.find(p => p.id === postId);
      if (!post) return;
      const meet = (state.meets || []).find(m => m.name === insert || DspContacts.normText(m.name) === DspContacts.normText(insert));
      const resolved = DspContacts.resolvePostCustomer(post.text, state.customers);
      const nextText = DspContacts.replaceMeetSpotInText(post.text, meet || { name: insert }, state.meets, resolved && resolved.customer);
      const next = Object.assign({}, post, {
        text: nextText.text,
        meet_spot_id: meet && meet.id ? meet.id : '',
        updated_at: nowDate().toISOString(),
      });
      state.meetPickPostId = '';
      await commit(next);
    }
    async function clearMeetFromPost(postId) {
      const post = state.posts.find(p => p.id === postId);
      if (!post) return;
      const resolved = DspContacts.resolvePostCustomer(post.text, state.customers);
      const nextText = DspContacts.clearMeetSpotFromText(post.text, state.meets, resolved && resolved.customer);
      const next = Object.assign({}, post, {
        text: nextText.text,
        meet_spot_id: '',
        updated_at: nowDate().toISOString(),
      });
      await commit(next);
    }
    function openPickCustomerSheet() {
      closeSheet();
      pause();
      state.pickQuery = '';
      state.sheet = { kind: 'pick' };
      mountSheet(DspDir.pickCustomerSheetHtml(state));
      bindPickSheet();
    }
    function bindPickSheet() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      const search = document.getElementById('dsp-pick-q');
      if (search) {
        search.addEventListener('input', () => {
          state.pickQuery = search.value;
          const list = document.getElementById('dsp-pick-list');
          if (!list) return;
          const fresh = document.createElement('div');
          fresh.innerHTML = DspDir.pickCustomerSheetHtml(state);
          const next = fresh.querySelector('#dsp-pick-list');
          if (next) list.innerHTML = next.innerHTML;
          bindPickRows();
        });
        search.focus();
      }
      bindPickRows();
    }
    function bindPickRows() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      wrap.querySelectorAll('.dsp-pick-choice').forEach(btn => {
        btn.onclick = e => {
          e.preventDefault();
          e.stopPropagation();
          closeSheet();
          insertComposerText(String(btn.dataset.insert || '').replace(/\u000a/g, '\n'));
        };
      });
      wrap.querySelectorAll('.dsp-pick-main').forEach(btn => {
        btn.onclick = e => {
          e.preventDefault();
          const row = btn.closest('.dsp-pick-row');
          if (row && row.dataset.needsChoice === '1') return;
          const card = state.customers.find(c => c.id === btn.dataset.pickId);
          if (!card) return;
          closeSheet();
          insertComposerText(DspContacts.defaultCustomerInsert(card, state.meets));
        };
      });
    }
    function openPickMeetSheet(target) {
      const editTa = editQuery('textarea.dsp-edit');
      if (target === 'edit' && editTa) {
        state.editCaret = editTa.selectionStart;
        if (document.activeElement === editTa || editTa.selectionStart > 0) state.editCaretPlaced = true;
      } else if (text) {
        if (document.activeElement === text || state.composeCaretPlaced) {
          state.composeCaret = text.selectionStart;
          if (document.activeElement === text || state.composeCaret > 0) state.composeCaretPlaced = true;
        } else {
          state.composeCaret = String(text.value || '').length;
        }
      }
      closeSheet();
      pause();
      state.meetPickQuery = '';
      state.meetPick = {
        target: target === 'edit' ? 'edit' : (target === 'card' ? 'card' : 'compose'),
        placed: target === 'edit' ? !!state.editCaretPlaced : !!state.composeCaretPlaced,
        caret: target === 'edit' ? state.editCaret : state.composeCaret,
      };
      state.sheet = { kind: 'meet-pick' };
      mountSheet(DspDir.pickMeetSheetHtml(state));
      bindPickMeetSheet();
    }
    function resetMeetPickScroll() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap || !wrap.querySelector('.dsp-meet-pick-sheet')) return;
      const sheet = wrap.querySelector('.dsp-sheet');
      const list = document.getElementById('dsp-meet-pick-list');
      if (sheet) sheet.scrollTop = 0;
      if (list) list.scrollTop = 0;
    }
    function bindPickMeetSheet() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      const search = document.getElementById('dsp-meet-pick-q');
      if (search) {
        search.addEventListener('input', () => {
          state.meetPickQuery = search.value;
          const list = document.getElementById('dsp-meet-pick-list');
          if (!list) return;
          const fresh = document.createElement('div');
          fresh.innerHTML = DspDir.pickMeetSheetHtml(state);
          const next = fresh.querySelector('#dsp-meet-pick-list');
          if (next) list.innerHTML = next.innerHTML;
          bindPickMeetRows();
          resetMeetPickScroll();
        });
        search.addEventListener('focus', () => {
          resetMeetPickScroll();
          setTimeout(resetMeetPickScroll, 60);
        });
        search.focus();
      }
      const addBtn = document.getElementById('dsp-meet-pick-add');
      if (addBtn) addBtn.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        const typed = String((document.getElementById('dsp-meet-pick-q') || {}).value || '').trim();
        openMeetSheet(DspContacts.blankMeet(typed), { fromPick: true });
      };
      bindPickMeetRows();
      resetMeetPickScroll();
      requestAnimationFrame(resetMeetPickScroll);
      setTimeout(resetMeetPickScroll, 80);
    }
    function bindPickMeetRows() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      wrap.querySelectorAll('.dsp-meet-pick').forEach(btn => {
        btn.onclick = e => {
          e.preventDefault();
          e.stopPropagation();
          const insert = String(btn.dataset.insert || '').replace(/\u000a/g, '\n');
          closeSheet();
          insertMeetSpot(insert);
        };
      });
    }
    function revealSheetField(el) {
      if (!el) return;
      const sheet = el.closest('.dsp-sheet');
      if (!sheet) return;
      const sheetBox = sheet.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (box.bottom > sheetBox.bottom - 8) sheet.scrollTop += (box.bottom - sheetBox.bottom + 16);
      if (box.top < sheetBox.top + 8) sheet.scrollTop -= (sheetBox.top - box.top + 16);
    }
    function bindCallTextKeyboard(wrap) {
      if (!wrap) return;
      wrap.querySelectorAll('input').forEach(input => {
        input.addEventListener('focus', () => {
          placeSheetWindow();
          setTimeout(() => revealSheetField(input), 60);
        });
      });
    }
    async function persistSmsTemplates(next) {
      const clean = DspMap.coerceSmsTemplates(next, { allowEmpty: true });
      state.smsTemplates = clean;
      if (window.DspSync && DspSync.writeSmsTemplatesCache) DspSync.writeSmsTemplatesCache(clean);
      if (!state.storageOk) return clean;
      try {
        if (api.saveSmsTemplates) await api.saveSmsTemplates(clean);
        else await dspSaveSmsTemplates(clean);
      } catch (e) {
        dspToast('Saved on this phone. Templates will sync when Dispatch is online.');
      }
      return clean;
    }
    function paintCallTextSheet() {
      if (!state.sheet || (state.sheet.kind !== 'call-text' && state.sheet.kind !== 'sms-templates')) return;
      const old = document.getElementById('dsp-sheet');
      if (old) old.remove();
      const html = state.sheet.kind === 'sms-templates'
        ? DspDir.smsTemplatesEditorHtml(state.smsTemplates, state.sheet)
        : DspDir.callTextSheetHtml(state.sheet.phone, state.smsTemplates, { ua: typeof navigator !== 'undefined' ? navigator.userAgent : '' });
      mountSheet(html);
      bindCallTextSheet();
    }
    function bindCallTextSheet() {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      bindSheetBackdrop(wrap, () => closeSheet());
      bindSheetCloseButton(document.getElementById('sheet-close'), () => closeSheet());
      const cancelBtn = document.getElementById('sheet-cancel');
      if (cancelBtn) cancelBtn.onclick = () => closeSheet();
      bindCallTextKeyboard(wrap);
      const editBtn = document.getElementById('dsp-sms-edit');
      if (editBtn) editBtn.onclick = () => {
        state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: null, draft: '' });
        paintCallTextSheet();
      };
      const doneBtn = document.getElementById('dsp-sms-done');
      if (doneBtn) doneBtn.onclick = () => {
        state.sheet = Object.assign({}, state.sheet, { kind: 'call-text', editIndex: null, draft: '' });
        paintCallTextSheet();
      };
      const addBtn = document.getElementById('dsp-sms-add');
      if (addBtn) addBtn.onclick = async () => {
        const input = document.getElementById('dsp-sms-new');
        const text = String((input && input.value) || '').replace(/\s+/g, ' ').trim();
        if (!text) { dspToast('Type a quick-text preset first.'); return; }
        const next = (state.smsTemplates || []).concat([text]);
        await persistSmsTemplates(next);
        state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: null, draft: '' });
        paintCallTextSheet();
      };
      const resetBtn = document.getElementById('dsp-sms-reset');
      if (resetBtn) resetBtn.onclick = async () => {
        await persistSmsTemplates(DspMap.defaultSmsTemplates());
        state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: null, draft: '' });
        paintCallTextSheet();
      };
      wrap.querySelectorAll('[data-sms-edit]').forEach(btn => {
        btn.onclick = () => {
          state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: Number(btn.dataset.smsEdit) });
          paintCallTextSheet();
          const input = document.getElementById('dsp-sms-edit-input');
          if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
        };
      });
      wrap.querySelectorAll('[data-sms-cancel]').forEach(btn => {
        btn.onclick = () => {
          state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: null });
          paintCallTextSheet();
        };
      });
      wrap.querySelectorAll('[data-sms-save]').forEach(btn => {
        btn.onclick = async () => {
          const i = Number(btn.dataset.smsSave);
          const input = document.getElementById('dsp-sms-edit-input');
          const text = String((input && input.value) || '').replace(/\s+/g, ' ').trim();
          if (!text) { dspToast('Preset text cannot be empty.'); return; }
          const next = (state.smsTemplates || []).slice();
          next[i] = text;
          await persistSmsTemplates(next);
          state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: null });
          paintCallTextSheet();
        };
      });
      wrap.querySelectorAll('[data-sms-del]').forEach(btn => {
        btn.onclick = async () => {
          const i = Number(btn.dataset.smsDel);
          const next = (state.smsTemplates || []).filter((_, idx) => idx !== i);
          await persistSmsTemplates(next);
          state.sheet = Object.assign({}, state.sheet, { kind: 'sms-templates', editIndex: null });
          paintCallTextSheet();
        };
      });
    }
    async function openCallTextSheet(link) {
      const href = (link && (link.getAttribute('href') || '')) || '';
      const raw = href.indexOf('tel:') === 0 ? href.slice(4) : ((link && link.textContent) || '');
      const digits = DspContacts.digits(raw);
      if (!digits || digits.length !== 10) return;
      closeSheet();
      pause();
      try { state.smsTemplates = await dspLoadSmsTemplates(); } catch (e) { state.smsTemplates = dspSmsTemplatesFallback(); }
      state.sheet = {
        kind: 'call-text',
        phone: digits,
        display: DspMap.formatPhoneDisplay(digits),
        editIndex: null,
        draft: '',
      };
      mountSheet(DspDir.callTextSheetHtml(digits, state.smsTemplates, { ua: typeof navigator !== 'undefined' ? navigator.userAgent : '' }));
      bindCallTextSheet();
    }
    function openContactSheet(custId) {
      const card = state.customers.find(c => c.id === custId);
      if (!card) return;
      closeSheet();
      pause();
      state.sheet = { kind: 'contact', customerId: custId };
      mountSheet(DspDir.contactSheetHtml(card, state.meets));
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      const edit = document.getElementById('dsp-contact-edit');
      if (edit) edit.onclick = () => openCustomerSheet(card);
    }
    function onPanelPhoneClick(e) {
      const panel = root.querySelector('#dsp-panel');
      if (!panel || panel.hidden) return;
      const telLink = e.target.closest && e.target.closest('a.dsp-tel');
      if (telLink && panel.contains(telLink)) {
        const href = telLink.getAttribute('href') || '';
        if (href.indexOf('mailto:') === 0) return;
        e.preventDefault();
        openCallTextSheet(telLink);
        return;
      }
      const textChip = e.target.closest && e.target.closest('a.chip');
      if (!textChip || !panel.contains(textChip)) return;
      const href = textChip.getAttribute('href') || '';
      if (!/^sms:/i.test(href) || String(textChip.textContent || '').trim() !== 'Text') return;
      e.preventDefault();
      const digits = href.replace(/^sms:/i, '').split(/[?&]/)[0];
      openCallTextSheet({ getAttribute: () => 'tel:' + digits, textContent: digits });
    }
    function bindPanel() {
      const panel = root.querySelector('#dsp-panel');
      if (!panel) return;
      if (!panel._phoneBound) {
        panel._phoneBound = true;
        panel.addEventListener('click', onPanelPhoneClick);
      }
      const custQ = panel.querySelector('#dsp-cust-q');
      if (custQ) {
        custQ.addEventListener('input', () => { state.custQuery = custQ.value; paintPanel(); const again = root.querySelector('#dsp-cust-q'); if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); } });
      }
      const meetQ = panel.querySelector('#dsp-meet-q');
      if (meetQ) {
        meetQ.addEventListener('input', () => {
          state.meetQuery = meetQ.value;
          paintPanel();
          const again = root.querySelector('#dsp-meet-q');
          if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
          scheduleMeetPlaceSearch('tab');
        });
      }
      const addC = panel.querySelector('#dsp-cust-add');
      if (addC) addC.onclick = () => openCustomerSheet(DspContacts.blankCustomer(''));
      const addM = panel.querySelector('#dsp-meet-add');
      if (addM) addM.onclick = () => openMeetSheet(DspContacts.blankMeet(''));
      const importBtn = panel.querySelector('#dsp-cust-import');
      if (importBtn) importBtn.onclick = () => { state.tab = 'import'; paintTabs(); };
      const importBack = panel.querySelector('#dsp-import-back');
      if (importBack) importBack.onclick = () => {
        if (state.importing) return;
        state.tab = 'customers';
        paintTabs();
      };
      const vcfAll = panel.querySelector('#dsp-cust-vcf-all');
      if (vcfAll) vcfAll.onclick = () => DspDir.shareFile('depot-customers.vcf', DspContacts.customersToVcf(state.customers), 'text/vcard');
      const csvAll = panel.querySelector('#dsp-cust-csv-all');
      if (csvAll) csvAll.onclick = () => DspDir.shareFile('depot-customers.csv', DspContacts.customersToCsv(state.customers), 'text/csv');
      panel.querySelectorAll('[data-cust]').forEach(card => {
        card.querySelectorAll('[data-cust-act]').forEach(btn => btn.onclick = async () => {
          const rec = state.customers.find(c => c.id === card.dataset.cust);
          if (!rec) return;
          if (btn.dataset.custAct === 'edit') openCustomerSheet(rec);
          if (btn.dataset.custAct === 'vcf') await DspDir.shareFile((rec.name || 'customer').replace(/\s+/g, '-') + '.vcf', DspContacts.customerToVcf(rec), 'text/vcard');
          if (btn.dataset.custAct === 'del') {
            if (!((window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn('Delete this customer card?') : confirm('Delete this customer card?'))) return;
            state.customers = state.customers.filter(c => c.id !== rec.id);
            try { await queueOrSave('customer-del', null, rec.id); dspToast('Deleted'); }
            catch (e) { dspToast('Could not delete that customer.'); }
            paintPanel();
          }
        });
      });
      panel.querySelectorAll('[data-meet]').forEach(card => {
        card.querySelectorAll('[data-meet-act]').forEach(btn => btn.onclick = async () => {
          const rec = state.meets.find(m => m.id === card.dataset.meet);
          if (!rec) return;
          if (btn.dataset.meetAct === 'edit' || btn.dataset.meetAct === 'pin') openMeetSheet(rec);
          if (btn.dataset.meetAct === 'del') {
            if (!confirm('Delete this meet spot?')) return;
            state.meets = state.meets.filter(m => m.id !== rec.id);
            try { await queueOrSave('meet-del', null, rec.id); dspToast('Deleted'); }
            catch (e) { dspToast('Could not delete that meet spot.'); }
            paintPanel();
          }
        });
      });
      const file = panel.querySelector('#dsp-import-file');
      if (file) file.onchange = async () => {
        if (state.importing) return;
        const picked = file.files && file.files[0];
        if (!picked) return;
        const text = await picked.text();
        const incoming = DspContacts.parseContactFile(text, picked.name);
        state.importPreview = DspContacts.previewImport(incoming, state.customers);
        paintPanel();
      };
      panel.querySelectorAll('[data-imp]').forEach(row => {
        row.querySelectorAll('[data-imp-act]').forEach(btn => btn.onclick = () => {
          if (state.importing) return;
          const item = state.importPreview[Number(row.dataset.imp)];
          if (!item) return;
          if (btn.dataset.impAct === 'merge' && !item.match) return;
          item.action = btn.dataset.impAct;
          paintPanel();
        });
      });
      const live = panel.querySelector('#dsp-live-eta');
      if (live) live.onclick = () => toggleLiveEtas();
      const styleSel = panel.querySelector('#dsp-map-style');
      if (styleSel) styleSel.onchange = () => {
        const next = window.DspSync ? DspSync.saveMapStyle(styleSel.value) : styleSel.value;
        state.mapStyle = next;
        state.mapStyleManual = true;
        if (state.leaflet) paintLeaflet({ fit: false, swapTiles: true });
        else paintMapPanel();
      };
      const nearest = panel.querySelector('#dsp-nearest');
      if (nearest) nearest.onclick = () => { state.mapNearest = !state.mapNearest; paintMapPanel(); };
      const future = panel.querySelector('#dsp-map-future');
      if (future) future.onclick = () => { state.mapFuture = !state.mapFuture; paintMapPanel(); };
      const multi = panel.querySelector('#dsp-multi-route');
      if (multi) multi.onclick = () => {
        let stops = DspMap.openStops(state.posts, state.customers, state.meets, { future: !!state.mapFuture }).filter(s => s.hasPin);
        if (state.mapNearest && state.driverFix) stops = DspMap.sortNearest(stops, state.driverFix);
        const hint = DspMap.multiStopHint(stops);
        if (hint) { dspToast(hint); return; }
        const url = DspMap.googleMultiStopUrl(stops);
        if (!url) { dspToast('Pin at least two active stops to launch a multi-stop route.'); return; }
        window.open(url, '_blank', 'noopener');
      };
      const googleBtn = panel.querySelector('#dsp-cust-google');
      if (googleBtn) googleBtn.onclick = () => openGoogleSheet();
      bindMapStopActs();
      const clearImport = panel.querySelector('#dsp-import-clear');
      if (clearImport) clearImport.onclick = () => {
        if (state.importing) return;
        state.importPreview = [];
        paintPanel();
      };
      const apply = panel.querySelector('#dsp-import-apply');
      if (apply) apply.onclick = () => { runContactImport(); };
    }
    async function runContactImport() {
      if (state.importing) return;
      const preview = (state.importPreview || []).map(row => Object.assign({}, row));
      if (!preview.length) return;
      const ready = preview.filter(row => row && row.action !== 'skip');
      if (!ready.length) return;
      state.importing = true;
      state.importPreview = preview.map(row => Object.assign({}, row, { committed: true }));
      paintPanel();
      const previous = state.customers;
      const result = DspContacts.applyImport(preview, state.customers);
      const next = result.customers.map(c => {
        if (!c.created_at) c.created_at = new Date().toISOString();
        c.updated_at = new Date().toISOString();
        return DspContacts.coerceCustomer(c);
      });
      const touched = new Set();
      preview.forEach(row => {
        if (!row || row.action === 'skip') return;
        if (row.action === 'merge' && row.match && row.match.id) touched.add(row.match.id);
      });
      (result.created || []).forEach(card => { if (card && card.id) touched.add(card.id); });
      next.forEach(card => {
        if (!card || !card.id) return;
        const before = previous.find(c => c.id === card.id);
        if (!before) touched.add(card.id);
        else if (JSON.stringify(before) !== JSON.stringify(card)) touched.add(card.id);
      });
      state.customers = next;
      rememberCache();
      try {
        const saving = next.filter(card => touched.has(card.id));
        for (let i = 0; i < saving.length; i += 8) {
          await Promise.all(saving.slice(i, i + 8).map(card => queueOrSave('customer', card, null, { quiet: true })));
        }
        rememberCache();
        paintSyncChip();
        state.importPreview = [];
        state.importing = false;
        state.custQuery = '';
        dspToast('Contacts saved');
        state.tab = 'customers';
        paintTabs();
      } catch (e) {
        state.customers = previous;
        state.importPreview = preview;
        state.importing = false;
        rememberCache();
        paintPanel();
        dspToast('Could not save the import.');
      }
    }
    function bindMapStopActs() {
      const panel = root.querySelector('#dsp-panel');
      if (!panel) return;
      panel.querySelectorAll('[data-map-act="add-pin"]').forEach(btn => btn.onclick = () => {
        const post = state.posts.find(p => p.id === btn.dataset.stop);
        if (!post) return;
        const stop = DspMap.resolveStop(post, state.customers, state.meets);
        if (stop.customer) openCustomerSheet(stop.customer);
        else if (stop.meet) openMeetSheet(stop.meet);
        else if (stop.customerName) openCustomerSheet(DspContacts.blankCustomer(stop.customerName));
        else openMeetSheet(DspContacts.blankMeet(''));
      });
    }
    function bindTabs() {
      const wrap = root.querySelector('#dsp-tabs-wrap');
      if (!wrap || wrap._bound) return;
      wrap._bound = true;
      wrap.addEventListener('click', e => {
        const btn = e.target.closest('[data-tab]');
        if (!btn) return;
        if (sheetLocked()) closeSheet();
        state.tab = btn.dataset.tab;
        paintTabs();
        if (state.tab === 'feed') renderFeed({ force: true });
      });
    }
    function feedFootHtml(past) {
      const hasPast = !!(past && past.length);
      const groups = [];
      if (hasPast) {
        past.forEach(post => {
          const day = L.postDay(post, state.timeZone) || 'Earlier';
          const last = groups[groups.length - 1];
          if (!last || last.day !== day) groups.push({ day: day, posts: [post] });
          else last.posts.push(post);
        });
      }
      const body = hasPast && state.pastDaysOpen
        ? `<div id="dsp-past-list">${groups.map(group => `<h3 class="dsp-past-day">${dspEsc(L.dayLabel(group.day, todayIso()) || group.day)}</h3>${group.posts.map(cardHtml).join('')}`).join('')}</div>`
        : '';
      const pastBtn = hasPast
        ? `<button type="button" class="dsp-past-days" id="dsp-past-days" data-act="past-days" aria-expanded="${state.pastDaysOpen ? 'true' : 'false'}">${state.pastDaysOpen ? 'Hide past days' : 'Past days'}</button>`
        : '<span class="dsp-feed-foot-spacer" aria-hidden="true"></span>';
      return `<div class="dsp-past-wrap dsp-feed-foot">
        <div class="dsp-feed-foot-row">
          ${pastBtn}
          <button type="button" class="dsp-count-it" id="dsp-count-it" data-act="count-it">Count It</button>
        </div>
        ${body}
        <div class="dsp-feed-clearance" aria-hidden="true"></div>
      </div>`;
    }
    function renderFeed(opts) {
      opts = opts || {};
      if (state.destroyed) return;
      if (sheetLocked()) { state.dirty = true; return; }
      if (state.tab !== 'feed' && !opts.forceFeed) { paintTabs(); return; }
      if (!opts.force && (state.paused || state.editingId)) { state.dirty = true; return; }
      const now = partsNow();
      const frozen = opts.keepFrozen ? state.frozenIds : null;
      const today = todayIso();
      const visible = L.todayFeedPosts(state.posts, today, state.timeZone);
      const ordered = L.orderPosts(visible, now, frozen);
      const past = L.pastDonePosts(state.posts, today, state.timeZone);
      const y = feed.scrollTop;
      const pinBottom = !!(state.holdFeedBottom && state.didScroll);
      state.feedScrollProgrammatic = true;
      const sections = [
        ['done', 'Done', 'dsp-done', ''],
        ['scheduled', 'Future Post', 'dsp-scheduled', ''],
        ['circle', 'No Answer', 'dsp-circle', ''],
        ['active', 'Active', 'dsp-active', '<p class="muted dsp-empty">Nothing active right now.</p>'],
      ];
      const editDraft = captureEditDraft();
      unmountEditPortal();
      const editBackdrop = state.editingId ? '<div class="dsp-edit-backdrop" id="dsp-edit-backdrop"></div>' : '';
      feed.innerHTML = editBackdrop + sections.map(([band, title, id, empty]) => {
        const items = ordered.filter(p => L.bandOf(p) === band);
        if (!items.length && !empty) return '';
        const count = band === 'active' ? items.filter(p => !L.isNote(p)).length : items.length;
        return `<h2 class="dsp-sec" id="${id}">${title}${count ? ' <span class="dsp-count">' + count + '</span>' : ''}</h2>` + (items.length ? items.map(cardHtml).join('') : empty);
      }).join('') + feedFootHtml(past);
      feed.dataset.ids = ordered.map(p => p.id).join(',');
      if (state.editingId) {
        const ta = feed.querySelector('textarea.dsp-edit');
        const post = state.posts.find(p => p.id === state.editingId);
        if (ta && post) {
          if (editDraft && editDraft.text != null) {
            ta.value = editDraft.text;
            try { ta.setSelectionRange(editDraft.start, editDraft.end); } catch (e) { /* keep the restored text */ }
          } else {
            ta.value = state.editPrefill != null ? state.editPrefill : post.text;
            placeEditCaretAtEnd(ta);
          }
          const timeInput = feed.querySelector('.dsp-edit-time');
          if (timeInput && editDraft && editDraft.time) timeInput.value = editDraft.time;
          const meetTimeInput = feed.querySelector('.dsp-edit-meet-time') || (document.getElementById('dsp-edit-wrap') && document.querySelector('#dsp-edit-wrap .dsp-edit-meet-time'));
          if (meetTimeInput && editDraft && editDraft.meetTime != null) meetTimeInput.value = editDraft.meetTime;
          if (editDraft && editDraft.meetTimeCleared) state.editMeetTimeCleared = true;
          if (meetTimeInput) {
            meetTimeInput.addEventListener('input', () => { if (meetTimeInput.value) state.editMeetTimeCleared = false; });
            meetTimeInput.addEventListener('change', () => { state.editMeetTimeCleared = !meetTimeInput.value; });
          }
          ta.addEventListener('focus', () => { pause(); rememberEditCaret(ta); paintEditSuggest(); });
          ta.addEventListener('input', () => {
            state.editSuggestHold = null;
            state.suggestFromPointer = false;
            rememberEditCaret(ta);
            pause();
            paintEditSuggest();
            keepEditCaretVisible(ta);
          });
          ta.addEventListener('keyup', e => {
            rememberEditCaret(ta);
            paintEditSuggest();
            if (e.key === 'Enter') keepEditCaretVisible(ta);
          });
          ta.addEventListener('click', () => { rememberEditCaret(ta); paintEditSuggest(); });
          ta.addEventListener('select', () => { rememberEditCaret(ta); paintEditSuggest(); });
          ta.addEventListener('blur', () => { rememberEditCaret(ta); resumeSoon(); });
        }
        const backdrop = feed.querySelector('#dsp-edit-backdrop');
        if (backdrop) backdrop.addEventListener('click', e => { if (e.target === backdrop) cancelEdit(); });
        portalEditWindow();
        paintEditSuggest();
      }
      if (!state.didScroll) {
        state.didScroll = true;
        if (state.posts.length) {
          const el = document.getElementById('dsp-active');
          if (el) el.scrollIntoView({ block: 'start' });
        }
      } else if (pinBottom) {
        feed.scrollTop = feed.scrollHeight;
      } else {
        feed.scrollTop = y;
      }
      hydratePhotos(feed);
      if (state.editingId) hydratePhotos(document.getElementById('dsp-edit-wrap'));
      bindEditPhotoFile();
      if (pinBottom && state.didScroll) feed.scrollTop = feed.scrollHeight;
      markFeedScrollProgrammatic();
      stick();
      paintJump();
      syncModalChrome();
      syncFeedComposerPad();
      if (state.postedRevealId) showPostedCard(state.postedRevealId);
      if (opts.focusEdit && state.editingId) {
        const focusTa = editQuery('textarea.dsp-edit');
        if (focusTa) {
          focusTa.focus();
          placeEditCaretAtEnd(focusTa);
        }
      }
    }
    function keepPending(remote) {
      const mapped = (remote || []).map(dspCoerce);
      const remoteIds = new Set(mapped.map(p => p.id));
      mapped.forEach(p => state.pendingIds.delete(p.id));
      const pending = state.posts.filter(p => state.pendingIds.has(p.id) && !remoteIds.has(p.id));
      return mapped.concat(pending);
    }
    function waitMs(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }
    function clearComposeScan() {
      state.scanning = false;
      state.scanError = '';
      state.scanMatch = '';
      state.scanNote = '';
      state.scanPick = false;
      state.scanDraft = null;
      state.scanComposeHold = '';
      state.scanPickerReturn = false;
      if (state.scanSource === 'compose') {
        state.scanPicker = null;
        state.scanSource = '';
        state.scanRetry = null;
      }
      paintComposeScan();
    }
    async function photoRecordForScan(photo) {
      if (!photo) return null;
      if (photo.data) return photo;
      if (photo.id) return loadPhoto(photo.id);
      return null;
    }
    async function invokePhotoScan(scanId) {
      if (typeof window.__dspPhotoScan === 'function') return window.__dspPhotoScan(scanId);
      const base = (typeof C !== 'undefined' && C.url) ? String(C.url).replace(/\/$/, '') : '';
      if (!base) throw new Error('missing');
      const session = (typeof sb !== 'undefined' && sb.auth && sb.auth.getSession) ? await sb.auth.getSession() : null;
      const token = session && session.data && session.data.session && session.data.session.access_token;
      const headers = { 'Content-Type': 'application/json', apikey: (C && C.key) || '' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch(base + '/functions/v1/dispatch-photo-scan', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ scanId: scanId }),
      });
      if (!res.ok) throw new Error('scan');
      return res.json().catch(() => ({}));
    }
    async function pollPhotoScan(scanId) {
      const Scan = window.DspScan;
      const started = Date.now();
      const timeout = (Scan && Scan.POLL_TIMEOUT_MS) || 60000;
      const every = (Scan && Scan.POLL_MS) || 1500;
      while (Date.now() - started < timeout) {
        let rec = null;
        try { rec = await dspLoadScan(scanId); } catch (e) { rec = null; }
        if (rec && rec.status === 'done') return rec;
        if (rec && rec.status === 'error') throw new Error(rec.error || 'scan');
        await waitMs(every);
      }
      throw new Error('timeout');
    }
    async function removeAttachedPhoto(postId, photoId) {
      const post = state.posts.find(p => p.id === postId);
      if (!post || !photoId) return;
      const editing = state.editingId === postId;
      const current = editing ? (state.editPhotos || []) : (window.DspMedia ? DspMedia.coercePhotos(post.photos) : []);
      const nextPhotos = current.filter(p => p.id !== photoId);
      const textNow = editing
        ? String((editQuery('textarea.dsp-edit') && editQuery('textarea.dsp-edit').value) || post.text || '')
        : String(post.text || '');
      if (editing) {
        state.editPhotos = nextPhotos;
        state.editMedia = (state.editMedia || []).filter(p => p.id !== photoId);
        if (state.editRemoved.indexOf(photoId) < 0) state.editRemoved.push(photoId);
        renderFeed({ force: true, keepFrozen: true });
        if (!textNow.trim() && !nextPhotos.length) return;
      } else if (!textNow.trim() && !nextPhotos.length) {
        dspToast('Keep some text or a photo on this post.');
        return;
      }
      const next = Object.assign({}, post, {
        photos: nextPhotos,
        updated_at: nowDate().toISOString(),
      });
      await commit(next);
      if (editing) renderFeed({ force: true, keepFrozen: true });
    }
    async function scanExistingPost(post) {
      if (!post) return;
      const photos = window.DspMedia ? DspMedia.coercePhotos(post.photos) : [];
      if (!photos.length) { dspToast('Add a photo first.'); return; }
      const rec = await photoRecordForScan(photos[0]);
      if (!rec) { dspToast('That photo could not be read.'); return; }
      await startPhotoScan({ source: 'post', postId: post.id, photo: rec });
    }
    async function startPhotoScan(opts) {
      const Scan = window.DspScan;
      if (!Scan) { dspToast('Photo scan is not ready.'); return; }
      if (state.scanning) return;
      const rec = await photoRecordForScan(opts && opts.photo);
      const dataUrl = rec && rec.data ? rec.data : '';
      if (!dataUrl) {
        state.scanError = 'That photo could not be read. Try again.';
        paintComposeScan();
        return;
      }
      const scanId = Scan.newScanId();
      state.scanning = true;
      state.scanError = '';
      state.scanSource = (opts && opts.source) || 'compose';
      state.scanPostId = (opts && opts.postId) || '';
      state.scanPhotoRec = rec;
      state.scanRetry = { source: state.scanSource, postId: state.scanPostId, photo: rec };
      if (state.scanSource === 'compose') {
        state.scanMatch = '';
        state.scanNote = '';
      }
      paintComposeScan();
      if (state.scanSource === 'post') renderFeed({ force: true, keepFrozen: true });
      try {
        const pending = Scan.pendingScanRecord({
          image_data_url: dataUrl,
          post_id: state.scanPostId || null,
          created_at: nowDate().toISOString(),
        });
        if (state.storageOk) await dspSaveScan(scanId, pending);
        await invokePhotoScan(scanId);
        const done = await pollPhotoScan(scanId);
        const drafts = Scan.normalizeDrafts(done);
        state.scanning = false;
        paintComposeScan();
        if (!drafts.length) throw new Error('empty');
        if (drafts.length === 1) {
          state.scanPicker = Scan.pickerState(drafts);
          state.scanPicker = Scan.markDraftUsed(state.scanPicker, 0);
          await applyScanDraft(drafts[0], { asNewPost: false });
        } else {
          state.scanPicker = Scan.pickerState(drafts);
          openScanPicker();
        }
      } catch (e) {
        state.scanning = false;
        state.scanError = 'Could not scan that photo.';
        paintComposeScan();
        if (state.scanSource === 'post') dspToast('Could not scan that photo. Tap Scan to retry.');
      }
    }
    async function applyScanDraft(draft, opts) {
      const Scan = window.DspScan;
      const clean = Scan ? Scan.coerceDraft(draft) : draft;
      if (!clean) return;
      const asNewPost = !!(opts && opts.asNewPost);
      const match = Scan ? Scan.matchChipLabel(clean) : '';
      if (asNewPost || state.scanSource === 'compose') {
        if (asNewPost && state.editingId) cancelEdit();
        if (text) {
          text.value = clean.text;
          growComposer();
          saveDraft();
        }
        state.scanMatch = match;
        state.scanNote = clean.note || '';
        state.scanDraft = clean;
        state.scanSource = 'compose';
        if (state.scanPhotoRec && window.DspMedia) {
          const already = (state.composePhotos || []).some(p => p.id === state.scanPhotoRec.id);
          if (!already) {
            const ref = { id: state.scanPhotoRec.id, w: state.scanPhotoRec.w, h: state.scanPhotoRec.h };
            state.composePhotos = DspMedia.coercePhotos((state.composePhotos || []).concat([ref]));
            state.composeMedia = (state.composeMedia || []).concat([state.scanPhotoRec]);
            if (DspMedia.rememberPhoto) DspMedia.rememberPhoto(state.scanPhotoRec);
          }
        }
        paintComposePhotos();
        paintComposeScan();
        return;
      }
      const postId = state.scanPostId;
      if (!postId) return;
      state.editPrefill = clean.text;
      state.editScanMatch = match;
      state.editScanNote = clean.note || '';
      if (state.editingId !== postId) await onAct(postId, 'edit');
      else renderFeed({ force: true, keepFrozen: true, focusEdit: true });
      const ta = editQuery('textarea.dsp-edit');
      if (ta) {
        ta.value = clean.text;
        placeEditCaretAtEnd(ta);
      }
    }
    function scanPickerHtml() {
      const Scan = window.DspScan;
      const rows = Scan ? Scan.remainingDrafts(state.scanPicker) : [];
      const items = rows.map(row => {
        const draft = row.draft;
        const match = Scan.matchChipLabel(draft);
        const preview = Scan.draftPreview(draft, 88);
        const newBtn = state.scanSource === 'post'
          ? `<button type="button" class="chip" data-scan-new="${row.index}">New post</button>`
          : '';
        const addBtn = Scan.contactNeedsSave(draft, state.customers)
          ? `<button type="button" class="chip" data-scan-contact="${row.index}">Add Contact</button>`
          : '';
        return `<article class="dsp-scan-draft">
          <button type="button" class="dsp-scan-draft-pick" data-scan-draft="${row.index}">
            <strong>${dspEsc(draft.label)}</strong>
            <span class="dsp-scan-draft-preview">${dspEsc(preview)}</span>
            ${match ? `<span class="dsp-match-chip">${dspEsc(match)}</span>` : ''}
          </button>
          ${addBtn}
          ${newBtn}
        </article>`;
      }).join('');
      return `<div class="dsp-sheet-wrap dsp-sheet-bg" id="dsp-sheet">
        <div class="dsp-sheet dsp-scan-sheet" role="dialog" aria-label="Orders found in photo">
          <div class="dsp-sheet-top"><h2>Orders found in photo</h2><button type="button" class="dsp-sheet-close" id="sheet-close" aria-label="Close">✕</button></div>
          <div class="dsp-scan-draft-list">${items || '<p class="muted">No orders left in this photo.</p>'}</div>
        </div>
      </div>`;
    }
    function openScanPicker() {
      if (!state.scanPicker) return;
      closeSheet();
      pause();
      state.sheet = { kind: 'scan-pick' };
      mountSheet(scanPickerHtml());
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      wrap.querySelectorAll('[data-scan-draft]').forEach(btn => {
        btn.onclick = async () => {
          const index = Number(btn.dataset.scanDraft);
          const row = (state.scanPicker.drafts || [])[index];
          state.scanPicker = DspScan.markDraftUsed(state.scanPicker, index);
          closeSheet();
          await applyScanDraft(row, { asNewPost: false });
        };
      });
      wrap.querySelectorAll('[data-scan-new]').forEach(btn => {
        btn.onclick = async () => {
          const index = Number(btn.dataset.scanNew);
          const row = (state.scanPicker.drafts || [])[index];
          state.scanPicker = DspScan.markDraftUsed(state.scanPicker, index);
          closeSheet();
          await applyScanDraft(row, { asNewPost: true });
        };
      });
      wrap.querySelectorAll('[data-scan-contact]').forEach(btn => {
        btn.onclick = () => {
          const index = Number(btn.dataset.scanContact);
          const row = (state.scanPicker.drafts || [])[index];
          openScanAddContact(row, 'picker');
        };
      });
    }
    function openScanAddContact(draft, from) {
      const Scan = window.DspScan;
      const clean = Scan ? Scan.coerceDraft(draft) : draft;
      if (!clean || !clean.contact) return;
      const existing = Scan.findSavedCustomer(clean.contact, state.customers);
      const prefill = Scan.customerDraftFromContact(clean.contact, existing);
      state.scanDraft = clean;
      state.scanComposeHold = text ? String(text.value || '') : '';
      state.scanPickerReturn = from === 'picker';
      openCustomerSheet(prefill, { fromScan: true, scanReturn: from || 'compose' });
    }
    async function retryPhotoScan() {
      const retry = state.scanRetry;
      state.scanError = '';
      paintComposeScan();
      if (!retry) return;
      await startPhotoScan(retry);
    }
    async function onComposeScanPhoto() {
      if (state.scanning) return;
      if ((state.composePhotos || []).length) {
        const last = (state.composeMedia || [])[(state.composeMedia || []).length - 1]
          || await photoRecordForScan(state.composePhotos[state.composePhotos.length - 1]);
        await startPhotoScan({ source: 'compose', photo: last });
        return;
      }
      state.scanPick = true;
      const input = root.querySelector('#dsp-scan-file');
      if (input) input.click();
    }

    async function commit(post) {
      const prevPost = state.posts.find(p => p.id === post.id);
      const prevIds = window.DspMedia ? DspMedia.photoIds((prevPost && prevPost.photos) || post._stripPhotoIds || []) : [];
      let rec = dspStampAuthor(Object.assign({}, post));
      delete rec._stripPhotoIds;
      if (L.isDoneStatus(rec.status)) rec.photos = [];
      const nextIds = window.DspMedia ? DspMedia.photoIds(rec.photos) : [];
      const gone = prevIds.filter(id => nextIds.indexOf(id) < 0);
      const prev = state.posts.map(p => Object.assign({}, p));
      const idx = state.posts.findIndex(p => p.id === rec.id);
      if (idx >= 0) state.posts[idx] = rec;
      else state.posts.push(rec);
      post = rec;
      state.pendingIds.add(post.id);
      if (state.held) state.held = keepPending(state.held);
      touchLocal(post.id, post.updated_at);
      const prevBand = prevPost ? L.bandOf(prevPost) : '';
      const nextBand = L.bandOf(post);
      const closedToDone = nextBand === 'done' && prevBand && prevBand !== 'done';
      const undoneFromDone = prevBand === 'done' && nextBand !== 'done';
      if (closedToDone) state.holdFeedBottom = false;
      renderFeed({ force: true });
      if (!undoneFromDone) {
        reveal(feed.querySelector('[data-id="' + String(post.id).replace(/"/g, '') + '"]'));
      } else if (state.holdFeedBottom) {
        pinFeedToBottom();
      }
      if (!state.storageOk) { dspToast('Showing it here only. Dispatch storage is not ready.'); rememberCache(); return; }
      await queueOrSave('post', post);
      if (gone.length) await dropRemovedMedia(gone);
      if (post.outcome === 'Delivered / Owes' && window.PeopleWhoOwe && PeopleWhoOwe.ensureFromDispatch) {
        try { await PeopleWhoOwe.ensureFromDispatch(post, state.customers); }
        catch (e) { dspToast('Could not add that name to People Who Owe.'); }
      }
      if (!dspOnline() || (window.DspSync && DspSync.queueCount())) paintSyncChip();
    }
    async function onAct(id, act, extra) {
      const post = state.posts.find(p => p.id === id);
      if (!post) return;
      if (state.editingId && state.editingId !== id) { dspToast('Save or cancel the open edit first.'); return; }
      if (act === 'copy') { await copyText(post.text); return; }
      if (act === 'edit') {
        pause();
        state.editingId = id;
        state.parkingId = null;
        state.editSuggestHold = null;
        state.editCaretPlaced = false;
        state.editPhotos = window.DspMedia ? DspMedia.coercePhotos(post.photos) : [];
        state.editMedia = [];
        state.editRemoved = [];
        state.editPark = postParkIso(post);
        state.editParkOrig = state.editPark;
        state.editParkOpen = false;
        state.editMeetTimeCleared = false;
        renderFeed({ force: true, keepFrozen: true, focusEdit: true });
        return;
      }
      if (act === 'edit-photo') {
        const input = editQuery('.dsp-edit-photo-file') || document.querySelector('#dsp-edit-wrap .dsp-edit-photo-file');
        if (input) input.click();
        return;
      }
      if (act === 'photo-del') {
        await removeAttachedPhoto(id, extra);
        return;
      }
      if (act === 'scan-photo') {
        await scanExistingPost(post);
        return;
      }
      if (act === 'scan-again') {
        openScanPicker();
        return;
      }
      if (act === 'edit-meet') {
        openPickMeetSheet('edit');
        return;
      }
      if (act === 'edit-meet-time-clear') {
        state.editMeetTimeCleared = true;
        const meetInput = editQuery('.dsp-edit-meet-time');
        if (meetInput) meetInput.value = '';
        return;
      }
      if (act === 'edit-park') {
        state.editParkOpen = !state.editParkOpen;
        paintEditPark();
        return;
      }
      if (act === 'edit-park-day') {
        setEditPark(extra);
        return;
      }
      if (act === 'edit-unpark') {
        setEditPark('');
        return;
      }
      if (act === 'insert-above' || act === 'insert-below') {
        beginInsert(id, act === 'insert-above' ? 'above' : 'below');
        return;
      }
      if (act === 'meet-change') {
        state.meetPickPostId = id;
        openPickMeetSheet('card');
        return;
      }
      if (act === 'meet-clear') {
        await clearMeetFromPost(id);
        return;
      }
      if (act === 'reopen') {
        openUndoSheet(id);
        return;
      }
      if (act === 'cancel') { cancelEdit(); return; }
      if (act === 'save') {
        const ta = editQuery('textarea.dsp-edit');
        const timeInput = editQuery('.dsp-edit-time');
        const now = nowDate().toISOString();
        let next = Object.assign({}, post, { text: ta ? ta.value : post.text, updated_at: now });
        if (timeInput) {
          const chosen = timeInput.value;
          const original = L.localStampValue(post.created_at, state.timeZone);
          if (chosen && chosen !== original) {
            const iso = L.zonedIso(chosen, state.timeZone);
            if (iso) {
              next.created_at = iso;
              next.time_manual = true;
              if (L.isDoneStatus(post.status)) next.completed_at = iso;
            }
          }
        }
        const meetTimeInput = editQuery('.dsp-edit-meet-time');
        if (meetTimeInput) {
          const chosenMeet = L.normalizeMeetTime(meetTimeInput.value);
          const shownMeet = L.meetTimeInputValue(post, partsNow());
          if (state.editMeetTimeCleared || (!chosenMeet && shownMeet && post.meet_time_manual)) {
            next.meet_time = '';
            next.meet_time_manual = true;
          } else if (chosenMeet && chosenMeet !== shownMeet) {
            next.meet_time = chosenMeet;
            next.meet_time_manual = true;
          } else if (chosenMeet && post.meet_time_manual) {
            next.meet_time = chosenMeet;
            next.meet_time_manual = true;
          }
        }
        const meetHit = window.DspContacts ? DspContacts.postMeetSpot(next, state.meets, state.customers) : null;
        next.meet_spot_id = meetHit && meetHit.id ? meetHit.id : '';
        if (!next.meet_spot_id) next.meet_spot_id = '';
        state.editSuggestHold = null;
        if (next.done_via === 'reopened') next.done_via = '';
        next.photos = window.DspMedia ? DspMedia.coercePhotos(state.editPhotos) : [];
        if (!String(next.text || '').trim() && !next.photos.length) {
          dspToast('Keep some text or a photo on this post.');
          return;
        }
        next = L.applyText(next, todayIso());
        if (L.isNote(post)) { next.is_note = true; next.kind = 'note'; next = L.applyText(next, todayIso()); }
        if (String(state.editPark || '') !== String(state.editParkOrig || '')) {
          next = L.parkPost(next, state.editPark || '', todayIso(), now);
        }
        const pendingMedia = (state.editMedia || []).filter(rec => next.photos.some(p => p.id === rec.id));
        const removedKeep = window.DspMedia ? DspMedia.removedPhotoIds(post.photos, next.photos) : [];
        state.editingId = null;
        state.editPhotos = [];
        state.editMedia = [];
        state.editRemoved = [];
        state.editMeetTimeCleared = false;
        state.editPrefill = null;
        state.editScanMatch = '';
        state.editScanNote = '';
        resetEditPark();
        state.paused = false;
        state.frozenIds = null;
        await savePendingMedia(pendingMedia);
        await commit(next);
        await dropRemovedMedia(removedKeep);
        return;
      }
      if (act === 'del') {
        if (!confirm('Delete this post?')) return;
        const prev = state.posts.map(p => Object.assign({}, p));
        state.pendingIds.delete(id);
        const photoIds = window.DspMedia ? DspMedia.photoIds(post.photos) : [];
        state.posts = state.posts.filter(p => p.id !== id);
        if (state.held) state.held = state.held.filter(p => p.id !== id);
        state.editingId = null;
        resetEditPark();
        state.paused = false;
        state.frozenIds = null;
        renderFeed({ force: true });
        if (!state.storageOk) return;
        touchLocal(id, true);
        try { await queueOrSave('post-del', { id: id, photos: (post.photos || []).slice() }, id); dspToast('Deleted'); }
        catch (e) { state.posts = prev; renderFeed({ force: true }); dspToast('Could not delete that post.'); }
        photoIds.forEach(photoId => { if (window.DspMedia) DspMedia.forgetPhoto(photoId); });
        return;
      }
      if (act === 'park') { openParkSheet(id); return; }
      const nowIso = nowDate().toISOString();
      let next = post;
      if (act === 'claim') next = window.DspSync ? DspSync.applyClaim(post, dspCurrentAuthor() || state.me, dspCurrentAuthorId() || state.meId, nowIso) : post;
      else if (act === 'park-day' || act === 'unpark') next = L.parkPost(post, act === 'unpark' ? '' : extra, todayIso(), nowIso);
      else if (act === 'reopen-go') {
        if (undoLocked(post)) return;
        next = L.setStatus(post, 'reopen', nowIso);
      }
      else if (act === 'close' && (extra === 'Paid' || extra === 'Paid e-transfer') && !state.pendingPaid) {
        const missing = L.paidMissing(post.text);
        if (missing.length) {
          openPaidMissingSheet(id, extra, missing);
          return;
        }
        next = L.setStatus(post, act, nowIso, extra);
      }
      else next = L.setStatus(post, act, nowIso, extra);
      if (act === 'close' && (extra === 'Paid' || extra === 'Paid e-transfer' || extra === 'Received on Account')) {
        if (window.ChaChing) {
          try { ChaChing.play(); } catch (e) { /* sound never blocks the close-out */ }
        }
        try {
          if (window.PaymentAlerts) PaymentAlerts.announceLocalDispatchPayment(next);
        } catch (e) { /* remote alerts never block the close-out */ }
      }
      state.paused = false;
      state.frozenIds = null;
      state.parkingId = null;
      state.pendingPaid = null;
      await commit(next);
    }
    async function copyText(value) {
      try { await navigator.clipboard.writeText(value); dspToast('Copied'); }
      catch (e) { dspToast('Select the text and copy it.'); }
    }
    function openPaidMissingSheet(postId, outcome, missing) {
      closeSheet();
      pause();
      state.sheet = { kind: 'paid-missing', postId: postId, outcome: outcome };
      mountSheet(DspDir.paidMissingSheetHtml(missing));
      if (window.WarningHorn) {
        try { WarningHorn.play(); } catch (e) { /* the missing-details sheet still shows */ }
      }
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      const editBtn = document.getElementById('dsp-paid-edit');
      const anyway = document.getElementById('dsp-paid-anyway');
      if (editBtn) editBtn.onclick = () => { closeSheet(); onAct(postId, 'edit'); };
      if (anyway) anyway.onclick = () => {
        closeSheet();
        state.pendingPaid = { id: postId, outcome: outcome };
        onAct(postId, 'close', outcome);
      };
    }
    function tallyDateKey() { return L.tallyKey(todayIso()); }
    async function readTally() {
      try {
        const rows = await q(sb.from('app_settings').select('key,value').eq('key', tallyDateKey()));
        const row = (rows || [])[0];
        return row ? L.parseTally(row.value) : null;
      } catch (e) { return null; }
    }
    async function invokeWalletRefresh() {
      if (typeof window.__dspWalletRefresh === 'function') return window.__dspWalletRefresh(todayIso());
      const base = (typeof C !== 'undefined' && C.url) ? String(C.url).replace(/\/$/, '') : '';
      if (!base) throw new Error('missing');
      const session = (typeof sb !== 'undefined' && sb.auth && sb.auth.getSession) ? await sb.auth.getSession() : null;
      const token = session && session.data && session.data.session && session.data.session.access_token;
      const headers = { 'Content-Type': 'application/json', apikey: (C && C.key) || '' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch(base + '/functions/v1/dispatch-wallet-refresh', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ date: todayIso() }),
      });
      if (!res.ok) throw new Error('refresh');
      return res.json().catch(() => ({}));
    }
    function bindCountCard(tally) {
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      const qBtn = document.getElementById('dsp-celine-q');
      const qList = document.getElementById('dsp-celine-list');
      if (qBtn && qList) qBtn.onclick = () => { qList.hidden = !qList.hidden; };
      wrap.querySelectorAll('[data-celine-approve]').forEach(btn => {
        btn.onclick = () => approveCelineEdit(tally, Number(btn.dataset.celineApprove));
      });
      wrap.querySelectorAll('[data-celine-reply]').forEach(btn => {
        btn.onclick = () => {
          const box = wrap.querySelector('[data-reply-box="' + btn.dataset.celineReply + '"]');
          if (box) box.hidden = !box.hidden;
        };
      });
      wrap.querySelectorAll('[data-celine-save]').forEach(btn => {
        btn.onclick = () => {
          const i = Number(btn.dataset.celineSave);
          const ta = wrap.querySelector('[data-reply-text="' + i + '"]');
          saveCelineEdit(tally, i, ta ? ta.value : '');
        };
      });
    }
    function openCountCard(tally, counting) {
      closeSheet();
      pause();
      state.sheet = { kind: 'count-it' };
      state.tally = tally || null;
      mountSheet(DspDir.countItCardHtml(tally, { counting: !!counting }));
      if (!counting) bindCountCard(tally);
      else {
        const wrap = document.getElementById('dsp-sheet');
        if (wrap) {
          bindSheetCard(wrap);
          const closeBtn = document.getElementById('sheet-close');
          if (closeBtn) closeBtn.onclick = () => closeSheet();
        }
      }
    }
    async function waitForTally(sinceIso) {
      const start = Date.now();
      while (Date.now() - start < 20000) {
        const tally = await readTally();
        if (tally && tally.updatedAt && (!sinceIso || tally.updatedAt >= sinceIso || Date.parse(tally.updatedAt) >= Date.parse(sinceIso) - 1000)) return tally;
        await new Promise(r => setTimeout(r, 400));
      }
      return readTally();
    }
    async function runCountIt() {
      const started = new Date().toISOString();
      openCountCard(null, true);
      try { await invokeWalletRefresh(); } catch (e) { /* poll for a tally the webhook may still write */ }
      const tally = await waitForTally(started);
      if (state.destroyed) return;
      if (!tally) {
        closeSheet();
        dspToast('The count is not ready yet.');
        return;
      }
      openCountCard(tally, false);
    }
    async function approveCelineEdit(tally, index) {
      const q = tally && tally.questions && tally.questions[index];
      if (!q) return;
      await saveCelineEdit(tally, index, q.proposedText);
    }
    async function saveCelineEdit(tally, index, nextText) {
      const q = tally && tally.questions && tally.questions[index];
      if (!q || !q.postId) return;
      const post = state.posts.find(p => p.id === q.postId);
      if (!post) { dspToast('That Dispatch post is gone.'); return; }
      const next = L.applyText(Object.assign({}, post, { text: String(nextText || ''), updated_at: nowDate().toISOString() }), todayIso());
      await commit(next);
      await runCountIt();
    }
    function startPhoneAct(digits, act) {
      const n = DspContacts.digits(digits);
      if (!n || n.length !== 10) return;
      if (act === 'call') {
        window.location.href = 'tel:' + n;
        return;
      }
      openCallTextSheet({ getAttribute: () => 'tel:' + n, textContent: n });
    }
    function openPhonePicker(phones, act) {
      closeSheet();
      pause();
      state.sheet = { kind: 'phone-pick', act: act };
      mountSheet(DspDir.phonePickSheetHtml(phones, act));
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      wrap.querySelectorAll('[data-phone-pick]').forEach(btn => {
        btn.onclick = () => { closeSheet(); startPhoneAct(btn.dataset.phonePick, btn.dataset.phoneAct); };
      });
    }
    function onCardPhoneTap(btn) {
      const card = btn.closest('[data-id]');
      const post = card && state.posts.find(p => p.id === card.dataset.id);
      const phones = DspDir.collectPostPhones(post, state.customers).map(p => p.digits);
      const act = btn.dataset.phoneAct;
      if (!phones.length) return;
      if (phones.length === 1) startPhoneAct(phones[0], act);
      else openPhonePicker(phones, act);
    }
    feed.addEventListener('click', e => {
      const phoneBtn = e.target.closest('[data-phone-act]');
      if (phoneBtn && feed.contains(phoneBtn)) {
        e.preventDefault();
        e.stopPropagation();
        onCardPhoneTap(phoneBtn);
        return;
      }
      const telLink = e.target.closest('a.dsp-tel');
      if (telLink && feed.contains(telLink)) {
        e.preventDefault();
        e.stopPropagation();
        openCallTextSheet(telLink);
        return;
      }
      const urlLink = e.target.closest('a.dsp-url-link, a.dsp-addr-link');
      if (urlLink && feed.contains(urlLink)) {
        e.stopPropagation();
        return;
      }
      const photoBtn = e.target.closest('[data-photo-open]');
      if (photoBtn && feed.contains(photoBtn)) {
        e.preventDefault();
        e.stopPropagation();
        const card = photoBtn.closest('[data-id]');
        const post = card && state.posts.find(p => p.id === card.dataset.id);
        openLightbox(photoBtn.dataset.photoOpen, window.DspMedia ? DspMedia.photoIds(post && post.photos) : [photoBtn.dataset.photoOpen]);
        return;
      }
      const link = e.target.closest('.dsp-cust-link');
      if (link && feed.contains(link)) {
        e.preventDefault();
        openContactSheet(link.dataset.cust);
        return;
      }
      const btn = e.target.closest('button');
      if (!btn || !feed.contains(btn)) return;
      if (btn.closest('.dsp-suggest') || !btn.dataset.act) return;
      if (btn.id === 'dsp-count-it' || btn.dataset.act === 'count-it') {
        runCountIt();
        return;
      }
      if (btn.id === 'dsp-past-days' || btn.dataset.act === 'past-days') {
        state.pastDaysOpen = !state.pastDaysOpen;
        renderFeed({ force: true });
        return;
      }
      const card = btn.closest('[data-id]');
      if (!card) return;
      if (btn.dataset.act === 'more') {
        closeClosePick({ keepPaused: true });
        openPostSheet(card.dataset.id);
        return;
      }
      if (btn.dataset.act === 'status' || btn.dataset.act === 'close-pick') {
        toggleClosePick(card.dataset.id);
        return;
      }
      if (btn.dataset.act === 'reopen') {
        openUndoSheet(card.dataset.id);
        return;
      }
      onAct(card.dataset.id, btn.dataset.act, btn.dataset.outcome || btn.dataset.iso || btn.dataset.photo || '');
    });
    feed.addEventListener('change', e => {
      const card = e.target.closest('[data-id]');
      if (!card) return;
      if (!e.target.classList || !e.target.classList.contains('dsp-park-date')) return;
      onAct(card.dataset.id, 'park-day', e.target.value || '');
    });
    document.addEventListener('click', onClosePickDocClick);
    document.addEventListener('keydown', onClosePickKey);
    document.addEventListener('click', onSheetCloseDoc, true);
    document.addEventListener('click', onSheetBackdropDoc, true);
    document.addEventListener('pointerup', onSheetClosePointerDoc, true);
    state.onSheetResume = () => {
      if (state.destroyed) return;
      repairSheetAfterResume();
    };
    window.addEventListener('pageshow', state.onSheetResume);
    document.addEventListener('visibilitychange', state.onSheetResume);

    let composeHold = false;
    let composeHoldTimer = null;
    function markComposeHold(on) {
      composeHold = !!on;
      if (!on && composeHoldTimer) {
        clearTimeout(composeHoldTimer);
        composeHoldTimer = null;
      }
    }
    function growComposerAfterHold() {
      if (state.destroyed || composeHold) return;
      if (document.activeElement === text || String(text.value || '').trim()) growComposer();
    }
    text.addEventListener('pointerdown', () => { markComposeHold(true); });
    text.addEventListener('touchstart', () => { markComposeHold(true); }, { passive: true });
    function releaseComposeHold(delayMs) {
      markComposeHold(false);
      composeHoldTimer = setTimeout(() => {
        composeHoldTimer = null;
        growComposerAfterHold();
      }, delayMs || 0);
    }
    text.addEventListener('pointerup', () => { releaseComposeHold(0); });
    text.addEventListener('pointercancel', () => { releaseComposeHold(480); });
    text.addEventListener('touchend', () => { releaseComposeHold(0); });
    text.addEventListener('touchcancel', () => { releaseComposeHold(480); });
    text.addEventListener('focus', () => {
      pause();
      rememberComposeCaret();
      paintSuggest();
      if (!composeHold) growComposer();
    });
    text.addEventListener('input', () => {
      state.suggestHold = null;
      state.suggestFromPointer = false;
      rememberComposeCaret();
      pause();
      paintSuggest();
      growComposer();
      if (!String(text.value || '').trim()) clearSavedDraft();
      else saveDraft();
    });
    text.addEventListener('keyup', () => { rememberComposeCaret(); paintSuggest(); });
    text.addEventListener('click', () => { rememberComposeCaret(); paintSuggest(); });
    text.addEventListener('select', () => { rememberComposeCaret(); paintSuggest(); });
    text.addEventListener('blur', () => {
      rememberComposeCaret();
      resumeSoon();
      setTimeout(() => {
        if (state.destroyed || composeHold) return;
        const active = document.activeElement;
        if (active && active.closest && active.closest('#dsp-compose, #dsp-sheet')) return;
        if (sheetLocked() || state.editingId) return;
        if (!String(text.value || '').trim()) shrinkComposer();
        else growComposer();
      }, 0);
    });
    text.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); postNow(); }
      if (e.key === 'Escape') {
        state.suggestHold = snapshotHold(text);
        clearSuggest();
      }
    });
    function onSuggestDocClick(e) {
      if (state.destroyed) return;
      const inCompose = e.target && e.target.closest && e.target.closest('#dsp-compose');
      const inEdit = e.target && e.target.closest && e.target.closest('textarea.dsp-edit, #dsp-edit-suggest-wrap, .dsp-edit-suggest-wrap');
      if (!inCompose) {
        state.suggestHold = snapshotHold(text);
        clearSuggest();
      }
      if (!inEdit) {
        const ta = editQuery('textarea.dsp-edit');
        const wrap = editQuery('#dsp-edit-suggest-wrap');
        if (ta) state.editSuggestHold = snapshotHold(ta);
        if (wrap) wrap.innerHTML = '';
      }
    }
    function onSuggestSelect() {
      if (state.destroyed) return;
      refreshLiveSuggest();
    }
    document.addEventListener('click', onSuggestDocClick);
    document.addEventListener('selectionchange', onSuggestSelect);
    root.querySelector('#dsp-plus').onclick = () => { state.composeOpen = !state.composeOpen; paintFlags(); };
    root.querySelector('#dsp-first').onclick = () => { state.composeFirst = !state.composeFirst; paintFlags(); saveDraft(); };
    root.querySelector('#dsp-pick').onclick = () => { openPickCustomerSheet(); };
    root.querySelector('#dsp-meet').onclick = () => { openPickMeetSheet('compose'); };
    root.querySelector('#dsp-park').onclick = () => { openParkSheet(''); };
    root.querySelector('#dsp-photo').onclick = () => openPhotoPicker('compose');
    const photoFile = root.querySelector('#dsp-photo-file');
    if (photoFile) photoFile.onchange = () => onPhotoFiles(photoFile.files, 'compose').finally(() => { photoFile.value = ''; });
    const scanBtn = root.querySelector('#dsp-scan-photo');
    if (scanBtn) scanBtn.onclick = () => { onComposeScanPhoto(); };
    const scanDrawer = root.querySelector('#dsp-scan-drawer');
    if (scanDrawer) scanDrawer.onclick = () => { onComposeScanPhoto(); };
    const scanFile = root.querySelector('#dsp-scan-file');
    if (scanFile) scanFile.onchange = () => onPhotoFiles(scanFile.files, 'compose').finally(() => { scanFile.value = ''; });
    const scanRetry = root.querySelector('#dsp-scan-retry');
    if (scanRetry) scanRetry.onclick = () => { retryPhotoScan(); };
    const scanAgain = root.querySelector('#dsp-scan-again');
    if (scanAgain) scanAgain.onclick = () => { openScanPicker(); };
    const scanAddContact = root.querySelector('#dsp-scan-add-contact');
    if (scanAddContact) scanAddContact.onclick = () => { openScanAddContact(state.scanDraft, 'compose'); };
    root.querySelector('#dsp-compose-photos').addEventListener('click', e => {
      const del = e.target.closest('[data-compose-photo-del]');
      if (del) {
        e.preventDefault();
        const photoId = del.dataset.composePhotoDel;
        state.composePhotos = state.composePhotos.filter(p => p.id !== photoId);
        state.composeMedia = state.composeMedia.filter(p => p.id !== photoId);
        if (window.DspMedia) DspMedia.forgetPhoto(photoId);
        if (!(state.composePhotos || []).length) {
          state.scanMatch = '';
          state.scanNote = '';
        }
        paintComposePhotos();
        return;
      }
      const open = e.target.closest('[data-photo-open]');
      if (open) {
        e.preventDefault();
        openLightbox(open.dataset.photoOpen, state.composePhotos.map(p => p.id));
      }
    });
    async function pasteIntoComposer() {
      const now = Date.now();
      if (state.pasteLockUntil && now < state.pasteLockUntil) return;
      state.pasteLockUntil = now + 500;
      try {
        const clip = await navigator.clipboard.readText();
        const start = text.selectionStart || 0;
        const end = text.selectionEnd || 0;
        text.value = text.value.slice(0, start) + clip + text.value.slice(end);
        text.focus();
        text.setSelectionRange(start + clip.length, start + clip.length);
        rememberComposeCaret();
        pause();
        paintSuggest();
        growComposer();
        saveDraft();
      } catch (e) { text.focus(); dspToast('Tap the box and paste.'); }
    }
    const pasteBtn = root.querySelector('#dsp-paste');
    let pasteHold = null;
    pasteBtn.addEventListener('pointerenter', e => { e.preventDefault(); });
    pasteBtn.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pasteHold = { x: e.clientX, y: e.clientY, at: Date.now(), moved: false };
    });
    pasteBtn.addEventListener('pointermove', e => {
      if (!pasteHold) return;
      if (Math.hypot(e.clientX - pasteHold.x, e.clientY - pasteHold.y) > 14) pasteHold.moved = true;
    });
    pasteBtn.addEventListener('pointerup', e => {
      const hold = pasteHold;
      pasteHold = null;
      if (!hold || hold.moved) return;
      if (Date.now() - hold.at < 380) return;
      e.preventDefault();
      pasteIntoComposer();
    });
    pasteBtn.addEventListener('pointercancel', () => { pasteHold = null; });
    pasteBtn.addEventListener('click', e => {
      e.preventDefault();
      pasteIntoComposer();
    });
    const setTime = root.querySelector('#dsp-set-time');
    if (setTime) {
      setTime.addEventListener('input', onSetTime);
      setTime.addEventListener('change', onSetTime);
    }
    const backdateBtn = root.querySelector('#dsp-backdate');
    if (backdateBtn) backdateBtn.onclick = () => {
      state.composeBackdateOpen = !state.composeBackdateOpen;
      paintFlags();
      if (state.composeBackdateOpen && setTime) setTime.focus();
    };
    const meetTime = root.querySelector('#dsp-meet-time');
    if (meetTime) {
      meetTime.addEventListener('input', onComposeMeetTime);
      meetTime.addEventListener('change', onComposeMeetTime);
    }
    root.querySelector('#dsp-post').onclick = () => postNow();
    if (window.DspPush) DspPush.bindAlertsButton(document.getElementById('dsp-push-alerts'));
    root.querySelector('#dsp-jump').onclick = () => {
      state.holdFeedBottom = false;
      cancelPostedReveal();
      const el = document.getElementById('dsp-active');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    root.querySelector('#dsp-top').onclick = () => {
      state.holdFeedBottom = false;
      cancelPostedReveal();
      feed.scrollTo({ top: 0, behavior: 'smooth' });
    };
    feed.addEventListener('scroll', () => {
      if (!state.feedScrollProgrammatic && state.holdFeedBottom && !feedNearBottom()) state.holdFeedBottom = false;
      if (!state.feedScrollProgrammatic && state.postedRevealId) cancelPostedReveal();
      paintJump();
    });
    feed.addEventListener('wheel', () => {
      if (state.postedRevealId) cancelPostedReveal();
    }, { passive: true });
    function openGoogleSheet() {
      closeSheet();
      pause();
      state.sheet = { kind: 'google' };
      mountSheet(DspDir.googleSheetHtml(window.DspSync ? DspSync.googleClientId() : ''));
      const wrap = document.getElementById('dsp-sheet');
      if (!wrap) return;
      bindSheetCard(wrap);
      wrap.addEventListener('click', e => { if (e.target === wrap && !datePickerActive()) closeSheet(); });
      const closeBtn = document.getElementById('sheet-close');
      const cancel = document.getElementById('sheet-cancel');
      if (closeBtn) closeBtn.onclick = () => closeSheet();
      if (cancel) cancel.onclick = () => closeSheet();
      const exp = document.getElementById('dsp-google-export');
      if (exp) exp.onclick = () => DspDir.shareFile('google-contacts.csv', DspContacts.customersToGoogleCsv(state.customers), 'text/csv');
      const file = document.getElementById('dsp-google-file');
      if (file) file.onchange = async () => {
        if (state.importing) return;
        const picked = file.files && file.files[0];
        if (!picked) return;
        const raw = await picked.text();
        const incoming = DspContacts.parseContactFile(raw, picked.name);
        state.importPreview = DspContacts.previewImport(incoming, state.customers);
        closeSheet();
        state.tab = 'import';
        paintTabs();
      };
      const saveClient = document.getElementById('dsp-google-client-save');
      if (saveClient) saveClient.onclick = () => {
        const field = document.getElementById('dsp-google-client');
        if (window.DspSync) DspSync.saveGoogleClientId(field ? field.value : '');
        dspToast('Optional Client ID saved on this phone.');
      };
    }
    async function savePostPin(postId, btn) {
      const post = state.posts.find(p => p.id === postId);
      const pin = post && DspMap.parsePin(post.text);
      if (!pin) { dspToast('No pin found on that post.'); return; }
      try {
        if (btn.dataset.act === 'save-pin-cust') {
          let card = state.customers.find(c => c.id === btn.dataset.cust);
          if (!card && btn.dataset.name) card = DspContacts.blankCustomer(btn.dataset.name);
          if (!card) { dspToast('Pick a customer card first.'); return; }
          await persistCustomer(DspMap.applyPinToCustomer(card, pin));
          dspToast('Pin saved on the customer card');
        } else {
          let meet = state.meets.find(m => m.id === btn.dataset.meet);
          if (!meet) meet = DspContacts.blankMeet('');
          await persistMeet(DspMap.applyPinToMeet(meet, pin));
          dspToast('Pin saved on the meet spot');
        }
        renderFeed({ force: true });
      } catch (e) { dspToast('Could not save that pin.'); }
    }

    async function postNow() {
      if (state.saving) return;
      const value = text.value;
      const photos = window.DspMedia ? DspMedia.coercePhotos(state.composePhotos) : [];
      if (!String(value).trim() && !photos.length) { dspToast('Type, paste, or add a photo first.'); return; }
      state.saving = true;
      const now = nowDate();
      const iso = now.toISOString();
      const created = state.composeAt || iso;
      const author = dspCurrentAuthor() || state.me;
      const authorId = dspCurrentAuthorId() || state.meId;
      if (author) state.me = author;
      if (authorId) state.meId = authorId;
      let post = Object.assign(L.blankPost(value), {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        text: value,
        created_at: created,
        updated_at: iso,
        by: author,
        by_id: authorId,
        first_time: state.composeFirst,
        first_manual: state.composeFirst,
        scheduled_for: state.composePark || '',
        schedule_manual: !!state.composePark,
        kind: state.composeNote ? 'note' : '',
        is_note: !!state.composeNote,
        time_manual: !!state.composeAt,
        photos: photos,
        meet_time: state.composeMeetTime || '',
        meet_time_manual: !!state.composeMeetTime,
      });
      post = L.applyText(post, partsNow(now).iso);
      post.photos = L.isDoneStatus(post.status) ? [] : photos;
      const postedMeet = window.DspContacts ? DspContacts.postMeetSpot(post, state.meets, state.customers) : null;
      post.meet_spot_id = postedMeet && postedMeet.id ? postedMeet.id : '';
      state.paused = false;
      state.frozenIds = null;
      state.editingId = null;
      try {
        await savePendingMedia(state.composeMedia.filter(rec => (post.photos || []).some(p => p.id === rec.id)));
        await commit(post);
        if (window.DspPush) {
          DspPush.markDispatchSeen();
          DspPush.fireDispatchPush(post);
        }
        text.value = '';
        state.composeFirst = false;
        state.composePark = '';
        state.composeNote = false;
        state.composeAt = '';
        state.composeMeetTime = '';
        state.composePhotos = [];
        state.composeMedia = [];
        clearComposeScan();
        state.parkOpen = false;
        state.composeOpen = false;
        clearSavedDraft();
        paintFlags();
        paintParkChip();
        paintTimeChip();
        paintMeetTimeChip();
        paintComposePhotos();
        paintSuggest();
        shrinkComposer();
        if (text) text.blur();
        pinMissingStops();
        syncDirVisibleFrame();
        scheduleShowPostedCard(post.id);
      } finally { state.saving = false; }
    }

    async function pull() {
      if (state.destroyed) return;
      await flushQueue();
      try {
        const days = await dspLoadNightEnds();
        if (!state.destroyed) state.nightEnds = days;
      } catch (e) { /* keep the Night End days already loaded */ }
      if (!api.pull) { paintSyncChip(); return; }
      let remote;
      try { remote = await api.pull(); } catch (e) { state.offline = true; paintSyncChip(); return; }
      if (state.destroyed || !remote) return;
      state.offline = !dspOnline();
      const today = todayIso();
      let mapped = remote.map(p => L.resyncForToday(dspCoerce(p), today));
      const over = overlayQueued(mapped, state.customers, state.meets);
      mapped = over.posts;
      mapped = keepLocalPosts(mapped);
      if (!state.importing) {
        state.customers = over.customers;
        state.meets = over.meets;
      }
      const surfaced = mapped.filter(p => {
        const old = remote.find(r => String(r.id || '') === p.id);
        return old && old.status === 'scheduled' && p.status !== 'scheduled';
      });
      if (api.pullDirectory) {
        try {
          const dir = await api.pullDirectory();
          if (dir && !state.destroyed) {
            if (!state.importing) {
              state.customers = (dir.customers || []).map(DspContacts.coerceCustomer);
              state.meets = (dir.meets || []).map(DspContacts.coerceMeet);
            }
            if (state.driverFix) refreshEtas();
          }
        } catch (e) { /* keep the cards already on screen */ }
      }
      if (state.primed && window.DspSync) {
        const found = DspSync.detectAlerts(state.posts, mapped, { skipIds: recentLocalIds(mapped) });
        if (found.length) {
          found.forEach(item => { state.alerts[item.id] = item.kind; });
          found.filter(item => item.kind === 'cancelled').forEach(item => {
            if (!mapped.some(p => p.id === item.id)) mapped.push(dspCoerce(item.post));
          });
          if (!state.alertsMuted) DspSync.playChime();
          const gone = found.filter(item => item.kind === 'cancelled').map(item => item.id);
          setTimeout(() => {
            found.forEach(item => { delete state.alerts[item.id]; });
            state.posts = state.posts.filter(p => gone.indexOf(p.id) < 0 || remote.some(r => String(r.id || '') === p.id));
            if (!state.paused && !state.editingId && !sheetLocked() && state.tab === 'feed') renderFeed({ force: true });
          }, 4200);
        }
      }
      state.primed = true;
      rememberCache();
      paintSyncChip();
      try {
        const templates = await dspLoadSmsTemplates();
        if (!state.destroyed) state.smsTemplates = templates;
      } catch (e) { /* keep the templates already on this phone */ }
      if (state.paused || state.editingId || sheetLocked()) {
        state.held = keepPending(mapped);
        return;
      }
      state.posts = keepPending(mapped);
      const active = document.activeElement;
      const typingDir = active && active.closest && active.closest('#dsp-panel, #dsp-sheet');
      if (state.tab === 'feed') renderFeed({ force: true });
      else if (!typingDir && !sheetLocked() && state.tab === 'map') paintMapPanel();
      else if (state.importing && state.tab === 'import') paintPanel();
      else if (!typingDir && !sheetLocked()) paintTabs();
      pinMissingStops();
      for (const p of surfaced) {
        try { if (state.storageOk) await queueOrSave('post', Object.assign({}, p, { updated_at: nowDate().toISOString() })); } catch (e) { /* it will try again */ }
      }
    }

    function tick() {
      if (state.destroyed) return;
      const parts = partsNow();
      const clock = document.getElementById('dsp-clock');
      if (clock) clock.textContent = L.clockShort(parts);
      if (state.lastIso && state.lastIso !== parts.iso) {
        state.pastDaysOpen = false;
        if (state.tab === 'feed' && !state.paused && !state.editingId && !sheetLocked()) renderFeed({ force: true });
        pull();
      }
      state.lastIso = parts.iso;
      stick();
    }

    async function adoptZone(zone) {
      if (state.destroyed || !zone) return;
      const changed = zone !== state.timeZone;
      state.timeZone = zone;
      const clock = document.getElementById('dsp-clock');
      if (clock) clock.title = zone;
      if (!changed) { tick(); return; }
      const today = todayIso();
      const surfaced = [];
      state.posts = state.posts.map(p => {
        const n = L.resyncForToday(p, today);
        if (n !== p && n.status !== p.status) surfaced.push(n);
        return n;
      });
      if (!state.paused && !state.editingId && !sheetLocked()) renderFeed({ force: true });
      tick();
      for (const p of surfaced) {
        try { if (state.storageOk && api.persist) await api.persist(Object.assign({}, p, { updated_at: nowDate().toISOString() })); } catch (e) { /* try again on the next pull */ }
      }
    }
    function startZoneWatch() {
      let stopped = false;
      let watchId = null;
      const fallback = () => { if (!stopped) adoptZone(L.resolveZone({ intlZone: readBrowserZone() })); };
      fallback();
      if (typeof navigator === 'undefined' || !navigator.geolocation || !navigator.geolocation.watchPosition) return () => { stopped = true; };
      try {
        watchId = navigator.geolocation.watchPosition(pos => {
          if (stopped || !pos || !pos.coords) return;
          // Use the fix only to name the zone. Do not keep the coordinates.
          const zone = L.resolveZone({ lat: pos.coords.latitude, lon: pos.coords.longitude, intlZone: readBrowserZone() });
          adoptZone(zone);
        }, fallback, { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 });
      } catch (e) { fallback(); }
      return () => {
        stopped = true;
        if (watchId != null && navigator.geolocation && navigator.geolocation.clearWatch) navigator.geolocation.clearWatch(watchId);
      };
    }

    paintNight();
    paintFlags();
    paintMeetTimeChip();
    paintSyncChip();
    bindTabs();
    paintTabs();
    renderFeed({ force: true });
    pinMissingStops();
    restoreDraft();
    if (!String(text.value || '').trim()) shrinkComposer();
    tick();
    state.stopZone = startZoneWatch();
    const clockEl = document.getElementById('dsp-clock');
    if (clockEl) clockEl.title = state.timeZone;
    state.clock = setInterval(tick, 1000);
    state.poll = setInterval(pull, 4000);
    state.meetClock = setInterval(() => {
      if (state.destroyed || state.tab !== 'feed') return;
      if (state.paused || state.editingId || sheetLocked()) return;
      renderFeed({ force: true });
    }, 60000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    state.onSuggestViewport = () => {
      if (state.destroyed) return;
      syncDirVisibleFrame();
      fitAddressSuggestLists({ reveal: false });
      syncFeedComposerPad();
      if (state.postedRevealId) showPostedCard(state.postedRevealId);
    };
    window.addEventListener('resize', state.onSuggestViewport);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', state.onSuggestViewport);
      window.visualViewport.addEventListener('scroll', state.onSuggestViewport);
    }
    syncDirVisibleFrame();
    function onVisible() {
      if (document.visibilityState === 'visible' && !state.destroyed) { tick(); pull(); }
    }
    function onOnline() { state.offline = false; flushQueue().then(() => pull()); }
    function onOffline() { state.offline = true; paintSyncChip(); }

    return {
      softRender() { renderFeed(); },
      pull,
      destroy() {
        saveDraft();
        clearCustomerSearch();
        state.destroyed = true;
        state.editingId = null;
        clearInterval(state.clock);
        clearInterval(state.poll);
        clearInterval(state.meetClock);
        clearTimeout(state.resumeTimer);
        clearTimeout(state.feedScrollProgrammaticTimer);
        cancelPostedReveal();
        if (state.stopZone) state.stopZone();
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
        if (state.onSuggestViewport) {
          window.removeEventListener('resize', state.onSuggestViewport);
          if (window.visualViewport) {
            window.visualViewport.removeEventListener('resize', state.onSuggestViewport);
            window.visualViewport.removeEventListener('scroll', state.onSuggestViewport);
          }
          state.onSuggestViewport = null;
        }
        document.removeEventListener('click', onClosePickDocClick);
        document.removeEventListener('click', onSuggestDocClick);
        document.removeEventListener('selectionchange', onSuggestSelect);
        document.removeEventListener('keydown', onClosePickKey);
        document.removeEventListener('click', onSheetCloseDoc, true);
        document.removeEventListener('click', onSheetBackdropDoc, true);
        document.removeEventListener('pointerup', onSheetClosePointerDoc, true);
        clearTimeout(state.sheetCloseFallback);
        if (state.onSheetResume) {
          window.removeEventListener('pageshow', state.onSheetResume);
          document.removeEventListener('visibilitychange', state.onSheetResume);
          state.onSheetResume = null;
        }
        closeClosePick({ keepPaused: true });
        closeSheet();
        closeLightbox();
        unmountEditPortal();
        unbindEditViewport();
        unlockPageScroll();
        clearDirVisibleFrame();
        dropLeaflet();
        stopLiveEtas();
        const row = document.getElementById('dsp-topclock');
        if (row) row.remove();
      },
      getOrder() { return feed.dataset.ids || ''; },
      getState() { return state; },
      tick,
      applyLiveFix,
      pause,
      refreshAuthor() {
        const name = dspCurrentAuthor();
        const id = dspCurrentAuthorId();
        if (name) state.me = name;
        if (id) state.meId = id;
        state.posts = (state.posts || []).map(p => dspStampAuthor(dspCoerce(p)));
        if (state.held) state.held = state.held.map(p => dspStampAuthor(dspCoerce(p)));
        if (state.tab === 'feed' && !state.editingId) renderFeed({ force: true });
      },
    };
  },
};
window.DspUI = DspUI;

let dspHandle = null;
function readBrowserZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }
  catch (e) { return ''; }
}

function dspTeardown() {
  document.body.classList.remove('dsp-on');
  document.body.classList.remove('dsp-park-open');
  document.body.classList.remove('dsp-dir');
  document.body.classList.remove('dsp-feed');
  document.body.classList.remove('dsp-edit-open');
  document.body.classList.remove('dsp-sheet-open');
  document.body.classList.remove('dsp-modal-lock');
  document.documentElement.classList.remove('dsp-modal-lock');
  document.body.style.top = '';
  const sheet = document.getElementById('dsp-sheet');
  if (sheet) sheet.remove();
  const editWrap = document.getElementById('dsp-edit-wrap');
  if (editWrap) editWrap.remove();
  const lightbox = document.getElementById('dsp-lightbox');
  if (lightbox) lightbox.remove();
  document.body.classList.remove('dsp-lightbox-open');
  if (dspHandle) { dspHandle.destroy(); dspHandle = null; }
  const row = document.getElementById('dsp-topclock');
  if (row) row.remove();
}
window.dspTeardown = dspTeardown;

// If the first home paint happened before this file loaded, draw it again so Dispatch and Access show up.
if (typeof S !== 'undefined' && S.user && typeof isHomeHash === 'function' && isHomeHash() && typeof viewHome === 'function') {
  viewHome();
}

function dspMountHandle(root, bag) {
  const storageOk = bag.storageOk !== false;
  dspHandle = window._dspHandle = DspUI.mount(root, {
    posts: bag.posts || [],
    customers: bag.customers || [],
    meets: bag.meets || [],
    smsTemplates: bag.smsTemplates || dspSmsTemplatesFallback(),
    nightEnds: bag.nightEnds || [],
    storageOk,
    tab: bag.tab || dspInitialTab(bag),
    night: document.body.classList.contains('night'),
    me: dspCurrentAuthor(),
    meId: dspCurrentAuthorId(),
  }, {
    persist: dspSave,
    remove: dspDelete,
    saveMedia: dspSaveMedia,
    loadMedia: dspLoadMedia,
    removeMedia: dspDeleteMedia,
    pull: storageOk ? async () => {
      if (!dspOnline()) throw new Error('offline');
      const rows = await dspLoad();
      await dspStripDonePhotos(rows);
      dspCacheWrite(rows, null, null);
      return rows;
    } : null,
    pullDirectory: storageOk ? async () => {
      if (!dspOnline()) throw new Error('offline');
      const customersNow = await dspLoadCustomers();
      const meetsNow = await dspEnsureMeetSeed(await dspLoadMeets(), true);
      dspCacheWrite(null, customersNow, meetsNow);
      return { customers: customersNow, meets: meetsNow };
    } : null,
    saveCustomer: dspSaveCustomer,
    saveMeet: dspSaveMeet,
    saveSmsTemplates: dspSaveSmsTemplates,
    removeCustomer: dspDeleteCustomer,
    removeMeet: dspDeleteMeet,
    now: () => (typeof window !== 'undefined' && window.__dspNow ? new Date(window.__dspNow) : new Date()),
  });
  return dspHandle;
}
async function dspRefreshMountedDispatch() {
  const handle = dspHandle;
  if (!handle || handle.getState().destroyed) return;
  try {
    if (handle.pull) await handle.pull();
  } catch (e) { /* keep the cached feed on screen */ }
  try {
    const nightEnds = await dspLoadNightEnds();
    if (dspHandle === handle && !handle.getState().destroyed) handle.getState().nightEnds = nightEnds;
  } catch (e) { /* Night End days can retry on the next pull */ }
}
async function viewDispatch(tabHint) {
  dspTeardown();
  document.body.classList.add('dsp-on');
  if (window.DspPush) DspPush.markDispatchSeenAndClear();
  if (typeof setHead === 'function') setHead('Dispatch');
  const root = document.getElementById('app');
  const tab = dspInitialTab({ tab: tabHint });
  if (typeof persistDispatchTab === 'function') persistDispatchTab(tab);
  const boot = dspReadBootCache();
  if (boot.hadCache) {
    dspMountHandle(root, {
      posts: boot.posts,
      customers: boot.customers,
      meets: boot.meets,
      smsTemplates: (window.DspSync && DspSync.readSmsTemplatesCache && DspSync.readSmsTemplatesCache()) || dspSmsTemplatesFallback(),
      nightEnds: [],
      storageOk: true,
      tab,
    });
    dspRefreshMountedDispatch();
    return;
  }
  root.innerHTML = '<p class="muted">Loading dispatch…</p>';
  let posts = [];
  let customers = [];
  let meets = [];
  let smsTemplates = dspSmsTemplatesFallback();
  let storageOk = true;
  try {
    if (!dspOnline()) throw new Error('offline');
    posts = await dspLoad();
    customers = await dspLoadCustomers();
    meets = await dspLoadMeets();
    meets = await dspEnsureMeetSeed(meets, true);
    smsTemplates = await dspLoadSmsTemplates();
    dspCacheWrite(posts, customers, meets);
  }
  catch (e) {
    const cached = dspReadBootCache();
    smsTemplates = dspSmsTemplatesFallback();
    if (cached.hadCache) {
      posts = cached.posts || [];
      customers = cached.customers || [];
      meets = cached.meets || [];
      storageOk = true;
    } else {
      storageOk = false;
      if (!DSP_MISS(e) && typeof fail === 'function' && dspOnline()) fail(e);
      meets = DspContacts.seedMeetSpots(meets, null).meets;
    }
  }
  let nightEnds = [];
  try { nightEnds = await dspLoadNightEnds(); } catch (e) { nightEnds = []; }
  const today = DspLogic.zoneParts(new Date(), DspLogic.resolveZone({ intlZone: readBrowserZone() })).iso;
  const surfaced = [];
  posts = posts.map(p => {
    const n = DspLogic.surfaceDue(p, today);
    if (n !== p && n.status !== p.status) surfaced.push(n);
    return n === p ? p : n;
  });
  if (storageOk) {
    for (const p of surfaced) {
      try { await dspSave(Object.assign({}, p, { updated_at: new Date().toISOString() })); } catch (e) { /* still show it as open */ }
    }
    await dspStripDonePhotos(posts);
  }
  dspMountHandle(root, {
    posts,
    customers,
    meets,
    smsTemplates,
    nightEnds,
    storageOk,
    tab,
  });
}
