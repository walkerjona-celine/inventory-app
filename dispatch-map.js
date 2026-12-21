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
  function isOpenStop(post) {
    if (!post) return false;
    return post.status === 'open' || post.status === 'progress' || post.status === 'circle';
  }
  function isFutureStop(post) {
    return !!(post && post.status === 'scheduled');
  }
  function customerPin(card) {
    if (!C || !card) return null;
    const c = C.coerceCustomer(card);
    const hit = (c.addresses || []).find(a => a && a.lat != null && a.lng != null);
    return hit ? finitePin(hit.lat, hit.lng) : null;
  }
  function customerAddress(card) {
    if (!C || !card) return '';
    const c = C.coerceCustomer(card);
    const first = (c.addresses || [])[0];
    return first && first.text ? first.text : '';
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
    const pin = pasted || customerPin(cust) || (meet && C.meetHasPin(meet) ? finitePin(meet.lat, meet.lng) : null);
    const address = (cust && customerAddress(cust)) || (meet && meet.address) || '';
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

  const api = {
    URBAN_KMH, ETA_TEMPLATES,
    parsePin, mapsLinkIn, phonesInText, haversineKm, acceptLiveFix, fallbackEta, etaLabel, osrmEta,
    googleNavUrl, appleNavUrl, googleMultiStopUrl, multiStopHint, telHref, smsHref,
    isOpenStop, isFutureStop, resolveStop, openStops, sortNearest,
    applyPinToCustomer, applyPinToMeet, finitePin,
  };
  root.DspMap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
