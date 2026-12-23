/* Dispatch photo-scan helpers. Scan jobs live in app_settings under
   dsp:scan:<scanId>. Drafts stay in memory on this phone until the driver
   posts or saves. Nothing here keeps a GPS point or a stop history. */
(function (root) {
  const SCAN_PREFIX = 'dsp:scan:';
  const SCAN_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
  const POLL_MS = 1500;
  const POLL_TIMEOUT_MS = 60000;

  function scanKey(scanId) { return SCAN_PREFIX + String(scanId || ''); }
  function isScanKey(key) { return String(key || '').indexOf(SCAN_PREFIX) === 0; }
  function validScanId(scanId) { return SCAN_ID_RE.test(String(scanId || '')); }
  function newScanId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function parseScanRecord(raw) {
    let rec = raw;
    if (typeof raw === 'string') {
      try { rec = JSON.parse(raw); } catch (e) { return null; }
    }
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
    const status = String(rec.status || '').toLowerCase();
    return {
      status: status === 'done' || status === 'error' || status === 'pending' ? status : 'pending',
      image_data_url: String(rec.image_data_url || rec.imageDataUrl || ''),
      post_id: rec.post_id == null || rec.post_id === '' ? null : String(rec.post_id),
      created_at: String(rec.created_at || rec.createdAt || ''),
      drafts: normalizeDrafts(rec),
      error: String(rec.error || rec.message || ''),
      note: String(rec.note || ''),
    };
  }
  function matchedByOf(raw) {
    const value = String((raw && (raw.matched_by || raw.match_kind || raw.matchedBy || raw.matchBy)) || '').toLowerCase();
    if (value.indexOf('phone') >= 0) return 'phone';
    if (value.indexOf('address') >= 0) return 'address';
    return '';
  }
  function coerceDraft(raw) {
    if (raw == null) return null;
    if (typeof raw === 'string') raw = { text: raw };
    if (typeof raw !== 'object') return null;
    const text = String(raw.text || raw.draft || raw.body || raw.post || '').trim();
    if (!text) return null;
    const name = String(raw.matched_customer_name || raw.matchedCustomerName || raw.customer_name || raw.customer || '').trim();
    let matchedBy = matchedByOf(raw);
    if (!matchedBy && name) matchedBy = 'address';
    const firstLine = text.split(/\r?\n/).map(s => s.trim()).find(Boolean) || text;
    const label = String(raw.label || raw.title || '').trim() || (firstLine.length > 48 ? firstLine.slice(0, 45) + '...' : firstLine);
    const note = String(raw.note || raw.notes || '').trim();
    return {
      text: text,
      label: label,
      note: note,
      matched_customer_name: name,
      matched_by: matchedBy,
    };
  }
  function normalizeDrafts(raw) {
    let rec = raw;
    if (typeof raw === 'string') {
      try { rec = JSON.parse(raw); } catch (e) { return []; }
    }
    if (!rec) return [];
    let list = [];
    if (Array.isArray(rec)) list = rec;
    else if (typeof rec === 'object') {
      if (Array.isArray(rec.drafts)) list = rec.drafts;
      else if (rec.draft) list = [rec.draft];
      else if (rec.text) list = [rec];
    }
    const out = [];
    list.forEach(item => {
      const draft = coerceDraft(item);
      if (draft) out.push(draft);
    });
    return out;
  }
  function matchChipLabel(draft) {
    const clean = coerceDraft(draft);
    if (!clean || !clean.matched_customer_name) return '';
    if (clean.matched_by === 'phone') return 'Matched by phone: ' + clean.matched_customer_name;
    return 'Matched by address: ' + clean.matched_customer_name;
  }
  function draftPreview(draft, maxLen) {
    const clean = coerceDraft(draft);
    if (!clean) return '';
    const flat = clean.text.replace(/\s+/g, ' ').trim();
    const cap = Math.max(24, Math.round(Number(maxLen) || 90));
    return flat.length > cap ? flat.slice(0, cap - 3) + '...' : flat;
  }
  function pickerState(drafts) {
    return { drafts: normalizeDrafts(Array.isArray(drafts) ? drafts : { drafts: drafts }), used: [] };
  }
  function remainingDrafts(state) {
    const drafts = (state && state.drafts) || [];
    const used = new Set((state && state.used) || []);
    return drafts.map((draft, index) => ({ draft: draft, index: index })).filter(row => !used.has(row.index));
  }
  function markDraftUsed(state, index) {
    const next = pickerState((state && state.drafts) || []);
    next.used = ((state && state.used) || []).slice();
    const i = Number(index);
    if (i >= 0 && i < next.drafts.length && next.used.indexOf(i) < 0) next.used.push(i);
    return next;
  }
  function pickAnotherLabel(state) {
    const n = remainingDrafts(state).length;
    if (!n) return '';
    return 'Pick another (' + n + ' left)';
  }
  function pendingScanRecord(opts) {
    const o = opts || {};
    return {
      status: 'pending',
      image_data_url: String(o.image_data_url || ''),
      post_id: o.post_id ? String(o.post_id) : null,
      created_at: String(o.created_at || new Date().toISOString()),
    };
  }

  const api = {
    SCAN_PREFIX, SCAN_ID_RE, POLL_MS, POLL_TIMEOUT_MS,
    scanKey, isScanKey, validScanId, newScanId, parseScanRecord,
    coerceDraft, normalizeDrafts, matchChipLabel, draftPreview,
    pickerState, remainingDrafts, markDraftUsed, pickAnotherLabel, pendingScanRecord,
  };
  root.DspScan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
