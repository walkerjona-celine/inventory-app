/* People Who Owe bulletin board. Open posts live in app_settings under pwo:<id>
   so the app and external automation can read, add, edit, and delete them.
   Deleting a post removes the key. There is no paid-history ledger. */
(function (root) {
  const PREFIX = 'pwo:';
  const LIKE = 'pwo:%';
  const OUTCOME = 'Delivered / Owes';

  function trimText(text) { return String(text == null ? '' : text).replace(/\r/g, '').trim(); }
  function isEmptyText(text) { return !trimText(text); }
  function key(id) { return PREFIX + String(id || ''); }
  function likePattern() { return LIKE; }
  function idFromKey(k) {
    const s = String(k || '');
    return s.indexOf(PREFIX) === 0 ? s.slice(PREFIX.length) : '';
  }
  function isPostKey(k) {
    const id = idFromKey(k);
    return !!id && id.indexOf(':') < 0;
  }
  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function nowIso() { return new Date().toISOString(); }

  function parse(value, fallbackId) {
    if (value == null || value === '') return null;
    let obj = value;
    if (typeof value === 'string') {
      const raw = value.trim();
      if (!raw) return null;
      try { obj = JSON.parse(raw); }
      catch (e) {
        const text = trimText(raw);
        return text ? blankPost(fallbackId, text) : null;
      }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const text = trimText(obj.text);
    if (!text) return null;
    const id = String(obj.id || fallbackId || '').trim();
    if (!id) return null;
    const rec = {
      id: id,
      text: text,
      created_at: obj.created_at ? String(obj.created_at) : '',
      updated_at: obj.updated_at ? String(obj.updated_at) : (obj.created_at ? String(obj.created_at) : ''),
    };
    if (obj.dispatch_id) rec.dispatch_id = String(obj.dispatch_id);
    return rec;
  }

  function blankPost(id, text, extra) {
    const stamp = (extra && extra.created_at) || nowIso();
    const rec = {
      id: String(id || newId()),
      text: trimText(text),
      created_at: stamp,
      updated_at: (extra && extra.updated_at) || stamp,
    };
    if (extra && extra.dispatch_id) rec.dispatch_id = String(extra.dispatch_id);
    return rec;
  }

  function serialize(rec) {
    const row = {
      id: String((rec && rec.id) || ''),
      text: trimText(rec && rec.text),
      created_at: (rec && rec.created_at) || '',
      updated_at: (rec && rec.updated_at) || '',
    };
    if (rec && rec.dispatch_id) row.dispatch_id = String(rec.dispatch_id);
    return JSON.stringify(row);
  }

  function indexRows(rows) {
    const out = [];
    (rows || []).forEach(r => {
      if (!isPostKey(r && r.key)) return;
      const rec = parse(r && r.value, idFromKey(r.key));
      if (rec) out.push(rec);
    });
    return sortPosts(out);
  }

  function sortPosts(posts) {
    return (posts || []).slice().sort((a, b) => {
      const tb = String((b && b.created_at) || '');
      const ta = String((a && a.created_at) || '');
      if (tb !== ta) return tb < ta ? -1 : 1;
      return String((b && b.id) || '').localeCompare(String((a && a.id) || ''));
    });
  }

  function findByDispatchId(posts, dispatchId) {
    const id = String(dispatchId || '');
    if (!id) return null;
    return (posts || []).find(p => p && String(p.dispatch_id || '') === id) || null;
  }

  function matchesQuery(post, query) {
    const q = trimText(query).toLowerCase();
    if (!q) return true;
    return trimText(post && post.text).toLowerCase().indexOf(q) >= 0;
  }

  function filterPosts(posts, query) {
    return sortPosts(posts).filter(p => matchesQuery(p, query));
  }

  function formatDay(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function isPhoneOnlyLine(line) {
    const raw = String(line || '').trim();
    if (!raw) return false;
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 11 && digits.charAt(0) === '1') return raw.replace(/[0-9]/g, '').length <= 6;
    return digits.length === 10 && /^[\d\s().+\-]+$/.test(raw);
  }

  function resolveName(text, customers) {
    const C = root.DspContacts;
    if (C && C.resolvePostCustomer) {
      const hit = C.resolvePostCustomer(text, customers || []);
      if (hit && hit.name) return hit.name;
    }
    const first = trimText(text).split('\n')[0] || '';
    return first;
  }

  function bodyLines(text, name) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(s => s.trim()).filter(Boolean);
    const nameLc = trimText(name).toLowerCase();
    const out = [];
    lines.forEach((line, idx) => {
      if (isPhoneOnlyLine(line)) return;
      if (idx === 0 && nameLc && line.toLowerCase() === nameLc) return;
      if (idx === 0 && nameLc && line.toLowerCase().indexOf(nameLc) === 0 && line.length <= nameLc.length + 2) return;
      if (line === OUTCOME) return;
      out.push(line);
    });
    return out;
  }

  function formatFromDispatch(post, customers, whenIso) {
    const text = trimText(post && post.text);
    const name = resolveName(text, customers) || 'Unknown';
    const day = formatDay((post && (post.completed_at || post.updated_at || post.created_at)) || whenIso || nowIso());
    const lines = [name];
    if (day) lines.push(day);
    bodyLines(text, name).forEach(line => lines.push(line));
    lines.push(OUTCOME);
    return lines.join('\n');
  }

  function buildFromDispatch(post, customers, whenIso) {
    const stamp = whenIso || (post && (post.completed_at || post.updated_at)) || nowIso();
    return blankPost(newId(), formatFromDispatch(post, customers, stamp), {
      created_at: stamp,
      updated_at: stamp,
      dispatch_id: post && post.id,
    });
  }

  function missingTable(e) {
    return /app_settings|schema cache|does not exist|PGRST20/i.test((e && e.message) || '');
  }

  async function loadAll() {
    if (typeof q !== 'function' || typeof sb === 'undefined') return [];
    const rows = await q(sb.from('app_settings').select('key,value').like('key', LIKE).limit(5000));
    return indexRows(rows);
  }

  async function save(rec) {
    if (!rec || !rec.id || isEmptyText(rec.text)) throw new Error('empty');
    const row = parse(rec, rec.id);
    await q(sb.from('app_settings').upsert({
      key: key(row.id),
      value: serialize(row),
      updated_at: row.updated_at || nowIso(),
    }));
    return row;
  }

  async function remove(id) {
    if (!id) return;
    await q(sb.from('app_settings').delete().eq('key', key(id)));
  }

  async function ensureFromDispatch(post, customers) {
    if (!post || !post.id) return null;
    if (String(post.outcome || '') !== OUTCOME) return null;
    const existing = findByDispatchId(await loadAll(), post.id);
    if (existing) return existing;
    const rec = buildFromDispatch(post, customers);
    await save(rec);
    return rec;
  }

  async function loadCustomers() {
    const C = root.DspContacts;
    const coerce = C && C.coerceCustomer ? C.coerceCustomer : (v => v);
    try {
      const rows = await q(sb.from('app_settings').select('key,value').like('key', 'dsp:cust:%').limit(5000));
      const out = [];
      (rows || []).forEach(r => {
        if (String(r.key || '').indexOf('dsp:cust:') !== 0) return;
        let v; try { v = JSON.parse(r.value); } catch (e) { return; }
        const item = coerce(v);
        if (!item.id) item.id = String(r.key).slice(9);
        out.push(item);
      });
      return out;
    } catch (e) {
      const cached = root.DspSync && DspSync.readCache ? DspSync.readCache() : null;
      return (cached && cached.customers) || [];
    }
  }

  function escHtml(s) {
    if (typeof esc === 'function') return esc(s);
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function phoneIconsHtml(post, customers) {
    if (root.DspDir && DspDir.cardPhoneIconsHtml) return DspDir.cardPhoneIconsHtml(post, customers);
    return '';
  }

  function collectPhones(post, customers) {
    if (root.DspDir && DspDir.collectPostPhones) return DspDir.collectPostPhones(post, customers).map(p => p.digits);
    return [];
  }

  const ui = {
    posts: [],
    customers: [],
    query: '',
    adding: false,
    editingId: '',
    draft: '',
  };

  function visiblePosts() {
    return filterPosts(ui.posts, ui.query);
  }

  function cardHtml(post) {
    const editing = ui.editingId === post.id;
    const fake = { id: post.id, text: post.text };
    const phones = collectPhones(fake, ui.customers);
    const icons = phones.length ? phoneIconsHtml(fake, ui.customers) : '';
    const body = editing
      ? `<textarea class="pwo-edit" data-pwo-edit="${escHtml(post.id)}" rows="7">${escHtml(ui.draft)}</textarea>
         <div class="pwo-acts">
           <button type="button" class="chip on" data-pwo-save="${escHtml(post.id)}">Save</button>
           <button type="button" class="chip" data-pwo-cancel>Cancel</button>
         </div>`
      : `${icons}<pre class="pwo-text">${escHtml(post.text)}</pre>
         <div class="pwo-acts">
           <button type="button" class="chip" data-pwo-edit-btn="${escHtml(post.id)}">Edit</button>
           <button type="button" class="chip pwo-del" data-pwo-del="${escHtml(post.id)}">Delete</button>
         </div>`;
    return `<article class="pwo-card${phones.length ? ' has-phone' : ''}${editing ? ' editing' : ''}" data-pwo-id="${escHtml(post.id)}">${body}</article>`;
  }

  function paintBoard() {
    const app = document.getElementById('app');
    if (!app) return;
    const posts = visiblePosts();
    const addBox = ui.adding
      ? `<div class="pwo-compose card">
           <textarea id="pwo-new" class="pwo-edit" rows="7" placeholder="Name, date, products, amount, note">${escHtml(ui.draft)}</textarea>
           <div class="pwo-acts">
             <button type="button" class="chip on" id="pwo-add-save">Save</button>
             <button type="button" class="chip" id="pwo-add-cancel">Cancel</button>
           </div>
         </div>`
      : '';
    app.innerHTML = `
      <div class="pwo-toolbar">
        <input type="text" id="pwo-search" class="pwo-search" placeholder="Search" value="${escHtml(ui.query)}" aria-label="Search People Who Owe">
        <button type="button" class="chip on" id="pwo-add">+ Add</button>
      </div>
      ${addBox}
      <p class="muted pwo-count">${posts.length} open post${posts.length === 1 ? '' : 's'}</p>
      ${posts.length ? posts.map(cardHtml).join('') : `<p class="card muted">${ui.query ? 'No matching posts.' : 'No open posts.'}</p>`}`;
    bindBoard();
    const focus = ui.adding ? document.getElementById('pwo-new') : (ui.editingId ? app.querySelector('.pwo-edit') : null);
    if (focus) { focus.focus(); focus.setSelectionRange(focus.value.length, focus.value.length); }
  }

  function startPhone(digits, act) {
    const n = String(digits || '').replace(/\D/g, '');
    const ten = n.length === 11 && n.charAt(0) === '1' ? n.slice(1) : n;
    if (ten.length !== 10) return;
    window.location.href = (act === 'call' ? 'tel:' : 'sms:') + ten;
  }

  function bindBoard() {
    const app = document.getElementById('app');
    if (!app) return;
    const search = document.getElementById('pwo-search');
    if (search) {
      search.oninput = () => {
        ui.query = search.value;
        const keep = search.selectionStart;
        paintBoard();
        const again = document.getElementById('pwo-search');
        if (again) { again.focus(); again.setSelectionRange(keep, keep); }
      };
    }
    const addBtn = document.getElementById('pwo-add');
    if (addBtn) addBtn.onclick = () => {
      if (ui.editingId) { toastMsg('Save or cancel the open edit first.'); return; }
      ui.adding = true;
      ui.draft = '';
      paintBoard();
    };
    const addSave = document.getElementById('pwo-add-save');
    const addCancel = document.getElementById('pwo-add-cancel');
    const addText = document.getElementById('pwo-new');
    if (addText) addText.oninput = () => { ui.draft = addText.value; };
    if (addCancel) addCancel.onclick = () => { ui.adding = false; ui.draft = ''; leaveGuardClear(); paintBoard(); };
    if (addSave && addText) addSave.onclick = () => saveNew(addText.value);
    app.querySelectorAll('[data-pwo-edit-btn]').forEach(btn => {
      btn.onclick = () => {
        if (ui.adding) { toastMsg('Save or cancel the new post first.'); return; }
        const post = ui.posts.find(p => p.id === btn.dataset.pwoEditBtn);
        if (!post) return;
        ui.editingId = post.id;
        ui.draft = post.text;
        paintBoard();
      };
    });
    app.querySelectorAll('[data-pwo-cancel]').forEach(btn => {
      btn.onclick = () => { ui.editingId = ''; ui.draft = ''; leaveGuardClear(); paintBoard(); };
    });
    app.querySelectorAll('[data-pwo-save]').forEach(btn => {
      btn.onclick = () => {
        const box = app.querySelector('[data-pwo-edit="' + btn.dataset.pwoSave + '"]');
        saveEdit(btn.dataset.pwoSave, box ? box.value : ui.draft);
      };
    });
    app.querySelectorAll('.pwo-edit').forEach(box => {
      box.oninput = () => { ui.draft = box.value; };
    });
    app.querySelectorAll('[data-pwo-del]').forEach(btn => {
      btn.onclick = () => deletePost(btn.dataset.pwoDel);
    });
    app.querySelectorAll('[data-phone-act]').forEach(btn => {
      btn.onclick = e => {
        e.preventDefault();
        const card = btn.closest('[data-pwo-id]');
        const post = card && ui.posts.find(p => p.id === card.dataset.pwoId);
        const phones = collectPhones({ text: post && post.text }, ui.customers);
        if (!phones.length) return;
        startPhone(phones[0], btn.dataset.phoneAct);
      };
    });
  }

  function toastMsg(msg) {
    if (typeof toast === 'function') toast(msg, 4000);
  }
  function leaveGuardClear() {
    try { leaveGuard = null; } catch (e) { /* app.js owns the guard */ }
  }
  function setLeaveGuard() {
    try {
      leaveGuard = () => {
        if (!ui.adding && !ui.editingId) return true;
        return confirm('Leave without saving this post?');
      };
    } catch (e) { /* ignore */ }
  }

  async function saveNew(text) {
    const clean = trimText(text);
    if (!clean) { toastMsg('Write the post first.'); return; }
    const rec = blankPost(newId(), clean);
    try {
      await save(rec);
      ui.posts = sortPosts(ui.posts.concat([rec]));
      ui.adding = false;
      ui.draft = '';
      leaveGuardClear();
      paintBoard();
      toastMsg('Saved');
    } catch (e) {
      toastMsg(missingTable(e) ? 'People Who Owe storage is not ready.' : 'Could not save that post.');
    }
  }

  async function saveEdit(id, text) {
    const clean = trimText(text);
    if (!clean) { toastMsg('Write the post first.'); return; }
    const prev = ui.posts.find(p => p.id === id);
    if (!prev) return;
    const rec = Object.assign({}, prev, { text: clean, updated_at: nowIso() });
    try {
      await save(rec);
      ui.posts = sortPosts(ui.posts.map(p => p.id === id ? rec : p));
      ui.editingId = '';
      ui.draft = '';
      leaveGuardClear();
      paintBoard();
      toastMsg('Saved');
    } catch (e) {
      toastMsg('Could not save that post.');
    }
  }

  async function deletePost(id) {
    if (!confirm('Delete this post?')) return;
    const prev = ui.posts.slice();
    ui.posts = ui.posts.filter(p => p.id !== id);
    if (ui.editingId === id) { ui.editingId = ''; ui.draft = ''; }
    paintBoard();
    try {
      await remove(id);
      toastMsg('Deleted');
    } catch (e) {
      ui.posts = prev;
      paintBoard();
      toastMsg('Could not delete that post.');
    }
  }

  async function viewPeopleWhoOwe() {
    if (typeof setHead === 'function') setHead('People Who Owe');
    ui.adding = false;
    ui.editingId = '';
    ui.draft = '';
    ui.query = '';
    leaveGuardClear();
    const app = document.getElementById('app');
    if (app) app.innerHTML = '<p class="muted">Loading…</p>';
    try {
      ui.customers = await loadCustomers();
      ui.posts = await loadAll();
    } catch (e) {
      ui.posts = [];
      ui.customers = [];
      if (!missingTable(e) && typeof fail === 'function') fail(e);
    }
    paintBoard();
    setLeaveGuard();
  }

  async function refreshHomeBadge() {
    const badge = document.getElementById('home-owe-badge');
    if (!badge) return;
    try {
      const posts = await loadAll();
      const n = posts.length;
      badge.textContent = String(n);
      badge.hidden = false;
    } catch (e) {
      badge.hidden = true;
    }
  }

  function homeTileHtml() {
    return `<div class="home-dispatch-wrap"><button class="big" data-h="#/owe">People Who Owe</button><span class="home-unread-badge" id="home-owe-badge">0</span></div>`;
  }

  const api = {
    PREFIX, LIKE, OUTCOME,
    key, likePattern, idFromKey, isPostKey, newId, trimText, isEmptyText,
    parse, blankPost, serialize, indexRows, sortPosts, findByDispatchId,
    matchesQuery, filterPosts, formatDay, isPhoneOnlyLine, formatFromDispatch,
    buildFromDispatch, loadAll, save, remove, ensureFromDispatch, loadCustomers,
    viewPeopleWhoOwe, refreshHomeBadge, homeTileHtml,
  };
  root.PeopleWhoOwe = api;
  root.viewPeopleWhoOwe = viewPeopleWhoOwe;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
