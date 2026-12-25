/* Customer cards, meet spots, vCard/CSV, and post nudges. Pure logic, no DOM.
   Customer addresses are delivery addresses only. Meet pins are saved spots, not a trail.
   Nothing here stores a base, a restock location, or a history of stops. */
(function (root) {
  const CHAINS = [
    { id: 'timhortons', names: ['tim hortons', 'tim horton', 'timhortons', 'tims', "timmy's", 'timmys', 'timmy'] },
    { id: 'walmart', names: ['walmart', 'wal mart', 'wal-mart'] },
    { id: 'homedepot', names: ['home depot', 'homedepot', 'hdepot'] },
    { id: 'coop', names: ['co-op', 'coop', 'co op'] },
    { id: 'petrocanada', names: ['petro canada', 'petrocanada', 'petro-canada', 'petro'] },
    { id: 'domo', names: ['domo'] },
    { id: 'aw', names: ['a&w', 'a and w'] },
    { id: 'cibc', names: ['cibc'] },
    { id: 'dollarstore', names: ['dollar store', 'dollarama'] },
    { id: 'mcdonalds', names: ['mcdonalds', "mcdonald's", 'mcdonald'] },
    { id: 'starbucks', names: ['starbucks'] },
    { id: 'seveneleven', names: ['7 eleven', '7-eleven', 'seven eleven', 'seveneleven'] },
    { id: 'canadiantire', names: ['canadian tire'] },
    { id: 'costco', names: ['costco'] },
    { id: 'superstore', names: ['superstore', 'real canadian superstore'] },
    { id: 'safeway', names: ['safeway'] },
    { id: 'esso', names: ['esso'] },
    { id: 'shell', names: ['shell'] },
  ];
  const NAME_STOP = {
    delivered: 1, done: 1, paid: 1, received: 1, recieved: 1, exchanged: 1, traded: 1, completed: 1,
    rush: 1, asap: 1, urgent: 1, priority: 1, boxes: 1, box: 1, cartons: 1, carton: 1,
    cash: 1, gas: 1, fuel: 1, parking: 1, tomorrow: 1, tmrw: 1, today: 1, tonight: 1,
    please: 1, order: 1, stop: 1, meet: 1, pickup: 1, drop: 1, hold: 1, parked: 1,
    monday: 1, tuesday: 1, wednesday: 1, thursday: 1, friday: 1, saturday: 1, sunday: 1,
    new: 1, customer: 1, cust: 1, client: 1, first: 1, time: 1, and: 1, the: 1, for: 1,
    at: 1, by: 1, near: 1, around: 1, after: 1, before: 1, with: 1, from: 1,
  };
  const PHONE_TYPES = ['Mobile', 'Home', 'Work', 'Other'];
  const ADDRESS_TYPES = ['Home', 'Work', 'Other'];
  const MEET_SEED_KEY = 'dsp:meet-seed:saskatoon-v1';
  const MEET_SEED = [
    { id: 'seed-saskatoon-inn', name: 'Saskatoon Inn', aliases: ['Sask Inn', 'Sask In', 'SASK INN', 'SASK IN'], address: '2002 Airport Dr, Saskatoon, SK' },
    { id: 'seed-club-west-bingo', name: 'Club West Bingo', aliases: ['Club West', 'Bingo Hall Club West', 'Bingo'] },
    { id: 'seed-city-centre-bingo', name: 'City Centre Bingo', aliases: ['City Center Bingo'] },
    { id: 'seed-koyle-ave', name: 'Koyle Ave', aliases: ['Koyle', '2401 Koyle Ave'], address: '2401 Koyle Ave, Saskatoon, SK' },
    { id: 'seed-confed-inn', name: 'Confed Inn', aliases: ['Confed', 'Confederation Inn'] },
    { id: 'seed-confed-jysk', name: 'Confed JYSK', aliases: ['Confed. JYSK', 'JYSK Confed'] },
    { id: 'seed-hd-stonebridge', name: 'Home Depot Stonebridge', aliases: ['Stonebridge Home Depot', 'HDepot Stonebridge'] },
    { id: 'seed-hd-circle', name: 'Home Depot Circle Drive', aliases: ['Home Depot on circle drive', 'Home Depot Circle', 'HDepot Circle', 'HDepot'] },
    { id: 'seed-rosewood-tims', name: 'Rosewood Tim Hortons', aliases: ['Rosewood Timmys', "Rosewood Timmy's"] },
    { id: 'seed-tims-mclaughlin', name: 'Tim Hortons McLaughlin Rd', aliases: ['Tim Hortons McLaughlin Road', 'Tim Hortons McLaughlin', 'Timmys McLaughlin'] },
    { id: 'seed-coop-33rd', name: 'Co-op 33rd', aliases: ['Coop 33rd', 'Coop 33', 'Near coop 33rd'] },
    { id: 'seed-walmart-betts', name: 'Walmart Betts Ave', aliases: ['Walmart Betts', 'Betts Walmart'] },
    { id: 'seed-grasswoods-petro', name: 'Grasswoods Petro-Canada', aliases: ['Grasswoods Petro', 'Petro going to Regina', 'Grasswood Petro'] },
    { id: 'seed-whiskey-barrel', name: 'Whiskey Barrel (McKercher)', aliases: ['Whiskey Barrel', 'Whiskey Barrel by Circle K on McKercher', 'Circle K McKercher', 'McKercher'] },
    { id: 'seed-ramada-idylwyld', name: 'Ramada on Idylwyld', aliases: ['Ramada on Idlewild', 'Ramada Idylwyld', 'Ramada'] },
    { id: 'seed-four-points', name: 'Four Points Sheraton', aliases: ['Four Points', 'Sheraton'] },
    { id: 'seed-faithfull-circle', name: 'Faithfull & Circle', aliases: ['Faithful & Circle', 'Faithful and Circle'] },
    { id: 'seed-one-lane', name: 'One Lane Auction', aliases: ['One Lane Auction'] },
    { id: 'seed-buffet-world', name: 'Buffet World', aliases: ['Buffet World'] },
    { id: 'seed-pardeshi', name: 'Pardeshi Bazaar', aliases: ['Pardeshi Bazzar'] },
    { id: 'seed-stonebridge', name: 'Stonebridge', aliases: ['Stonebridge'], pin_exact: false, notes: 'Nearby / approximate' },
    { id: 'cheesetoast-restaurant', name: 'Cheesetoast Restaurant', aliases: ['Cheese Toast', 'Cheesetoast', "Cher's Toast", 'Chers Toast'], address: '2410 22nd St W, Saskatoon, SK', lat: 52.129867, lng: -106.708511 },
  ];

  function pad(n) { return String(n).padStart(2, '0'); }
  function nowIso() { return new Date().toISOString(); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function asList(v) {
    if (Array.isArray(v)) return v.map(x => String(x || '').trim()).filter(Boolean);
    if (v == null || v === '') return [];
    return String(v).split(/[;|,]/).map(x => x.trim()).filter(Boolean);
  }
  function uniq(list) {
    const out = [];
    const seen = new Set();
    (list || []).forEach(item => {
      const key = String(item || '').trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(String(item).trim());
    });
    return out;
  }
  function normText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[''`]/g, "'")
      .replace(/&/g, ' and ')
      .replace(/\band\b/g, ' and ')
      .replace(/[^a-z0-9'+ ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function stripCustomerNamePrice(name) {
    return String(name || '').replace(/\s*(?:\$\s*\d+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?\s*\$)\s*$/g, '').trim();
  }
  function customerNameKey(name) {
    return normText(stripCustomerNamePrice(name));
  }
  function customerNamesMatch(a, b) {
    const left = customerNameKey(a);
    const right = customerNameKey(b);
    return !!(left && right && left === right);
  }
  function customerNameLabels(customer) {
    const c = coerceCustomer(customer);
    const labels = [];
    uniq([c.name].concat(c.aliases || [])).forEach(label => {
      if (label) labels.push(label);
      const stripped = stripCustomerNamePrice(label);
      if (stripped && stripped !== label) labels.push(stripped);
    });
    return uniq(labels).sort((a, b) => b.length - a.length || a.localeCompare(b));
  }
  function nameSpanTokens(text) {
    const raw = String(text || '');
    const re = /[A-Za-z0-9$'+]+|&/g;
    const out = [];
    let m;
    while ((m = re.exec(raw))) {
      const label = m[0];
      const norm = label === '&' ? 'and' : normText(label);
      if (!norm) continue;
      out.push({ start: m.index, end: m.index + label.length, norm: norm });
    }
    return out;
  }
  function findCustomerNameInLine(line, customer) {
    const raw = String(line || '');
    const tokens = nameSpanTokens(raw);
    let best = null;
    customerNameLabels(customer).forEach(label => {
      const need = nameSpanTokens(label).map(t => t.norm).filter(Boolean);
      if (!need.length || tokens.length < need.length) return;
      for (let i = 0; i <= tokens.length - need.length; i++) {
        let hit = true;
        for (let j = 0; j < need.length; j++) {
          if (tokens[i + j].norm !== need[j]) { hit = false; break; }
        }
        if (!hit) continue;
        const start = tokens[i].start;
        const end = tokens[i + need.length - 1].end;
        if (!best || (end - start) > (best.end - best.start) || ((end - start) === (best.end - best.start) && start < best.start)) {
          best = { start: start, end: end, text: raw.slice(start, end) };
        }
      }
    });
    return best;
  }
  function digits(phone) {
    let d = String(phone || '').replace(/\D+/g, '');
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    return d;
  }
  function phoneKey(phone) {
    const d = digits(typeof phone === 'object' && phone ? phone.number : phone);
    return d.length >= 7 ? d.slice(-10) : d;
  }
  function phoneNumber(phone) {
    if (!phone) return '';
    if (typeof phone === 'string') return phone.trim();
    return String(phone.number || phone.phone || phone.tel || '').trim();
  }
  function phoneTypeOf(raw) {
    const t = String(raw || '').trim();
    const up = t.toUpperCase();
    if (/CELL|MOBILE|IPHONE/.test(up) || t === 'Mobile') return 'Mobile';
    if (/HOME/.test(up) || t === 'Home') return 'Home';
    if (/WORK|OFFICE/.test(up) || t === 'Work') return 'Work';
    if (PHONE_TYPES.indexOf(t) >= 0) return t;
    return 'Mobile';
  }
  function vcfTelType(type) {
    if (type === 'Home') return 'HOME';
    if (type === 'Work') return 'WORK';
    if (type === 'Other') return 'OTHER';
    return 'CELL';
  }
  function coercePhone(raw) {
    if (raw == null || raw === '') return null;
    if (typeof raw === 'string') {
      const typed = raw.match(/^(Mobile|Home|Work|Other)\s*[:\-]\s*(.+)$/i);
      if (typed) {
        const number = typed[2].trim();
        return number ? { number: number, type: phoneTypeOf(typed[1]) } : null;
      }
      const number = raw.trim();
      return number ? { number: number, type: 'Mobile' } : null;
    }
    const number = phoneNumber(raw);
    if (!number) return null;
    return { number: number, type: phoneTypeOf(raw.type || raw.TYPE || raw.label) };
  }
  function asPhoneList(v) {
    if (Array.isArray(v)) return v.map(coercePhone).filter(Boolean);
    if (v == null || v === '') return [];
    if (typeof v === 'object') {
      const one = coercePhone(v);
      return one ? [one] : [];
    }
    return String(v).split(/[;|,]/).map(coercePhone).filter(Boolean);
  }
  function uniqPhones(list) {
    const out = [];
    const seen = new Set();
    (list || []).forEach(item => {
      const row = coercePhone(item);
      if (!row) return;
      const key = phoneKey(row.number) || row.number.toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(row);
    });
    return out;
  }
  function splitName(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { first_name: '', last_name: '' };
    if (parts.length === 1) return { first_name: parts[0], last_name: '' };
    return { first_name: parts[0], last_name: parts.slice(1).join(' ') };
  }
  function displayName(card) {
    const c = card || {};
    const joined = [c.first_name, c.last_name].filter(Boolean).join(' ').trim();
    return joined || String(c.company || '').trim() || String(c.name || '').trim() || '';
  }
  function levenshtein(a, b) {
    const s = String(a || '');
    const t = String(b || '');
    if (s === t) return 0;
    if (!s.length) return t.length;
    if (!t.length) return s.length;
    const row = [];
    for (let j = 0; j <= t.length; j++) row[j] = j;
    for (let i = 1; i <= s.length; i++) {
      let prev = i - 1;
      row[0] = i;
      for (let j = 1; j <= t.length; j++) {
        const tmp = row[j];
        const cost = s.charAt(i - 1) === t.charAt(j - 1) ? 0 : 1;
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + cost);
        prev = tmp;
      }
    }
    return row[t.length];
  }
  function fuzzyLimit(phrase) {
    const n = String(phrase || '').replace(/\s+/g, '').length;
    if (n <= 4) return 0;
    if (n <= 7) return 1;
    return 2;
  }
  function fuzzyClose(a, b) {
    const left = normText(a);
    const right = normText(b);
    if (!left || !right) return false;
    if (left === right) return true;
    if (left.charAt(0) !== right.charAt(0)) return false;
    const compactL = left.replace(/\s+/g, '');
    const compactR = right.replace(/\s+/g, '');
    if (Math.min(compactL.length, compactR.length) < 6) return false;
    const limit = Math.min(fuzzyLimit(left), fuzzyLimit(right) || fuzzyLimit(left));
    if (!limit) return false;
    if (Math.abs(left.length - right.length) > limit) return false;
    return levenshtein(left, right) <= limit;
  }
  function hayHasFuzzyPhrase(hay, phrase) {
    if (!phrase) return false;
    if (hayHasPhrase(hay, phrase)) return true;
    const words = String(hay || '').split(' ').filter(Boolean);
    const need = String(phrase).split(' ').filter(Boolean);
    if (!need.length || words.length < need.length) {
      return fuzzyClose(hay, phrase);
    }
    for (let i = 0; i <= words.length - need.length; i++) {
      const slice = words.slice(i, i + need.length).join(' ');
      if (fuzzyClose(slice, phrase)) return true;
    }
    return false;
  }

  function addressTypeOf(raw) {
    const t = String(raw || '').trim();
    const up = t.toUpperCase();
    if (/WORK|OFFICE/.test(up) || t === 'Work') return 'Work';
    if (/OTHER/.test(up) || t === 'Other') return 'Other';
    if (/HOME/.test(up) || t === 'Home') return 'Home';
    if (ADDRESS_TYPES.indexOf(t) >= 0) return t;
    return 'Home';
  }
  function vcfAdrType(label) {
    if (label === 'Work') return 'WORK';
    if (label === 'Other') return 'OTHER';
    return 'HOME';
  }
  function blankAddress(text, label) {
    return { label: addressTypeOf(label || 'Home'), text: String(text || ''), lat: null, lng: null };
  }
  function coerceAddress(raw) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      const text = raw.trim();
      return text ? blankAddress(text, 'Home') : null;
    }
    const text = String(raw.text || raw.address || '').trim();
    const lat = raw.lat == null || raw.lat === '' ? null : Number(raw.lat);
    const lng = raw.lng == null || raw.lng === '' ? null : Number(raw.lng);
    const hasPin = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
    if (!text && !hasPin) return null;
    return { label: addressTypeOf(raw.label || raw.type || raw.TYPE), text: text, lat: hasPin ? lat : null, lng: hasPin ? lng : null };
  }
  function addressKey(addr) {
    const row = coerceAddress(addr);
    if (!row) return '';
    if (row.text) return normText(row.text);
    if (row.lat != null && row.lng != null) return row.lat + ',' + row.lng;
    return '';
  }
  function uniqAddresses(list) {
    const out = [];
    const seen = new Set();
    (list || []).forEach(item => {
      const row = coerceAddress(item);
      if (!row) return;
      const key = addressKey(row);
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(row);
    });
    return out;
  }
  function addressPlaceLine(addr) {
    const row = coerceAddress(addr);
    if (!row) return '';
    if (row.text) return row.text;
    if (row.lat != null && row.lng != null) return row.lat + ', ' + row.lng;
    return '';
  }
  function streetLineForChip(address) {
    let raw = String(address || '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    raw = raw.replace(/,?\s*(canada|united states|usa|u\.s\.a\.)\s*$/i, '').trim();
    raw = raw.replace(/,?\s*[abceghj-nprstvxy]\d[abceghj-nprstv-z][ -]?\d[abceghj-nprstv-z]\d\s*$/i, '').trim();
    raw = raw.replace(/,?\s*\d{5}(?:-\d{4})?\s*$/, '').trim();
    raw = raw.replace(/(?:,\s*|\s+)(saskatchewan|alberta|british columbia|manitoba|ontario|quebec|nova scotia|new brunswick|newfoundland(?: and labrador)?|prince edward island|northwest territories|nunavut|yukon|sk|ab|bc|mb|on|qc|ns|nb|nl|pe|nt|nu|yt)\s*$/i, '').replace(/,\s*$/, '').trim();
    const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return '';
    if (parts.length === 1) return parts[0];
    if (/^(?:unit|apt|apartment|suite|ste|#)\b/i.test(parts[0]) && parts[1]) return parts[0] + ', ' + parts[1];
    if (/\d/.test(parts[0])) return parts[0];
    return parts[0];
  }
  function customerSuggestLabel(name, address, fallback) {
    const who = String(name || '').trim();
    const street = streetLineForChip(address);
    if (street) return who ? (who + ' - ' + street) : street;
    const extra = String(fallback || '').trim();
    if (who && extra) return who + ' - ' + extra;
    return who || extra;
  }
  function usualMeetIdOf(card) {
    if (!card) return '';
    return String(card.usual_meet_id || card.usualMeetId || card.usual_meet || card.usualMeet || '').trim();
  }
  function blankCustomer(name) {
    const split = splitName(name);
    return {
      id: '',
      name: String(name || ''),
      first_name: split.first_name,
      last_name: split.last_name,
      company: '',
      aliases: [],
      phones: [],
      email: '',
      addresses: [],
      referred_by: '',
      usual_meet: '',
      usual_meet_id: '',
      notes: '',
      created_at: '',
      updated_at: '',
      updated_by: '',
    };
  }
  function coerceCustomer(raw) {
    const c = blankCustomer('');
    if (!raw || typeof raw !== 'object') return c;
    c.id = String(raw.id || '');
    c.first_name = String(raw.first_name || raw.firstName || raw.given || '').trim();
    c.last_name = String(raw.last_name || raw.lastName || raw.family || '').trim();
    c.company = String(raw.company || raw.org || raw.organization || '').trim();
    const legacy = String(raw.name || raw.fn || '').trim();
    if (!c.first_name && !c.last_name && legacy) {
      const split = splitName(legacy);
      c.first_name = split.first_name;
      c.last_name = split.last_name;
    }
    c.name = displayName({ first_name: c.first_name, last_name: c.last_name, company: c.company, name: legacy });
    c.aliases = uniq(asList(raw.aliases || raw.nicknames || raw.nickname));
    c.phones = uniqPhones(asPhoneList(raw.phones || raw.phone || raw.tel));
    c.email = String(raw.email || raw.mail || '').trim();
    const addrSrc = raw.addresses || raw.address || [];
    const addrList = Array.isArray(addrSrc) ? addrSrc : [addrSrc];
    c.addresses = uniqAddresses(addrList);
    c.referred_by = String(raw.referred_by || raw.referredBy || '').trim();
    c.usual_meet_id = usualMeetIdOf(raw);
    c.usual_meet = c.usual_meet_id;
    c.notes = String(raw.notes || raw.note || '').trim();
    c.created_at = raw.created_at || '';
    c.updated_at = raw.updated_at || raw.created_at || '';
    c.updated_by = raw.updated_by || '';
    return c;
  }
  function customerHasPhone(c) { return !!(c && (c.phones || []).some(p => phoneKey(p))); }
  function customerHasAddress(c) {
    return !!(c && (c.addresses || []).some(a => (a && (a.text || (a.lat != null && a.lng != null && Number.isFinite(a.lat) && Number.isFinite(a.lng))))));
  }
  function customerMissing(c) {
    const miss = [];
    if (!c) return ['card', 'phone', 'address'];
    if (!customerHasPhone(c)) miss.push('phone');
    if (!customerHasAddress(c)) miss.push('address');
    return miss;
  }
  function customerSearchBlob(c) {
    return normText([
      c.name,
      c.first_name,
      c.last_name,
      c.company,
      c.email,
      (c.aliases || []).join(' '),
      (c.phones || []).map(phoneNumber).join(' '),
      (c.addresses || []).map(a => [a.label || '', a.text || ''].join(' ')).join(' '),
      c.referred_by,
      c.usual_meet_id,
      c.usual_meet,
      c.notes,
    ].join(' '));
  }
  function compareDisplayNames(a, b) {
    const left = String(a || '').trim();
    const right = String(b || '').trim();
    if (!left && !right) return 0;
    if (!left) return 1;
    if (!right) return -1;
    return left.localeCompare(right, undefined, { sensitivity: 'base', numeric: true });
  }
  function searchCustomers(list, query) {
    const q = normText(query);
    const rows = (list || []).map(coerceCustomer).filter(c => c.id || c.name);
    rows.sort((a, b) => compareDisplayNames(a.name, b.name));
    if (!q) return rows;
    return rows.filter(c => customerSearchBlob(c).indexOf(q) >= 0 || (c.phones || []).some(p => digits(phoneNumber(p)).indexOf(digits(q)) >= 0 && digits(q)));
  }
  function importRowName(row) {
    return String((row && row.incoming && row.incoming.name) || '').trim();
  }
  function sortImportPreview(preview) {
    return (preview || []).map((row, index) => ({ row: row, index: index })).sort((a, b) => {
      return compareDisplayNames(importRowName(a.row), importRowName(b.row)) || (a.index - b.index);
    });
  }
  function importPreviewCounts(preview) {
    const rows = preview || [];
    let created = 0;
    let merged = 0;
    let skipped = 0;
    rows.forEach(row => {
      if (!row || row.action === 'skip') skipped++;
      else if (row.action === 'merge') merged++;
      else created++;
    });
    return { total: rows.length, created: created, merged: merged, skipped: skipped, ready: rows.length - skipped };
  }
  function customerPhrases(customers) {
    const out = [];
    (customers || []).forEach(raw => {
      const c = coerceCustomer(raw);
      uniq([c.name, c.company, c.first_name].concat(c.aliases || []).concat(customerNameLabels(c))).forEach(label => {
        const phrase = normText(label);
        if (phrase && phrase.length >= 3) out.push({ customer: c, phrase: phrase, label: label });
        const stripped = customerNameKey(label);
        if (stripped && stripped !== phrase && stripped.length >= 3) out.push({ customer: c, phrase: stripped, label: label });
      });
    });
    out.sort((a, b) => b.phrase.length - a.phrase.length || a.phrase.localeCompare(b.phrase));
    return out;
  }
  function hayHasPhrase(hay, phrase) {
    if (!phrase) return false;
    return (' ' + hay + ' ').indexOf(' ' + phrase + ' ') >= 0;
  }
  function findCustomerInText(text, customers) {
    const hay = normText(text);
    const phrases = customerPhrases(customers);
    for (let i = 0; i < phrases.length; i++) {
      if (hayHasPhrase(hay, phrases[i].phrase)) return phrases[i].customer;
    }
    return null;
  }
  function cleanGuess(name) {
    let s = String(name || '').replace(/[.,;:!?]+$/g, '').trim();
    s = s.replace(/\b(?:\d+\s+)?(?:boxes?|cartons?|pcs?|cash|tomorrow|tmrw|today|tonight|asap|rush)\b.*$/i, '').trim();
    s = s.replace(/\b(?:at|near|by|around|@)\b.*$/i, '').trim();
    if (!s) return '';
    const first = normText(s).split(' ')[0];
    if (NAME_STOP[first]) return '';
    return s.replace(/\s+/g, ' ');
  }
  function leadingNamePhrase(text) {
    const first = String(text || '').split(/\n/)[0].trim();
    if (!first) return '';
    const cut = first.split(/\b(?:at|near|by|around|@|for)\b|\d/i)[0].trim();
    const words = cut.split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    if (NAME_STOP[normText(words[0])]) return '';
    if (!/^[A-Z]/.test(words[0])) return '';
    return cleanGuess(words.slice(0, 6).join(' '));
  }
  function guessCustomerName(text) {
    const raw = String(text || '');
    let m = raw.match(/\b(?:new\s+customer|customer|cust|client)\s+([A-Za-z][A-Za-z0-9'’.\- ]{0,48})/i);
    if (m) {
      const named = cleanGuess(m[1]);
      if (named) return named;
    }
    m = raw.match(/\bfor\s+([A-Za-z][A-Za-z0-9'’.\- ]{0,48})/i);
    if (m) {
      const named = cleanGuess(m[1]);
      if (named) return named;
    }
    m = raw.match(/\b(?:delivered|done|paid|received|recieved)\s+([A-Z][A-Za-z'’.\-]+(?:\s+[A-Z][A-Za-z'’.\-]+){0,4})/);
    if (m) {
      const named = cleanGuess(m[1]);
      if (named) return named;
    }
    return leadingNamePhrase(raw);
  }
  function resolvePostCustomer(text, customers) {
    const saved = findCustomerInText(text, customers);
    if (saved) return { customer: saved, name: saved.name, saved: true };
    const guess = guessCustomerName(text);
    if (guess) return { customer: null, name: guess, saved: false };
    return { customer: null, name: '', saved: false };
  }
  function maskPhrase(hay, phrase) {
    if (!phrase) return hay;
    const re = new RegExp('(^|\\s)' + phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)', 'g');
    return hay.replace(re, '$1 ');
  }
  function maskCustomerInText(text, customers, hintedName) {
    let hay = normText(text);
    const phrases = customerPhrases(customers).map(p => p.phrase);
    if (hintedName) phrases.unshift(normText(hintedName));
    const lead = leadingNamePhrase(text);
    if (lead) phrases.unshift(normText(lead));
    phrases.sort((a, b) => b.length - a.length);
    phrases.forEach(p => { hay = maskPhrase(hay, p); });
    return hay.replace(/\s+/g, ' ').trim();
  }

  function blankMeet(name) {
    return {
      id: '',
      name: String(name || ''),
      aliases: [],
      address: '',
      lat: null,
      lng: null,
      pin_exact: true,
      notes: '',
      created_at: '',
      updated_at: '',
    };
  }
  function coerceMeet(raw) {
    const m = blankMeet('');
    if (!raw || typeof raw !== 'object') return m;
    m.id = String(raw.id || '');
    m.name = String(raw.name || '').trim();
    m.aliases = uniq(asList(raw.aliases));
    m.address = String(raw.address || '').trim();
    const lat = raw.lat == null || raw.lat === '' ? null : Number(raw.lat);
    const lng = raw.lng == null || raw.lng === '' ? null : Number(raw.lng);
    if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) { m.lat = lat; m.lng = lng; }
    m.pin_exact = raw.pin_exact !== false && raw.pin_exact !== 'approx' && raw.approximate !== true;
    if (raw.pin_exact === false || raw.approximate === true || raw.pin_kind === 'approx') m.pin_exact = false;
    m.notes = String(raw.notes || '').trim();
    m.created_at = raw.created_at || '';
    m.updated_at = raw.updated_at || raw.created_at || '';
    return m;
  }
  function meetHasPlace(m) {
    const meet = coerceMeet(m);
    return !!(meet.address || (meet.lat != null && meet.lng != null && Number.isFinite(meet.lat) && Number.isFinite(meet.lng)));
  }
  function meetHasPin(m) {
    const meet = coerceMeet(m);
    return meet.lat != null && meet.lng != null && Number.isFinite(meet.lat) && Number.isFinite(meet.lng);
  }
  function meetSearchBlob(m) {
    return normText([m.name, (m.aliases || []).join(' '), m.address, m.notes, m.pin_exact ? 'exact' : 'approximate nearby'].join(' '));
  }
  function searchMeets(list, query) {
    const q = normText(query);
    const rows = (list || []).map(coerceMeet).filter(m => m.id || m.name);
    rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    if (!q) return rows;
    return rows.filter(m => meetSearchBlob(m).indexOf(q) >= 0 || fuzzyClose(m.name, q) || (m.aliases || []).some(a => fuzzyClose(a, q)));
  }
  function meetPhrases(meets) {
    const out = [];
    (meets || []).forEach(raw => {
      const m = coerceMeet(raw);
      uniq([m.name].concat(m.aliases || [])).forEach(label => {
        const phrase = normText(label);
        if (phrase) out.push({ meet: m, phrase: phrase, label: label });
      });
    });
    out.sort((a, b) => b.phrase.length - a.phrase.length);
    return out;
  }
  function findChain(hay) {
    const text = ' ' + normText(hay) + ' ';
    let best = null;
    CHAINS.forEach(chain => {
      chain.names.forEach(name => {
        const phrase = normText(name);
        if (!phrase) return;
        if (text.indexOf(' ' + phrase + ' ') >= 0) {
          if (!best || phrase.length > best.phrase.length) best = { chain: chain, phrase: phrase };
        }
      });
    });
    return best;
  }
  function chainHasBranch(hay, chainHit) {
    if (!chainHit) return false;
    const text = normText(hay);
    const padded = ' ' + text + ' ';
    const needle = ' ' + chainHit.phrase + ' ';
    const idx = padded.indexOf(needle);
    if (idx < 0) return false;
    const after = padded.slice(idx + needle.length).trim();
    if (!after) return false;
    const next = after.split(' ')[0];
    if (!next || NAME_STOP[next] || /^\d+$/.test(next)) return false;
    return true;
  }
  function usualMeetFor(customer, meets) {
    const key = usualMeetIdOf(customer);
    if (!key) return null;
    const list = (meets || []).map(coerceMeet);
    return list.find(m => m.id === key) || list.find(m => normText(m.name) === normText(key)) || null;
  }
  function collectMeetHits(hay, meets, fuzzy) {
    const hits = [];
    meetPhrases(meets).forEach(item => {
      if (hayHasPhrase(hay, item.phrase) || (fuzzy && hayHasFuzzyPhrase(hay, item.phrase))) hits.push(item);
    });
    hits.sort((a, b) => b.phrase.length - a.phrase.length);
    return hits;
  }
  function meetPhraseGuarded(meetPhrase, guardPhrases) {
    return (guardPhrases || []).some(cp => cp && cp !== meetPhrase && cp.length > meetPhrase.length && hayHasPhrase(cp, meetPhrase));
  }
  function guessLooksLikeMeet(guess, meets) {
    const phrase = normText(guess);
    if (!phrase) return false;
    return meetPhrases(meets).some(item => item.phrase === phrase || fuzzyClose(item.phrase, phrase));
  }
  function matchMeet(text, meets, customers, customerHint) {
    const resolved = customerHint || resolvePostCustomer(text, customers);
    const masked = maskCustomerInText(text, customers, resolved && resolved.name);
    const hayFull = normText(text);
    const guard = [];
    customerPhrases(customers).forEach(item => {
      if (hayHasPhrase(hayFull, item.phrase)) guard.push(item.phrase);
    });
    if (resolved && resolved.name && !guessLooksLikeMeet(resolved.name, meets)) guard.push(normText(resolved.name));
    const lead = leadingNamePhrase(text);
    if (lead && !guessLooksLikeMeet(lead, meets)) guard.push(normText(lead));
    let hits = collectMeetHits(hayFull, meets, false).filter(h => !meetPhraseGuarded(h.phrase, guard));
    if (!hits.length) hits = collectMeetHits(hayFull, meets, true).filter(h => !meetPhraseGuarded(h.phrase, guard));
    if (!hits.length) {
      hits = collectMeetHits(masked, meets, false);
      if (!hits.length) hits = collectMeetHits(masked, meets, true);
    }
    if (hits.length) {
      const bestLen = hits[0].phrase.length;
      const top = hits.filter(h => h.phrase.length === bestLen);
      const ids = uniq(top.map(h => h.meet.id || h.meet.name));
      if (ids.length === 1) {
        const meet = top[0].meet;
        return {
          kind: 'match',
          meet: meet,
          phrase: top[0].label,
          needsPlace: !meetHasPlace(meet),
          masked: masked,
        };
      }
    }
    const hay = masked;
    const chain = findChain(hay);
    if (chain && !chainHasBranch(hay, chain)) {
      const usual = usualMeetFor(resolved && resolved.customer, meets);
      return {
        kind: 'branch',
        chain: chain.chain.id,
        chainLabel: chain.phrase,
        suggest: usual,
        masked: hay,
      };
    }
    if (chain && chainHasBranch(hay, chain) && !hits.length) {
      return { kind: 'unknown-branch', chain: chain.chain.id, chainLabel: chain.phrase, masked: hay };
    }
    return { kind: 'none', masked: hay };
  }
  function postMeetSpot(post, meets, customers) {
    if (!post) return null;
    const id = String(post.meet_spot_id || post.meetSpotId || '').trim();
    if (id) {
      const found = (meets || []).map(coerceMeet).find(m => m && m.id === id);
      if (found) return found;
      return { id: id, name: '', aliases: [], address: '', lat: null, lng: null };
    }
    const hit = matchMeet(post.text, meets, customers);
    if (hit && hit.kind === 'match' && hit.meet) return hit.meet;
    return null;
  }

  function composerToken(text, caret) {
    const src = String(text || '');
    const at = caret == null ? src.length : Math.max(0, Math.min(src.length, caret));
    const before = src.slice(0, at);
    const lineStart = before.lastIndexOf('\n') + 1;
    const line = before.slice(lineStart);
    const wordMatch = line.match(/(\S+)$/);
    return {
      line: line,
      word: wordMatch ? wordMatch[1] : '',
      lineStart: lineStart,
      wordStart: wordMatch ? at - wordMatch[1].length : at,
      caret: at,
      lineIndex: before.split('\n').length - 1,
    };
  }
  function compactProduct(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function tightProduct(s) {
    return compactProduct(s).replace(/\s+/g, '');
  }
  const PRODUCT_ALIASES = {
    'CF Nexus Style': ['cf nexus style', 'cfs nexus style', 'brown cf', 'the brown cf', 'canadian cf', 'cf brown', 'cf - brown'],
    'CL Nexus Style': ['cl nexus style', 'nexus style cls', 'brown cl', 'the brown cl', 'canadian cl', 'cl brown', 'cl - brown'],
    'dM Original': ['dumont', 'dumont original', 'dm', 'dm original'],
    PFM: ['playfair menthol'],
    PFF: ['playfair full'],
    PFL: ['playfair light'],
    RGL: ['rolled gold light'],
    RGF: ['rolled gold full'],
    GB: ['goose blue', 'goose light', 'gl'],
    GR: ['goose red', 'goose full', 'gf'],
    DL: ['discount', 'discount light', 'discount lights', 'discount blue'],
    DF: ['discount full', 'discount fulls', 'discount red'],
    'CS R': ['cs r', 'cs real'],
    'CS R (25 pac)': ['cs r 25 pac', 'cs_r', '25 pac'],
  };
  const FALLBACK_PRODUCTS = [
    { code: 'BF', display_name: 'BF', active: true },
    { code: 'BL', display_name: 'BL', active: true },
    { code: 'CANADIAN_CF', display_name: 'CF Nexus Style', active: true },
    { code: 'CANADIAN_CL', display_name: 'CL Nexus Style', active: true },
    { code: 'CF', display_name: 'CF', active: true },
    { code: 'CL', display_name: 'CL', active: true },
    { code: 'CM', display_name: 'CM', active: true },
    { code: 'CO', display_name: 'CO', active: true },
    { code: 'CS', display_name: 'CS', active: true },
    { code: 'DL', display_name: 'DL', active: true },
    { code: 'DF', display_name: 'DF', active: true },
    { code: 'DM_ORIGINAL', display_name: 'dM Original', active: true },
    { code: 'GB', display_name: 'GB', active: true },
    { code: 'GR', display_name: 'GR', active: true },
    { code: 'NF', display_name: 'NF', active: true },
    { code: 'NL', display_name: 'NL', active: true },
    { code: 'NL_R', display_name: 'NL R', active: true },
    { code: 'PFF', display_name: 'PFF', active: true },
    { code: 'PFL', display_name: 'PFL', active: true },
    { code: 'PFM', display_name: 'PFM', active: true },
    { code: 'PUTTERS', display_name: 'Putters', active: true },
    { code: 'RGF', display_name: 'RGF', active: true },
    { code: 'RGL', display_name: 'RGL', active: true },
    { code: 'CS_REAL', display_name: 'CS R', active: true },
    { code: 'CS_R', display_name: 'CS R (25 pac)', active: true },
  ];
  function aliasesForProduct(display, code, liveAliases, aliasesSaved) {
    const names = [];
    const add = value => {
      const t = String(value || '').trim();
      if (t && names.indexOf(t) < 0) names.push(t);
    };
    add(display);
    add(code);
    if (aliasesSaved && Array.isArray(liveAliases)) {
      liveAliases.forEach(add);
      return names;
    }
    if (Array.isArray(liveAliases)) liveAliases.forEach(add);
    (PRODUCT_ALIASES[display] || []).forEach(add);
    Object.keys(PRODUCT_ALIASES).forEach(key => {
      if (compactProduct(key) === compactProduct(display)) PRODUCT_ALIASES[key].forEach(add);
    });
    return names;
  }
  function productCatalog(live) {
    const source = (live && live.length) ? live : FALLBACK_PRODUCTS;
    const out = [];
    const seen = {};
    source.forEach(raw => {
      if (!raw || raw.active === false) return;
      const label = String(raw.display_name || raw.name || raw.code || '').trim();
      const code = String(raw.code || label).trim();
      if (!label) return;
      const key = compactProduct(label) + '|' + compactProduct(code);
      if (seen[key]) return;
      seen[key] = true;
      const liveAliases = raw.aliasList || raw.aliases;
      out.push({
        code: code,
        abbrev: label,
        label: label,
        aliases: aliasesForProduct(label, code, liveAliases, !!raw.aliasesSaved),
      });
    });
    return out;
  }
  function parseProductLine(line) {
    const raw = String(line || '');
    const qty = raw.match(/^(\s*)(\d+(?:\.\d+)?)(\s*)(.*)$/);
    if (qty) {
      return { lead: qty[1], qty: qty[2], gap: qty[3], token: qty[4], hasQty: true };
    }
    const plain = raw.match(/^(\s*)(.*)$/);
    return { lead: (plain && plain[1]) || '', qty: '', gap: '', token: (plain && plain[2]) || '', hasQty: false };
  }
  function isPriceLine(line) {
    const t = String(line || '');
    return /^\s*\$\s*\d/.test(t) || /^\s*\$\s*$/.test(t) || /^\s*\d+(?:[.,]\d{1,2})?\s*\$\s*$/.test(t);
  }
  function isBareAmountLine(line) {
    return /^\s*\d+(?:[.,]\d{1,2})?\s*$/.test(String(line || ''));
  }
  function isMoneyOrAmountLine(line) {
    return isPriceLine(line) || isBareAmountLine(line);
  }
  function isPayOrMemoLine(line) {
    const t = String(line || '').trim();
    if (!t) return false;
    if (isPriceLine(t)) return true;
    return /^(paid|owes|cash|e-?transfer|etransfer|delivered|done|received|recieved|exchanged|traded|completed)\b/i.test(t);
  }
  function priceAboveCursor(text, caret) {
    const src = String(text || '');
    const at = caret == null ? src.length : Math.max(0, Math.min(src.length, caret));
    const before = src.slice(0, at);
    const lineStart = before.lastIndexOf('\n') + 1;
    return src.slice(0, lineStart).split('\n').some(isPriceLine);
  }
  function qtySpaceProductLine(line) {
    const parsed = parseProductLine(line);
    return !!(parsed.hasQty && parsed.gap);
  }
  function productSuggestOpen(text, caret) {
    const token = composerToken(text, caret);
    if (priceAboveCursor(text, caret) || isPriceLine(token.line)) return false;
    if (token.lineIndex <= 0) return qtySpaceProductLine(token.line);
    return true;
  }
  function productSuggestOnly(text, caret, products) {
    const token = composerToken(text, caret);
    if (priceAboveCursor(text, caret) || isPriceLine(token.line)) return false;
    if (token.lineIndex > 0 && isPayOrMemoLine(token.line)) return false;
    if (qtySpaceProductLine(token.line)) return true;
    if (token.lineIndex > 0 && suggestProducts(token.line, products).length) return true;
    return false;
  }
  function productNeedles(item) {
    return (item.aliases || []).concat([item.abbrev, item.label, item.code]).map(compactProduct).filter(Boolean);
  }
  function productMatchesQuery(item, query) {
    const q = compactProduct(query);
    const tight = tightProduct(query);
    if (!q && !tight) return true;
    return productNeedles(item).some(needle => needle.indexOf(q) === 0 || tightProduct(needle).indexOf(tight) === 0);
  }
  function productExactMatch(item, query) {
    const q = compactProduct(query);
    const tight = tightProduct(query);
    if (!q) return false;
    return productNeedles(item).some(needle => needle === q || tightProduct(needle) === tight);
  }
  function looksLikePhoneLine(line) {
    const t = String(line || '').trim();
    return !!t && digits(t).length >= 7 && !/[A-Za-z]/.test(t);
  }
  function plausibleProductQty(qty) {
    const n = Number(qty);
    if (!isFinite(n) || n < 0) return false;
    return String(qty).indexOf('.') >= 0 || n <= 9;
  }
  function productLineReady(parsed, catalog) {
    if (looksLikePhoneLine((parsed.qty || '') + (parsed.gap || '') + (parsed.token || ''))) return false;
    const token = String(parsed.token || '').trim();
    if (parsed.hasQty) {
      if (!parsed.gap && !token) return false;
      if (!token) return plausibleProductQty(parsed.qty);
      return catalog.some(item => productMatchesQuery(item, token));
    }
    if (!token || !/^[A-Za-z]/.test(token)) return false;
    return catalog.some(item => productMatchesQuery(item, token));
  }
  function suggestProducts(line, live) {
    const catalog = productCatalog(live);
    const parsed = parseProductLine(line);
    if (!productLineReady(parsed, catalog)) return [];
    const token = String(parsed.token || '').trim();
    const hits = catalog.filter(item => productMatchesQuery(item, token)).sort((a, b) => {
      const aExact = productExactMatch(a, token) ? 0 : 1;
      const bExact = productExactMatch(b, token) ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      if (a.abbrev.length !== b.abbrev.length) return a.abbrev.length - b.abbrev.length;
      return a.abbrev.localeCompare(b.abbrev);
    });
    return hits.slice(0, 12).map(item => ({
      kind: 'product',
      id: item.code,
      abbrev: item.abbrev,
      label: item.label,
      insert: item.abbrev,
    }));
  }
  function applyProductInsert(text, caret, insert) {
    const token = composerToken(text, caret);
    const parsed = parseProductLine(token.line);
    const src = String(text || '');
    const abbrev = String(insert || '').trim();
    const replacement = parsed.hasQty
      ? (parsed.lead + parsed.qty + (parsed.gap || ' ') + abbrev)
      : (parsed.lead + abbrev);
    const next = src.slice(0, token.lineStart) + replacement + src.slice(token.caret);
    return { text: next, caret: token.lineStart + replacement.length };
  }
  function customerPlaceLine(card) {
    const c = coerceCustomer(card);
    return addressPlaceLine((c.addresses || [])[0]);
  }
  function savedAddresses(card) {
    return (coerceCustomer(card).addresses || []).filter(a => addressPlaceLine(a));
  }
  function customerNeedsChoice(card, meets) {
    const addrs = savedAddresses(card);
    return addrs.length >= 2 || !!usualMeetFor(card, meets);
  }
  function customerPrimaryPhone(card) {
    const phones = coerceCustomer(card).phones || [];
    for (let i = 0; i < phones.length; i++) {
      const num = phoneNumber(phones[i]);
      if (phoneKey(num)) return num;
    }
    return '';
  }
  function customerInsertText(card, place) {
    const c = coerceCustomer(card);
    const name = c.name || '';
    const phone = customerPrimaryPhone(c);
    const lines = [name];
    if (place) lines.push(place);
    if (phone) lines.push(phone);
    return lines.join('\n') + '\n';
  }
  function customerInsertChoices(card, meets) {
    const c = coerceCustomer(card);
    const choices = [];
    savedAddresses(c).forEach(addr => {
      const place = addressPlaceLine(addr);
      choices.push({
        kind: 'address',
        id: c.id,
        label: addr.label || 'Home',
        insert: customerInsertText(c, place),
        address: place,
      });
    });
    const usual = usualMeetFor(c, meets);
    if (usual) {
      const place = usual.address || usual.name;
      choices.push({
        kind: 'meet',
        id: c.id,
        meetId: usual.id,
        label: 'Meet: ' + usual.name,
        insert: customerInsertText(c, place),
        address: place,
      });
    }
    if (customerNeedsChoice(c, meets) || !choices.length) {
      choices.push({
        kind: 'name',
        id: c.id,
        label: 'Name only',
        insert: customerInsertText(c, ''),
        address: '',
      });
    }
    return choices;
  }
  function defaultCustomerInsert(card, meets) {
    const c = coerceCustomer(card);
    if (customerNeedsChoice(c, meets)) return '';
    const addrs = savedAddresses(c);
    if (addrs.length === 1) return customerInsertText(c, addressPlaceLine(addrs[0]));
    return customerInsertText(c, '');
  }
  function customerPreviewLine(card, meets) {
    const c = coerceCustomer(card);
    const bits = savedAddresses(c).map(a => ((a.label || 'Home') + ': ' + addressPlaceLine(a)));
    const usual = usualMeetFor(c, meets);
    if (usual) bits.push('Meet: ' + usual.name);
    return bits.join(' · ');
  }
  function looksLikeQtyProductLine(line) {
    const parsed = parseProductLine(line);
    if (!parsed.hasQty) return false;
    const token = String(parsed.token || '').trim();
    if (!token) return true;
    if (/^(?:boxes?|cartons?|pcs?|r)$/i.test(token)) return true;
    const catalog = productCatalog([]);
    return catalog.some(item => productExactMatch(item, token) || productMatchesQuery(item, token));
  }
  function explicitAddressInPost(text) {
    const lines = String(text || '').split(/\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length < 2) return '';
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^\$/.test(line)) continue;
      if (/^\d+(?:\.\d+)?\s*(?:boxes?|cartons?|pcs?|co)?$/i.test(line)) continue;
      if (looksLikeQtyProductLine(line)) continue;
      if (looksLikePhoneLine(line)) continue;
      if (/^-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(line)) continue;
      if (/\d/.test(line) && /[A-Za-z]/.test(line)) return line;
      if (/,/.test(line) && line.length >= 8) return line;
    }
    return '';
  }
  function meetSpotInsertText(meet) {
    return String((coerceMeet(meet).name || '')).trim();
  }
  function meetQueryHits(meet, query) {
    if (isPriceLine(query)) return false;
    const q = normText(query);
    if (!q || q.length < 2 || !/[a-z]/.test(q)) return false;
    const m = coerceMeet(meet);
    const phrases = uniq([m.name].concat(m.aliases || []).concat(m.address ? [m.address] : []));
    if (phrases.some(label => {
      const phrase = normText(label);
      return !!(phrase && (phrase.indexOf(q) >= 0 || q.indexOf(phrase) >= 0 || fuzzyClose(phrase, q) || hayHasFuzzyPhrase(q, phrase)));
    })) return true;
    const blob = normText([m.name, (m.aliases || []).join(' '), m.address].join(' '));
    return blob.indexOf(q) >= 0;
  }
  function suggestMeetSpots(query, meets) {
    const out = [];
    (meets || []).forEach(raw => {
      const m = coerceMeet(raw);
      if (!m.id && !m.name) return;
      if (out.some(item => item.id === m.id)) return;
      if (!meetQueryHits(m, query)) return;
      const insert = meetSpotInsertText(m);
      if (!insert) return;
      out.push({ kind: 'meet', id: m.id, label: m.name, insert: insert });
    });
    return out.slice(0, 8);
  }
  function suggestMeetsForToken(token, meets) {
    const lineQ = String((token && token.line) || '').trim();
    const wordQ = String((token && token.word) || '').trim();
    const seen = {};
    const out = [];
    [lineQ, wordQ].forEach(q => {
      if (!q) return;
      suggestMeetSpots(q, meets).forEach(item => {
        if (seen[item.id]) return;
        seen[item.id] = true;
        out.push(item);
      });
    });
    return out.slice(0, 8);
  }
  function applyMeetSuggestInsert(text, caret, insert) {
    const src = String(text || '');
    const token = composerToken(src, caret);
    const name = String(insert || '').trim();
    if (token.lineIndex > 0) {
      const breakAt = src.slice(token.lineStart).indexOf('\n');
      const lineEnd = breakAt < 0 ? src.length : token.lineStart + breakAt;
      const fullLine = src.slice(token.lineStart, lineEnd);
      const lead = (fullLine.match(/^\s*/) || [''])[0];
      const next = src.slice(0, token.lineStart) + lead + name + src.slice(lineEnd);
      return { text: next, caret: token.lineStart + lead.length + name.length };
    }
    const next = src.slice(0, token.wordStart) + name + src.slice(token.caret);
    return { text: next, caret: token.wordStart + name.length };
  }
  function meetLineMatch(line, meets) {
    const raw = String(line || '').trim();
    if (!raw || isMoneyOrAmountLine(raw)) return null;
    let hit = null;
    (meets || []).map(coerceMeet).forEach(meet => {
      if (hit) return;
      const labels = uniq([meet.name].concat(meet.aliases || []).concat(meet.address ? [meet.address] : []));
      if (labels.some(label => normText(label) && (normText(raw) === normText(label) || normText(raw).indexOf(normText(label)) >= 0))) hit = meet;
    });
    return hit;
  }
  function customerAddressLineMatch(line, customer) {
    if (!customer) return false;
    const raw = String(line || '').trim();
    if (!raw || isMoneyOrAmountLine(raw)) return false;
    const nraw = normText(raw);
    if (!nraw || !/[a-z]/.test(nraw)) return false;
    return savedAddresses(customer).some(addr => {
      const place = addressPlaceLine(addr) || addr.text || '';
      const nplace = normText(place);
      if (!nplace) return false;
      if (nraw === nplace) return true;
      return nraw.indexOf(nplace) === 0 || nplace.indexOf(nraw) === 0;
    });
  }
  function replaceMeetSpotInText(text, meet, meets, customer) {
    const src = String(text || '');
    const name = String((meet && (meet.name || meet)) || '').trim();
    if (!name) return { text: src, caret: src.length };
    const lines = src.split('\n');
    const kept = [];
    let placed = false;
    lines.forEach((line, idx) => {
      if (idx === 0) { kept.push(line); return; }
      const meetHit = meetLineMatch(line, meets);
      const homeHit = customerAddressLineMatch(line, customer);
      if (meetHit || homeHit) {
        if (!placed) { kept.push(name); placed = true; }
        return;
      }
      kept.push(line);
    });
    if (!placed) {
      if (kept.length <= 1) kept.push(name);
      else kept.splice(1, 0, name);
    }
    const next = kept.join('\n');
    return { text: next, caret: next.length };
  }
  function clearMeetSpotFromText(text, meets, customer) {
    const src = String(text || '');
    const lines = src.split('\n');
    const kept = [];
    lines.forEach((line, idx) => {
      if (idx === 0) { kept.push(line); return; }
      if (meetLineMatch(line, meets)) return;
      kept.push(line);
    });
    const home = customer ? (savedAddresses(customer)[0] ? addressPlaceLine(savedAddresses(customer)[0]) : '') : '';
    if (home && !kept.some(line => customerAddressLineMatch(line, customer))) {
      if (kept.length <= 1) kept.push(home);
      else kept.splice(1, 0, home);
    }
    const next = kept.join('\n');
    return { text: next, caret: next.length };
  }
  function applyMeetSpotInsert(text, caret, insert, opts) {
    const src = String(text || '');
    const name = String(insert || '').trim();
    const placed = !(opts && opts.placed === false);
    let at = caret == null ? src.length : Math.max(0, Math.min(src.length, Number(caret) || 0));
    if (!placed) at = src.length;
    if (!name) return { text: src, caret: at };
    if (opts && opts.replace) {
      const customer = opts.customer || null;
      const meets = opts.meets || [];
      const hasExisting = src.split('\n').some((line, idx) => idx > 0 && (meetLineMatch(line, meets) || customerAddressLineMatch(line, customer)));
      if (hasExisting) return replaceMeetSpotInText(src, { name: name }, meets, customer);
    }
    if (!src.trim()) return { text: name, caret: name.length };

    const firstBreak = src.indexOf('\n');
    const line1 = firstBreak < 0 ? src : src.slice(0, firstBreak);
    const token = composerToken(src, at);
    const defaultLine2 = token.lineIndex === 0;
    if (defaultLine2) {
      const head = line1.replace(/\s+$/, '');
      if (!head) {
        const rest = firstBreak < 0 ? '' : src.slice(firstBreak + 1);
        const next = rest ? (name + '\n' + rest) : name;
        return { text: next, caret: name.length };
      }
      const rest = firstBreak < 0 ? '' : src.slice(firstBreak + 1);
      const next = rest ? (head + '\n' + name + '\n' + rest) : (head + '\n' + name);
      return { text: next, caret: head.length + 1 + name.length };
    }

    const before = src.slice(0, at);
    const after = src.slice(at);
    const atLineStart = at === 0 || src.charAt(at - 1) === '\n';
    const atLineEnd = at === src.length || src.charAt(at) === '\n';
    const lineBefore = before.slice(before.lastIndexOf('\n') + 1);
    let chunk = name;
    if (atLineStart && after && after.charAt(0) !== '\n') chunk = name + '\n';
    else if (!atLineStart && atLineEnd && lineBefore.trim()) chunk = '\n' + name;
    else if (!atLineStart && !atLineEnd) {
      if (!/\s$/.test(before)) chunk = ' ' + chunk;
      if (after && !/^\s/.test(after)) chunk = chunk + ' ';
    }
    const next = before + chunk + after;
    return { text: next, caret: before.length + chunk.length };
  }
  function suggestComposer(text, customers, meets, caret, products) {
    const token = composerToken(text, caret);
    if (productSuggestOnly(text, caret, products)) {
      return suggestProducts(token.line, products);
    }
    if (token.lineIndex > 0) {
      const meetHits = isPriceLine(token.line) ? [] : suggestMeetsForToken(token, meets);
      if (priceAboveCursor(text, caret) || isPriceLine(token.line) || isPayOrMemoLine(token.line)) return meetHits;
      const productHits = productSuggestOpen(text, caret) ? suggestProducts(token.line, products) : [];
      if (productHits.length) return productHits;
      return meetHits.concat(productHits);
    }
    const q = normText(token.word || token.line);
    if (!q || q.length < 2) return [];
    const out = [];
    (customers || []).map(coerceCustomer).forEach(c => {
      const blob = normText([c.name, c.first_name, c.last_name, c.company].join(' '));
      if (blob.indexOf(q) >= 0 || fuzzyClose(c.name, q) || (c.first_name && fuzzyClose(c.first_name, q))) {
        if (customerNeedsChoice(c, meets)) {
          customerInsertChoices(c, meets).forEach(choice => {
            out.push({
              kind: 'customer',
              id: c.id,
              label: choice.kind === 'meet'
                ? customerSuggestLabel(c.name, '', choice.label)
                : customerSuggestLabel(c.name, choice.address, choice.label),
              insert: choice.insert,
              address: choice.address,
              choice: choice.label,
            });
          });
        } else {
          const insert = defaultCustomerInsert(c, meets);
          const place = customerPlaceLine(c);
          out.push({
            kind: 'customer',
            id: c.id,
            label: customerSuggestLabel(c.name, place, ''),
            insert: insert,
            address: place,
          });
        }
      }
    });
    meetPhrases(meets).forEach(item => {
      if (out.some(x => x.kind === 'meet' && x.id === item.meet.id)) return;
      if (item.phrase.indexOf(q) >= 0 || fuzzyClose(item.phrase, q) || hayHasFuzzyPhrase(q, item.phrase)) {
        out.push({ kind: 'meet', id: item.meet.id, label: item.meet.name, insert: item.meet.name });
      }
    });
    return out.slice(0, 8);
  }
  function applyComposerInsert(text, caret, insert, kind) {
    if (kind === 'product') return applyProductInsert(text, caret, insert);
    if (kind === 'meet') return applyMeetSuggestInsert(text, caret, insert);
    const token = composerToken(text, caret);
    const src = String(text || '');
    if (kind === 'customer' && token.lineIndex === 0) {
      const breakAt = src.slice(token.lineStart).indexOf('\n');
      const lineEnd = breakAt < 0 ? src.length : token.lineStart + breakAt;
      const next = src.slice(0, token.lineStart) + insert + src.slice(lineEnd);
      return { text: next, caret: token.lineStart + String(insert).length };
    }
    const next = src.slice(0, token.wordStart) + insert + src.slice(token.caret);
    return { text: next, caret: token.wordStart + String(insert).length };
  }

  function seedMeetSpots(existing, seedRecord) {
    const have = (existing || []).map(coerceMeet);
    if (seedRecord && seedRecord.applied) return { meets: have, added: [], skipped: true };
    const names = {};
    const ids = {};
    have.forEach(m => { names[normText(m.name)] = true; if (m.id) ids[m.id] = true; });
    const added = [];
    MEET_SEED.forEach(raw => {
      if (ids[raw.id] || names[normText(raw.name)]) return;
      const meet = coerceMeet(raw);
      meet.id = raw.id;
      meet.created_at = meet.created_at || nowIso();
      meet.updated_at = meet.updated_at || meet.created_at;
      added.push(meet);
      names[normText(meet.name)] = true;
    });
    return { meets: have.concat(added), added: added, skipped: false };
  }

  function nudgeLabel(missing, saved) {
    if (!saved) return '+ Add contact';
    const bits = [];
    if (missing.indexOf('phone') >= 0) bits.push('Phone');
    if (missing.indexOf('address') >= 0) bits.push('Address');
    if (!bits.length) return '';
    return '+ ' + bits.join(' / ');
  }
  function postNudges(post, customers, meets) {
    const text = post && post.text || '';
    const resolved = resolvePostCustomer(text, customers);
    const nudges = [];
    if (resolved.name) {
      if (!resolved.saved) {
        nudges.push({
          type: 'contact',
          label: '+ Add contact',
          name: resolved.name,
          customerId: '',
          missing: ['card', 'phone', 'address'],
        });
      } else {
        const missing = customerMissing(resolved.customer);
        const label = nudgeLabel(missing, true);
        if (label) {
          nudges.push({
            type: 'contact',
            label: label,
            name: resolved.customer.name,
            customerId: resolved.customer.id,
            missing: missing,
          });
        }
      }
    }
    const meetHit = matchMeet(text, meets, customers, resolved);
    if (meetHit.kind === 'match' && meetHit.needsPlace) {
      nudges.push({
        type: 'meet-place',
        label: 'Add pin / address',
        meetId: meetHit.meet.id,
        meetName: meetHit.meet.name,
      });
    } else if (meetHit.kind === 'match' && meetHit.meet) {
      nudges.push({
        type: 'meet-ok',
        label: meetHit.meet.pin_exact ? 'Exact pin' : 'Nearby pin',
        meetId: meetHit.meet.id,
        meetName: meetHit.meet.name,
        exact: !!meetHit.meet.pin_exact,
      });
    } else if (meetHit.kind === 'branch') {
      nudges.push({
        type: 'branch',
        label: 'Branch needed',
        chain: meetHit.chainLabel,
        suggestId: meetHit.suggest ? meetHit.suggest.id : '',
        suggestName: meetHit.suggest ? meetHit.suggest.name : '',
      });
    } else if (meetHit.kind === 'unknown-branch') {
      nudges.push({
        type: 'meet-save',
        label: 'Save meet spot',
        name: '',
        chain: meetHit.chainLabel,
      });
    }
    return { customer: resolved, meet: meetHit, nudges: nudges };
  }

  function foldVcf(text) {
    return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  }
  function decodeQuoted(value, encoding) {
    const enc = String(encoding || '').toUpperCase();
    if (enc.indexOf('QUOTED-PRINTABLE') < 0) return value;
    const bytes = [];
    const src = String(value || '').replace(/=\n/g, '');
    for (let i = 0; i < src.length; i++) {
      if (src.charAt(i) === '=' && /[0-9A-Fa-f]{2}/.test(src.slice(i + 1, i + 3))) {
        bytes.push(parseInt(src.slice(i + 1, i + 3), 16));
        i += 2;
      } else bytes.push(src.charCodeAt(i) & 0xff);
    }
    try { return new TextDecoder('utf-8').decode(Uint8Array.from(bytes)); }
    catch (e) { return bytes.map(b => String.fromCharCode(b)).join(''); }
  }
  function parseVcfLine(line) {
    const raw = String(line || '');
    const colon = raw.indexOf(':');
    if (colon < 0) return null;
    const left = raw.slice(0, colon);
    let value = raw.slice(colon + 1);
    const parts = left.split(';');
    const name = parts[0].replace(/^item\d+\./i, '').toUpperCase();
    const params = {};
    parts.slice(1).forEach(p => {
      const eq = p.indexOf('=');
      if (eq < 0) params.TYPE = ((params.TYPE || '') + ',' + p).replace(/^,/, '');
      else params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1);
    });
    value = decodeQuoted(value, params.ENCODING);
    value = value.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
    return { name: name, params: params, value: value };
  }
  function nameFromN(value) {
    const bits = String(value || '').split(';');
    const family = (bits[0] || '').trim();
    const given = (bits[1] || '').trim();
    const extra = (bits[2] || '').trim();
    return {
      first_name: given,
      last_name: [extra, family].filter(Boolean).join(' ').trim(),
      name: [given, extra, family].filter(Boolean).join(' ').trim(),
    };
  }
  function adrText(value) {
    const bits = String(value || '').split(';').map(s => s.trim()).filter(Boolean);
    return bits.join(', ');
  }
  function parseVcf(text) {
    const unfolded = foldVcf(text);
    const cards = [];
    let cur = null;
    unfolded.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (/^BEGIN:VCARD$/i.test(trimmed)) {
        cur = { phones: [], aliases: [], addresses: [], notes: '', name: '', first_name: '', last_name: '', company: '', email: '', referred_by: '' };
        return;
      }
      if (/^END:VCARD$/i.test(trimmed)) {
        if (cur) {
          if (!cur.name && cur._n) cur.name = cur._n.name;
          if (!cur.first_name && cur._n) { cur.first_name = cur._n.first_name; cur.last_name = cur._n.last_name; }
          cards.push(coerceCustomer({
            name: cur.name,
            first_name: cur.first_name,
            last_name: cur.last_name,
            company: cur.company,
            aliases: cur.aliases,
            phones: cur.phones,
            email: cur.email,
            addresses: cur.addresses,
            notes: cur.notes,
            referred_by: cur.referred_by,
          }));
        }
        cur = null;
        return;
      }
      if (!cur) return;
      const row = parseVcfLine(trimmed);
      if (!row) return;
      if (row.name === 'FN' && row.value) cur.name = row.value.trim();
      else if (row.name === 'N' && row.value) cur._n = nameFromN(row.value);
      else if (row.name === 'ORG' && row.value) cur.company = row.value.split(';')[0].trim();
      else if (row.name === 'NICKNAME' && row.value) cur.aliases = cur.aliases.concat(asList(row.value));
      else if (row.name === 'TEL' && row.value) cur.phones.push({ number: row.value.trim(), type: phoneTypeOf(row.params.TYPE) });
      else if (row.name === 'EMAIL' && row.value) { if (!cur.email) cur.email = row.value.trim(); }
      else if (row.name === 'ADR' && row.value) {
        const textAdr = adrText(row.value);
        if (textAdr) cur.addresses.push(blankAddress(textAdr, addressTypeOf(row.params.TYPE)));
      } else if (row.name === 'NOTE' && row.value) {
        cur.notes = cur.notes ? cur.notes + '\n' + row.value : row.value;
        const ref = row.value.match(/referred by[:\s]+(.+)/i);
        if (ref && !cur.referred_by) cur.referred_by = ref[1].trim();
      } else if ((row.name === 'X-REFERRED-BY' || row.name === 'X-DEPOT-REFERRED-BY') && row.value) {
        cur.referred_by = row.value.trim();
      }
    });
    return cards.filter(c => c.name || c.phones.length);
  }
  function vcfEscape(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }
  function customerToVcf(raw) {
    const c = coerceCustomer(raw);
    const fn = c.name || 'Customer';
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:' + vcfEscape(fn),
      'N:' + vcfEscape(c.last_name) + ';' + vcfEscape(c.first_name) + ';;;',
    ];
    if (c.company) lines.push('ORG:' + vcfEscape(c.company));
    c.phones.forEach(p => lines.push('TEL;TYPE=' + vcfTelType(p.type) + ':' + vcfEscape(p.number)));
    if (c.email) lines.push('EMAIL:' + vcfEscape(c.email));
    c.addresses.forEach(a => {
      if (a.text) lines.push('ADR;TYPE=' + vcfAdrType(a.label) + ':;;' + vcfEscape(a.text) + ';;;;');
    });
    if (c.referred_by) lines.push('X-DEPOT-REFERRED-BY:' + vcfEscape(c.referred_by));
    const noteBits = [];
    if (c.referred_by) noteBits.push('Referred by: ' + c.referred_by);
    if (c.notes) noteBits.push(c.notes);
    if (noteBits.length) lines.push('NOTE:' + vcfEscape(noteBits.join('\n')));
    lines.push('END:VCARD');
    return lines.join('\r\n') + '\r\n';
  }
  function customersToVcf(list) {
    return (list || []).map(customerToVcf).join('');
  }

  function csvEscape(s) {
    const v = String(s == null ? '' : s);
    if (/[",\n\r]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
    return v;
  }
  function phonesToCsv(phones) {
    return (phones || []).map(p => {
      const row = coercePhone(p);
      return row ? (row.type + ':' + row.number) : '';
    }).filter(Boolean).join('; ');
  }
  function customersToCsv(list) {
    const header = ['first_name', 'last_name', 'company', 'phones', 'email', 'addresses', 'referred_by', 'notes', 'name'];
    const rows = [header.join(',')];
    (list || []).map(coerceCustomer).forEach(c => {
      rows.push([
        csvEscape(c.first_name),
        csvEscape(c.last_name),
        csvEscape(c.company),
        csvEscape(phonesToCsv(c.phones)),
        csvEscape(c.email),
        csvEscape((c.addresses || []).map(a => ((a.label || 'Home') + ':' + (a.text || ''))).filter(s => !/:$/.test(s)).join('; ')),
        csvEscape(c.referred_by),
        csvEscape(c.notes),
        csvEscape(c.name),
      ].join(','));
    });
    return rows.join('\r\n') + '\r\n';
  }
  const GOOGLE_CSV_HEADERS = ['First Name', 'Last Name', 'Organization Name', 'Phone 1 - Type', 'Phone 1 - Value', 'Phone 2 - Type', 'Phone 2 - Value', 'E-mail 1 - Value', 'Address 1 - Type', 'Address 1 - Formatted', 'Address 2 - Type', 'Address 2 - Formatted', 'Address 3 - Type', 'Address 3 - Formatted', 'Notes'];
  function googlePhoneType(type) {
    if (type === 'Home') return 'Home';
    if (type === 'Work') return 'Work';
    if (type === 'Other') return 'Other';
    return 'Mobile';
  }
  function customersToGoogleCsv(list) {
    const rows = [GOOGLE_CSV_HEADERS.join(',')];
    (list || []).map(coerceCustomer).forEach(c => {
      const phones = c.phones || [];
      const p1 = phones[0] || {};
      const p2 = phones[1] || {};
      const addrs = c.addresses || [];
      const a1 = addrs[0] || {};
      const a2 = addrs[1] || {};
      const a3 = addrs[2] || {};
      rows.push([
        csvEscape(c.first_name),
        csvEscape(c.last_name),
        csvEscape(c.company),
        csvEscape(p1.number ? googlePhoneType(p1.type) : ''),
        csvEscape(p1.number || ''),
        csvEscape(p2.number ? googlePhoneType(p2.type) : ''),
        csvEscape(p2.number || ''),
        csvEscape(c.email),
        csvEscape(a1.text ? (a1.label || 'Home') : ''),
        csvEscape(a1.text || ''),
        csvEscape(a2.text ? (a2.label || 'Home') : ''),
        csvEscape(a2.text || ''),
        csvEscape(a3.text ? (a3.label || 'Home') : ''),
        csvEscape(a3.text || ''),
        csvEscape(c.notes),
      ].join(','));
    });
    return rows.join('\r\n') + '\r\n';
  }
  function parseCsv(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src.charAt(i);
      if (quoted) {
        if (ch === '"') {
          if (src.charAt(i + 1) === '"') { cell += '"'; i++; }
          else quoted = false;
        } else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (ch !== '\r') cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    if (!rows.length) return [];
    const header = rows[0].map(h => normText(h).replace(/ /g, '_'));
    const looksHeader = header.some(h => /name|phone|tel|address|alias|note|email|company|first/.test(h));
    const start = looksHeader ? 1 : 0;
    const idx = name => header.indexOf(name);
    const out = [];
    for (let r = start; r < rows.length; r++) {
      const cols = rows[r];
      if (!cols.some(c => String(c || '').trim())) continue;
      const get = (...names) => {
        for (let i = 0; i < names.length; i++) {
          const at = looksHeader ? idx(names[i]) : -1;
          if (at >= 0) return cols[at] || '';
        }
        return '';
      };
      const first = looksHeader ? get('first_name', 'given_name', 'first') : '';
      const last = looksHeader ? get('last_name', 'family_name', 'last') : '';
      const company = looksHeader ? get('company', 'org', 'organization', 'organization_name') : '';
      const name = looksHeader ? (get('name', 'fn', 'full_name', 'customer') || [first, last].filter(Boolean).join(' ') || cols[0] || '') : (cols[0] || '');
      const googlePhones = [];
      if (looksHeader) {
        [['phone_1_value', 'phone_1_type'], ['phone_2_value', 'phone_2_type'], ['phone_3_value', 'phone_3_type']].forEach(([numKey, typeKey]) => {
          const number = get(numKey);
          if (number) googlePhones.push({ number: number, type: phoneTypeOf(get(typeKey) || 'Mobile') });
        });
      }
      const phones = looksHeader ? (googlePhones.length ? googlePhones : get('phones', 'phone', 'tel', 'mobile', 'cell', 'phone_1_value')) : (cols[1] || '');
      const googleAddrs = [];
      if (looksHeader) {
        [1, 2, 3].forEach(n => {
          const formatted = get('address_' + n + '_formatted', 'address_' + n + '_street');
          if (!formatted) return;
          googleAddrs.push({ text: formatted, label: addressTypeOf(get('address_' + n + '_type') || 'Home') });
        });
      }
      const labeled = looksHeader ? get('addresses', 'address', 'adr') : (cols[2] || '');
      const parsedLabeled = [];
      if (labeled) {
        String(labeled).split(/;/).map(s => s.trim()).filter(Boolean).forEach(bit => {
          const typed = bit.match(/^(Home|Work|Other)\s*:\s*(.+)$/i);
          if (typed) parsedLabeled.push({ label: addressTypeOf(typed[1]), text: typed[2].trim() });
          else parsedLabeled.push(bit);
        });
      }
      const addresses = googleAddrs.length ? googleAddrs : parsedLabeled;
      const aliases = looksHeader ? get('aliases', 'alias', 'nickname', 'nicknames') : (cols[3] || '');
      const referred = looksHeader ? get('referred_by', 'referred', 'referrer') : '';
      const usual = looksHeader ? get('usual_meet_id', 'usual_meet', 'meet', 'usual_meet_spot') : '';
      const notes = looksHeader ? get('notes', 'note') : (cols[4] || '');
      const email = looksHeader ? get('email', 'e_mail', 'mail', 'e_mail_1_value', 'email_1_value') : '';
      out.push(coerceCustomer({
        name: name,
        first_name: first,
        last_name: last,
        company: company,
        phones: phones,
        email: email,
        addresses: addresses,
        aliases: aliases,
        referred_by: referred,
        usual_meet_id: usual,
        usual_meet: usual,
        notes: notes,
      }));
    }
    return out.filter(c => c.name || c.phones.length);
  }
  function parseContactFile(text, filename) {
    const name = String(filename || '').toLowerCase();
    const raw = String(text || '');
    if (name.endsWith('.csv') || (!/BEGIN:VCARD/i.test(raw) && raw.indexOf(',') >= 0)) return parseCsv(raw);
    return parseVcf(raw);
  }

  function findDuplicate(incoming, existing) {
    const card = coerceCustomer(incoming);
    const phones = (card.phones || []).map(phoneKey).filter(Boolean);
    const name = normText(card.name);
    let best = null;
    (existing || []).forEach(raw => {
      const c = coerceCustomer(raw);
      const reasons = [];
      const theirPhones = (c.phones || []).map(phoneKey).filter(Boolean);
      if (phones.some(p => theirPhones.indexOf(p) >= 0)) reasons.push('same phone');
      if (name && name === normText(c.name)) reasons.push('same name');
      if (name && (c.aliases || []).some(a => normText(a) === name)) reasons.push('same alias');
      if ((card.aliases || []).some(a => normText(a) === normText(c.name))) reasons.push('same alias');
      if (!reasons.length) return;
      const score = (reasons.indexOf('same phone') >= 0 ? 4 : 0) + (reasons.indexOf('same name') >= 0 ? 2 : 0) + 1;
      if (!best || score > best.score) best = { customer: c, reasons: uniq(reasons), score: score };
    });
    return best;
  }
  function mergeCustomers(base, incoming) {
    const a = coerceCustomer(base);
    const b = coerceCustomer(incoming);
    const out = coerceCustomer(a);
    if (!out.first_name) out.first_name = b.first_name;
    if (!out.last_name) out.last_name = b.last_name;
    if (!out.company) out.company = b.company;
    if (!out.email) out.email = b.email;
    out.name = displayName(out) || b.name;
    out.aliases = uniq((a.aliases || []).concat(b.aliases || []).concat(b.name && normText(b.name) !== normText(a.name) ? [b.name] : []));
    out.phones = uniqPhones((a.phones || []).concat(b.phones || []));
    out.addresses = uniqAddresses((a.addresses || []).concat(b.addresses || []));
    if (!out.referred_by) out.referred_by = b.referred_by;
    if (!usualMeetIdOf(out)) {
      out.usual_meet_id = usualMeetIdOf(b);
      out.usual_meet = out.usual_meet_id;
    } else {
      out.usual_meet_id = usualMeetIdOf(a);
      out.usual_meet = out.usual_meet_id;
    }
    if (b.notes && out.notes.indexOf(b.notes) < 0) out.notes = out.notes ? out.notes + '\n' + b.notes : b.notes;
    return coerceCustomer(out);
  }
  function emptyDupIndex() {
    return { rows: [], byPhone: new Map(), byName: new Map(), byAlias: new Map() };
  }
  function indexDupCard(index, card) {
    const i = index.rows.length;
    index.rows.push(card);
    (card.phones || []).map(phoneKey).filter(Boolean).forEach(p => {
      if (!index.byPhone.has(p)) index.byPhone.set(p, []);
      index.byPhone.get(p).push(i);
    });
    const name = normText(card.name);
    if (name) {
      if (!index.byName.has(name)) index.byName.set(name, []);
      index.byName.get(name).push(i);
    }
    (card.aliases || []).forEach(alias => {
      const key = normText(alias);
      if (!key) return;
      if (!index.byAlias.has(key)) index.byAlias.set(key, []);
      index.byAlias.get(key).push(i);
    });
  }
  function findDuplicateIndexed(incoming, index) {
    const card = incoming;
    const phones = (card.phones || []).map(phoneKey).filter(Boolean);
    const name = normText(card.name);
    const cand = new Set();
    phones.forEach(p => (index.byPhone.get(p) || []).forEach(i => cand.add(i)));
    if (name) {
      (index.byName.get(name) || []).forEach(i => cand.add(i));
      (index.byAlias.get(name) || []).forEach(i => cand.add(i));
    }
    (card.aliases || []).forEach(alias => {
      const key = normText(alias);
      if (key) (index.byName.get(key) || []).forEach(i => cand.add(i));
    });
    let best = null;
    [...cand].sort((a, b) => a - b).forEach(i => {
      const c = index.rows[i];
      const reasons = [];
      const theirPhones = (c.phones || []).map(phoneKey).filter(Boolean);
      if (phones.some(p => theirPhones.indexOf(p) >= 0)) reasons.push('same phone');
      if (name && name === normText(c.name)) reasons.push('same name');
      if (name && (c.aliases || []).some(a => normText(a) === name)) reasons.push('same alias');
      if ((card.aliases || []).some(a => normText(a) === normText(c.name))) reasons.push('same alias');
      if (!reasons.length) return;
      const score = (reasons.indexOf('same phone') >= 0 ? 4 : 0) + (reasons.indexOf('same name') >= 0 ? 2 : 0) + 1;
      if (!best || score > best.score) best = { customer: c, reasons: uniq(reasons), score: score };
    });
    return best;
  }
  function previewImport(incomingList, existingList) {
    const index = emptyDupIndex();
    (existingList || []).map(coerceCustomer).forEach(card => indexDupCard(index, card));
    const preview = [];
    (incomingList || []).forEach((raw, i) => {
      const incoming = coerceCustomer(raw);
      const dup = findDuplicateIndexed(incoming, index);
      if (dup) {
        const merged = mergeCustomers(dup.customer, incoming);
        preview.push({
          index: i,
          incoming: incoming,
          match: dup.customer,
          reasons: dup.reasons,
          action: 'merge',
          merged: merged,
        });
        indexDupCard(index, merged);
      } else {
        preview.push({ index: i, incoming: incoming, match: null, reasons: [], action: 'create', merged: incoming });
        indexDupCard(index, incoming);
      }
    });
    return preview;
  }
  function rebuildDupIndex(byId) {
    const index = emptyDupIndex();
    Object.keys(byId || {}).forEach(id => indexDupCard(index, byId[id]));
    return index;
  }
  function findApplyMatch(incoming, index, byId) {
    const card = coerceCustomer(incoming);
    const dup = findDuplicateIndexed(card, index);
    if (dup && dup.customer) return dup;
    const keys = (card.addresses || []).map(addressKey).filter(Boolean);
    if (!keys.length) return null;
    const name = normText(card.name);
    let best = null;
    Object.keys(byId || {}).forEach(id => {
      const existing = byId[id];
      const their = (existing.addresses || []).map(addressKey).filter(Boolean);
      if (!keys.some(k => their.indexOf(k) >= 0)) return;
      const theirName = normText(existing.name);
      if (name && theirName && name !== theirName) return;
      best = { customer: existing, reasons: ['same address'], score: 1 };
    });
    return best;
  }
  function applyImport(preview, existingList) {
    const byId = {};
    (existingList || []).map(coerceCustomer).forEach(c => {
      if (!c.id) c.id = newId();
      byId[c.id] = c;
    });
    const created = [];
    let index = rebuildDupIndex(byId);
    function keepMerged(base, incoming) {
      const merged = mergeCustomers(base, incoming);
      merged.id = base.id;
      merged.created_at = base.created_at;
      byId[merged.id] = merged;
      index = rebuildDupIndex(byId);
      return merged;
    }
    (preview || []).forEach(row => {
      if (!row || row.action === 'skip' || row.committed) return;
      const incoming = coerceCustomer(row.incoming);
      if (row.action === 'merge' && row.match && row.match.id && byId[row.match.id]) {
        keepMerged(byId[row.match.id], incoming);
        return;
      }
      if (incoming.id && byId[incoming.id]) {
        keepMerged(byId[incoming.id], incoming);
        return;
      }
      const match = findApplyMatch(incoming, index, byId);
      if (match && match.customer && match.customer.id && byId[match.customer.id]) {
        keepMerged(byId[match.customer.id], incoming);
        return;
      }
      const card = incoming;
      card.id = card.id || newId();
      created.push(card);
      byId[card.id] = card;
      indexDupCard(index, card);
    });
    return { customers: Object.keys(byId).map(id => byId[id]), created: created };
  }

  function isPostKey(key) {
    const k = String(key || '');
    return k.indexOf('dsp:') === 0 && k.indexOf('dsp:cust:') !== 0 && k.indexOf('dsp:meet:') !== 0 && k.indexOf('dsp:meet-seed:') !== 0 && k.indexOf('dsp:push:') !== 0 && k.indexOf('dsp:tally:') !== 0 && k.indexOf('dsp:scan:') !== 0 && k.indexOf('media:') !== 0 && k !== 'dsp:sms_templates';
  }
  function customerKey(id) { return 'dsp:cust:' + id; }
  function meetKey(id) { return 'dsp:meet:' + id; }
  function meetSeedKey() { return MEET_SEED_KEY; }

  const api = {
    CHAINS, NAME_STOP, PHONE_TYPES, ADDRESS_TYPES, MEET_SEED, MEET_SEED_KEY,
    newId, nowIso, normText, stripCustomerNamePrice, customerNameKey, customerNamesMatch, customerNameLabels, findCustomerNameInLine, digits, phoneKey, phoneNumber, asList, uniq, uniqPhones, coercePhone,
    splitName, displayName, levenshtein, fuzzyClose, fuzzyLimit,
    blankAddress, coerceAddress, uniqAddresses, addressPlaceLine, streetLineForChip, customerSuggestLabel, addressTypeOf, blankCustomer, coerceCustomer, usualMeetIdOf,
    customerHasPhone, customerHasAddress, customerMissing, compareDisplayNames, searchCustomers, importRowName, sortImportPreview, importPreviewCounts,
    findCustomerInText, guessCustomerName, resolvePostCustomer, maskCustomerInText,
    blankMeet, coerceMeet, meetHasPlace, meetHasPin, searchMeets, matchMeet, postMeetSpot, usualMeetFor,
    postNudges, nudgeLabel, customerPlaceLine, savedAddresses, customerNeedsChoice, customerInsertChoices, defaultCustomerInsert, customerInsertText, customerPrimaryPhone, customerPreviewLine, explicitAddressInPost, suggestComposer, applyComposerInsert, composerToken, seedMeetSpots, productCatalog, aliasesForProduct, parseProductLine, productSuggestOpen, productSuggestOnly, priceAboveCursor, isPriceLine, isBareAmountLine, isMoneyOrAmountLine, meetSpotInsertText, suggestMeetSpots, applyMeetSpotInsert, replaceMeetSpotInText, clearMeetSpotFromText, meetLineMatch, customerAddressLineMatch,
    parseVcf, customerToVcf, customersToVcf, parseCsv, customersToCsv, customersToGoogleCsv, GOOGLE_CSV_HEADERS, parseContactFile,
    findDuplicate, mergeCustomers, previewImport, applyImport,
    isPostKey, customerKey, meetKey, meetSeedKey,
  };
  root.DspContacts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
