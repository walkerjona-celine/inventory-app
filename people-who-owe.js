/* People Who Owe feed. Open posts live in app_settings under pwo:<id>
   so the app and external automation can read, add, edit, and delete them.
   The board lists posts A–Z by customer name. Deleting a post removes the key.
   There is no paid-history ledger. */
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
  function firstNonEmptyLine(text) {
    const lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = String(lines[i] || '').trim();
      if (line) return line;
    }
    return '';
  }
  function sortName(post) { return firstNonEmptyLine(post && post.text); }
  function compareSortNames(a, b) {
    return sortName(a).localeCompare(sortName(b), undefined, { numeric: true, sensitivity: 'accent' });
  }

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
      const names = compareSortNames(a, b);
      if (names) return names;
      const ta = String((a && a.created_at) || '');
      const tb = String((b && b.created_at) || '');
      if (ta !== tb) return ta < tb ? -1 : 1;
      return String((a && a.id) || '').localeCompare(String((b && b.id) || ''));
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
  function resolvedCustomer(text, customers) {
    const C = root.DspContacts;
    if (!C || !C.resolvePostCustomer) return null;
    const hit = C.resolvePostCustomer(text, customers || []);
    return hit && hit.customer ? hit.customer : null;
  }
  function customerInfoBlock(name, address, phone) {
    const lines = [trimText(name)].filter(Boolean);
    if (trimText(address)) lines.push(trimText(address));
    if (trimText(phone)) lines.push(trimText(phone));
    return lines.join('\n');
  }
  function availableCustomerInfo(text, customers) {
    const C = root.DspContacts;
    const customer = resolvedCustomer(text, customers);
    const name = resolveName(text, customers) || 'Unknown';
    const source = trimText(text).split('\n').map(s => s.trim()).filter(Boolean);
    let address = '';
    if (customer && C && C.customerAddressLineMatch) {
      address = source.find(line => C.customerAddressLineMatch(line, customer)) || '';
    }
    if (!address && customer && C && C.customerPlaceLine) address = C.customerPlaceLine(customer) || '';
    let phone = source.find(isPhoneOnlyLine) || '';
    if (!phone && customer && C && C.customerPrimaryPhone) phone = C.customerPrimaryPhone(customer) || '';
    return { name: name, address: address, phone: phone, customer: customer };
  }

  function bodyLines(text, name, skip) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(s => s.trim()).filter(Boolean);
    const nameLc = trimText(name).toLowerCase();
    const skipLc = {};
    (skip || []).forEach(line => {
      const key = trimText(line).toLowerCase();
      if (key) skipLc[key] = true;
    });
    const out = [];
    lines.forEach((line, idx) => {
      if (idx === 0 && nameLc && line.toLowerCase() === nameLc) return;
      if (idx === 0 && nameLc && line.toLowerCase().indexOf(nameLc) === 0 && line.length <= nameLc.length + 2) return;
      if (line === OUTCOME) return;
      if (skipLc[line.toLowerCase()]) return;
      out.push(line);
    });
    return out;
  }

  function formatFromDispatch(post, customers, whenIso) {
    const text = trimText(post && post.text);
    const info = availableCustomerInfo(text, customers);
    const name = info.name || 'Unknown';
    const day = formatDay((post && (post.completed_at || post.updated_at || post.created_at)) || whenIso || nowIso());
    const lines = [name];
    if (day) lines.push(day);
    if (info.address) lines.push(info.address);
    if (info.phone) lines.push(info.phone);
    bodyLines(text, name, [info.address, info.phone]).forEach(line => lines.push(line));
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

  function liveProducts() {
    return (typeof S !== 'undefined' && Array.isArray(S.products)) ? S.products : [];
  }

  function customerName(item, customers) {
    const C = root.DspContacts;
    const hit = (customers || []).map(c => (C && C.coerceCustomer ? C.coerceCustomer(c) : c)).find(c => c && String(c.id) === String(item && item.id));
    if (hit && hit.name) return hit.name;
    const label = String((item && item.label) || '');
    return label.split(' · ')[0] || label;
  }

  function looksLikeDateLine(line) {
    const s = String(line || '').trim();
    if (!s) return false;
    if (/^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?$/i.test(s)) return true;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return true;
    if (/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/.test(s)) return true;
    return false;
  }
  function customerSuggestLine(text, caret) {
    const C = root.DspContacts;
    if (!C || !C.composerToken) return false;
    const token = C.composerToken(text, caret);
    if (token.lineIndex <= 0) return true;
    if (token.lineIndex !== 1) return false;
    const first = String(text || '').replace(/\r/g, '').split('\n')[0];
    return looksLikeDateLine(first);
  }
  function customerSuggestItems(text, customers, caret, products) {
    const C = root.DspContacts;
    const token = C.composerToken(text, caret);
    const q = C.normText ? C.normText(token.word || token.line) : String(token.word || token.line || '').toLowerCase();
    if (!q || q.length < 2) return [];
    const qText = token.lineIndex <= 0 ? text : String(token.line || '');
    const qCaret = token.lineIndex <= 0 ? caret : qText.length;
    const seen = {};
    const out = [];
    (C.suggestComposer(qText, customers, [], qCaret, products) || []).forEach(item => {
      if (!item || item.kind !== 'customer') return;
      const name = customerName(item, customers);
      if (!name) return;
      const key = String(item.id || name) + '|' + String(item.address || item.label || '');
      if (seen[key]) return;
      seen[key] = true;
      const hit = (customers || []).map(c => (C.coerceCustomer ? C.coerceCustomer(c) : c)).find(c => c && String(c.id) === String(item.id));
      const address = item.address || (hit && C.customerPlaceLine ? C.customerPlaceLine(hit) : '') || '';
      const phone = hit && C.customerPrimaryPhone ? C.customerPrimaryPhone(hit) : '';
      out.push({
        kind: 'customer',
        id: item.id,
        label: item.label || name,
        insert: customerInfoBlock(name, address, phone),
        address: address,
      });
    });
    return out.slice(0, 8);
  }

  function suggestComposer(text, customers, caret, products) {
    const C = root.DspContacts;
    if (!C || !C.composerToken || !C.suggestComposer) return [];
    const live = products || liveProducts();
    const token = C.composerToken(text, caret);
    if (C.productSuggestOnly && C.productSuggestOnly(text, caret, live)) {
      return (C.suggestComposer(text, customers, [], caret, live) || []).filter(item => item && item.kind === 'product');
    }
    if (customerSuggestLine(text, caret)) {
      const hits = customerSuggestItems(text, customers, caret, live);
      if (hits.length || token.lineIndex <= 0) return hits;
    }
    return (C.suggestComposer(text, customers, [], caret, live) || []).filter(item => item && item.kind === 'product');
  }

  function applyComposerInsert(text, caret, insert, kind) {
    const C = root.DspContacts;
    if (kind === 'customer' && C && C.composerToken) {
      const token = C.composerToken(text, caret);
      const src = String(text || '');
      const name = String(insert || '');
      if (token.lineIndex <= 0 || customerSuggestLine(text, caret)) {
        const breakAt = src.slice(token.lineStart).indexOf('\n');
        const lineEnd = breakAt < 0 ? src.length : token.lineStart + breakAt;
        const block = trimText(name);
        const next = src.slice(0, token.lineStart) + block + src.slice(lineEnd);
        return { text: next, caret: token.lineStart + block.length };
      }
    }
    if (C && C.applyComposerInsert) return C.applyComposerInsert(text, caret, insert, kind);
    const src = String(text || '');
    const at = caret == null ? src.length : caret;
    return { text: src.slice(0, at) + insert + src.slice(at), caret: at + String(insert || '').length };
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

  async function saveAll(posts) {
    const saved = [];
    for (let i = 0; i < (posts || []).length; i++) saved.push(await save(posts[i]));
    return saved;
  }

  async function remove(id) {
    if (!id) return;
    await q(sb.from('app_settings').delete().eq('key', key(id)));
  }

  async function ensureFromDispatch(post, customers) {
    if (!post || !post.id) return null;
    if (String(post.outcome || '') !== OUTCOME) return null;
    const existingPosts = await loadAll();
    const existing = findByDispatchId(existingPosts, post.id);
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

  async function loadMeets() {
    const C = root.DspContacts;
    const coerce = C && C.coerceMeet ? C.coerceMeet : (v => v);
    try {
      const rows = await q(sb.from('app_settings').select('key,value').like('key', 'dsp:meet:%').limit(5000));
      const out = [];
      (rows || []).forEach(r => {
        if (String(r.key || '').indexOf('dsp:meet:') !== 0) return;
        let v; try { v = JSON.parse(r.value); } catch (e) { return; }
        const item = coerce(v);
        if (!item.id) item.id = String(r.key).slice(9);
        out.push(item);
      });
      return out;
    } catch (e) {
      const cached = root.DspSync && DspSync.readCache ? DspSync.readCache() : null;
      return (cached && cached.meets) || [];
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

  function suggestHtml(items) {
    if (root.DspDir && DspDir.suggestHtml) return DspDir.suggestHtml(items, 'pwo-suggest');
    if (!items || !items.length) return '';
    return `<div class="dsp-suggest" id="pwo-suggest">${items.map((item, i) => {
      if (item.kind === 'product') {
        const code = item.abbrev || item.label || item.insert;
        const name = item.label && item.label !== code ? `<span class="muted">${escHtml(item.label)}</span>` : '';
        return `<button type="button" class="chip dsp-suggest-chip dsp-suggest-product" data-sug="${i}" data-kind="product" data-insert="${escHtml(item.insert)}"><strong>${escHtml(code)}</strong>${name}</button>`;
      }
      return `<button type="button" class="chip dsp-suggest-chip" data-sug="${i}" data-kind="${escHtml(item.kind)}" data-insert="${escHtml(item.insert)}">${escHtml(item.label)}</button>`;
    }).join('')}</div>`;
  }

  const ui = {
    posts: [],
    customers: [],
    editingId: '',
    draft: '',
    editDraft: '',
    suggestHold: null,
    suggestFromPointer: false,
    suggestFromPointerTimer: null,
    feedBound: false,
    sheetOpen: false,
    sheetLockUntil: 0,
    meets: [],
    feedScrollProgrammatic: false,
    feedScrollProgrammaticTimer: null,
    postedRevealToken: 0,
    postedRevealId: '',
    postedRevealTimers: [],
    postedRevealViewportOff: null,
    postedRevealUserOff: null,
  };

  function visiblePosts() {
    return sortPosts(ui.posts);
  }

  function cardHtml(post) {
    const editing = ui.editingId === post.id;
    const fake = { id: post.id, text: post.text };
    const phones = collectPhones(fake, ui.customers);
    const icons = phones.length ? phoneIconsHtml(fake, ui.customers) : '';
    let body;
    if (editing) {
      body = `<textarea class="pwo-edit" data-pwo-edit="${escHtml(post.id)}" rows="7">${escHtml(ui.editDraft)}</textarea>
         <div id="pwo-edit-suggest-wrap"></div>
         <div class="pwo-acts pwo-acts-edit">
           <button type="button" class="chip on" data-pwo-save="${escHtml(post.id)}">Save</button>
           <button type="button" class="chip" data-pwo-cancel>Cancel</button>
         </div>`;
    } else {
      const textHtml = (root.DspDir && DspDir.postTextHtml)
        ? DspDir.postTextHtml(fake, ui.customers, [], { card: true })
        : escHtml(post.text);
      body = `<div class="pwo-card-top">${icons}<pre class="pwo-text">${textHtml}</pre></div>
         <div class="pwo-acts">
           <button type="button" class="chip" data-pwo-edit-btn="${escHtml(post.id)}">Edit</button>
           <button type="button" class="chip pwo-del" data-pwo-del="${escHtml(post.id)}">Delete</button>
         </div>`;
    }
    return `<article class="pwo-card${phones.length ? ' has-phone' : ''}${editing ? ' editing' : ''}" data-pwo-id="${escHtml(post.id)}">${body}</article>`;
  }

  function feedEl() { return document.getElementById('pwo-feed'); }
  function textEl() { return document.getElementById('pwo-text'); }

  function paintShell() {
    const app = document.getElementById('app');
    if (!app) return;
    app.innerHTML = `
      <div class="pwo-shell">
        <div id="pwo-feed-wrap">
          <div id="pwo-feed"></div>
          <button type="button" class="dsp-jump pwo-jump" id="pwo-top" hidden aria-label="↑ Top" title="↑ Top">↑ Top</button>
        </div>
        <div class="dsp-compose pwo-compose" id="pwo-compose">
          <div id="pwo-suggest-wrap"></div>
          <div class="dsp-compose-row">
            <textarea id="pwo-text" rows="1" placeholder="Paste or type..." autocomplete="off" autocapitalize="sentences" enterkeyhint="enter"></textarea>
            <button type="button" class="dsp-post" id="pwo-post">Post</button>
          </div>
        </div>
      </div>`;
    const ta = textEl();
    if (ta) ta.value = ui.draft || '';
    bindShell();
    growComposer();
  }

  function paintFeed(opts) {
    const feed = feedEl();
    if (!feed) { paintShell(); }
    const host = feedEl();
    if (!host) return;
    const keep = host.scrollTop;
    const posts = visiblePosts();
    host.innerHTML = posts.length
      ? posts.map(cardHtml).join('')
      : '<p class="card muted pwo-empty">No open posts.</p>';
    bindFeed();
    const compose = document.getElementById('pwo-compose');
    if (compose) compose.hidden = !!ui.editingId;
    syncFeedComposerPad();
    if (ui.editingId) {
      const box = host.querySelector('.pwo-edit');
      if (box) {
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
        paintEditSuggest();
      }
    } else if (opts && opts.scrollTop) {
      pinFeedToTop();
    } else {
      markFeedScrollProgrammatic();
      host.scrollTop = keep;
    }
    if (ui.postedRevealId) showPostedCard(ui.postedRevealId);
    paintJump();
  }

  function paintBoard(opts) {
    if (!document.getElementById('pwo-feed')) paintShell();
    paintFeed(opts);
  }

  function startPhone(digits, act) {
    const n = String(digits || '').replace(/\D/g, '');
    const ten = n.length === 11 && n.charAt(0) === '1' ? n.slice(1) : n;
    if (ten.length !== 10) return;
    window.location.href = (act === 'call' ? 'tel:' : 'sms:') + ten;
  }

  function snapshotHold(el) {
    return el ? { text: String(el.value || ''), caret: el.selectionStart } : { text: '', caret: 0 };
  }
  function suggestHeld(hold, el) {
    return !!(hold && el && hold.text === String(el.value || '') && hold.caret === el.selectionStart);
  }

  function bindSuggestChips(wrap, el, afterInsert) {
    if (!wrap || !el) return;
    wrap.querySelectorAll('[data-insert]').forEach(btn => {
      let hold = null;
      const apply = e => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        const next = applyComposerInsert(el.value, el.selectionStart, btn.dataset.insert, btn.dataset.kind);
        el.value = next.text;
        el.focus();
        el.setSelectionRange(next.caret, next.caret);
        ui.suggestHold = snapshotHold(el);
        if (el.id === 'pwo-text') ui.draft = el.value;
        else ui.editDraft = el.value;
        if (afterInsert) afterInsert();
      };
      // iPhone Safari / Home Screen can skip click after the textarea blurs.
      // Insert on a clean pointer tap, and keep click as the desktop fallback.
      btn.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.pointerType === 'mouse') e.preventDefault();
        ui.suggestFromPointer = false;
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
        ui.suggestFromPointer = true;
        clearTimeout(ui.suggestFromPointerTimer);
        ui.suggestFromPointerTimer = setTimeout(() => { ui.suggestFromPointer = false; }, 400);
      });
      btn.addEventListener('pointercancel', () => { hold = null; });
      btn.addEventListener('click', e => {
        if (ui.suggestFromPointer) {
          ui.suggestFromPointer = false;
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
    const wrap = document.getElementById('pwo-suggest-wrap');
    const ta = textEl();
    if (!wrap || !ta) return;
    if (suggestHeld(ui.suggestHold, ta)) { wrap.innerHTML = ''; return; }
    ui.suggestHold = null;
    wrap.innerHTML = suggestHtml(suggestComposer(ta.value, ui.customers, ta.selectionStart, liveProducts()));
    bindSuggestChips(wrap, ta, () => {
      paintSuggest();
      growComposer();
    });
  }

  function paintEditSuggest() {
    const ta = document.querySelector('#pwo-feed .pwo-edit');
    const wrap = document.getElementById('pwo-edit-suggest-wrap');
    if (!wrap) return;
    if (!ta) { wrap.innerHTML = ''; return; }
    if (suggestHeld(ui.suggestHold, ta)) { wrap.innerHTML = ''; return; }
    ui.suggestHold = null;
    wrap.innerHTML = suggestHtml(suggestComposer(ta.value, ui.customers, ta.selectionStart, liveProducts()));
    bindSuggestChips(wrap, ta, () => { paintEditSuggest(); });
  }

  function growComposer() {
    const ta = textEl();
    if (!ta) return;
    const writing = document.activeElement === ta || !!String(ta.value || '').trim();
    const compose = document.getElementById('pwo-compose');
    if (compose) compose.classList.toggle('dsp-compose-writing', writing);
    if (!writing) {
      ta.rows = 1;
      ta.style.height = '44px';
      syncFeedComposerPad();
      return;
    }
    ta.rows = 4;
    ta.style.height = 'auto';
    ta.style.height = Math.min(Math.max(ta.scrollHeight, 112), 160) + 'px';
    paintJump();
    syncFeedComposerPad();
  }

  function feedCanScroll() {
    const feed = feedEl();
    return !!(feed && feed.scrollHeight - feed.clientHeight > 24);
  }
  function visibleViewportBottom() {
    const vv = window.visualViewport;
    if (vv) return (Number(vv.offsetTop) || 0) + (Number(vv.height) || window.innerHeight || 0);
    return window.innerHeight || 0;
  }
  function composeBar() {
    const compose = document.getElementById('pwo-compose');
    if (!compose || compose.hidden || getComputedStyle(compose).display === 'none') return null;
    return compose;
  }
  function feedObscuredBottom() {
    const feed = feedEl();
    if (!feed) return 0;
    const feedBox = feed.getBoundingClientRect();
    const compose = composeBar();
    const composeTop = compose ? compose.getBoundingClientRect().top : feedBox.bottom;
    const visibleBottom = Math.min(feedBox.bottom, composeTop, visibleViewportBottom());
    return Math.max(0, feedBox.bottom - visibleBottom);
  }
  function syncFeedComposerPad() {
    const feed = feedEl();
    if (!feed) return;
    const obscured = feedObscuredBottom();
    const next = (obscured > 1 ? Math.ceil(obscured + 16) : 8) + 'px';
    if (feed.style.paddingBottom !== next) feed.style.paddingBottom = next;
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
  function markFeedScrollProgrammatic() {
    ui.feedScrollProgrammatic = true;
    clearTimeout(ui.feedScrollProgrammaticTimer);
    ui.feedScrollProgrammaticTimer = setTimeout(() => { ui.feedScrollProgrammatic = false; }, 220);
  }
  function feedVisibleLimits() {
    const feed = feedEl();
    syncFeedComposerPad();
    const feedBox = feed.getBoundingClientRect();
    const compose = composeBar();
    const composeTop = compose ? compose.getBoundingClientRect().top : feedBox.bottom;
    const vv = window.visualViewport;
    const frameTop = vv ? (Number(vv.offsetTop) || 0) : 0;
    return {
      top: Math.max(feedBox.top, frameTop) + 8,
      bottom: Math.min(feedBox.bottom, composeTop, visibleViewportBottom()) - 8,
    };
  }
  function postedCardFullyVisible(card) {
    const feed = feedEl();
    if (!feed || !card) return false;
    const limits = feedVisibleLimits();
    const r = card.getBoundingClientRect();
    const action = card.querySelector('[data-pwo-edit-btn], .pwo-acts button');
    const actionBox = action ? action.getBoundingClientRect() : r;
    return r.top >= limits.top - 4 && r.bottom <= limits.bottom + 4 && actionBox.bottom <= limits.bottom + 2;
  }
  function pinFeedToBottom() {
    const feed = feedEl();
    if (!feed) return;
    markFeedScrollProgrammatic();
    syncFeedComposerPad();
    feed.scrollTop = Math.max(0, feed.scrollHeight - feed.clientHeight);
    feed.scrollTop = feed.scrollHeight;
    const rootEl = pageScrollRoot();
    if (rootEl && rootEl.scrollHeight > rootEl.clientHeight + 1) {
      rootEl.scrollTop = rootEl.scrollHeight;
      window.scrollTo(0, rootEl.scrollHeight);
    }
  }
  function revealPostedCard(card) {
    const feed = feedEl();
    if (!feed || !card) return;
    const limits = feedVisibleLimits();
    const viewH = limits.bottom - limits.top;
    let r = card.getBoundingClientRect();
    markFeedScrollProgrammatic();
    let delta = 0;
    if (r.height <= viewH + 2) {
      if (r.bottom > limits.bottom) delta = r.bottom - limits.bottom;
      else if (r.top < limits.top) delta = r.top - limits.top;
    } else if (r.top < limits.top) {
      delta = r.top - limits.top;
    } else if (r.bottom > limits.bottom) {
      delta = r.bottom - limits.bottom;
    }
    if (delta) feed.scrollTop += delta;
    r = card.getBoundingClientRect();
    if (r.height <= viewH + 2 && r.top < limits.top) feed.scrollTop += r.top - limits.top;
    r = card.getBoundingClientRect();
    if (r.bottom > limits.bottom + 1) scrollWindowBy(r.bottom - limits.bottom);
    else if (r.top < limits.top - 1) scrollWindowBy(r.top - limits.top);
  }
  function cancelPostedReveal() {
    ui.postedRevealToken = (ui.postedRevealToken || 0) + 1;
    ui.postedRevealId = '';
    (ui.postedRevealTimers || []).forEach(id => clearTimeout(id));
    ui.postedRevealTimers = [];
    if (ui.postedRevealViewportOff) {
      ui.postedRevealViewportOff();
      ui.postedRevealViewportOff = null;
    }
    if (ui.postedRevealUserOff) {
      ui.postedRevealUserOff();
      ui.postedRevealUserOff = null;
    }
  }
  function showPostedCard(postId) {
    const feed = feedEl();
    const card = feed && postId
      ? feed.querySelector('[data-pwo-id="' + String(postId).replace(/"/g, '') + '"]')
      : (feed && feed.querySelector('.pwo-card:last-child'));
    if (!card) return;
    syncFeedComposerPad();
    revealPostedCard(card);
    const last = feed.querySelector('.pwo-card:last-child');
    if (last === card) {
      const before = feed.scrollTop;
      pinFeedToBottom();
      if (!postedCardFullyVisible(card)) {
        markFeedScrollProgrammatic();
        feed.scrollTop = before;
        revealPostedCard(card);
      }
    }
    if (!postedCardFullyVisible(card)) revealPostedCard(card);
    paintJump();
  }
  function scheduleShowPostedCard(postId) {
    cancelPostedReveal();
    const token = (ui.postedRevealToken || 0) + 1;
    ui.postedRevealToken = token;
    ui.postedRevealId = postId || '';
    const run = () => {
      if (ui.postedRevealToken !== token) return;
      showPostedCard(postId);
    };
    run();
    requestAnimationFrame(() => {
      run();
      requestAnimationFrame(run);
    });
    ui.postedRevealTimers = [150, 350, 550].map(ms => setTimeout(run, ms));
    const onViewport = () => {
      syncFeedComposerPad();
      run();
    };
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
    const feed = feedEl();
    const onUserScrollIntent = () => {
      if (ui.postedRevealToken !== token) return;
      cancelPostedReveal();
    };
    if (feed) {
      feed.addEventListener('touchstart', onUserScrollIntent, { passive: true });
      feed.addEventListener('wheel', onUserScrollIntent, { passive: true });
    }
    const stopUser = () => {
      if (!feed) return;
      feed.removeEventListener('touchstart', onUserScrollIntent);
      feed.removeEventListener('wheel', onUserScrollIntent);
    };
    ui.postedRevealViewportOff = stopViewport;
    ui.postedRevealUserOff = stopUser;
    ui.postedRevealTimers.push(setTimeout(() => {
      if (ui.postedRevealToken !== token) return;
      run();
      stopViewport();
      stopUser();
      if (ui.postedRevealViewportOff === stopViewport) ui.postedRevealViewportOff = null;
      if (ui.postedRevealUserOff === stopUser) ui.postedRevealUserOff = null;
      ui.postedRevealId = '';
    }, 800));
  }
  function pinFeedToTop() {
    const feed = feedEl();
    if (!feed) return;
    markFeedScrollProgrammatic();
    feed.scrollTop = 0;
  }
  function paintJump() {
    const topBtn = document.getElementById('pwo-top');
    const feed = feedEl();
    if (!topBtn || !feed) return;
    if (ui.editingId || !feedCanScroll()) {
      topBtn.hidden = true;
      return;
    }
    topBtn.hidden = feed.scrollTop <= 24;
  }

  function bindShell() {
    const ta = textEl();
    const postBtn = document.getElementById('pwo-post');
    const feed = feedEl();
    const topBtn = document.getElementById('pwo-top');
    if (ta) {
      ta.oninput = () => {
        ui.draft = ta.value;
        paintSuggest();
        growComposer();
        setLeaveGuard();
      };
      ta.onfocus = () => { growComposer(); paintSuggest(); };
      ta.onblur = () => { growComposer(); syncFeedComposerPad(); };
      ta.onkeyup = () => { paintSuggest(); };
      ta.onclick = () => { paintSuggest(); };
    }
    if (postBtn) postBtn.onclick = () => saveNew(ta ? ta.value : ui.draft);
    const onFeedScroll = () => {
      paintJump();
    };
    const onUserScrollIntent = () => {
      if (ui.postedRevealId) cancelPostedReveal();
    };
    if (feed && !ui.feedBound) {
      feed.addEventListener('scroll', onFeedScroll, { passive: true });
      feed.addEventListener('touchstart', onUserScrollIntent, { passive: true });
      feed.addEventListener('wheel', onUserScrollIntent, { passive: true });
      ui.feedBound = true;
    } else if (feed) {
      feed.onscroll = onFeedScroll;
    }
    if (topBtn) topBtn.onclick = () => { cancelPostedReveal(); pinFeedToTop(); paintJump(); };
  }

  function customerById(custId) {
    const C = root.DspContacts;
    const id = String(custId || '');
    if (!id) return null;
    const hit = (ui.customers || []).find(c => c && String(c.id) === id);
    if (!hit) return null;
    return C && C.coerceCustomer ? C.coerceCustomer(hit) : hit;
  }

  function closeContactSheet() {
    const wrap = document.getElementById('dsp-sheet');
    if (wrap) wrap.remove();
    ui.sheetOpen = false;
    document.body.classList.remove('dsp-sheet-open');
    document.body.classList.remove('dsp-modal-lock');
  }

  function bindContactSheet() {
    const wrap = document.getElementById('dsp-sheet');
    if (!wrap) return;
    const close = e => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      closeContactSheet();
    };
    wrap.addEventListener('click', e => {
      if (e.target !== wrap) return;
      if (Date.now() < (ui.sheetLockUntil || 0)) return;
      close(e);
    });
    const closeBtn = document.getElementById('sheet-close');
    const cancel = document.getElementById('sheet-cancel');
    if (closeBtn) {
      closeBtn.onclick = close;
      closeBtn.addEventListener('pointerup', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        close(e);
      });
    }
    if (cancel) cancel.onclick = close;
    const edit = document.getElementById('dsp-contact-edit');
    if (edit) edit.remove();
  }

  function openContactSheet(custId) {
    const card = customerById(custId);
    if (!card || !root.DspDir || !DspDir.contactSheetHtml) return;
    closeContactSheet();
    document.body.insertAdjacentHTML('beforeend', DspDir.contactSheetHtml(card, ui.meets || []));
    ui.sheetOpen = true;
    document.body.classList.add('dsp-sheet-open');
    bindContactSheet();
  }

  function onCustomerNameTap(e) {
    const link = e.target && e.target.closest && e.target.closest('.dsp-cust-link');
    if (!link) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'pointerup' && e.pointerType === 'mouse' && e.button !== 0) return;
    if (Date.now() < (ui.sheetLockUntil || 0)) return;
    ui.sheetLockUntil = Date.now() + 450;
    openContactSheet(link.dataset.cust);
  }

  function bindCustomerNameLinks(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('.dsp-cust-link').forEach(link => {
      link.addEventListener('click', onCustomerNameTap);
      // iPhone Safari / Home Screen can follow href="#" and jump the list to the top.
      link.addEventListener('pointerup', e => {
        if (e.pointerType === 'mouse') return;
        onCustomerNameTap(e);
      });
    });
  }

  function bindFeed() {
    const app = document.getElementById('app');
    if (!app) return;
    bindCustomerNameLinks(app);
    app.querySelectorAll('[data-pwo-edit-btn]').forEach(btn => {
      btn.onclick = () => {
        const post = ui.posts.find(p => p.id === btn.dataset.pwoEditBtn);
        if (!post) return;
        ui.editingId = post.id;
        ui.editDraft = post.text;
        paintFeed({ keepScroll: true });
        setLeaveGuard();
      };
    });
    app.querySelectorAll('[data-pwo-cancel]').forEach(btn => {
      btn.onclick = () => { ui.editingId = ''; ui.editDraft = ''; leaveGuardClear(); paintFeed({ keepScroll: true }); setLeaveGuard(); };
    });
    app.querySelectorAll('[data-pwo-save]').forEach(btn => {
      btn.onclick = () => {
        const box = app.querySelector('[data-pwo-edit="' + btn.dataset.pwoSave + '"]');
        saveEdit(btn.dataset.pwoSave, box ? box.value : ui.editDraft);
      };
    });
    app.querySelectorAll('.pwo-edit').forEach(box => {
      box.oninput = () => { ui.editDraft = box.value; paintEditSuggest(); setLeaveGuard(); };
      box.onfocus = () => { paintEditSuggest(); };
      box.onkeyup = () => { paintEditSuggest(); };
      box.onclick = () => { paintEditSuggest(); };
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
      const draft = trimText(ui.draft);
      if (!ui.editingId && !draft) { leaveGuard = null; return; }
      leaveGuard = () => (window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn('Leave without saving this post?') : confirm('Leave without saving this post?');
    } catch (e) { /* ignore */ }
  }

  async function saveNew(text) {
    const clean = trimText(text);
    if (!clean) { toastMsg('Write the post first.'); return; }
    const rec = blankPost(newId(), clean);
    try {
      await save(rec);
      ui.posts = sortPosts(ui.posts.concat([rec]));
      ui.draft = '';
      const ta = textEl();
      if (ta) ta.value = '';
      const wrap = document.getElementById('pwo-suggest-wrap');
      if (wrap) wrap.innerHTML = '';
      leaveGuardClear();
      if (ta) ta.blur();
      growComposer();
      paintFeed();
      scheduleShowPostedCard(rec.id);
      toastMsg('Saved');
      setLeaveGuard();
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
      ui.editDraft = '';
      leaveGuardClear();
      paintFeed();
      scheduleShowPostedCard(id);
      toastMsg('Saved');
      setLeaveGuard();
    } catch (e) {
      toastMsg('Could not save that post.');
    }
  }

  async function deletePost(id) {
    if (!((window.WarningHorn && WarningHorn.confirmWithHorn) ? WarningHorn.confirmWithHorn('Delete this post?') : confirm('Delete this post?'))) return;
    const prev = ui.posts.slice();
    ui.posts = ui.posts.filter(p => p.id !== id);
    if (ui.editingId === id) { ui.editingId = ''; ui.editDraft = ''; }
    paintFeed({ keepScroll: true });
    try {
      await remove(id);
      toastMsg('Deleted');
    } catch (e) {
      ui.posts = prev;
      paintFeed({ keepScroll: true });
      toastMsg('Could not delete that post.');
    }
  }

  function enterFeedLayout() {
    document.body.classList.add('pwo-on');
    document.body.classList.add('pwo-feed');
  }

  function pwoTeardown() {
    document.body.classList.remove('pwo-on');
    document.body.classList.remove('pwo-feed');
    ui.editingId = '';
    ui.feedBound = false;
    ui.suggestHold = null;
    closeContactSheet();
    cancelPostedReveal();
  }

  async function viewPeopleWhoOwe() {
    if (typeof setHead === 'function') setHead('People Who Owe');
    ui.editingId = '';
    ui.editDraft = '';
    ui.feedBound = false;
    leaveGuardClear();
    enterFeedLayout();
    const app = document.getElementById('app');
    if (app) app.innerHTML = '<p class="muted">Loading…</p>';
    try {
      ui.customers = await loadCustomers();
      ui.meets = await loadMeets();
      ui.posts = await loadAll();
    } catch (e) {
      ui.posts = [];
      ui.customers = [];
      ui.meets = [];
      if (!missingTable(e) && typeof fail === 'function') fail(e);
    }
    paintShell();
    paintFeed({ scrollTop: true });
    setLeaveGuard();
  }

  function homeTileHtml() {
    return `<button class="big" data-h="#/owe">People Who Owe</button>`;
  }

  const api = {
    PREFIX, LIKE, OUTCOME,
    key, likePattern, idFromKey, isPostKey, newId, trimText, isEmptyText,
    parse, blankPost, serialize, indexRows, sortPosts, findByDispatchId,
    firstNonEmptyLine, sortName, matchesQuery, filterPosts, formatDay, isPhoneOnlyLine, looksLikeDateLine, formatFromDispatch,
    buildFromDispatch, loadAll, save, saveAll, remove, ensureFromDispatch, loadCustomers, loadMeets,
    suggestComposer, applyComposerInsert,
    viewPeopleWhoOwe, homeTileHtml, pwoTeardown,
  };
  root.PeopleWhoOwe = api;
  root.viewPeopleWhoOwe = viewPeopleWhoOwe;
  root.pwoTeardown = pwoTeardown;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
