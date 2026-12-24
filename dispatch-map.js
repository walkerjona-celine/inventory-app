/* Live map, drive-time estimates, and road links. Pure logic, no DOM.
   Active-stop pins are resolved from saved cards, pasted post text, and
   cached geocodes of delivery addresses. Driver GPS stays in the caller's
   memory. Nothing here stores a trail, a base, a restock location, or a
   history of stops. */
(function (root) {
  const C = root.DspContacts;
  const URBAN_KMH = 40;
  const ETA_TEMPLATES = ['5 mins away', '10 mins away', 'Here', 'White Pick Up'];

  function finitePin(lat, lng) {
    const y = Number(lat);
    const x = Number(lng);
    if (!Number.isFinite(y) || !Number.isFinite(x)) return null;
    if (y < -90 || y > 90 || x < -180 || x > 180) return null;
    return { lat: y, lng: x };
  }
  function decodeMapsText(text) {
    let raw = String(text || '');
    for (let i = 0; i < 2; i++) {
      try {
        const next = decodeURIComponent(raw.replace(/\+/g, ' '));
        if (next === raw) break;
        raw = next;
      } catch (e) { break; }
    }
    return raw;
  }
  function extractMapsCoords(text) {
    const raw = decodeMapsText(text);
    if (!raw.trim()) return null;
    const patterns = [
      /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,
      /@(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
      /[?&](?:q|ll|daddr|destination|sll)=(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
      /geo:(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = raw.match(patterns[i]);
      if (!m) continue;
      const pin = finitePin(m[1], m[2]);
      if (pin) return pin;
    }
    return null;
  }
  function parsePin(text) {
    const raw = String(text || '');
    if (!raw.trim()) return null;
    const fromUrl = extractMapsCoords(raw);
    if (fromUrl) return fromUrl;
    const m = raw.match(/(?:^|[^\d.])(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})(?:[^\d.]|$)/);
    if (!m) return null;
    return finitePin(m[1], m[2]);
  }
  function mapsLinkIn(text) {
    return /(?:maps\.google\.|google\.[^/\s]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\.com|geo:)/i.test(String(text || ''));
  }
  function mapsUrlIn(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const found = raw.match(/https?:\/\/[^\s]+/i);
    const candidate = found ? found[0].replace(/[),.;]+$/, '') : raw.replace(/[),.;]+$/, '');
    if (!mapsLinkIn(candidate) && !/^(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\.com)\b/i.test(candidate)) return '';
    if (/^https?:\/\//i.test(candidate)) return candidate;
    if (/^(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\.com|maps\.google\.|www\.google\.[^/\s]+\/maps|google\.[^/\s]+\/maps)/i.test(candidate)) {
      return 'https://' + candidate.replace(/^\/+/, '');
    }
    return '';
  }
  function isShortMapsLink(text) {
    const url = mapsUrlIn(text) || String(text || '').trim();
    if (!url) return false;
    if (extractMapsCoords(url) || parsePin(url)) return false;
    return /(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.apple\.com\/)/i.test(url);
  }
  function extractShortMapsUrl(text) {
    if (!isShortMapsLink(text)) return '';
    return mapsUrlIn(text) || String(text || '').trim();
  }
  function mapsLinkNeedsResolve(text) {
    const url = mapsUrlIn(text);
    if (!url) return false;
    if (extractMapsCoords(url) || parsePin(url)) return false;
    return mapsLinkIn(url) || isShortMapsLink(url);
  }
  function placeNameFromMapsUrl(text) {
    const url = mapsUrlIn(text) || String(text || '');
    const decoded = decodeMapsText(url);
    const place = decoded.match(/\/maps\/place\/([^/@?]+)/i);
    if (place && place[1]) {
      const name = place[1].replace(/\+/g, ' ').trim();
      if (name && !extractMapsCoords(name)) return name;
    }
    const q = decoded.match(/[?&](?:q|daddr|destination)=([^&]+)/i);
    if (q && q[1] && !extractMapsCoords(q[1]) && !/^-?\d/.test(q[1].trim())) {
      return q[1].replace(/\+/g, ' ').trim();
    }
    return '';
  }
  function phonesInText(text) {
    const out = [];
    const re = /(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/g;
    let m;
    while ((m = re.exec(String(text || '')))) {
      const num = m[0].trim();
      if (C && C.phoneKey(num)) out.push(num);
    }
    return out;
  }
  function haversineKm(a, b) {
    if (!a || !b) return null;
    const toRad = d => d * Math.PI / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function acceptLiveFix(prev, next, prevAt, now, opts) {
    if (!next || next.lat == null || next.lng == null) return false;
    if (!prev || !prevAt) return true;
    const minMs = (opts && opts.minMs) || 12000;
    const minM = (opts && opts.minMeters) || 50;
    const dt = Number(now) - Number(prevAt);
    const meters = (haversineKm(prev, next) || 0) * 1000;
    if (dt < minMs && meters <= minM) return false;
    return true;
  }
  function fallbackEta(from, to) {
    const km = haversineKm(from, to);
    if (km == null) return null;
    const driveKm = Math.round(km * 1.35 * 10) / 10;
    const min = Math.max(1, Math.round((driveKm / URBAN_KMH) * 60));
    return { km: driveKm, min: min, source: 'fallback' };
  }
  function etaLabel(eta) {
    if (!eta || eta.min == null || eta.km == null) return '';
    const km = (Math.round(eta.km * 10) / 10).toFixed(eta.km >= 10 ? 0 : 1).replace(/\.0$/, '');
    return '~' + eta.min + ' min · ' + km + ' km';
  }
  async function osrmEta(from, to, fetchFn) {
    const fallback = fallbackEta(from, to);
    const run = fetchFn || (typeof fetch === 'function' ? fetch : null);
    if (!run || !from || !to) return fallback;
    const url = 'https://router.project-osrm.org/route/v1/driving/'
      + from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat
      + '?overview=false';
    try {
      const res = await run(url);
      if (!res || !res.ok) return fallback;
      const data = await res.json();
      const route = data && data.routes && data.routes[0];
      if (!route) return fallback;
      return {
        km: Math.round((route.distance / 1000) * 10) / 10,
        min: Math.max(1, Math.round(route.duration / 60)),
        source: 'osrm',
      };
    } catch (e) {
      return fallback;
    }
  }
  function googleNavUrl(stop) {
    if (stop && stop.lat != null && stop.lng != null) {
      return 'https://www.google.com/maps/dir/?api=1&destination=' + stop.lat + ',' + stop.lng + '&travelmode=driving';
    }
    if (stop && stop.address) {
      return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(mapsQueryAddress(stop.address) || stop.address) + '&travelmode=driving';
    }
    return '';
  }
  const MAP_TOWNS = [
    'saskatoon', 'martensville', 'warman', 'osler', 'dalmeny', 'langham', 'clavet',
    'regina', 'prince albert', 'moose jaw', 'north battleford', 'yorkton', 'swift current',
    'nipawin', 'humboldt', 'melfort', 'lloydminster', 'estevan', 'weyburn', 'kindersley',
    'melville', 'outlook', 'rosthern', 'hague', 'vonda', 'shellbrook', 'tisdale',
    'meadow lake', 'la ronge', 'battleford',
  ];
  const STREET_TYPE_RE = '(?:St|Street|Ave|Avenue|Dr|Drive|Rd|Road|Blvd|Boulevard|Way|Cres|Crescent|Pl|Place|Ct|Court|Lane|Ln|Terr|Terrace|Hwy|Highway|Cir|Circle|Trail|Tr|Gate|Bay|Close|Grove|Park|Row|Sq|Square)';
  const STREET_LINE_RE = new RegExp('^\\d+[A-Za-z]?\\s+[A-Za-z0-9.\'\\-]+(?:\\s+[A-Za-z0-9.\'\\-]+){0,6}\\s+' + STREET_TYPE_RE + '\\.?(?:\\s+(?:[NSEW]|West|East|North|South))?\\.?(?:\\s*,.*)?$', 'i');
  const STREET_IN_LINE_RE = new RegExp('\\b\\d+[A-Za-z]?\\s+[A-Za-z0-9.\'\\-]+(?:\\s+[A-Za-z0-9.\'\\-]+){0,6}\\s+' + STREET_TYPE_RE + '\\.?(?:\\s+(?:[NSEW]|West|East|North|South))?\\.?(?:\\s*,\\s*[A-Za-z][A-Za-z .\'-]*)?', 'ig');
  function addrNorm(text) {
    return C && C.normText ? C.normText(text) : String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function isCountryToken(part) {
    return /^(canada|ca)$/i.test(String(part || '').trim());
  }
  function isRegionToken(part) {
    return /^(sk|sask|saskatchewan)$/i.test(String(part || '').trim());
  }
  function namedTownInAddress(text) {
    const n = ' ' + addrNorm(text) + ' ';
    const towns = MAP_TOWNS.slice().sort((a, b) => b.length - a.length);
    for (let i = 0; i < towns.length; i++) {
      if (n.indexOf(' ' + towns[i] + ' ') >= 0) return towns[i];
    }
    return '';
  }
  function titleCaseTown(town) {
    return String(town || '').replace(/\b[a-z]/g, ch => ch.toUpperCase());
  }
  function hasCityOrProvince(text) {
    const raw = String(text || '').trim();
    if (!raw) return false;
    if (/\b(?:SK|Sask(?:atchewan)?)\b/i.test(raw)) return true;
    if (namedTownInAddress(raw)) return true;
    const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
    const meaningful = parts.filter(part => !isCountryToken(part) && !isRegionToken(part));
    if (meaningful.length >= 2) {
      const last = meaningful[meaningful.length - 1];
      if (/[A-Za-z]{3,}/.test(last) && !/^\d/.test(last) && !new RegExp('\\b' + STREET_TYPE_RE + '\\b', 'i').test(last)) return true;
    }
    return false;
  }
  function cleanAddressText(text) {
    return String(text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\.+\s*,/g, ',')
      .replace(/\s+,/g, ',')
      .replace(/,+/g, ',')
      .replace(/,\s*/g, ', ')
      .replace(/[.\s]+$/g, '')
      .trim();
  }
  function ordinalSuffix(num) {
    const n = Number(num);
    const v = n % 100;
    if (v >= 11 && v <= 13) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  }
  function fixBrokenOrdinals(text) {
    let s = String(text || '');
    s = s.replace(/\b(\d+)\s+(st|nd|rd|th)\b/g, '$1$2');
    s = s.replace(/\b(\d+)\s+(TH|ND|RD)\b/g, (_, n, suf) => n + String(suf).toLowerCase());
    s = s.replace(/\b(\d+)(st|nd|rd|th)\b/g, (_, n) => n + ordinalSuffix(n));
    return s;
  }
  function expandLetteredAvenues(text) {
    return String(text || '').replace(/\b(?:ave|avenue)\.?\s+([A-Za-z])\s+(n|s|north|south)\b/gi, (_, letter, dir) => {
      return 'Avenue ' + String(letter).toUpperCase() + ' ' + (/^n/i.test(dir) ? 'North' : 'South');
    });
  }
  function insertOrdinalStreetType(text) {
    return String(text || '').replace(/\b(\d+(?:st|nd|rd|th))\s+(?!(?:st|street|ave|avenue|rd|road|dr|drive)\b)(west|east|north|south|w|e|n|s)\b/gi, '$1 St $2');
  }
  function expandStreetDirectionals(text) {
    const dirs = { n: 'North', s: 'South', e: 'East', w: 'West', north: 'North', south: 'South', east: 'East', west: 'West' };
    return String(text || '').replace(new RegExp('\\b(' + STREET_TYPE_RE + ')\\.?\\s+(n|s|e|w|north|south|east|west)\\b', 'ig'), (full, type, dir) => {
      const kind = String(type || '').toLowerCase();
      const token = String(dir || '').toLowerCase();
      if ((kind === 'ave' || kind === 'avenue') && token.length === 1) return full;
      return type + ' ' + (dirs[token] || dir);
    });
  }
  function tidyStreetTokens(text) {
    return String(text || '')
      .replace(/\b(rd)\b/gi, 'Rd')
      .replace(/\b(st)\b/gi, 'St')
      .replace(/\b(ave)\b/gi, 'Ave')
      .replace(/\b(dr)\b/gi, 'Dr')
      .replace(/\b(cres)\b/gi, 'Crescent')
      .replace(/\b(blvd)\b/gi, 'Blvd')
      .replace(/\b(circle|cir)\b/gi, 'Circle')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function normalizeStreetLine(text, opts) {
    const geocode = !!(opts && opts.geocode);
    let street = cleanAddressText(text);
    street = street.replace(/^(\d+[A-Za-z]?)\s+-\s*/, '$1 ');
    street = street.replace(/^(\d+)-(\d+)\s+(st|nd|rd|th)\b/i, '$1-$2$3');
    street = fixBrokenOrdinals(street);
    street = expandLetteredAvenues(street);
    street = insertOrdinalStreetType(street);
    if (geocode) street = expandStreetDirectionals(street);
    street = tidyStreetTokens(street);
    return street.replace(/\s+/g, ' ').trim();
  }
  function stripUnitFromStreet(street) {
    let s = String(street || '').trim();
    s = s.replace(/^(\d+[A-Za-z]?)\s+-\s*/, '$1 ');
    s = s.replace(/^(\d+)[A-Za-z]?-(\d+[A-Za-z]?)\s+/, '$2 ');
    s = s.replace(/^(\d+)-(\d+(?:st|nd|rd|th)\b)/i, '$2');
    s = s.replace(/\b(?:unit|suite|apt|apartment|#)\s*[A-Za-z0-9-]+\b/ig, ' ');
    s = s.replace(/^(\d+)\s+[A-Za-z]\s+(?=\d)/, '$1 ');
    s = s.replace(/^(\d+)[A-Za-z]\b/, '$1');
    return s.replace(/\s+/g, ' ').trim();
  }
  function streetWithoutHouse(street) {
    return stripUnitFromStreet(street).replace(/^\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?\s+/, '').replace(/^-\s*/, '').trim();
  }
  function splitStreetLocality(text) {
    const cleaned = cleanAddressText(text);
    const town = namedTownInAddress(cleaned);
    let street = cleaned.replace(/,?\s*Canada\s*$/i, '').replace(/,?\s*(?:SK|Saskatchewan)\s*$/i, '').trim();
    if (town) {
      const townRe = new RegExp(',?\\s*' + town.replace(/\s+/g, '\\s+') + '\\s*$', 'i');
      street = street.replace(townRe, '').replace(/,\s*$/, '').trim();
      return { street: street, city: titleCaseTown(town), region: 'SK', defaulted: false };
    }
    const bits = street.split(',').map(s => s.trim()).filter(Boolean);
    if (bits.length >= 2 && !/^\d/.test(bits[bits.length - 1]) && !isCountryToken(bits[bits.length - 1])) {
      const city = bits.pop();
      return { street: bits.join(', '), city: city, region: 'SK', defaulted: false };
    }
    return { street: bits.join(', ') || street, city: 'Saskatoon', region: 'SK', defaulted: true };
  }
  function formatPlaceQuery(street, city, region, withCanada) {
    return [String(street || '').trim(), String(city || '').trim(), String(region || 'SK').trim()]
      .concat(withCanada ? ['Canada'] : [])
      .filter(Boolean)
      .join(', ');
  }
  function shouldRewriteAddress(text) {
    const t = cleanAddressText(text);
    if (!t) return false;
    if (looksLikeStreetAddress(t) || looksLikeStreetAddress(String(text || '').trim())) return true;
    if (/^\d/.test(t)) return true;
    if (/,\s*Canada\s*$/i.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) return true;
    return false;
  }
  function normalizeAddress(text, opts) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    if (!shouldRewriteAddress(raw) && !shouldRewriteAddress(cleanAddressText(raw))) return cleanAddressText(raw);
    const withCanada = !!(opts && opts.canada);
    const geocode = !!(opts && opts.geocode);
    const parts = splitStreetLocality(raw);
    const street = normalizeStreetLine(parts.street, { geocode: geocode });
    if (!street) return formatPlaceQuery('', parts.city, parts.region, withCanada);
    return formatPlaceQuery(street, parts.city, parts.region, withCanada);
  }
  function addressDefaultedToSaskatoon(text) {
    if (!shouldRewriteAddress(text)) return false;
    return !!splitStreetLocality(text).defaulted;
  }
  function geocodeQueries(text) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    if (!shouldRewriteAddress(raw)) return [raw];
    const parts = splitStreetLocality(raw);
    const fullStreet = normalizeStreetLine(parts.street, { geocode: true });
    const strippedStreet = normalizeStreetLine(stripUnitFromStreet(parts.street), { geocode: true });
    const streetOnly = normalizeStreetLine(streetWithoutHouse(parts.street), { geocode: true });
    const queries = [];
    const push = q => {
      const next = String(q || '').trim();
      if (next && queries.indexOf(next) < 0) queries.push(next);
    };
    push(formatPlaceQuery(fullStreet, parts.city, parts.region, true));
    if (strippedStreet && strippedStreet !== fullStreet) push(formatPlaceQuery(strippedStreet, parts.city, parts.region, true));
    if (streetOnly) push(formatPlaceQuery(streetOnly, parts.city, parts.region, true));
    if (!queries.length) push(raw);
    return queries;
  }
  function mapsQueryAddress(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    if (!shouldRewriteAddress(t)) return t;
    return normalizeAddress(t) || t;
  }
  function looksLikeImportedStreet(line) {
    const t = cleanAddressText(line);
    if (!t) return false;
    if (/^\d+[A-Za-z]?(?:\s*-\s*\d+[A-Za-z]?)?\s+(?:ave|avenue)\.?\s+[A-Za-z](?:\s+(?:n|s|north|south))?\b/i.test(t)) return true;
    if (/^\d+[A-Za-z]?-\d/.test(t) && /[A-Za-z]/.test(t)) return true;
    if (/^\d+[A-Za-z]?\s+-\s*\d/.test(t)) return true;
    if (/^\d+\s+\d+\s*(?:st|nd|rd|th)\b/i.test(t)) return true;
    if (/^\d+[A-Za-z]\s+[A-Za-z]/.test(t)) return true;
    if (/^\d+\s+[A-Za-z]\s+\d+/.test(t)) return true;
    if (/^\d+.+\b(?:unit|suite|apt|apartment)\b/i.test(t)) return true;
    if (/^\d+[A-Za-z0-9 .'\-]+,\s*Canada\s*$/i.test(t) && /[A-Za-z]/.test(t)) return true;
    return false;
  }
  function looksLikeStreetAddress(line) {
    const t = String(line || '').trim();
    if (!t) return false;
    if (/^\$/.test(t)) return false;
    if (/^\d+(?:\.\d+)?\s*(?:co|r|cf|boxes?|cartons?|pcs?)?$/i.test(t)) return false;
    if (C && C.phoneKey && C.phoneKey(t) && C.digits(t).length >= 7 && !/[A-Za-z]/.test(t)) return false;
    if (STREET_LINE_RE.test(t) || STREET_LINE_RE.test(cleanAddressText(t))) return true;
    return looksLikeImportedStreet(t);
  }
  function streetAddressInLine(line) {
    const raw = String(line || '');
    STREET_IN_LINE_RE.lastIndex = 0;
    const m = STREET_IN_LINE_RE.exec(raw);
    if (m) return m[0].trim();
    const cleaned = cleanAddressText(raw);
    if (looksLikeStreetAddress(cleaned) || looksLikeStreetAddress(raw.trim())) return raw.trim();
    return '';
  }
  function appleNavUrl(stop) {
    if (stop && stop.lat != null && stop.lng != null) {
      return 'https://maps.apple.com/?daddr=' + stop.lat + ',' + stop.lng + '&dirflg=d';
    }
    if (stop && stop.address) {
      return 'https://maps.apple.com/?daddr=' + encodeURIComponent(mapsQueryAddress(stop.address) || stop.address) + '&dirflg=d';
    }
    return '';
  }
  function googleMultiStopUrl(stops) {
    const pins = (stops || []).filter(s => s && s.lat != null && s.lng != null);
    if (pins.length < 2) return '';
    const dest = pins[pins.length - 1];
    const waypoints = pins.slice(0, -1).map(s => s.lat + ',' + s.lng).join('|');
    return 'https://www.google.com/maps/dir/?api=1&destination=' + dest.lat + ',' + dest.lng
      + '&waypoints=' + waypoints + '&travelmode=driving';
  }
  function multiStopHint(stops) {
    const pins = (stops || []).filter(s => s && s.lat != null && s.lng != null);
    if (pins.length >= 2) return '';
    if (!pins.length) return 'Pin at least two active stops to launch a multi-stop route.';
    return 'Pin one more active stop to launch a multi-stop route.';
  }
  const SMS_TEMPLATES_KEY = 'dsp:sms_templates';
  const DEFAULT_SMS_TEMPLATES = [
    "I'm on my way!",
    'In 5 minutes',
    '10 minutes',
    '15 minutes',
    'Just pulled up / outside now',
    "I'm at the meet spot",
    'White Pick Up',
  ];
  function telHref(phone) {
    const n = C ? C.digits(phone) : String(phone || '').replace(/\D+/g, '');
    return n ? 'tel:' + n : '';
  }
  function isIosSmsUa(ua) {
    const given = ua != null && String(ua) !== '';
    const s = String(given ? ua : (typeof navigator !== 'undefined' ? navigator.userAgent : ''));
    if (/iPhone|iPad|iPod/i.test(s)) return true;
    if (!given && typeof navigator !== 'undefined' && /Macintosh/i.test(s) && Number(navigator.maxTouchPoints) > 1) return true;
    return false;
  }
  function smsHref(phone, body, ua) {
    const n = C ? C.digits(phone) : String(phone || '').replace(/\D+/g, '');
    if (!n) return '';
    if (!body) return 'sms:' + n;
    return 'sms:' + n + (isIosSmsUa(ua) ? '&' : '?') + 'body=' + encodeURIComponent(body);
  }
  function formatPhoneDisplay(phone) {
    const n = C ? C.digits(phone) : String(phone || '').replace(/\D+/g, '').replace(/^1(\d{10})$/, '$1');
    if (n.length === 10) return n.slice(0, 3) + '-' + n.slice(3, 6) + '-' + n.slice(6);
    return String(phone || n || '').trim();
  }
  function smsTemplatesKey() { return SMS_TEMPLATES_KEY; }
  function defaultSmsTemplates() { return DEFAULT_SMS_TEMPLATES.slice(); }
  function coerceSmsTemplates(value, opts) {
    const allowEmpty = !!(opts && opts.allowEmpty);
    let list = value;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (e) { return defaultSmsTemplates(); }
    }
    if (!Array.isArray(list)) return defaultSmsTemplates();
    const out = [];
    const seen = {};
    list.forEach(item => {
      const t = String(item == null ? '' : item).replace(/\s+/g, ' ').trim();
      if (!t || seen[t]) return;
      seen[t] = true;
      out.push(t);
    });
    if (!out.length && !allowEmpty) return defaultSmsTemplates();
    return out;
  }
  function isNotePost(post) {
    return !!(post && (post.is_note || post.kind === 'note'));
  }
  function isOpenStop(post) {
    if (!post || isNotePost(post)) return false;
    return post.status === 'open' || post.status === 'progress' || post.status === 'in_progress' || post.status === 'circle';
  }
  function isFutureStop(post) {
    return !!(post && post.status === 'scheduled' && !isNotePost(post));
  }
  function customerPin(card, addressText) {
    if (!C || !card) return null;
    const c = C.coerceCustomer(card);
    const want = C.normText(addressText || '');
    const list = c.addresses || [];
    const hit = want
      ? list.find(a => a && a.lat != null && a.lng != null && C.normText(a.text) === want)
      : list.find(a => a && a.lat != null && a.lng != null);
    return hit ? finitePin(hit.lat, hit.lng) : null;
  }
  function customerAddress(card, addressText) {
    if (!C || !card) return '';
    const c = C.coerceCustomer(card);
    const want = C.normText(addressText || '');
    if (want) {
      const hit = (c.addresses || []).find(a => a && C.normText(a.text) === want);
      if (hit && hit.text) return hit.text;
    }
    const first = (c.addresses || [])[0];
    return first && first.text ? first.text : '';
  }
  function pinForAddressText(addressText, customers, meets) {
    if (!C || !addressText) return null;
    const want = C.normText(addressText);
    if (!want) return null;
    let pin = null;
    (customers || []).forEach(card => {
      if (pin) return;
      pin = customerPin(card, addressText);
    });
    if (pin) return pin;
    (meets || []).forEach(raw => {
      if (pin) return;
      const meet = C.coerceMeet(raw);
      if (C.normText(meet.address) === want && C.meetHasPin(meet)) pin = finitePin(meet.lat, meet.lng);
    });
    return pin;
  }
  function customerPhone(card) {
    if (!C || !card) return '';
    const c = C.coerceCustomer(card);
    const first = (c.phones || [])[0];
    return first ? C.phoneNumber(first) : '';
  }
  function resolveStop(post, customers, meets) {
    const text = post && post.text || '';
    const resolved = C ? C.resolvePostCustomer(text, customers) : { customer: null, name: '' };
    const meetHit = C ? C.matchMeet(text, meets, customers, resolved) : { kind: 'none' };
    const pasted = parsePin(text);
    const cust = resolved && resolved.customer;
    const savedMeet = C && C.postMeetSpot ? C.postMeetSpot(post, meets, customers) : null;
    const meet = savedMeet || (meetHit && meetHit.kind === 'match' ? meetHit.meet : null);
    const explicit = C && C.explicitAddressInPost ? C.explicitAddressInPost(text) : '';
    let pin = pasted;
    let address = '';
    if (savedMeet) {
      address = savedMeet.address || savedMeet.name || '';
      if (!pin && C.meetHasPin(savedMeet)) pin = finitePin(savedMeet.lat, savedMeet.lng);
    } else if (explicit) {
      address = explicit;
      if (!pin) pin = pinForAddressText(explicit, customers, meets);
    } else if (meet) {
      address = meet.address || '';
      if (!pin && C.meetHasPin(meet)) pin = finitePin(meet.lat, meet.lng);
    } else {
      address = customerAddress(cust);
      if (!pin) pin = customerPin(cust);
    }
    if (!pin && address) pin = cachedGeocodePin(address);
    const phone = (cust && customerPhone(cust)) || phonesInText(text)[0] || '';
    return {
      id: post && post.id,
      post: post,
      text: text,
      customer: cust || null,
      customerName: (cust && cust.name) || (resolved && resolved.name) || '',
      meet: meet,
      lat: pin ? pin.lat : null,
      lng: pin ? pin.lng : null,
      address: address,
      phone: phone,
      pasted: !!pasted,
      hasPin: !!pin,
      needsPin: !pin,
    };
  }
  function openStops(posts, customers, meets, opts) {
    const future = !!(opts && opts.future);
    return (posts || []).filter(p => isOpenStop(p) || (future && isFutureStop(p))).map(p => resolveStop(p, customers, meets));
  }
  function sortNearest(stops, from) {
    const list = (stops || []).slice();
    if (!from) return list;
    list.sort((a, b) => {
      const da = a.hasPin ? haversineKm(from, a) : Infinity;
      const db = b.hasPin ? haversineKm(from, b) : Infinity;
      return da - db;
    });
    return list;
  }
  function applyPinToCustomer(card, pin, addressText) {
    const c = C.coerceCustomer(card);
    const first = (c.addresses || [])[0] || C.blankAddress(addressText || '');
    if (addressText && !first.text) first.text = addressText;
    if (pin) { first.lat = pin.lat; first.lng = pin.lng; }
    c.addresses = [first].concat((c.addresses || []).slice(1));
    return C.coerceCustomer(c);
  }
  function applyPinToMeet(meet, pin, addressText) {
    const m = C.coerceMeet(meet);
    if (addressText && !m.address) m.address = addressText;
    if (pin) { m.lat = pin.lat; m.lng = pin.lng; }
    return C.coerceMeet(m);
  }

  const GEOCODE_VERSION = 'v20261221z';
  const GEOCODE_STORE = 'depot.dsp.geocode';
  const SASKATOON_NEAR_KM = 25;
  const memoryGeocode = { version: GEOCODE_VERSION, entries: {} };
  function geocodeCacheKey(address) {
    return cleanAddressText(address).toLowerCase();
  }
  function readGeocodeStore() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(GEOCODE_STORE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.entries && typeof parsed.entries === 'object') return parsed;
      }
    } catch (e) { /* private mode or bad cache */ }
    return memoryGeocode;
  }
  function writeGeocodeStore(store) {
    memoryGeocode.version = store.version || GEOCODE_VERSION;
    memoryGeocode.entries = store.entries || {};
    try {
      if (root.localStorage) root.localStorage.setItem(GEOCODE_STORE, JSON.stringify({
        version: memoryGeocode.version,
        entries: memoryGeocode.entries,
      }));
    } catch (e) { /* keep the in-memory copy */ }
  }
  function cachedGeocodeEntry(address) {
    const store = readGeocodeStore();
    return store.entries[geocodeCacheKey(address)] || null;
  }
  function cachedGeocodePin(address) {
    const hit = cachedGeocodeEntry(address);
    if (!hit || hit.lat == null || hit.lng == null) return null;
    if (!isInsideSaskatchewan(hit.lat, hit.lng)) return null;
    return finitePin(hit.lat, hit.lng);
  }
  function cachedGeocodeMiss(address) {
    const store = readGeocodeStore();
    if (store.version !== GEOCODE_VERSION) return false;
    const hit = store.entries[geocodeCacheKey(address)];
    return !!(hit && hit.miss);
  }
  function rememberGeocode(address, pin) {
    const store = readGeocodeStore();
    const next = { version: GEOCODE_VERSION, entries: Object.assign({}, store.entries) };
    next.entries[geocodeCacheKey(address)] = pin ? { lat: pin.lat, lng: pin.lng } : { miss: true };
    writeGeocodeStore(next);
  }
  function clearGeocodeCache() {
    writeGeocodeStore({ version: GEOCODE_VERSION, entries: {} });
  }
  function isNearSaskatoon(lat, lng) {
    const km = haversineKm(PLACE_ORIGIN, { lat: Number(lat), lng: Number(lng) });
    return km != null && km <= SASKATOON_NEAR_KM;
  }
  function acceptGeocodeHit(hit, defaultedSaskatoon) {
    if (!keepSaskatchewanHit(hit)) return false;
    if (defaultedSaskatoon && !isNearSaskatoon(hit.lat, hit.lng)) return false;
    return true;
  }
  async function geocodeAddress(address, fetchFn) {
    const raw = String(address || '').trim();
    if (!raw) return null;
    const cached = cachedGeocodePin(raw);
    if (cached) return cached;
    if (cachedGeocodeMiss(raw)) return null;
    const queries = geocodeQueries(raw);
    const defaulted = addressDefaultedToSaskatoon(raw);
    let sawOffline = false;
    for (let i = 0; i < queries.length; i++) {
      const found = await searchPlacesOnce(queries[i], fetchFn);
      if (found && found.status === 'offline') { sawOffline = true; break; }
      const hit = ((found && found.results) || []).find(row => acceptGeocodeHit(row, defaulted));
      if (hit) {
        const pin = finitePin(hit.lat, hit.lng);
        if (pin) {
          rememberGeocode(raw, pin);
          return pin;
        }
      }
    }
    if (!sawOffline) rememberGeocode(raw, null);
    return null;
  }
  async function pinOpenStops(posts, customers, meets, fetchFn) {
    const stops = openStops(posts, customers, meets, { future: true });
    const seen = {};
    let changed = false;
    for (let i = 0; i < stops.length; i++) {
      const stop = stops[i];
      if (!stop || stop.hasPin || !stop.address) continue;
      const key = geocodeCacheKey(stop.address);
      if (!key || seen[key]) continue;
      seen[key] = true;
      if (cachedGeocodePin(stop.address)) { changed = true; continue; }
      if (cachedGeocodeMiss(stop.address)) continue;
      const pin = await geocodeAddress(stop.address, fetchFn);
      if (pin) changed = true;
    }
    return changed;
  }

  const PLACE_LAT = 52.1332;
  const PLACE_LON = -106.6700;
  const PLACE_BBOX = '-110.01,48.99,-101.36,60.01';
  const PLACE_VIEWBOX = '-110.01,60.01,-101.36,48.99';
  const PLACE_LAT_MIN = 48.99;
  const PLACE_LAT_MAX = 60.01;
  const PLACE_LNG_MIN = -110.01;
  const PLACE_LNG_MAX = -101.36;
  const PLACE_ORIGIN = { lat: PLACE_LAT, lng: PLACE_LON };
  function photonSearchUrl(query) {
    return 'https://photon.komoot.io/api/?q=' + encodeURIComponent(query)
      + '&lat=' + PLACE_LAT + '&lon=' + PLACE_LON
      + '&bbox=' + PLACE_BBOX + '&limit=10';
  }
  function nominatimSearchUrl(query) {
    return 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=ca&viewbox='
      + PLACE_VIEWBOX + '&bounded=1&limit=10&q=' + encodeURIComponent(String(query || '').trim());
  }
  function shortRegion(state) {
    const s = String(state || '').trim();
    if (!s || /saskatchewan/i.test(s) || /^sk$/i.test(s)) return 'SK';
    return s;
  }
  function placeLocality(parts) {
    const p = parts || {};
    return String(p.city || p.town || p.village || p.hamlet || p.municipality || p.county || '').trim();
  }
  function cleanPlaceAddress(parts) {
    const street = [parts.housenumber, parts.street].filter(Boolean).join(' ').trim();
    const city = placeLocality(parts);
    const region = shortRegion(parts.state);
    const line = [street, city, region].filter(Boolean).join(', ');
    return line || String(parts.fallback || '').trim();
  }
  function streetPlaceLine(parts, name) {
    const street = [parts.housenumber, parts.street].filter(Boolean).join(' ').trim();
    if (street) return street;
    return String(name || parts.street || parts.fallback || '').trim();
  }
  function regionPlaceLine(city, state) {
    return [String(city || '').trim(), shortRegion(state)].filter(Boolean).join(', ');
  }
  function isCanadaPlace(country, countrycode) {
    const code = String(countrycode || '').trim().toLowerCase();
    const name = String(country || '').trim().toLowerCase();
    if (code) return code === 'ca';
    if (name) return name === 'canada' || name === 'ca';
    return true;
  }
  function isSaskatchewanPlace(state) {
    const s = String(state || '').trim();
    return !s || /saskatchewan/i.test(s) || /^sk$/i.test(s);
  }
  function isInsideSaskatchewan(lat, lng) {
    const y = Number(lat);
    const x = Number(lng);
    if (!Number.isFinite(y) || !Number.isFinite(x)) return false;
    return y >= PLACE_LAT_MIN && y <= PLACE_LAT_MAX && x >= PLACE_LNG_MIN && x <= PLACE_LNG_MAX;
  }
  function keepSaskatchewanHit(hit) {
    if (!hit) return false;
    if (hit.countrycode && !isCanadaPlace(hit.country, hit.countrycode)) return false;
    if (!hit.countrycode && hit.country && !isCanadaPlace(hit.country, hit.countrycode)) return false;
    if (hit.state && !isSaskatchewanPlace(hit.state)) return false;
    return isInsideSaskatchewan(hit.lat, hit.lng);
  }
  function queryHouseParts(query) {
    const q = String(query || '').trim();
    const m = q.match(/^(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?)\s+(.+)$/);
    if (!m || !/[A-Za-z]/.test(m[2])) return null;
    return { house: m[1], street: m[2].trim() };
  }
  function foldStreetName(text) {
    return String(text || '').toLowerCase()
      .replace(/\b(street|st)\b/g, 'st')
      .replace(/\b(avenue|ave)\b/g, 'ave')
      .replace(/\b(road|rd)\b/g, 'rd')
      .replace(/\b(drive|dr)\b/g, 'dr')
      .replace(/\b(boulevard|blvd)\b/g, 'blvd')
      .replace(/\b(crescent|cres)\b/g, 'cres')
      .replace(/\b(place|pl)\b/g, 'pl')
      .replace(/\b(court|ct)\b/g, 'ct')
      .replace(/\b(terrace|terr)\b/g, 'terr')
      .replace(/\b(west)\b/g, 'w')
      .replace(/\b(east)\b/g, 'e')
      .replace(/\b(north)\b/g, 'n')
      .replace(/\b(south)\b/g, 's')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }
  function streetsMatch(queryStreet, osmStreet) {
    const a = foldStreetName(queryStreet);
    const b = foldStreetName(osmStreet);
    if (!a || !b) return false;
    return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0;
  }
  function formatSkAddress(streetLine, city) {
    return [String(streetLine || '').trim(), String(city || '').trim(), 'SK'].filter(Boolean).join(', ');
  }
  function streetLineHasHouseNumber(streetLine, housenumber) {
    if (String(housenumber || '').trim()) return true;
    const s = String(streetLine || '').trim();
    if (!s) return false;
    if (/^\d+(st|nd|rd|th)\b/i.test(s)) return false;
    return /^\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?\s+\S/.test(s);
  }
  function applyQueryHouseNumber(hit, query) {
    if (!hit) return hit;
    const parts = queryHouseParts(query);
    if (!parts) return hit;
    if (streetLineHasHouseNumber(hit.streetLine, hit.housenumber)) return hit;
    if (isBusinessPlaceName(hit)) return hit;
    const osmStreet = String(hit.street || hit.streetLine || hit.name || '').trim();
    if (!streetsMatch(parts.street, osmStreet) && !streetsMatch(parts.street, hit.name)) return hit;
    const street = String(hit.street || osmStreet).replace(/^\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?\s+/, '').trim() || osmStreet;
    const streetLine = (parts.house + ' ' + street).trim();
    const city = hit.city || '';
    const address = formatSkAddress(streetLine, city);
    const namedStreet = !hit.name || foldStreetName(hit.name) === foldStreetName(hit.streetLine) || foldStreetName(hit.name) === foldStreetName(street);
    return Object.assign({}, hit, {
      housenumber: parts.house,
      street: street,
      streetLine: streetLine,
      address: address,
      name: namedStreet ? streetLine : hit.name,
      regionLine: regionPlaceLine(city, 'Saskatchewan'),
      state: hit.state || 'Saskatchewan',
    });
  }
  function placeDedupeKey(hit) {
    const addr = String(hit && hit.address || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const name = String(hit && hit.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const lat = hit && hit.lat != null ? Number(hit.lat).toFixed(4) : '';
    const lng = hit && hit.lng != null ? Number(hit.lng).toFixed(4) : '';
    return addr + '|' + name + '|' + lat + ',' + lng;
  }
  function rankPlaceResults(results, limit) {
    const cap = limit || 6;
    const seen = [];
    const kept = [];
    (results || []).forEach(hit => {
      if (!keepSaskatchewanHit(hit)) return;
      const key = placeDedupeKey(hit);
      const addrKey = String(hit.address || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const near = kept.find(prev => {
        const km = haversineKm(prev, hit);
        const sameAddr = String(prev.address || '').toLowerCase() === String(hit.address || '').toLowerCase();
        const prevAddr = String(prev.address || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const sameName = String(prev.name || '').toLowerCase() === String(hit.name || '').toLowerCase();
        return sameAddr || (addrKey && prevAddr === addrKey) || (km != null && km < 0.04 && sameName);
      });
      if (near || seen.indexOf(key) >= 0) return;
      seen.push(key);
      kept.push(hit);
    });
    kept.sort((a, b) => {
      const da = haversineKm(PLACE_ORIGIN, a);
      const db = haversineKm(PLACE_ORIGIN, b);
      return (da == null ? 1e9 : da) - (db == null ? 1e9 : db);
    });
    return kept.slice(0, cap);
  }
  function placeHit(fields) {
    const city = placeLocality(fields);
    const streetLine = streetPlaceLine(fields, fields.name);
    const regionLine = regionPlaceLine(city, fields.state || 'Saskatchewan');
    const name = String(fields.name || streetLine || fields.address || '').trim();
    const address = String(fields.address || streetLine || name).trim();
    return {
      name: name,
      address: address,
      streetLine: streetLine || name,
      regionLine: regionLine,
      city: city,
      state: String(fields.state || '').trim(),
      country: String(fields.country || '').trim(),
      countrycode: String(fields.countrycode || '').trim(),
      housenumber: String(fields.housenumber || '').trim(),
      street: String(fields.street || '').trim(),
      lat: fields.lat,
      lng: fields.lng,
      source: fields.source,
    };
  }
  function finishPlaceHits(out, query, limit) {
    const filled = (out || []).map(hit => applyQueryHouseNumber(hit, query));
    return rankPlaceResults(filled, limit || 8);
  }
  function parsePhotonPlaces(data, query) {
    const feats = data && data.features || [];
    const out = [];
    feats.forEach(feat => {
      const props = feat && feat.properties || {};
      const coords = feat && feat.geometry && feat.geometry.coordinates || [];
      const pin = finitePin(coords[1], coords[0]);
      if (!pin) return;
      const parts = {
        housenumber: props.housenumber,
        street: props.street,
        city: props.city,
        town: props.town,
        village: props.village,
        hamlet: props.hamlet,
        municipality: props.municipality,
        county: props.county,
        state: props.state,
        fallback: props.name,
      };
      const name = String(props.name || props.street || '').trim();
      const address = cleanPlaceAddress(parts);
      if (!name && !address) return;
      out.push(placeHit({
        name: name || address,
        address: address || name,
        housenumber: parts.housenumber,
        street: parts.street,
        city: parts.city,
        town: parts.town,
        village: parts.village,
        hamlet: parts.hamlet,
        municipality: parts.municipality,
        county: parts.county,
        state: parts.state,
        country: props.country,
        countrycode: props.countrycode,
        fallback: parts.fallback,
        lat: pin.lat,
        lng: pin.lng,
        source: 'photon',
      }));
    });
    return finishPlaceHits(out, query, 8);
  }
  function parseNominatimPlaces(rows, query) {
    const out = [];
    (Array.isArray(rows) ? rows : []).forEach(row => {
      const pin = finitePin(row && row.lat, row && row.lon);
      if (!pin) return;
      const addr = row.address || {};
      const name = String(row.name || addr.amenity || addr.shop || addr.building || '').trim();
      const parts = {
        housenumber: addr.house_number,
        street: addr.road || addr.pedestrian,
        city: addr.city,
        town: addr.town,
        village: addr.village,
        hamlet: addr.hamlet,
        municipality: addr.municipality,
        county: addr.county,
        state: addr.state,
        fallback: row.display_name,
      };
      const address = cleanPlaceAddress(parts);
      if (!name && !address) return;
      out.push(placeHit({
        name: name || address,
        address: address || name,
        housenumber: parts.housenumber,
        street: parts.street,
        city: parts.city,
        town: parts.town,
        village: parts.village,
        hamlet: parts.hamlet,
        municipality: parts.municipality,
        county: parts.county,
        state: parts.state,
        country: addr.country,
        countrycode: addr.country_code,
        fallback: parts.fallback,
        lat: pin.lat,
        lng: pin.lng,
        source: 'nominatim',
      }));
    });
    return finishPlaceHits(out, query, 8);
  }
  async function readJsonResponse(res) {
    if (!res || !res.ok) return null;
    try { return await res.json(); } catch (e) { return null; }
  }
  async function searchPlacesOnce(query, fetchFn) {
    const q = String(query || '').trim();
    if (!q) return { results: [], status: 'empty', source: '' };
    const run = fetchFn || (typeof fetch === 'function' ? fetch : null);
    if (!run) return { results: [], status: 'offline', source: '' };
    let photonFailed = false;
    try {
      const photon = await run(photonSearchUrl(q), { headers: { Accept: 'application/json' } });
      const data = await readJsonResponse(photon);
      const results = rankPlaceResults(parsePhotonPlaces(data, q), 6);
      if (results.length) return { results: results, status: 'ok', source: 'photon' };
    } catch (e) { photonFailed = true; }
    try {
      const nom = await run(nominatimSearchUrl(q), { headers: { Accept: 'application/json' } });
      const data = await readJsonResponse(nom);
      const results = rankPlaceResults(parseNominatimPlaces(data, q), 6);
      if (results.length) return { results: results, status: 'ok', source: 'nominatim' };
      return { results: [], status: 'none', source: 'nominatim' };
    } catch (e) {
      return { results: [], status: photonFailed ? 'offline' : 'offline', source: '' };
    }
  }
  async function searchPlaces(query, fetchFn) {
    const first = await searchPlacesOnce(query, fetchFn);
    if (!first || first.results.length || first.status === 'offline' || first.status === 'empty') return first;
    if (!shouldRewriteAddress(query)) return first;
    const queries = geocodeQueries(query);
    for (let i = 0; i < queries.length; i++) {
      if (queries[i] === String(query || '').trim()) continue;
      const next = await searchPlacesOnce(queries[i], fetchFn);
      if (next && next.results.length) return next;
      if (next && next.status === 'offline') return next;
    }
    return first;
  }
  function placeSearchStatus(status) {
    if (status === 'empty') return 'Type a place or address to search.';
    if (status === 'offline') return 'Place search needs a network connection. You can still type the address or paste a pin.';
    if (status === 'none') return 'No matching place found. Try a street address or a nearby landmark.';
    return '';
  }
  function isBusinessPlaceName(hit) {
    const name = String(hit && hit.name || '').trim();
    if (!name) return false;
    const street = String(hit && hit.streetLine || '').trim();
    const city = String(hit && hit.city || '').trim();
    const address = String(hit && hit.address || '').trim();
    if (street && name.toLowerCase() === street.toLowerCase()) return false;
    if (city && name.toLowerCase() === city.toLowerCase()) return false;
    if (address && name.toLowerCase() === address.toLowerCase()) return false;
    if (/^\d/.test(name)) return false;
    return true;
  }

  const api = {
    URBAN_KMH, ETA_TEMPLATES,
    parsePin, extractMapsCoords, mapsLinkIn, mapsUrlIn, isShortMapsLink, extractShortMapsUrl, mapsLinkNeedsResolve, placeNameFromMapsUrl, phonesInText, haversineKm, acceptLiveFix, fallbackEta, etaLabel, osrmEta,
    googleNavUrl, appleNavUrl, googleMultiStopUrl, multiStopHint, telHref, smsHref, isIosSmsUa,
    formatPhoneDisplay, smsTemplatesKey, defaultSmsTemplates, coerceSmsTemplates, DEFAULT_SMS_TEMPLATES, SMS_TEMPLATES_KEY,
    hasCityOrProvince, mapsQueryAddress, looksLikeStreetAddress, streetAddressInLine,
    cleanAddressText, normalizeAddress, geocodeQueries, addressDefaultedToSaskatoon, shouldRewriteAddress,
    isNotePost, isOpenStop, isFutureStop, resolveStop, openStops, sortNearest,
    applyPinToCustomer, applyPinToMeet, finitePin,
    GEOCODE_VERSION, cachedGeocodePin, geocodeAddress, pinOpenStops, clearGeocodeCache,
    PLACE_LAT, PLACE_LON, PLACE_BBOX, PLACE_VIEWBOX, photonSearchUrl, nominatimSearchUrl, parsePhotonPlaces, parseNominatimPlaces,
    searchPlaces, searchPlacesOnce, placeSearchStatus, cleanPlaceAddress, placeLocality, rankPlaceResults, isBusinessPlaceName,
    isInsideSaskatchewan, keepSaskatchewanHit, applyQueryHouseNumber, queryHouseParts, isNearSaskatoon,
  };
  root.DspMap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
