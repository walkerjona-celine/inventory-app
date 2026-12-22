/* Retail Night End notes. Pure helpers, no DOM.
   Each day's notes live in app_settings under ne:notes:YYYY-MM-DD so they stay
   separate from the posted Night End text and from dsp:% / access:role:% keys. */
(function (root) {
  const PREFIX = 'ne:notes:';
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const KEY_RE = /^ne:notes:(\d{4}-\d{2}-\d{2})$/;

  const isDate = d => DATE_RE.test(String(d || ''));
  const key = date => PREFIX + date;
  const likePattern = () => PREFIX + '%';
  function dateFromKey(k) {
    const m = String(k || '').match(KEY_RE);
    return m ? m[1] : null;
  }
  const addDays = (iso, n) => {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  function recentDays(todayIso, count) {
    const n = count == null ? 3 : Number(count);
    const out = [];
    if (!isDate(todayIso) || !(n > 0)) return out;
    for (let i = 0; i < n; i++) out.push(addDays(todayIso, -i));
    return out;
  }
  function trimText(text) { return String(text == null ? '' : text).trim(); }
  function isEmptyText(text) { return !trimText(text); }

  function parse(value, date) {
    if (value == null || value === '') return null;
    let obj = value;
    if (typeof value === 'string') {
      const raw = value.trim();
      if (!raw) return null;
      try { obj = JSON.parse(raw); }
      catch (e) {
        const text = trimText(raw);
        return text ? { business_date: isDate(date) ? date : '', text, updated_at: '', updated_by: '' } : null;
      }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const text = trimText(obj.text);
    if (!text) return null;
    const business_date = isDate(obj.business_date) ? obj.business_date : (isDate(date) ? date : '');
    return {
      business_date,
      text,
      updated_at: obj.updated_at ? String(obj.updated_at) : '',
      updated_by: obj.updated_by ? String(obj.updated_by) : '',
    };
  }

  function build(date, text, updated_at, updated_by) {
    return {
      business_date: date,
      text: trimText(text),
      updated_at: updated_at || '',
      updated_by: updated_by || '',
    };
  }

  function serialize(rec) {
    const row = build(rec && rec.business_date, rec && rec.text, rec && rec.updated_at, rec && rec.updated_by);
    return JSON.stringify({
      business_date: row.business_date,
      text: row.text,
      updated_at: row.updated_at,
      updated_by: row.updated_by,
    });
  }

  function indexByDate(rows) {
    const out = {};
    (rows || []).forEach(r => {
      const d = dateFromKey(r && r.key);
      if (!d) return;
      const rec = parse(r && r.value, d);
      if (rec) out[d] = rec;
    });
    return out;
  }

  function hasNotes(rec) { return !!(rec && trimText(rec.text)); }

  function snippet(text, max) {
    const s = trimText(text).replace(/\s+/g, ' ');
    const n = max == null ? 80 : Number(max);
    if (!s) return '';
    if (!(n > 0) || s.length <= n) return s;
    return s.slice(0, n - 1).trimEnd() + '\u2026';
  }

  const api = {
    PREFIX, key, likePattern, dateFromKey, isDate, addDays, recentDays,
    trimText, isEmptyText, parse, build, serialize, indexByDate, hasNotes, snippet,
  };
  root.NightEndNotes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
