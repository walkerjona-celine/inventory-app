/* Customer cards, meet spots, vCard/CSV, and post nudges. Pure logic, no DOM.
   Customer addresses are delivery addresses only. Meet pins are saved spots, not a trail.
   Nothing here stores a base, a restock location, or a history of stops. */
(function (root) {
  const CHAINS = [
    { id: 'timhortons', names: ['tim hortons', 'tim horton', 'timhortons', 'tims'] },
    { id: 'walmart', names: ['walmart', 'wal mart', 'wal-mart'] },
    { id: 'homedepot', names: ['home depot', 'homedepot'] },
    { id: 'dollarstore', names: ['dollar store', 'dollarama'] },
    { id: 'mcdonalds', names: ['mcdonalds', "mcdonald's", 'mcdonald'] },
    { id: 'starbucks', names: ['starbucks'] },
    { id: 'seveneleven', names: ['7 eleven', '7-eleven', 'seven eleven', 'seveneleven'] },
    { id: 'canadiantire', names: ['canadian tire'] },
    { id: 'costco', names: ['costco'] },
    { id: 'superstore', names: ['superstore', 'real canadian superstore'] },
    { id: 'safeway', names: ['safeway'] },
    { id: 'esso', names: ['esso'] },
    { id: 'petrocanada', names: ['petro canada', 'petrocanada', 'petro-canada'] },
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
      .replace(/[^a-z0-9'+ ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function digits(phone) {
    let d = String(phone || '').replace(/\D+/g, '');
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    return d;
  }
  function phoneKey(phone) {
    const d = digits(phone);
    return d.length >= 7 ? d.slice(-10) : d;
  }

  function blankAddress(text) {
    return { text: String(text || ''), lat: null, lng: null };
  }
  function coerceAddress(raw) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      const text = raw.trim();
      return text ? blankAddress(text) : null;
    }
    const text = String(raw.text || raw.address || '').trim();
    const lat = raw.lat == null || raw.lat === '' ? null : Number(raw.lat);
    const lng = raw.lng == null || raw.lng === '' ? null : Number(raw.lng);
    const hasPin = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
    if (!text && !hasPin) return null;
    return { text: text, lat: hasPin ? lat : null, lng: hasPin ? lng : null };
  }
  function blankCustomer(name) {
    return {
      id: '',
      name: String(name || ''),
      aliases: [],
      phones: [],
      addresses: [],
      referred_by: '',
      usual_meet: '',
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
    c.name = String(raw.name || raw.fn || '').trim();
    c.aliases = uniq(asList(raw.aliases || raw.nicknames || raw.nickname));
    c.phones = uniq(asList(raw.phones || raw.phone || raw.tel));
    const addrSrc = raw.addresses || raw.address || [];
    const addrList = Array.isArray(addrSrc) ? addrSrc : [addrSrc];
    c.addresses = addrList.map(coerceAddress).filter(Boolean);
    c.referred_by = String(raw.referred_by || raw.referredBy || '').trim();
    c.usual_meet = String(raw.usual_meet || raw.usualMeet || '').trim();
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
    if (!c) return ['card', 'phone', 'address', 'referred_by'];
    if (!customerHasPhone(c)) miss.push('phone');
    if (!customerHasAddress(c)) miss.push('address');
    if (!String(c.referred_by || '').trim()) miss.push('referred_by');
    return miss;
  }
  function customerSearchBlob(c) {
    return normText([
      c.name,
      (c.aliases || []).join(' '),
      (c.phones || []).join(' '),
      (c.addresses || []).map(a => a.text || '').join(' '),
      c.referred_by,
      c.usual_meet,
      c.notes,
    ].join(' '));
  }
  function searchCustomers(list, query) {
    const q = normText(query);
    const rows = (list || []).map(coerceCustomer).filter(c => c.id || c.name);
    rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    if (!q) return rows;
    return rows.filter(c => customerSearchBlob(c).indexOf(q) >= 0 || (c.phones || []).some(p => digits(p).indexOf(digits(q)) >= 0 && digits(q)));
  }
  function customerPhrases(customers) {
    const out = [];
    (customers || []).forEach(raw => {
      const c = coerceCustomer(raw);
      uniq([c.name].concat(c.aliases || [])).forEach(label => {
        const phrase = normText(label);
        if (phrase) out.push({ customer: c, phrase: phrase, label: label });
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
  function meetSearchBlob(m) {
    return normText([m.name, (m.aliases || []).join(' '), m.address, m.notes, m.pin_exact ? 'exact' : 'approximate nearby'].join(' '));
  }
  function searchMeets(list, query) {
    const q = normText(query);
    const rows = (list || []).map(coerceMeet).filter(m => m.id || m.name);
    rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    if (!q) return rows;
    return rows.filter(m => meetSearchBlob(m).indexOf(q) >= 0);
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
    if (!customer || !customer.usual_meet) return null;
    const key = String(customer.usual_meet);
    const list = (meets || []).map(coerceMeet);
    return list.find(m => m.id === key) || list.find(m => normText(m.name) === normText(key)) || null;
  }
  function matchMeet(text, meets, customers, customerHint) {
    const resolved = customerHint || resolvePostCustomer(text, customers);
    const masked = maskCustomerInText(text, customers, resolved && resolved.name);
    const hay = masked;
    const hits = [];
    meetPhrases(meets).forEach(item => {
      if (hayHasPhrase(hay, item.phrase)) hits.push(item);
    });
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
          masked: hay,
        };
      }
    }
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

  function nudgeLabel(missing, saved) {
    if (!saved) return '+ Add contact';
    const bits = [];
    if (missing.indexOf('phone') >= 0) bits.push('Phone');
    if (missing.indexOf('address') >= 0) bits.push('Address');
    if (missing.indexOf('referred_by') >= 0) bits.push('Referrer');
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
          missing: ['card', 'phone', 'address', 'referred_by'],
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
    return [given, extra, family].filter(Boolean).join(' ').trim();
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
      if (/^BEGIN:VCARD$/i.test(trimmed)) { cur = { phones: [], aliases: [], addresses: [], notes: '', name: '', referred_by: '' }; return; }
      if (/^END:VCARD$/i.test(trimmed)) {
        if (cur) {
          if (!cur.name && cur._n) cur.name = cur._n;
          cards.push(coerceCustomer({
            name: cur.name,
            aliases: cur.aliases,
            phones: cur.phones,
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
      else if (row.name === 'NICKNAME' && row.value) cur.aliases = cur.aliases.concat(asList(row.value));
      else if (row.name === 'TEL' && row.value) cur.phones.push(row.value.trim());
      else if (row.name === 'ADR' && row.value) {
        const textAdr = adrText(row.value);
        if (textAdr) cur.addresses.push(blankAddress(textAdr));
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
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + vcfEscape(c.name || 'Customer'), 'N:' + vcfEscape(c.name || 'Customer') + ';;;;'];
    if (c.aliases.length) lines.push('NICKNAME:' + vcfEscape(c.aliases.join(',')));
    c.phones.forEach(p => lines.push('TEL;TYPE=CELL:' + vcfEscape(p)));
    c.addresses.forEach(a => {
      if (a.text) lines.push('ADR;TYPE=HOME:;;' + vcfEscape(a.text) + ';;;;');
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
  function customersToCsv(list) {
    const header = ['name', 'aliases', 'phones', 'addresses', 'referred_by', 'usual_meet', 'notes'];
    const rows = [header.join(',')];
    (list || []).map(coerceCustomer).forEach(c => {
      rows.push([
        csvEscape(c.name),
        csvEscape((c.aliases || []).join('; ')),
        csvEscape((c.phones || []).join('; ')),
        csvEscape((c.addresses || []).map(a => a.text || '').filter(Boolean).join('; ')),
        csvEscape(c.referred_by),
        csvEscape(c.usual_meet),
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
    const looksHeader = header.some(h => /name|phone|tel|address|alias|note/.test(h));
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
      const name = looksHeader ? (get('name', 'fn', 'full_name', 'customer') || cols[0] || '') : (cols[0] || '');
      const phones = looksHeader ? get('phones', 'phone', 'tel', 'mobile', 'cell') : (cols[1] || '');
      const addresses = looksHeader ? get('addresses', 'address', 'adr') : (cols[2] || '');
      const aliases = looksHeader ? get('aliases', 'alias', 'nickname', 'nicknames') : (cols[3] || '');
      const referred = looksHeader ? get('referred_by', 'referred', 'referrer') : '';
      const usual = looksHeader ? get('usual_meet', 'meet', 'usual_meet_spot') : '';
      const notes = looksHeader ? get('notes', 'note') : (cols[4] || '');
      out.push(coerceCustomer({
        name: name,
        phones: phones,
        addresses: addresses,
        aliases: aliases,
        referred_by: referred,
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
    if (!out.name) out.name = b.name;
    out.aliases = uniq((a.aliases || []).concat(b.aliases || []).concat(b.name && normText(b.name) !== normText(a.name) ? [b.name] : []));
    out.phones = uniq((a.phones || []).concat(b.phones || []));
    const addr = (a.addresses || []).slice();
    (b.addresses || []).forEach(item => {
      if (!addr.some(x => normText(x.text) === normText(item.text) && x.text)) addr.push(item);
    });
    out.addresses = addr;
    if (!out.referred_by) out.referred_by = b.referred_by;
    if (!out.usual_meet) out.usual_meet = b.usual_meet;
    if (b.notes && out.notes.indexOf(b.notes) < 0) out.notes = out.notes ? out.notes + '\n' + b.notes : b.notes;
    return out;
  }
  function previewImport(incomingList, existingList) {
    const existing = (existingList || []).map(coerceCustomer);
    const preview = [];
    (incomingList || []).forEach((raw, i) => {
      const incoming = coerceCustomer(raw);
      const dup = findDuplicate(incoming, existing.concat(preview.filter(p => p.action !== 'skip').map(p => p.action === 'merge' ? p.merged : p.incoming)));
      if (dup) {
        preview.push({
          index: i,
          incoming: incoming,
          match: dup.customer,
          reasons: dup.reasons,
          action: 'merge',
          merged: mergeCustomers(dup.customer, incoming),
        });
      } else {
        preview.push({ index: i, incoming: incoming, match: null, reasons: [], action: 'create', merged: incoming });
      }
    });
    return preview;
  }
  function applyImport(preview, existingList) {
    const byId = {};
    (existingList || []).map(coerceCustomer).forEach(c => { if (c.id) byId[c.id] = c; });
    const created = [];
    (preview || []).forEach(row => {
      if (!row || row.action === 'skip') return;
      if (row.action === 'merge' && row.match && row.match.id && byId[row.match.id]) {
        const merged = mergeCustomers(byId[row.match.id], row.incoming);
        merged.id = row.match.id;
        merged.created_at = byId[row.match.id].created_at;
        byId[row.match.id] = merged;
      } else {
        const card = coerceCustomer(row.incoming);
        card.id = card.id || newId();
        created.push(card);
        byId[card.id] = card;
      }
    });
    return { customers: Object.keys(byId).map(id => byId[id]), created: created };
  }

  function isPostKey(key) {
    const k = String(key || '');
    return k.indexOf('dsp:') === 0 && k.indexOf('dsp:cust:') !== 0 && k.indexOf('dsp:meet:') !== 0;
  }
  function customerKey(id) { return 'dsp:cust:' + id; }
  function meetKey(id) { return 'dsp:meet:' + id; }

  const api = {
    CHAINS, NAME_STOP,
    newId, nowIso, normText, digits, phoneKey, asList, uniq,
    blankAddress, coerceAddress, blankCustomer, coerceCustomer,
    customerHasPhone, customerHasAddress, customerMissing, searchCustomers,
    findCustomerInText, guessCustomerName, resolvePostCustomer, maskCustomerInText,
    blankMeet, coerceMeet, meetHasPlace, searchMeets, matchMeet, usualMeetFor,
    postNudges, nudgeLabel,
    parseVcf, customerToVcf, customersToVcf, parseCsv, customersToCsv, parseContactFile,
    findDuplicate, mergeCustomers, previewImport, applyImport,
    isPostKey, customerKey, meetKey,
  };
  root.DspContacts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
