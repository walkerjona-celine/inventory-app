/* Live map, drive-time estimates, and road links. Pure logic, no DOM.
   Open-stop pins are resolved from saved cards and pasted post text.
   Driver GPS stays in the caller's memory. Nothing here stores a trail,
   a base, a restock location, or a history of stops. */
(function (root) {
  const C = root.DspContacts;
  const URBAN_KMH = 40;
  const ETA_TEMPLATES = ['5 mins away', '10 mins away', 'Here'];

  function finitePin(lat, lng) {
    const y = Number(lat);
    const x = Number(lng);
    if (!Number.isFinite(y) || !Number.isFinite(x)) return null;
    if (y < -90 || y > 90 || x < -180 || x > 180) return null;
    return { lat: y, lng: x };
  }
  function parsePin(text) {
    const raw = String(text || '');
    if (!raw.trim()) return null;
    const patterns = [
      /@(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
      /[?&](?:q|ll|daddr|destination|sll)=(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
      /geo:(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i,
      /(?:^|[^\d.])(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})(?:[^\d.]|$)/,
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = raw.match(patterns[i]);
      if (!m) continue;
      const pin = finitePin(m[1], m[2]);
      if (pin) return pin;
    }
    return null;
  }
  function mapsLinkIn(text) {
    return /(?:maps\.google\.|google\.[^/\s]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\.com|geo:)/i.test(String(text || ''));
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
      return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(stop.address) + '&travelmode=driving';
    }
    return '';
  }
  const MAP_TOWNS = [
    'saskatoon', 'martensville', 'warman', 'osler', 'dalmeny', 'langham', 'clavet',
    'regina', 'prince albert', 'moose jaw', 'north battleford', 'yorkton', 'swift current',
  ];
  function hasCityOrProvince(text) {
    const raw = String(text || '').trim();
    if (!raw) return false;
    if (/\b(?:SK|Sask(?:atchewan)?)\b/i.test(raw)) return true;
    const parts = raw.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2 && /[A-Za-z]{3,}/.test(parts[parts.length - 1])) return true;
    const n = C && C.normText ? C.normText(raw) : raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return MAP_TOWNS.some(town => (' ' + n + ' ').indexOf(' ' + town + ' ') >= 0);
  }
  function mapsQueryAddress(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    if (hasCityOrProvince(t)) return t;
    return t + ', Saskatoon, SK';
  }
  function looksLikeStreetAddress(line) {
    const t = String(line || '').trim();
    if (!t) return false;
    if (/^\$/.test(t)) return false;
    if (/^\d+(?:\.\d+)?\s*(?:co|r|cf|boxes?|cartons?|pcs?)?$/i.test(t)) return false;
    if (C && C.phoneKey && C.phoneKey(t) && C.digits(t).length >= 7 && !/[A-Za-z]/.test(t)) return false;
    return /^\d+[A-Za-z]?\s+[A-Za-z0-9.'\-]+(?:\s+[A-Za-z0-9.'\-]+){0,6}\s+(?:St|Street|Ave|Avenue|Dr|Drive|Rd|Road|Blvd|Boulevard|Way|Cres|Crescent|Pl|Place|Ct|Court|Lane|Ln|Terr|Terrace|Hwy|Highway|Cir|Circle|Trail|Tr|Gate|Bay|Close|Grove|Park|Row|Sq|Square)\.?(?:\s+(?:[NSEW]|West|East|North|South))?\.?(?:\s*,.*)?$/i.test(t);
  }
  function streetAddressInLine(line) {
    const raw = String(line || '');
    const re = /\b\d+[A-Za-z]?\s+[A-Za-z0-9.'\-]+(?:\s+[A-Za-z0-9.'\-]+){0,6}\s+(?:St|Street|Ave|Avenue|Dr|Drive|Rd|Road|Blvd|Boulevard|Way|Cres|Crescent|Pl|Place|Ct|Court|Lane|Ln|Terr|Terrace|Hwy|Highway|Cir|Circle|Trail|Tr|Gate|Bay|Close|Grove|Park|Row|Sq|Square)\.?(?:\s+(?:[NSEW]|West|East|North|South))?\.?(?:\s*,\s*[A-Za-z][A-Za-z .'-]*)?/ig;
    const m = re.exec(raw);
    return m ? m[0].trim() : '';
  }
  function appleNavUrl(stop) {
    if (stop && stop.lat != null && stop.lng != null) {
      return 'https://maps.apple.com/?daddr=' + stop.lat + ',' + stop.lng + '&dirflg=d';
    }
    if (stop && stop.address) {
      return 'https://maps.apple.com/?daddr=' + encodeURIComponent(stop.address) + '&dirflg=d';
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
    if (!pins.length) return 'Pin at least two open stops to launch a multi-stop route.';
    return 'Pin one more open stop to launch a multi-stop route.';
  }
  function telHref(phone) {
    const n = C ? C.digits(phone) : String(phone || '').replace(/\D+/g, '');
    return n ? 'tel:' + n : '';
  }
  function smsHref(phone, body, ua) {
    const n = C ? C.digits(phone) : String(phone || '').replace(/\D+/g, '');
    if (!n) return '';
    if (!body) return 'sms:' + n;
    const ios = /iPhone|iPad|iPod/i.test(String(ua || (typeof navigator !== 'undefined' ? navigator.userAgent : '')));
    return 'sms:' + n + (ios ? '&' : '?') + 'body=' + encodeURIComponent(body);
  }
  function isNotePost(post) {
    return !!(post && (post.is_note || post.kind === 'note'));
  }
  function isOpenStop(post) {
    if (!post || isNotePost(post)) return false;
    return post.status === 'open' || post.status === 'progress' || post.status === 'circle';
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
    const meet = meetHit && meetHit.kind === 'match' ? meetHit.meet : null;
    const explicit = C && C.explicitAddressInPost ? C.explicitAddressInPost(text) : '';
    let pin = pasted;
    let address = '';
    if (explicit) {
      address = explicit;
      if (!pin) pin = pinForAddressText(explicit, customers, meets);
    } else if (meet) {
      address = meet.address || '';
      if (!pin && C.meetHasPin(meet)) pin = finitePin(meet.lat, meet.lng);
    } else {
      address = customerAddress(cust);
      if (!pin) pin = customerPin(cust);
    }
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
  function looksLikeStreetName(text) {
    const s = String(text || '').trim();
    if (!s) return false;
    return /\b(st|street|ave|avenue|rd|road|drive|dr|blvd|boulevard|cres|crescent|way|hwy|highway|trail|place|pl|court|ct|terr|terrace|lane|ln|bay|gate|close)\b/i.test(s);
  }
  function tidyStreetField(street) {
    const s = String(street || '').trim();
    if (!s) return '';
    return s.split(',')[0].trim();
  }
  function completePlaceParts(parts, name) {
    const p = Object.assign({}, parts || {});
    p.street = tidyStreetField(p.street);
    const n = String(name || '').trim();
    if (!p.street && n && looksLikeStreetName(n)) p.street = n;
    if (!placeLocality(p) && n && !p.housenumber && !p.street && !looksLikeStreetName(n)) p.city = n;
    return p;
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
      const name = String(props.name || props.street || '').trim();
      const parts = completePlaceParts({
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
      }, name);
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
      const parts = completePlaceParts({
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
      }, name);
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
  async function searchPlaces(query, fetchFn) {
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
    parsePin, mapsLinkIn, phonesInText, haversineKm, acceptLiveFix, fallbackEta, etaLabel, osrmEta,
    googleNavUrl, appleNavUrl, googleMultiStopUrl, multiStopHint, telHref, smsHref,
    hasCityOrProvince, mapsQueryAddress, looksLikeStreetAddress, streetAddressInLine,
    isNotePost, isOpenStop, isFutureStop, resolveStop, openStops, sortNearest,
    applyPinToCustomer, applyPinToMeet, finitePin,
    PLACE_LAT, PLACE_LON, PLACE_BBOX, PLACE_VIEWBOX, photonSearchUrl, nominatimSearchUrl, parsePhotonPlaces, parseNominatimPlaces,
    searchPlaces, placeSearchStatus, cleanPlaceAddress, placeLocality, rankPlaceResults, isBusinessPlaceName,
    isInsideSaskatchewan, keepSaskatchewanHit, applyQueryHouseNumber, queryHouseParts,
  };
  root.DspMap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
