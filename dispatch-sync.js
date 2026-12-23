/* Offline cache, write queue, live-edit alerts, claim colors, and map styles.
   Dispatch posts, customers, and meet spots may be cached. Unsent composer
   drafts stay in localStorage on this device only. Driver GPS, trails,
   and base locations are never written here. */
(function (root) {
  const CACHE_POSTS = 'depot.dsp.posts';
  const CACHE_CUSTOMERS = 'depot.dsp.customers';
  const CACHE_MEETS = 'depot.dsp.meets';
  const QUEUE_KEY = 'depot.dsp.queue';
  const MAP_STYLE_KEY = 'depot.mapStyle';
  const ALERTS_KEY = 'depot.dsp.alerts';
  const GOOGLE_CLIENT_KEY = 'depot.google.clientId';
  const DRAFT_KEY = 'depot.dsp.draft';
  const SMS_TEMPLATES_CACHE = 'depot.dsp.smsTemplates';
  const UNCLAIMED_PIN = '#4F8AC9';
  const CLAIM_COLORS = ['#C47B4A', '#3D9B7A', '#8B6BB5', '#C45B6A', '#C4A24A', '#4A9BB5', '#6B8F71', '#B56B8A'];
  const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const MAP_STYLES = {
    classic: {
      id: 'classic',
      label: 'Classic Street',
      url: OSM_TILES,
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    },
    dark: {
      id: 'dark',
      label: 'Dark Road',
      url: OSM_TILES,
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
      darkTiles: true,
    },
    satellite: {
      id: 'satellite',
      label: 'Satellite',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
      maxZoom: 19,
    },
    terrain: {
      id: 'terrain',
      label: 'Clean Terrain',
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenStreetMap, SRTM &copy; OpenTopoMap',
      maxZoom: 17,
    },
  };

  function store() {
    try { return root.localStorage; } catch (e) { return null; }
  }
  function readJson(key, fallback) {
    const ls = store();
    if (!ls) return fallback;
    try {
      const raw = ls.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function writeJson(key, value) {
    const ls = store();
    if (!ls) return false;
    try { ls.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function readText(key) {
    const ls = store();
    if (!ls) return '';
    try { return ls.getItem(key) || ''; } catch (e) { return ''; }
  }
  function writeText(key, value) {
    const ls = store();
    if (!ls) return false;
    try {
      if (value == null || value === '') ls.removeItem(key);
      else ls.setItem(key, String(value));
      return true;
    } catch (e) { return false; }
  }

  function slimPhotoRef(item) {
    if (!item) return null;
    if (typeof item === 'string') {
      const id = String(item).trim();
      if (!id || id.indexOf('data:') === 0 || id.length > 180) return null;
      return { id: id, w: 0, h: 0 };
    }
    if (typeof item !== 'object') return null;
    const id = String(item.id || '').trim();
    if (!id || id.indexOf('data:') === 0) return null;
    return { id: id, w: Math.max(0, Math.round(Number(item.w) || 0)), h: Math.max(0, Math.round(Number(item.h) || 0)) };
  }
  function slimCachedPosts(posts) {
    return (Array.isArray(posts) ? posts : []).map(post => {
      if (!post || typeof post !== 'object') return post;
      const next = Object.assign({}, post);
      if (next.photos) next.photos = (Array.isArray(next.photos) ? next.photos : []).map(slimPhotoRef).filter(Boolean);
      ['data', 'base64', 'photoData', 'image', 'thumb', 'blob'].forEach(key => {
        if (typeof next[key] === 'string' && next[key].length > 180) delete next[key];
      });
      return next;
    });
  }
  function readCache() {
    return {
      posts: slimCachedPosts(readJson(CACHE_POSTS, [])),
      customers: readJson(CACHE_CUSTOMERS, []),
      meets: readJson(CACHE_MEETS, []),
    };
  }
  function writeCache(bag) {
    const next = bag || {};
    if (next.posts) writeJson(CACHE_POSTS, slimCachedPosts(next.posts));
    if (next.customers) writeJson(CACHE_CUSTOMERS, next.customers);
    if (next.meets) writeJson(CACHE_MEETS, next.meets);
    return readCache();
  }
  function cacheHasData(cache) {
    const c = cache || readCache();
    return (c.posts && c.posts.length) || (c.customers && c.customers.length) || (c.meets && c.meets.length);
  }
  function readSmsTemplatesCache() {
    const raw = readJson(SMS_TEMPLATES_CACHE, null);
    if (raw == null) return null;
    const M = root.DspMap;
    if (M && M.coerceSmsTemplates) return M.coerceSmsTemplates(raw, { allowEmpty: true });
    return Array.isArray(raw) ? raw.map(item => String(item || '').trim()).filter(Boolean) : null;
  }
  function writeSmsTemplatesCache(list) {
    const M = root.DspMap;
    const clean = M && M.coerceSmsTemplates ? M.coerceSmsTemplates(list, { allowEmpty: true }) : (Array.isArray(list) ? list : []);
    return writeJson(SMS_TEMPLATES_CACHE, clean);
  }
  function blankDraft() {
    return { text: '', first: false, park: '', note: false, at: '' };
  }
  function readDraft() {
    const rec = readJson(DRAFT_KEY, null);
    if (!rec || typeof rec !== 'object') return blankDraft();
    return {
      text: String(rec.text || ''),
      first: !!rec.first,
      park: String(rec.park || ''),
      note: !!rec.note,
      at: String(rec.at || ''),
    };
  }
  function writeDraft(rec) {
    const next = {
      text: String((rec && rec.text) || ''),
      first: !!(rec && rec.first),
      park: String((rec && rec.park) || ''),
      note: !!(rec && rec.note),
      at: String((rec && rec.at) || ''),
    };
    const ls = store();
    if (!ls) return next;
    try {
      if (!String(next.text || '').trim()) ls.removeItem(DRAFT_KEY);
      else ls.setItem(DRAFT_KEY, JSON.stringify(next));
    } catch (e) { /* private mode keeps the draft in memory only */ }
    return next;
  }
  function clearDraft() {
    const ls = store();
    if (!ls) return blankDraft();
    try { ls.removeItem(DRAFT_KEY); } catch (e) { /* private mode */ }
    return blankDraft();
  }

  function readQueue() {
    const rows = readJson(QUEUE_KEY, []);
    return Array.isArray(rows) ? rows : [];
  }
  function writeQueue(rows) {
    writeJson(QUEUE_KEY, rows || []);
    return readQueue();
  }
  function enqueue(item) {
    const rows = readQueue();
    const rec = Object.assign({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: new Date().toISOString(),
    }, item || {});
    rows.push(rec);
    writeQueue(compactQueue(rows));
    return rec;
  }
  function compactQueue(rows) {
    const list = (rows || []).slice();
    const last = new Map();
    list.forEach((row, i) => {
      const key = queueKey(row);
      if (key) last.set(key, i);
    });
    return list.filter((row, i) => {
      const key = queueKey(row);
      return !key || last.get(key) === i;
    });
  }
  function queueKey(row) {
    if (!row) return '';
    if (row.kind === 'post' || row.kind === 'post-del') return 'post:' + ((row.payload && row.payload.id) || row.idKey || '');
    if (row.kind === 'customer' || row.kind === 'customer-del') return 'customer:' + ((row.payload && row.payload.id) || row.idKey || '');
    if (row.kind === 'meet' || row.kind === 'meet-del') return 'meet:' + ((row.payload && row.payload.id) || row.idKey || '');
    if (row.kind === 'media' || row.kind === 'media-del') return 'media:' + ((row.payload && row.payload.id) || row.idKey || '');
    return '';
  }
  function queueCount() { return readQueue().length; }
  function statusLabel(opts) {
    const o = opts || {};
    if (o.syncing) return 'Syncing...';
    if (o.offline) {
      const n = o.queued != null ? o.queued : queueCount();
      return n ? ('Offline · ' + n + ' queued') : 'Offline';
    }
    if (o.queued) return 'Syncing...';
    return '';
  }

  function isNotePost(post) {
    return !!(post && (post.is_note || post.kind === 'note'));
  }
  function isOpenStop(post) {
    if (!post || isNotePost(post)) return false;
    return post.status === 'open' || post.status === 'progress' || post.status === 'in_progress' || post.status === 'circle';
  }
  function detectAlerts(prevPosts, nextPosts, opts) {
    const o = opts || {};
    const skip = o.skipIds || new Set();
    const prev = (prevPosts || []).filter(isOpenStop);
    const nextById = new Map((nextPosts || []).map(p => [p.id, p]));
    const alerts = [];
    prev.forEach(old => {
      if (!old || !old.id || skip.has(old.id)) return;
      const neu = nextById.get(old.id);
      if (!neu) {
        alerts.push({ id: old.id, kind: 'cancelled', post: old });
        return;
      }
      if (!isOpenStop(neu) && neu.status === 'done') return;
      const changed = String(neu.updated_at || '') !== String(old.updated_at || '')
        || String(neu.text || '') !== String(old.text || '')
        || String(neu.status || '') !== String(old.status || '')
        || String(neu.claimed_by || '') !== String(old.claimed_by || '');
      if (changed && isOpenStop(neu)) alerts.push({ id: neu.id, kind: 'updated', post: neu });
    });
    return alerts;
  }

  function claimLabel(name) {
    const n = String(name || '').trim();
    return n ? ('Claimed · ' + n) : '';
  }
  function claimColor(name) {
    const n = String(name || '').trim();
    if (!n) return UNCLAIMED_PIN;
    let hash = 0;
    for (let i = 0; i < n.length; i++) hash = ((hash << 5) - hash) + n.charCodeAt(i);
    return CLAIM_COLORS[Math.abs(hash) % CLAIM_COLORS.length];
  }
  function applyClaim(post, me, meId, nowIso) {
    const p = Object.assign({}, post, { updated_at: nowIso || new Date().toISOString() });
    const mine = (meId && p.claimed_by_id && p.claimed_by_id === meId) || (me && p.claimed_by && p.claimed_by === me);
    if (mine) {
      p.claimed_by = '';
      p.claimed_by_id = '';
    } else {
      p.claimed_by = me || '';
      p.claimed_by_id = meId || '';
    }
    return p;
  }
  function claimedDrivers(posts) {
    const names = [];
    const seen = new Set();
    (posts || []).forEach(p => {
      if (!isOpenStop(p)) return;
      const name = String(p.claimed_by || '').trim();
      if (!name || seen.has(name)) return;
      seen.add(name);
      names.push(name);
    });
    return names;
  }

  function savedMapStyle() {
    const id = readText(MAP_STYLE_KEY);
    if (!id || id === 'clean') return '';
    return MAP_STYLES[id] ? id : '';
  }
  function defaultMapStyle(night) {
    return night ? 'dark' : 'classic';
  }
  function resolveMapStyle(night) {
    const saved = savedMapStyle();
    if (saved) return saved;
    const raw = readText(MAP_STYLE_KEY);
    if (raw === 'clean') return defaultMapStyle(!!night);
    return defaultMapStyle(!!night);
  }
  function saveMapStyle(id) {
    const next = id === 'clean' ? defaultMapStyle(false) : id;
    if (!MAP_STYLES[next]) return resolveMapStyle(false);
    writeText(MAP_STYLE_KEY, next);
    return next;
  }
  function mapStyle(id) {
    if (id === 'clean' || !MAP_STYLES[id]) return MAP_STYLES.classic;
    return MAP_STYLES[id];
  }

  function alertsMuted() {
    return readText(ALERTS_KEY) === '0';
  }
  function setAlertsMuted(muted) {
    writeText(ALERTS_KEY, muted ? '0' : '1');
    return alertsMuted();
  }
  function googleClientId() { return readText(GOOGLE_CLIENT_KEY); }
  function saveGoogleClientId(id) {
    writeText(GOOGLE_CLIENT_KEY, String(id || '').trim());
    return googleClientId();
  }

  function playChime() {
    const Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return false;
    try {
      const ctx = new Ctx();
      const now = ctx.currentTime;
      [[523.25, 0], [659.25, 0.12]].forEach(([freq, delay]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.08, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + 0.24);
      });
      setTimeout(() => { try { ctx.close(); } catch (e) { /* already closed */ } }, 600);
      return true;
    } catch (e) { return false; }
  }

  const api = {
    CACHE_POSTS, CACHE_CUSTOMERS, CACHE_MEETS, QUEUE_KEY, MAP_STYLE_KEY, ALERTS_KEY, GOOGLE_CLIENT_KEY, DRAFT_KEY, SMS_TEMPLATES_CACHE,
    UNCLAIMED_PIN, CLAIM_COLORS, MAP_STYLES,
    slimCachedPosts, readCache, writeCache, cacheHasData, readSmsTemplatesCache, writeSmsTemplatesCache, readDraft, writeDraft, clearDraft,
    readQueue, writeQueue, enqueue, compactQueue, queueCount, statusLabel,
    detectAlerts, isNotePost, isOpenStop, claimLabel, claimColor, applyClaim, claimedDrivers,
    savedMapStyle, defaultMapStyle, resolveMapStyle, saveMapStyle, mapStyle,
    alertsMuted, setAlertsMuted, googleClientId, saveGoogleClientId, playChime,
  };
  root.DspSync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
