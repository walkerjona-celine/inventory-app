/* Dispatch feed and section access (phase 1).
   Posts and roles live in app_settings (key dsp:<id> and access:role:<email>), the same
   store Accounts already uses, so this works on the current Supabase project with no new table.
   Nothing here writes a base location, a GPS point, or a trail of stops. */

const DSP_MISS = e => /app_settings|schema cache|does not exist|PGRST20/i.test((e && e.message) || '');
function dspEsc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function dspToast(msg) { if (typeof toast === 'function') toast(msg); }
function dspMoney(n) {
  const v = DspLogic.r2(n);
  const sign = v < 0 ? '-' : '';
  return sign + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function applyNight(on) {
  document.body.classList.toggle('night', !!on);
  try { localStorage.setItem('depot.night', on ? '1' : '0'); } catch (e) { /* keep the toggle for this page */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', on ? '#000000' : '#1f3a5f');
}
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
    </div>`;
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

function dspCoerce(p) {
  const b = DspLogic.blankPost('');
  if (!p || typeof p !== 'object') return b;
  Object.keys(b).forEach(k => { if (p[k] !== undefined && p[k] !== null) b[k] = p[k]; });
  b.id = String(p.id || '');
  b.text = String(p.text || '');
  b.status = ['open', 'progress', 'circle', 'done', 'scheduled'].indexOf(p.status) >= 0 ? p.status : 'open';
  b.rush = !!p.rush;
  b.rush_manual = !!p.rush_manual;
  b.first_time = !!p.first_time;
  b.first_manual = !!p.first_manual;
  b.schedule_manual = !!p.schedule_manual;
  b.circle_count = Number(p.circle_count || 0);
  b.scheduled_for = p.scheduled_for || '';
  b.created_at = p.created_at || '';
  b.updated_at = p.updated_at || p.created_at || '';
  b.completed_at = p.completed_at || '';
  b.circle_at = p.circle_at || '';
  b.by = p.by || '';
  b.by_id = p.by_id || '';
  b.done_via = p.done_via || '';
  b.surfaced_on = p.surfaced_on || '';
  return b;
}
async function dspLoad() {
  const rows = await q(sb.from('app_settings').select('key,value').like('key', 'dsp:%').limit(1000));
  const posts = [];
  (rows || []).forEach(r => {
    if (!String(r.key || '').startsWith('dsp:')) return;
    let v; try { v = JSON.parse(r.value); } catch (e) { return; }
    const post = dspCoerce(v);
    if (!post.id) post.id = String(r.key).slice(4);
    posts.push(post);
  });
  return posts;
}
async function dspSave(post) {
  await q(sb.from('app_settings').upsert({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: new Date().toISOString() }));
}
async function dspDelete(id) {
  await q(sb.from('app_settings').delete().eq('key', 'dsp:' + id));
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
      composeRush: false,
      composeFirst: false,
      composePark: '',
      parkOpen: false,
      saving: false,
      destroyed: false,
      dirty: false,
      held: null,
      didScroll: false,
      lastIso: '',
      timeZone: L.resolveZone({ intlZone: readBrowserZone() }),
      clock: null,
      poll: null,
      resumeTimer: null,
      stopZone: null,
    };
    root.innerHTML = `<div class="dsp-head" id="dsp-head">
        <div class="dsp-pocket" id="dsp-pocket"></div>
        <button type="button" class="dsp-jump" id="dsp-jump">Open stops</button>
      </div>
      <p class="dsp-hint">Paste anything. Finished posts stay up top. Open posts stay down here and sort by priority. Sorting pauses while you type.</p>
      ${state.storageOk ? '' : '<p class="card">Dispatch can\'t save yet because the settings store is missing. The rest of Depot is unchanged.</p>'}
      <div id="dsp-feed"></div>
      <div class="dsp-compose" id="dsp-compose">
        <textarea id="dsp-text" rows="3" placeholder="Paste or type anything" autocomplete="off" autocapitalize="sentences" enterkeyhint="send"></textarea>
        <div class="dsp-compose-flags">
          <button type="button" class="chip" id="dsp-rush">Rush</button>
          <button type="button" class="chip" id="dsp-first">First-time</button>
          <button type="button" class="chip" id="dsp-park">Park</button>
          <button type="button" class="chip" id="dsp-paste">Paste</button>
        </div>
        <div id="dsp-parkbox" class="dsp-parkbox" hidden></div>
        <button type="button" class="dsp-post" id="dsp-post">Post</button>
      </div>`;
    let topClock = document.getElementById('dsp-topclock');
    if (!topClock) {
      topClock = document.createElement('div');
      topClock.id = 'dsp-topclock';
      topClock.className = 'dsp-topclock';
      topClock.innerHTML = '<span id="dsp-clock" title="Local time"></span><button type="button" class="dsp-night" id="dsp-night" aria-pressed="false">Night</button>';
      const header = document.getElementById('top');
      if (header) header.appendChild(topClock);
    }
    const feed = root.querySelector('#dsp-feed');
    const text = root.querySelector('#dsp-text');

    function nowDate() { return (api.now ? api.now() : new Date()); }
    function partsNow(date) { return L.zoneParts(date || nowDate(), state.timeZone); }
    function todayIso() { return partsNow().iso; }
    function stick() {
      const top = document.getElementById('top');
      const head = root.querySelector('.dsp-head');
      if (top && head) head.style.top = top.offsetHeight + 'px';
    }
    function paintNight() {
      const btn = document.getElementById('dsp-night');
      if (!btn) return;
      btn.textContent = state.night ? 'Day' : 'Night';
      btn.setAttribute('aria-pressed', state.night ? 'true' : 'false');
    }
    function paintPocket(posts) {
      const tally = L.pocketToday(posts || state.posts, todayIso(), state.timeZone);
      const el = root.querySelector('#dsp-pocket');
      if (!el) return;
      el.innerHTML = `<div><span>Pocket</span><strong>${dspMoney(tally.pocket)}</strong></div>
        <div><span>E-transfer</span><strong>${dspMoney(tally.etransfer)}</strong></div>
        <p class="dsp-pocket-sub">Cash ${dspMoney(tally.cash)} − expenses ${dspMoney(tally.expense)}</p>`;
    }
    function paintFlags() {
      root.querySelector('#dsp-rush').classList.toggle('on', state.composeRush);
      root.querySelector('#dsp-first').classList.toggle('on', state.composeFirst);
      root.querySelector('#dsp-park').classList.toggle('on', state.parkOpen || !!state.composePark);
    }
    function paintParkBox() {
      const box = root.querySelector('#dsp-parkbox');
      box.hidden = !state.parkOpen;
      document.body.classList.toggle('dsp-park-open', state.parkOpen);
      if (!state.parkOpen) return;
      const today = todayIso();
      let html = '';
      for (let i = 1; i <= 7; i++) {
        const iso = L.addDays(today, i);
        const label = i === 1 ? 'Tomorrow' : L.dayLabel(iso, today);
        html += `<button type="button" class="chip${state.composePark === iso ? ' on' : ''}" data-park="${iso}">${dspEsc(label)}</button>`;
      }
      html += `<input type="date" id="dsp-date" value="${state.composePark || ''}" aria-label="Park until">`;
      html += `<button type="button" class="chip" id="dsp-park-clear">Today's queue</button>`;
      box.innerHTML = html;
      box.querySelectorAll('[data-park]').forEach(btn => btn.onclick = () => {
        state.composePark = state.composePark === btn.dataset.park ? '' : btn.dataset.park;
        paintParkBox();
        paintFlags();
      });
      const date = box.querySelector('#dsp-date');
      date.onchange = () => { state.composePark = date.value || ''; paintFlags(); paintParkBox(); };
      box.querySelector('#dsp-park-clear').onclick = () => { state.composePark = ''; paintFlags(); paintParkBox(); };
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
        const typing = active && (active.id === 'dsp-text' || (active.closest && active.closest('#dsp-feed textarea, #dsp-feed input, #dsp-compose textarea, #dsp-compose input')));
        if (typing || state.editingId) return;
        state.paused = false;
        state.frozenIds = null;
        if (state.held) { state.posts = state.held; state.held = null; }
        renderFeed({ force: true });
        paintPocket();
      }, 400);
    }
    function cardHtml(post) {
      const band = L.bandOf(post);
      const parts = post.created_at ? L.zoneParts(post.created_at, state.timeZone) : null;
      const when = parts ? L.formatMin(parts.hour * 60 + parts.minute) : '';
      const notes = band === 'active' ? L.rankNotes(post, partsNow()) : [];
      const flags = [];
      if (post.rush) flags.push('<span class="dsp-badge rush">Rush</span>');
      if (post.first_time) flags.push('<span class="dsp-badge new">New</span>');
      if (post.status === 'progress') flags.push('<span class="dsp-badge prog">In progress</span>');
      let banner = '';
      if (band === 'circle') banner = `<p class="dsp-banner-line">${dspEsc(circleLine(post))}</p>`;
      if (band === 'scheduled') banner = `<p class="dsp-banner-line">Parked for ${dspEsc(L.dayLabel(post.scheduled_for, todayIso()))}</p>`;
      const editing = state.editingId === post.id;
      const body = editing
        ? `<textarea class="dsp-edit" rows="5" aria-label="Edit post"></textarea>
           <div class="dsp-actions">
             <button type="button" class="go-save" data-act="save">Save</button>
             <button type="button" class="go-quiet" data-act="cancel">Cancel</button>
             <button type="button" class="go-quiet danger" data-act="del">Delete</button>
           </div>`
        : `<pre class="dsp-text">${dspEsc(post.text)}</pre>
           ${notes.length ? `<p class="dsp-notes">${dspEsc(notes.join(' · '))}</p>` : ''}
           <p class="dsp-meta">${dspEsc(post.by || '')}${post.by && when ? ' · ' : ''}${dspEsc(when)}</p>
           ${actionsHtml(post, band)}
           ${state.parkingId === post.id ? parkPanel(post) : ''}`;
      return `<article class="dsp-card ${band}${post.rush ? ' rush' : ''}${post.first_time ? ' first' : ''}${post.status === 'progress' ? ' progress' : ''}" data-id="${dspEsc(post.id)}" data-band="${band}">
        ${banner}
        <div class="dsp-card-top">${flags.join('')}<span class="dsp-when">${dspEsc(when)}</span></div>
        ${body}
      </article>`;
    }
    function circleLine(post) {
      const n = Number(post.circle_count || 0);
      const tries = n <= 1 ? '1 try' : n + ' tries';
      if (!post.circle_at) return 'No answer · ' + tries;
      const p = L.zoneParts(post.circle_at, state.timeZone);
      return 'No answer · ' + L.formatMin(p.hour * 60 + p.minute) + ' · ' + tries;
    }
    function actionsHtml(post, band) {
      const copy = '<button type="button" data-act="copy">Copy</button>';
      const edit = '<button type="button" data-act="edit">Edit</button>';
      if (band === 'done') {
        return `<div class="dsp-actions">${copy}<button type="button" data-act="reopen">Reopen</button>${edit}</div>`;
      }
      if (band === 'circle') {
        return `<div class="dsp-actions"><button type="button" class="go-resume" data-act="resume">Resume</button><button type="button" class="go-done" data-act="delivered">Delivered</button>${copy}${edit}</div>`;
      }
      if (band === 'scheduled') {
        return `<div class="dsp-actions"><button type="button" data-act="unpark">Today's queue</button><button type="button" data-act="park">Change date</button><button type="button" class="go-done" data-act="delivered">Delivered</button>${copy}${edit}</div>`;
      }
      return `<div class="dsp-actions">
        <button type="button" data-act="rush" class="${post.rush ? 'on' : ''}">Rush</button>
        <button type="button" data-act="first" class="${post.first_time ? 'on' : ''}">First-time</button>
        <button type="button" data-act="progress" class="${post.status === 'progress' ? 'on' : ''}">In progress</button>
        <button type="button" data-act="park">Park</button>
        <button type="button" class="go-circle" data-act="circle">No answer</button>
        <button type="button" class="go-done" data-act="delivered">Delivered</button>
        ${copy}${edit}
      </div>`;
    }
    function parkPanel(post) {
      const today = todayIso();
      let html = '<div class="dsp-parkbox">';
      for (let i = 1; i <= 7; i++) {
        const iso = L.addDays(today, i);
        const label = i === 1 ? 'Tomorrow' : L.dayLabel(iso, today);
        html += `<button type="button" class="chip${post.scheduled_for === iso ? ' on' : ''}" data-act="park-day" data-iso="${iso}">${dspEsc(label)}</button>`;
      }
      html += `<input type="date" class="dsp-park-date" value="${post.scheduled_for || ''}" aria-label="Park until">`;
      html += '<button type="button" class="chip" data-act="unpark">Today\'s queue</button></div>';
      return html;
    }
    function reveal(el) {
      if (!el) return;
      const compose = root.querySelector('.dsp-compose');
      const head = root.querySelector('.dsp-head');
      const topLimit = (head ? head.getBoundingClientRect().bottom : 0) + 8;
      const bottomLimit = (compose ? compose.getBoundingClientRect().top : window.innerHeight) - 8;
      const r = el.getBoundingClientRect();
      if (r.bottom > bottomLimit) window.scrollBy(0, r.bottom - bottomLimit);
      else if (r.top < topLimit) window.scrollBy(0, r.top - topLimit);
    }
    function renderFeed(opts) {
      opts = opts || {};
      if (state.destroyed) return;
      if (!opts.force && (state.paused || state.editingId)) { state.dirty = true; return; }
      const now = partsNow();
      const frozen = opts.keepFrozen ? state.frozenIds : null;
      const ordered = L.orderPosts(state.posts, now, frozen);
      const y = window.scrollY;
      const sections = [
        ['done', 'Done', 'dsp-done', ''],
        ['scheduled', 'Scheduled', 'dsp-scheduled', ''],
        ['circle', 'No answer', 'dsp-circle', ''],
        ['active', 'Open', 'dsp-active', '<p class="muted dsp-empty">Nothing open right now.</p>'],
      ];
      feed.innerHTML = sections.map(([band, title, id, empty]) => {
        const items = ordered.filter(p => L.bandOf(p) === band);
        if (!items.length && !empty) return '';
        return `<h2 class="dsp-sec" id="${id}">${title}${items.length ? ' <span class="dsp-count">' + items.length + '</span>' : ''}</h2>` + (items.length ? items.map(cardHtml).join('') : empty);
      }).join('');
      feed.dataset.ids = ordered.map(p => p.id).join(',');
      if (state.editingId) {
        const ta = feed.querySelector('textarea.dsp-edit');
        const post = state.posts.find(p => p.id === state.editingId);
        if (ta && post) {
          ta.value = post.text;
          ta.addEventListener('focus', pause);
          ta.addEventListener('input', pause);
          ta.addEventListener('blur', resumeSoon);
          if (opts.focusEdit) ta.focus();
        }
      }
      window.scrollTo(0, y);
      if (!state.didScroll) {
        state.didScroll = true;
        const el = document.getElementById('dsp-active');
        if (el) el.scrollIntoView({ block: 'start' });
      }
      stick();
    }
    async function commit(post) {
      const prev = state.posts.map(p => Object.assign({}, p));
      const idx = state.posts.findIndex(p => p.id === post.id);
      if (idx >= 0) state.posts[idx] = post;
      else state.posts.push(post);
      renderFeed({ force: true });
      paintPocket();
      reveal(feed.querySelector('[data-id="' + String(post.id).replace(/"/g, '') + '"]'));
      if (!state.storageOk) { dspToast('Showing it here only. Dispatch storage is not ready.'); return; }
      try { await api.persist(post); }
      catch (e) {
        state.posts = prev;
        renderFeed({ force: true });
        paintPocket();
        dspToast('Could not save that post.');
      }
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
        renderFeed({ force: true, keepFrozen: true, focusEdit: true });
        return;
      }
      if (act === 'cancel') { state.editingId = null; state.paused = false; state.frozenIds = null; renderFeed({ force: true }); return; }
      if (act === 'save') {
        const ta = feed.querySelector('textarea.dsp-edit');
        const now = nowDate().toISOString();
        let next = Object.assign({}, post, { text: ta ? ta.value : post.text, updated_at: now });
        if (next.done_via === 'reopened') next.done_via = '';
        next = L.applyText(next, todayIso());
        state.editingId = null;
        state.paused = false;
        state.frozenIds = null;
        await commit(next);
        return;
      }
      if (act === 'del') {
        if (!confirm('Delete this post?')) return;
        const prev = state.posts.map(p => Object.assign({}, p));
        state.posts = state.posts.filter(p => p.id !== id);
        state.editingId = null;
        state.paused = false;
        state.frozenIds = null;
        renderFeed({ force: true });
        paintPocket();
        if (!state.storageOk) return;
        try { await api.remove(id); dspToast('Deleted'); }
        catch (e) { state.posts = prev; renderFeed({ force: true }); dspToast('Could not delete that post.'); }
        return;
      }
      if (act === 'park') { state.parkingId = state.parkingId === id ? null : id; renderFeed({ force: true }); return; }
      const nowIso = nowDate().toISOString();
      let next = post;
      if (act === 'park-day' || act === 'unpark') next = L.parkPost(post, act === 'unpark' ? '' : extra, todayIso(), nowIso);
      else next = L.setStatus(post, act, nowIso);
      state.paused = false;
      state.frozenIds = null;
      state.parkingId = null;
      await commit(next);
    }
    async function copyText(value) {
      try { await navigator.clipboard.writeText(value); dspToast('Copied'); }
      catch (e) { dspToast('Select the text and copy it.'); }
    }
    feed.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn || !feed.contains(btn)) return;
      const card = btn.closest('[data-id]');
      if (!card) return;
      onAct(card.dataset.id, btn.dataset.act, btn.dataset.iso || '');
    });
    feed.addEventListener('change', e => {
      if (!e.target.classList || !e.target.classList.contains('dsp-park-date')) return;
      const card = e.target.closest('[data-id]');
      if (!card) return;
      onAct(card.dataset.id, 'park-day', e.target.value || '');
    });

    text.addEventListener('focus', pause);
    text.addEventListener('input', pause);
    text.addEventListener('blur', resumeSoon);
    text.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); postNow(); }
    });
    root.querySelector('#dsp-rush').onclick = () => { state.composeRush = !state.composeRush; paintFlags(); };
    root.querySelector('#dsp-first').onclick = () => { state.composeFirst = !state.composeFirst; paintFlags(); };
    root.querySelector('#dsp-park').onclick = () => { state.parkOpen = !state.parkOpen; paintParkBox(); paintFlags(); };
    root.querySelector('#dsp-paste').onclick = async () => {
      try {
        const clip = await navigator.clipboard.readText();
        const start = text.selectionStart || 0;
        const end = text.selectionEnd || 0;
        text.value = text.value.slice(0, start) + clip + text.value.slice(end);
        text.focus();
        pause();
      } catch (e) { text.focus(); dspToast('Tap the box and paste.'); }
    };
    root.querySelector('#dsp-post').onclick = () => postNow();
    root.querySelector('#dsp-jump').onclick = () => {
      const el = document.getElementById('dsp-active');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const nightBtn = document.getElementById('dsp-night');
    if (nightBtn) nightBtn.onclick = () => {
      state.night = !state.night;
      applyNight(state.night);
      if (api.setNight) api.setNight(state.night);
      paintNight();
    };

    async function postNow() {
      if (state.saving) return;
      const value = text.value;
      if (!String(value).trim()) { dspToast('Type or paste a post first.'); return; }
      state.saving = true;
      const now = nowDate();
      const iso = now.toISOString();
      let post = Object.assign(L.blankPost(value), {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        text: value,
        created_at: iso,
        updated_at: iso,
        by: state.me,
        by_id: state.meId,
        rush: state.composeRush,
        rush_manual: state.composeRush,
        first_time: state.composeFirst,
        first_manual: state.composeFirst,
        scheduled_for: state.composePark || '',
        schedule_manual: !!state.composePark,
      });
      post = L.applyText(post, partsNow(now).iso);
      state.paused = false;
      state.frozenIds = null;
      state.editingId = null;
      try {
        await commit(post);
        text.value = '';
        state.composeRush = false;
        state.composeFirst = false;
        state.composePark = '';
        state.parkOpen = false;
        paintFlags();
        paintParkBox();
      } finally { state.saving = false; }
    }

    async function pull() {
      if (!api.pull || state.destroyed) return;
      let remote;
      try { remote = await api.pull(); } catch (e) { return; }
      if (state.destroyed || !remote) return;
      const today = todayIso();
      const mapped = remote.map(p => L.resyncForToday(dspCoerce(p), today));
      const surfaced = mapped.filter(p => {
        const old = remote.find(r => String(r.id || '') === p.id);
        return old && old.status === 'scheduled' && p.status !== 'scheduled';
      });
      if (state.paused || state.editingId) {
        state.held = mapped;
        paintPocket(mapped);
        return;
      }
      state.posts = mapped;
      renderFeed({ force: true });
      paintPocket();
      for (const p of surfaced) {
        try { if (state.storageOk) await api.persist(Object.assign({}, p, { updated_at: nowDate().toISOString() })); } catch (e) { /* it will try again */ }
      }
    }

    function tick() {
      if (state.destroyed) return;
      const parts = partsNow();
      const clock = document.getElementById('dsp-clock');
      if (clock) {
        const label = L.clockLabel(parts);
        const cut = label.indexOf(' · ');
        let date = clock.querySelector('.d');
        let time = clock.querySelector('.t');
        if (!date || !time) {
          clock.textContent = '';
          date = document.createElement('span');
          date.className = 'd';
          time = document.createElement('span');
          time.className = 't';
          const sep = document.createElement('span');
          sep.className = 'sep';
          sep.textContent = ' · ';
          clock.append(date, sep, time);
        }
        date.textContent = cut < 0 ? label : label.slice(0, cut);
        time.textContent = cut < 0 ? '' : label.slice(cut + 3);
      }
      if (state.lastIso && state.lastIso !== parts.iso) pull();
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
      if (!state.paused && !state.editingId) renderFeed({ force: true });
      paintPocket();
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
    paintPocket();
    renderFeed({ force: true });
    tick();
    state.stopZone = startZoneWatch();
    const clockEl = document.getElementById('dsp-clock');
    if (clockEl) clockEl.title = state.timeZone;
    state.clock = setInterval(tick, 1000);
    if (api.pull) state.poll = setInterval(pull, 4000);
    document.addEventListener('visibilitychange', onVisible);
    function onVisible() {
      if (document.visibilityState === 'visible' && !state.destroyed) { tick(); pull(); }
    }

    return {
      softRender() { renderFeed(); },
      destroy() {
        state.destroyed = true;
        clearInterval(state.clock);
        clearInterval(state.poll);
        clearTimeout(state.resumeTimer);
        if (state.stopZone) state.stopZone();
        document.removeEventListener('visibilitychange', onVisible);
        const row = document.getElementById('dsp-topclock');
        if (row) row.remove();
      },
      getOrder() { return feed.dataset.ids || ''; },
      getState() { return state; },
      pause,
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
  if (dspHandle) { dspHandle.destroy(); dspHandle = null; }
  const row = document.getElementById('dsp-topclock');
  if (row) row.remove();
}
window.dspTeardown = dspTeardown;

// If the first home paint happened before this file loaded, draw it again so Dispatch and Access show up.
if (typeof S !== 'undefined' && S.user && typeof isHomeHash === 'function' && isHomeHash() && typeof viewHome === 'function') {
  viewHome();
}

async function viewDispatch() {
  dspTeardown();
  document.body.classList.add('dsp-on');
  if (typeof setHead === 'function') setHead('Dispatch');
  const root = document.getElementById('app');
  root.innerHTML = '<p class="muted">Loading dispatch…</p>';
  let posts = [];
  let storageOk = true;
  try { posts = await dspLoad(); }
  catch (e) {
    storageOk = false;
    if (!DSP_MISS(e) && typeof fail === 'function') fail(e);
  }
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
  }
  dspHandle = window._dspHandle = DspUI.mount(root, {
    posts,
    storageOk,
    night: document.body.classList.contains('night'),
    me: (typeof S !== 'undefined' && S.name) || '',
    meId: (typeof S !== 'undefined' && S.user && S.user.id) || '',
  }, {
    persist: dspSave,
    remove: dspDelete,
    pull: storageOk ? dspLoad : null,
    now: () => new Date(),
  });
}
