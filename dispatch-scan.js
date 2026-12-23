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
      contact: coerceContact(rec.contact || rec),
    };
  }
  function parsePhoneFromText(text) {
    const m = String(text || '').match(/(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/);
    return m ? m[0].trim() : '';
  }
  function looksLikeAddress(line) {
    const s = String(line || '').trim();
    if (!s) return false;
    if (/\b\d{1,5}\s+[A-Za-z0-9.'#-]+/.test(s) && /\b(?:st|street|ave|avenue|rd|road|blvd|drive|dr|way|cres|crescent|lane|ln|hwy|place|pl|court|ct)\b\.?/i.test(s)) return true;
    return /^\d{1,5}\s+\S+/.test(s) && !/^\$/.test(s);
  }
  function parseAddressFromText(text) {
    const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      if (looksLikeAddress(lines[i])) return lines[i];
    }
    return '';
  }
  function parseNameFromText(text) {
    const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (parsePhoneFromText(line) && digitsOnly(line).length >= 7 && line.replace(/\D+/g, '').length >= 7 && !/[A-Za-z]{3,}/.test(line)) continue;
      if (looksLikeAddress(line)) continue;
      if (/^\$/.test(line) || /^\d+\s+\S+$/.test(line)) continue;
      if (/^[A-Za-z][A-Za-z'’.\-]+(?:\s+[A-Za-z][A-Za-z'’.\-]+){0,4}$/.test(line)) return line;
    }
    return '';
  }
  function digitsOnly(value) {
    return String(value || '').replace(/\D+/g, '');
  }
  function coerceContact(raw, draft) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const nested = src.contact && typeof src.contact === 'object' ? src.contact : {};
    const text = String((draft && draft.text) || src.text || src.draft || src.body || '');
    let name = String(nested.name || src.contact_name || src.customer_name || '').trim();
    let phone = String(nested.phone || nested.tel || src.phone || src.tel || '').trim();
    let address = String(nested.address || src.address || '').trim();
    if (!phone) phone = parsePhoneFromText(text);
    if (!address) address = parseAddressFromText(text);
    if (!name) name = parseNameFromText(text);
    if (!name && draft && draft.matched_customer_name) name = String(draft.matched_customer_name || '').trim();
    if (!name && !phone && !address) return null;
    return { name: name, phone: phone, address: address };
  }
  function contactText(contact) {
    const c = contact || {};
    return [c.name, c.address, c.phone].map(s => String(s || '').trim()).filter(Boolean).join('\n');
  }
  function phoneKey(phone) {
    let d = digitsOnly(phone);
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    return d.length >= 7 ? d.slice(-10) : d;
  }
  function normContact(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function customerPhones(card) {
    return ((card && card.phones) || []).map(p => phoneKey(typeof p === 'object' ? (p.number || p.phone) : p)).filter(Boolean);
  }
  function customerAddresses(card) {
    return ((card && card.addresses) || []).map(a => normContact(typeof a === 'string' ? a : (a && (a.text || a.address)))).filter(Boolean);
  }
  function findSavedCustomer(contact, customers) {
    const c = contact || {};
    const list = customers || [];
    const wantPhone = phoneKey(c.phone);
    if (wantPhone) {
      const byPhone = list.find(card => customerPhones(card).indexOf(wantPhone) >= 0);
      if (byPhone) return byPhone;
    }
    const wantAddr = normContact(c.address);
    if (wantAddr) {
      const byAddr = list.find(card => customerAddresses(card).some(addr => addr === wantAddr || addr.indexOf(wantAddr) >= 0 || wantAddr.indexOf(addr) >= 0));
      if (byAddr) return byAddr;
    }
    const wantName = normContact(c.name);
    if (wantName) {
      const byName = list.find(card => normContact(card.name || [card.first_name, card.last_name].filter(Boolean).join(' ')) === wantName);
      if (byName) return byName;
    }
    return null;
  }
  function contactNeedsSave(draft, customers) {
    const clean = coerceDraft(draft);
    const contact = clean && clean.contact;
    if (!contact || (!contact.name && !contact.phone && !contact.address)) return false;
    const saved = findSavedCustomer(contact, customers);
    if (!saved) return true;
    if (contact.phone && customerPhones(saved).indexOf(phoneKey(contact.phone)) < 0) return true;
    if (contact.address) {
      const want = normContact(contact.address);
      const has = customerAddresses(saved).some(addr => addr === want || addr.indexOf(want) >= 0 || want.indexOf(addr) >= 0);
      if (!has) return true;
    }
    return false;
  }
  function customerDraftFromContact(contact, existing) {
    const c = contact || {};
    const base = existing && typeof existing === 'object' ? Object.assign({}, existing) : { name: c.name || '' };
    if (!base.name && c.name) base.name = c.name;
    const phones = Array.isArray(base.phones) ? base.phones.slice() : [];
    if (c.phone && customerPhones({ phones: phones }).indexOf(phoneKey(c.phone)) < 0) phones.push({ number: c.phone, type: 'Mobile' });
    const addresses = Array.isArray(base.addresses) ? base.addresses.slice() : [];
    if (c.address) {
      const want = normContact(c.address);
      const has = customerAddresses({ addresses: addresses }).some(addr => addr === want || addr.indexOf(want) >= 0 || want.indexOf(addr) >= 0);
      if (!has) addresses.push({ label: 'Home', text: c.address });
    }
    base.phones = phones;
    base.addresses = addresses;
    return base;
  }
  function savedContactLabel(name) {
    const clean = String(name || '').trim();
    return clean ? ('Saved contact: ' + clean) : '';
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
    let text = String(raw.text || raw.draft || raw.body || raw.post || '').trim();
    const contact = coerceContact(raw, { text: text, matched_customer_name: raw.matched_customer_name || raw.matchedCustomerName || '' });
    if (!text && contact) text = contactText(contact);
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
      contact: contact,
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
      else if (rec.text || rec.contact || rec.phone || rec.address) list = [rec];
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
    coerceContact, contactText, contactNeedsSave, findSavedCustomer, customerDraftFromContact, savedContactLabel,
    pickerState, remainingDrafts, markDraftUsed, pickAnotherLabel, pendingScanRecord,
  };
  root.DspScan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
