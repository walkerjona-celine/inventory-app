/* People Who Owe feed. Open posts live in app_settings under pwo:<id>
   so the app and external automation can read, add, edit, move, and delete them.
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
  function hasSortOrder(post) {
    return !!(post && post.sort_order != null && post.sort_order !== '' && isFinite(Number(post.sort_order)));
  }
  function sortOrderOf(post) { return hasSortOrder(post) ? Number(post.sort_order) : null; }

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
    if (hasSortOrder(obj)) rec.sort_order = Number(obj.sort_order);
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
    if (extra && hasSortOrder(extra)) rec.sort_order = Number(extra.sort_order);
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
    if (hasSortOrder(rec)) row.sort_order = Number(rec.sort_order);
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
    const list = (posts || []).slice();
    const anyOrder = list.some(hasSortOrder);
    return list.sort((a, b) => {
      if (anyOrder) {
        const ao = hasSortOrder(a);
        const bo = hasSortOrder(b);
        if (ao && bo && sortOrderOf(a) !== sortOrderOf(b)) return sortOrderOf(a) - sortOrderOf(b);
        if (ao !== bo) return ao ? -1 : 1;
      }
      const ta = String((a && a.created_at) || '');
      const tb = String((b && b.created_at) || '');
      if (ta !== tb) return ta < tb ? -1 : 1;
      return String((a && a.id) || '').localeCompare(String((b && b.id) || ''));
    });
  }

  function nextSortOrder(posts) {
    const ordered = (posts || []).filter(hasSortOrder);
    if (!ordered.length) return null;
    return Math.max.apply(null, ordered.map(sortOrderOf)) + 1;
  }

  function withSortOrder(rec, posts) {
    const next = nextSortOrder(posts);
    if (next == null) return rec;
    return Object.assign({}, rec, { sort_order: next });
  }

  function movePost(posts, id, dir) {
    const ordered = sortPosts(posts);
    const from = ordered.findIndex(p => p && p.id === id);
    if (from < 0) return ordered.map((p, i) => Object.assign({}, p, { sort_order: i }));
    let to = from;
    if (dir === 'up') to = Math.max(0, from - 1);
    else if (dir === 'down') to = Math.min(ordered.length - 1, from + 1);
    else if (dir === 'bottom') to = ordered.length - 1;
    const next = ordered.slice();
    if (to !== from) {
      const item = next.splice(from, 1)[0];
      next.splice(to, 0, item);
    }
    const stamp = nowIso();
    return next.map((p, i) => Object.assign({}, p, {
      sort_order: i,
      updated_at: p.id === id ? stamp : p.updated_at,
    }));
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

  function suggestComposer(text, customers, caret, products) {
    const C = root.DspContacts;
    if (!C || !C.composerToken || !C.suggestComposer) return [];
    const live = products || liveProducts();
    const token = C.composerToken(text, caret);
    if (C.productSuggestOnly && C.productSuggestOnly(text, caret, live)) {
      return (C.suggestComposer(text, customers, [], caret, live) || []).filter(item => item && item.kind === 'product');
    }
    if (token.lineIndex <= 0) {
      const q = C.normText ? C.normText(token.word || token.line) : String(token.word || token.line || '').toLowerCase();
      if (!q || q.length < 2) return [];
      const seen = {};
      const out = [];
      (C.suggestComposer(text, customers, [], caret, live) || []).forEach(item => {
        if (!item || item.kind !== 'customer' || seen[item.id]) return;
        seen[item.id] = true;
        const name = customerName(item, customers);
        if (!name) return;
        out.push({ kind: 'customer', id: item.id, label: name, insert: name });
      });
      return out.slice(0, 8);
    }
    return (C.suggestComposer(text, customers, [], caret, live) || []).filter(item => item && item.kind === 'product');
  }

  function applyComposerInsert(text, caret, insert, kind) {
    const C = root.DspContacts;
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
    const rec = withSortOrder(buildFromDispatch(post, customers), existingPosts);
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
    movingId: '',
    draft: '',
    editDraft: '',
    suggestHold: null,
    feedBound: false,
    feedScrollProgrammatic: false,
    feedScrollProgrammaticTimer: null,
    postedRevealToken: 0,
    postedRevealTimer: null,
    postedRevealTimerLate: null,
  };

  function visiblePosts() {
    return sortPosts(ui.posts);
  }

  function cardHtml(post) {
    const editing = ui.editingId === post.id;
    const moving = ui.movingId === post.id;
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
    } else if (moving) {
      body = `<div class="pwo-card-top">${icons}<pre class="pwo-text">${escHtml(post.text)}</pre></div>
         <div class="pwo-acts pwo-acts-move">
           <button type="button" class="chip" data-pwo-move-dir="up" data-pwo-id="${escHtml(post.id)}">↑ Up</button>
           <button type="button" class="chip" data-pwo-move-dir="down" data-pwo-id="${escHtml(post.id)}">↓ Down</button>
           <button type="button" class="chip" data-pwo-move-dir="bottom" data-pwo-id="${escHtml(post.id)}">⤓ Bottom</button>
           <button type="button" class="chip on" data-pwo-move-done>Done</button>
         </div>`;
    } else {
      body = `<div class="pwo-card-top">${icons}<pre class="pwo-text">${escHtml(post.text)}</pre></div>
         <div class="pwo-acts">
           <button type="button" class="chip" data-pwo-edit-btn="${escHtml(post.id)}">Edit</button>
           <button type="button" class="chip" data-pwo-move="${escHtml(post.id)}">Move</button>
           <button type="button" class="chip pwo-del" data-pwo-del="${escHtml(post.id)}">Delete</button>
         </div>`;
    }
    return `<article class="pwo-card${phones.length ? ' has-phone' : ''}${editing ? ' editing' : ''}${moving ? ' moving' : ''}" data-pwo-id="${escHtml(post.id)}">${body}</article>`;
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
          <button type="button" class="dsp-jump pwo-jump" id="pwo-jump" hidden aria-label="↓ Bottom" title="↓ Bottom">↓ Bottom</button>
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
    if (ui.editingId) {
      const box = host.querySelector('.pwo-edit');
      if (box) {
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
        paintEditSuggest();
      }
    } else if (opts && opts.scrollBottom) {
      pinFeedToBottom();
    } else if (opts && opts.keepScroll) {
      markFeedScrollProgrammatic();
      host.scrollTop = keep;
    }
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
      btn.onmousedown = e => { e.preventDefault(); };
      btn.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        const next = applyComposerInsert(el.value, el.selectionStart, btn.dataset.insert, btn.dataset.kind);
        el.value = next.text;
        el.focus();
        el.setSelectionRange(next.caret, next.caret);
        ui.suggestHold = snapshotHold(el);
        if (el.id === 'pwo-text') ui.draft = el.value;
        else ui.editDraft = el.value;
        if (afterInsert) afterInsert();
      };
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
      return;
    }
    ta.rows = 4;
    ta.style.height = 'auto';
    ta.style.height = Math.min(Math.max(ta.scrollHeight, 112), 160) + 'px';
    paintJump();
  }

  function feedCanScroll() {
    const feed = feedEl();
    return !!(feed && feed.scrollHeight - feed.clientHeight > 24);
  }
  function feedNearBottom() {
    const feed = feedEl();
    if (!feed) return true;
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 36;
  }
  function markFeedScrollProgrammatic() {
    ui.feedScrollProgrammatic = true;
    clearTimeout(ui.feedScrollProgrammaticTimer);
    ui.feedScrollProgrammaticTimer = setTimeout(() => { ui.feedScrollProgrammatic = false; }, 80);
  }
  function pinFeedToBottom() {
    const feed = feedEl();
    if (!feed) return;
    markFeedScrollProgrammatic();
    feed.scrollTop = feed.scrollHeight;
  }
  function postedCardFullyVisible(card) {
    const feed = feedEl();
    const compose = document.getElementById('pwo-compose');
    if (!feed || !card) return false;
    const feedBox = feed.getBoundingClientRect();
    const composeTop = compose && !compose.hidden ? compose.getBoundingClientRect().top : feedBox.bottom;
    const topLimit = feedBox.top + 8;
    const bottomLimit = Math.min(feedBox.bottom, composeTop) - 8;
    const r = card.getBoundingClientRect();
    const action = card.querySelector('[data-pwo-edit-btn], .pwo-acts button');
    const actionBox = action ? action.getBoundingClientRect() : r;
    return r.top >= topLimit - 4 && r.bottom <= bottomLimit + 4 && actionBox.bottom <= bottomLimit + 2;
  }
  function revealPostedCard(card) {
    const feed = feedEl();
    if (!feed || !card) return;
    pinFeedToBottom();
    if (postedCardFullyVisible(card)) return;
    const feedBox = feed.getBoundingClientRect();
    const compose = document.getElementById('pwo-compose');
    const composeTop = compose && !compose.hidden ? compose.getBoundingClientRect().top : feedBox.bottom;
    const topLimit = feedBox.top + 8;
    const bottomLimit = Math.min(feedBox.bottom, composeTop) - 8;
    let r = card.getBoundingClientRect();
    markFeedScrollProgrammatic();
    if (r.height <= (bottomLimit - topLimit) + 2) {
      if (r.bottom > bottomLimit) feed.scrollTop += r.bottom - bottomLimit;
      r = card.getBoundingClientRect();
      if (r.top < topLimit) feed.scrollTop += r.top - topLimit;
    } else if (r.bottom > bottomLimit) {
      feed.scrollTop += r.bottom - bottomLimit;
    } else if (r.top < topLimit) {
      feed.scrollTop += r.top - topLimit;
    }
  }
  function scheduleShowPostedCard(postId) {
    const token = (ui.postedRevealToken || 0) + 1;
    ui.postedRevealToken = token;
    const run = () => {
      if (ui.postedRevealToken !== token) return;
      const feed = feedEl();
      const card = feed && postId
        ? feed.querySelector('[data-pwo-id="' + String(postId).replace(/"/g, '') + '"]')
        : (feed && feed.querySelector('.pwo-card:last-child'));
      revealPostedCard(card);
      paintJump();
    };
    run();
    requestAnimationFrame(() => {
      run();
      requestAnimationFrame(run);
    });
    clearTimeout(ui.postedRevealTimer);
    clearTimeout(ui.postedRevealTimerLate);
    ui.postedRevealTimer = setTimeout(run, 90);
    ui.postedRevealTimerLate = setTimeout(run, 340);
    const onViewport = () => run();
    window.addEventListener('resize', onViewport);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onViewport);
      window.visualViewport.addEventListener('scroll', onViewport);
    }
    setTimeout(() => {
      if (ui.postedRevealToken !== token) return;
      window.removeEventListener('resize', onViewport);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', onViewport);
        window.visualViewport.removeEventListener('scroll', onViewport);
      }
    }, 520);
  }
  function pinFeedToTop() {
    const feed = feedEl();
    if (!feed) return;
    markFeedScrollProgrammatic();
    feed.scrollTop = 0;
  }
  function paintJump() {
    const jump = document.getElementById('pwo-jump');
    const topBtn = document.getElementById('pwo-top');
    const feed = feedEl();
    if (!jump || !topBtn || !feed) return;
    if (ui.editingId || !feedCanScroll()) {
      jump.hidden = true;
      topBtn.hidden = true;
      return;
    }
    const nearBottom = feedNearBottom();
    jump.hidden = nearBottom;
    topBtn.hidden = nearBottom ? feed.scrollTop <= 24 : true;
  }

  function bindShell() {
    const ta = textEl();
    const postBtn = document.getElementById('pwo-post');
    const feed = feedEl();
    const jump = document.getElementById('pwo-jump');
    const topBtn = document.getElementById('pwo-top');
    if (ta) {
      ta.oninput = () => {
        ui.draft = ta.value;
        paintSuggest();
        growComposer();
        setLeaveGuard();
      };
      ta.onfocus = () => { growComposer(); paintSuggest(); };
      ta.onblur = () => { growComposer(); };
      ta.onkeyup = () => { paintSuggest(); };
      ta.onclick = () => { paintSuggest(); };
    }
    if (postBtn) postBtn.onclick = () => saveNew(ta ? ta.value : ui.draft);
    const onFeedScroll = () => {
      if (!ui.feedScrollProgrammatic) ui.postedRevealToken = (ui.postedRevealToken || 0) + 1;
      paintJump();
    };
    if (feed && !ui.feedBound) {
      feed.addEventListener('scroll', onFeedScroll, { passive: true });
      ui.feedBound = true;
    } else if (feed) {
      feed.onscroll = onFeedScroll;
    }
    if (jump) jump.onclick = () => { ui.postedRevealToken = (ui.postedRevealToken || 0) + 1; pinFeedToBottom(); paintJump(); };
    if (topBtn) topBtn.onclick = () => { ui.postedRevealToken = (ui.postedRevealToken || 0) + 1; pinFeedToTop(); paintJump(); };
  }

  function bindFeed() {
    const app = document.getElementById('app');
    if (!app) return;
    app.querySelectorAll('[data-pwo-edit-btn]').forEach(btn => {
      btn.onclick = () => {
        if (ui.movingId) ui.movingId = '';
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
      box.onkeyup = () => { paintEditSuggest(); };
      box.onclick = () => { paintEditSuggest(); };
    });
    app.querySelectorAll('[data-pwo-move]').forEach(btn => {
      btn.onclick = () => {
        if (ui.editingId) { toastMsg('Save or cancel the open edit first.'); return; }
        ui.movingId = btn.dataset.pwoMove;
        paintFeed({ keepScroll: true });
      };
    });
    app.querySelectorAll('[data-pwo-move-done]').forEach(btn => {
      btn.onclick = () => { ui.movingId = ''; paintFeed({ keepScroll: true }); };
    });
    app.querySelectorAll('[data-pwo-move-dir]').forEach(btn => {
      btn.onclick = () => moveCard(btn.dataset.pwoId, btn.dataset.pwoMoveDir);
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
      leaveGuard = () => confirm('Leave without saving this post?');
    } catch (e) { /* ignore */ }
  }

  async function saveNew(text) {
    const clean = trimText(text);
    if (!clean) { toastMsg('Write the post first.'); return; }
    const rec = withSortOrder(blankPost(newId(), clean), ui.posts);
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
      paintFeed({ scrollBottom: true });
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
      paintFeed({ keepScroll: true });
      toastMsg('Saved');
      setLeaveGuard();
    } catch (e) {
      toastMsg('Could not save that post.');
    }
  }

  async function moveCard(id, dir) {
    const prev = ui.posts.slice();
    const next = movePost(ui.posts, id, dir);
    ui.posts = next;
    ui.movingId = id;
    paintFeed({ keepScroll: true });
    try {
      const changed = next.filter(p => {
        const old = prev.find(x => x.id === p.id);
        return !old || Number(old.sort_order) !== Number(p.sort_order) || String(old.updated_at || '') !== String(p.updated_at || '');
      });
      await saveAll(changed.length ? changed : next);
    } catch (e) {
      ui.posts = prev;
      paintFeed({ keepScroll: true });
      toastMsg('Could not move that post.');
    }
  }

  async function deletePost(id) {
    if (!confirm('Delete this post?')) return;
    const prev = ui.posts.slice();
    ui.posts = ui.posts.filter(p => p.id !== id);
    if (ui.editingId === id) { ui.editingId = ''; ui.editDraft = ''; }
    if (ui.movingId === id) ui.movingId = '';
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
    ui.movingId = '';
    ui.feedBound = false;
    ui.suggestHold = null;
  }

  async function viewPeopleWhoOwe() {
    if (typeof setHead === 'function') setHead('People Who Owe');
    ui.editingId = '';
    ui.movingId = '';
    ui.editDraft = '';
    ui.feedBound = false;
    leaveGuardClear();
    enterFeedLayout();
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
    paintShell();
    paintFeed({ scrollBottom: true });
    setLeaveGuard();
  }

  function homeTileHtml() {
    return `<button class="big" data-h="#/owe">People Who Owe</button>`;
  }

  const api = {
    PREFIX, LIKE, OUTCOME,
    key, likePattern, idFromKey, isPostKey, newId, trimText, isEmptyText,
    parse, blankPost, serialize, indexRows, sortPosts, findByDispatchId,
    matchesQuery, filterPosts, formatDay, isPhoneOnlyLine, formatFromDispatch,
    buildFromDispatch, loadAll, save, saveAll, remove, ensureFromDispatch, loadCustomers,
    hasSortOrder, nextSortOrder, withSortOrder, movePost, suggestComposer, applyComposerInsert,
    viewPeopleWhoOwe, homeTileHtml, pwoTeardown,
  };
  root.PeopleWhoOwe = api;
  root.viewPeopleWhoOwe = viewPeopleWhoOwe;
  root.pwoTeardown = pwoTeardown;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
