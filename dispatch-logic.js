/* Dispatch rules (pure, no DOM). Storage is app_settings, same as Accounts.
   The driver's time zone is resolved from coordinates only in memory, then the
   coordinates are discarded. Nothing here keeps a GPS point, a base, or a trail.
   Saskatchewan is America/Regina (CST, no daylight saving). If no fix is available,
   use the browser zone, then America/Regina. */
(function (root) {
  const SECTIONS = ['inventory', 'boxtiers', 'retail', 'mainpay', 'wholesale', 'retailacct', 'dispatch'];
  const HOME_BUTTONS = [
    { section: 'dispatch', label: 'Dispatch', hash: '#/dispatch', primary: true },
    { section: 'retail', label: 'Retail Night End', hash: '#/retail', primary: true },
    { section: 'inventory', label: 'Inventory', hash: '#/inventory', primary: true },
    { section: 'boxtiers', label: 'Box Count Tiers', hash: '#/boxtiers', primary: true },
    { section: 'mainpay', label: 'Paid to Main', hash: '#/mainpay', primary: true },
    { section: 'wholesale', label: 'Wholesale Accounts', hash: '#/accounts/wholesale', primary: true },
    { section: 'retailacct', label: 'Retail Accounts', hash: '#/accounts/retail', primary: true },
  ];
  const SECTION_LABELS = {
    inventory: 'Inventory',
    boxtiers: 'Box Count Tiers',
    retail: 'Retail Night End',
    mainpay: 'Paid to Main',
    wholesale: 'Wholesale Accounts',
    retailacct: 'Retail Accounts',
    dispatch: 'Dispatch',
  };
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const WEEK_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DONE_WORD = 'delivered|done|paid|received|recieved|exchanged|traded|completed';
  const BANDS = ['done', 'scheduled', 'circle', 'active'];
  const CLOSE_OUTCOMES = ['Paid', 'Paid e-transfer', 'Delivered / Owes', 'Delivered / On Account', 'Received on Account', 'Exchanged', 'Delivered', 'Done'];

  const pad = n => String(n).padStart(2, '0');
  const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  function addDays(iso, n) {
    const [y, m, d] = String(iso).split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.toISOString().slice(0, 10);
  }
  function dow(iso) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }
  function isoOk(y, m, d) {
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + pad(m) + '-' + pad(d);
  }

  // Offline boxes for Canada and the rest of North America. First match wins.
  // Saskatchewan is listed before the other central zones so it stays America/Regina.
  // Each box is [south, north, west, east] in degrees.
  const ZONE_BOXES = [
    ['America/St_Johns', 46.4, 52.0, -59.6, -52.4],
    ['America/Halifax', 43.3, 48.2, -69.2, -59.5],
    ['America/Goose_Bay', 51.3, 60.6, -67.9, -55.5],
    ['America/Regina', 48.99, 60.05, -109.99, -101.36],
    ['America/Edmonton', 48.99, 60.05, -120.01, -110.0],
    ['America/Dawson_Creek', 54.8, 60.05, -123.5, -119.9],
    ['America/Creston', 48.9, 49.3, -116.7, -116.3],
    ['America/Vancouver', 48.2, 60.05, -139.2, -120.0],
    ['America/Winnipeg', 48.99, 60.05, -101.36, -88.8],
    ['America/Whitehorse', 60.0, 69.8, -141.1, -123.5],
    ['America/Yellowknife', 60.0, 79.0, -136.6, -101.5],
    ['America/Iqaluit', 60.0, 74.0, -85.5, -61.0],
    ['America/Toronto', 41.6, 62.7, -95.3, -57.0],
    ['America/Phoenix', 31.3, 37.1, -114.9, -109.0],
    ['America/Los_Angeles', 32.4, 49.05, -124.9, -114.0],
    ['America/Denver', 31.3, 49.05, -114.1, -104.0],
    ['America/Chicago', 25.7, 49.05, -104.1, -84.5],
    ['America/New_York', 24.4, 47.6, -87.7, -66.8],
    ['America/Anchorage', 51.0, 71.6, -170.0, -129.9],
    ['Pacific/Honolulu', 18.8, 22.4, -160.4, -154.7],
  ];
  // Standard offset (hours, no daylight saving) and the short names for that zone.
  // Regina and the other year-round zones use the same name either way.
  const ZONE_CLOCK = {
    'America/Regina': [-6, 'CST', 'CST'],
    'America/Swift_Current': [-6, 'CST', 'CST'],
    'America/Edmonton': [-7, 'MST', 'MDT'],
    'America/Winnipeg': [-6, 'CST', 'CDT'],
    'America/Vancouver': [-8, 'PST', 'PDT'],
    'America/Toronto': [-5, 'EST', 'EDT'],
    'America/Halifax': [-4, 'AST', 'ADT'],
    'America/Goose_Bay': [-4, 'AST', 'ADT'],
    'America/St_Johns': [-3.5, 'NST', 'NDT'],
    'America/Whitehorse': [-7, 'MST', 'MST'],
    'America/Yellowknife': [-7, 'MST', 'MDT'],
    'America/Dawson_Creek': [-7, 'MST', 'MST'],
    'America/Creston': [-7, 'MST', 'MST'],
    'America/Iqaluit': [-5, 'EST', 'EDT'],
    'America/Phoenix': [-7, 'MST', 'MST'],
    'America/Denver': [-7, 'MST', 'MDT'],
    'America/Chicago': [-6, 'CST', 'CDT'],
    'America/Los_Angeles': [-8, 'PST', 'PDT'],
    'America/New_York': [-5, 'EST', 'EDT'],
    'America/Anchorage': [-9, 'AKST', 'AKDT'],
    'Pacific/Honolulu': [-10, 'HST', 'HST'],
  };

  function zoneFromCoords(lat, lon) {
    const y = Number(lat);
    const x = Number(lon);
    if (!isFinite(y) || !isFinite(x)) return null;
    for (let i = 0; i < ZONE_BOXES.length; i++) {
      const b = ZONE_BOXES[i];
      if (y >= b[1] && y <= b[2] && x >= b[3] && x <= b[4]) return b[0];
    }
    return null;
  }
  function validZone(zone) {
    if (!zone || typeof zone !== 'string') return false;
    try {
      Intl.DateTimeFormat('en-US', { timeZone: zone }).format(0);
      return true;
    } catch (e) { return false; }
  }
  // GPS fix wins. Otherwise the browser zone. Otherwise Saskatchewan.
  function resolveZone(opts) {
    const o = opts || {};
    const lat = Number(o.lat);
    const lon = Number(o.lon);
    if (isFinite(lat) && isFinite(lon)) {
      const fromFix = zoneFromCoords(lat, lon);
      if (fromFix && validZone(fromFix)) return fromFix;
    }
    if (validZone(o.intlZone)) return o.intlZone;
    return 'America/Regina';
  }
  function zoneOffsetHours(date, timeZone) {
    const d = date instanceof Date ? date : new Date(date);
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const bag = {};
    fmt.formatToParts(d).forEach(p => { bag[p.type] = p.value; });
    let hour = +bag.hour;
    if (hour === 24) hour = 0;
    const asUTC = Date.UTC(+bag.year, +bag.month - 1, +bag.day, hour, +bag.minute, +bag.second);
    return Math.round((asUTC - d.getTime()) / 60000) / 60;
  }
  function zoneLabelFor(timeZone, offsetHours, intlLabel) {
    if (timeZone === 'America/Regina' || timeZone === 'America/Swift_Current') return 'CST';
    const known = ZONE_CLOCK[timeZone];
    if (known) return Math.abs(offsetHours - known[0]) < 0.01 ? known[1] : known[2];
    if (intlLabel && !/^(?:GMT|UTC)/.test(intlLabel)) return intlLabel;
    return 'UTC' + (offsetHours >= 0 ? '+' : '') + offsetHours;
  }
  function zoneParts(date, timeZone) {
    const zone = validZone(timeZone) ? timeZone : 'America/Regina';
    const d = date instanceof Date ? date : new Date(date);
    const t = d.getTime();
    if (!isFinite(t)) return zoneParts(new Date(0), zone);
    let bag = {};
    let intlLabel = '';
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, hourCycle: 'h23', weekday: 'short',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        timeZoneName: 'short',
      });
      fmt.formatToParts(d).forEach(p => { bag[p.type] = p.value; });
      intlLabel = bag.timeZoneName || '';
    } catch (e) {
      if (zone !== 'America/Regina') return zoneParts(d, 'America/Regina');
    }
    let hour = +bag.hour;
    if (hour === 24) hour = 0;
    const year = +bag.year;
    const month = +bag.month;
    const day = +bag.day;
    const minute = +bag.minute || 0;
    const second = +bag.second || 0;
    const dowIdx = WEEK_SHORT.indexOf(bag.weekday);
    const offset = zoneOffsetHours(d, zone);
    return {
      year: year, month: month, day: day, hour: hour, minute: minute, second: second,
      dow: dowIdx < 0 ? dow(year + '-' + pad(month) + '-' + pad(day)) : dowIdx,
      iso: year + '-' + pad(month) + '-' + pad(day),
      ts: t,
      timeZone: zone,
      offset: offset,
      zoneLabel: zoneLabelFor(zone, offset, intlLabel),
    };
  }
  function reginaParts(date) { return zoneParts(date, 'America/Regina'); }
  function asParts(now) {
    if (now && now.iso && now.hour != null && now.minute != null) return now;
    return reginaParts(now || new Date());
  }
  function clockLabel(parts) {
    const p = asParts(parts);
    let h = p.hour;
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    const zone = p.zoneLabel || 'CST';
    return WEEK_SHORT[p.dow] + ' ' + MONTH_SHORT[p.month - 1] + ' ' + p.day + ' · ' + h + ':' + pad(p.minute) + ':' + pad(p.second) + ' ' + ap + ' ' + zone;
  }
  function clockShort(parts) {
    const p = asParts(parts);
    let h = p.hour;
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    return h + ':' + pad(p.minute) + ' ' + ap;
  }
  function formatMin(min) {
    let h = Math.floor(min / 60);
    const m = min % 60;
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    return h + ':' + pad(m) + ' ' + ap;
  }
  function dayLabel(iso, todayIso) {
    if (!iso) return '';
    if (iso === addDays(todayIso, 1)) return 'Tomorrow';
    const name = WEEK_SHORT[dow(iso)];
    const [y, m, d] = iso.split('-').map(Number);
    return name + ' ' + MONTH_SHORT[m - 1] + ' ' + d;
  }

  function futureOrNull(iso, todayIso, yearWasSet) {
    if (!iso) return null;
    if (iso > todayIso) return iso;
    if (yearWasSet) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return futureOrNull(isoOk(y + 1, m, d), todayIso, true);
  }

  function parseSchedule(text, todayIso) {
    const raw = String(text || '');
    const found = [];
    const push = iso => { if (iso && iso > todayIso && found.indexOf(iso) < 0) found.push(iso); };
    if (/\b(tomorrow|tmrw|tmr|2moro)\b/i.test(raw)) push(addDays(todayIso, 1));

    const lower = raw.toLowerCase();
    WEEKDAYS.forEach((name, i) => {
      const re = new RegExp('\\b(next|this|last|previous)?\\s*' + name + '\\b', 'ig');
      let m;
      while ((m = re.exec(lower))) {
        const word = (m[1] || '').toLowerCase();
        if (word === 'last' || word === 'previous') continue;
        const before = lower.slice(Math.max(0, m.index - 12), m.index);
        if (/\b(?:last|previous|past)\s*$/.test(before)) continue;
        let delta = (i - dow(todayIso) + 7) % 7;
        if (delta === 0) {
          if (word === 'next') delta = 7;
          else continue;
        }
        push(addDays(todayIso, delta));
      }
    });

    const isoRe = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
    let m;
    while ((m = isoRe.exec(raw))) push(isoOk(+m[1], +m[2], +m[3]));

    const monRe = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/ig;
    while ((m = monRe.exec(raw))) {
      const month = MONTHS[m[1].toLowerCase().replace('.', '')];
      const yearSet = !!m[3];
      const year = yearSet ? +m[3] : +todayIso.slice(0, 4);
      push(futureOrNull(isoOk(year, month, +m[2]), todayIso, yearSet));
    }

    const slash = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/g;
    while ((m = slash.exec(raw))) {
      let a = +m[1], b = +m[2];
      let month = a, day = b;
      if (a > 12 && b <= 12) { day = a; month = b; }
      else if (b > 12 && a <= 12) { month = a; day = b; }
      let yearSet = !!m[3];
      let year = yearSet ? +m[3] : +todayIso.slice(0, 4);
      if (year < 100) year += 2000;
      push(futureOrNull(isoOk(year, month, day), todayIso, yearSet));
    }

    found.sort();
    return found[0] || null;
  }

  function looksCompleted(text) {
    const lines = String(text || '').split(/\n/);
    const verb = new RegExp('\\b(' + DONE_WORD + ')\\b', 'ig');
    for (const line of lines) {
      const s = line.trim();
      if (!s) continue;
      verb.lastIndex = 0;
      let m;
      while ((m = verb.exec(s))) {
        const before = s.slice(Math.max(0, m.index - 32), m.index);
        if (/\b(?:not|never|no|without|unpaid|undelivered|wasn't|wasnt|isn't|isnt|didn't|didnt|won't|wont|can't|cant|cannot|to\s+be|will(?:\s+be)?|gonna|going\s+to|please|need(?:s|ed)?(?:\s+to)?|waiting(?:\s+to)?|for|be)\s*$/i.test(before)) continue;
        const after = s.slice(m.index + m[0].length);
        if (/^\s*[,.:;-]?\s*(?:not|no|never)\b/i.test(after)) continue;
        return true;
      }
    }
    return false;
  }
  function looksFirstTime(text) {
    return /\b(first[\s-]*time|1st[\s-]*time|new\s+(?:customer|cust|client|account|acct)|first\s+(?:customer|order|stop))\b/i.test(String(text || ''));
  }
  function toMinutes(h, min, ap, nowMin) {
    if (!isFinite(h) || !isFinite(min) || min < 0 || min > 59) return null;
    if (ap) {
      ap = ap.toLowerCase();
      if (h < 1 || h > 12) return null;
      if (h === 12) h = 0;
      if (ap === 'pm') h += 12;
      return h * 60 + min;
    }
    if (h >= 13 && h <= 23) return h * 60 + min;
    if (h < 1 || h > 12) return null;
    if (h === 12) return 12 * 60 + min;
    const am = h * 60 + min;
    const pm = (h + 12) * 60 + min;
    if (h <= 7) return pm;
    if (nowMin != null && nowMin <= am) return am;
    if (nowMin != null && nowMin - am <= 180 && nowMin - am >= 0) return am;
    return pm;
  }
  function commitmentOf(text, now) {
    const t = String(text || '');
    const nowMin = now ? (asParts(now).hour * 60 + asParts(now).minute) : null;
    if (/\b(asap|a\.s\.a\.p\.?|right away|right now|urgent|urgently)\b/i.test(t)) return { asap: true, min: null };
    const re = /\b(?:by|before|at|@|around|after)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b|\b(\d{1,2}):(\d{2})\s*(am|pm)?\b|\b(\d{1,2})\s*(am|pm)\b/ig;
    let best = null;
    let m;
    while ((m = re.exec(t))) {
      const after = m.index + m[0].length;
      if (/^\s*(?:boxes|box|cartons|carton|pcs|pc|x)\b/i.test(t.slice(after))) continue;
      let h, min, ap;
      if (m[1] != null && m[1] !== '') { h = +m[1]; min = m[2] ? +m[2] : 0; ap = m[3]; }
      else if (m[4] != null && m[4] !== '') { h = +m[4]; min = +m[5]; ap = m[6]; }
      else { h = +m[7]; min = 0; ap = m[8]; }
      const mins = toMinutes(h, min, ap, nowMin);
      if (mins == null) continue;
      if (best == null || mins < best) best = mins;
    }
    return best == null ? null : { asap: false, min: best };
  }

  function isMeetSpotPost(post) {
    return !!(post && String(post.meet_spot_id || post.meetSpotId || '').trim());
  }
  function timeScore(min, nowMin) {
    if (min == null) return 0;
    const delta = min - nowMin;
    if (delta <= 0) return 12000 + Math.min(240, -delta);
    if (delta <= 60) return 8000 + (60 - delta);
    if (delta <= 180) return 5000 + (180 - delta);
    return 2000;
  }
  function priorityScore(post, now) {
    const p = asParts(now);
    const nowMin = p.hour * 60 + p.minute;
    let s = 0;
    const commit = commitmentOf(post && post.text, p);
    if (commit && commit.asap) s += 15000;
    if (post && post.first_time) s += 9000;
    if (post && (post.status === 'progress' || post.status === 'in_progress')) s += 800;
    const meetTimed = meetTimeOf(post, p);
    const timedMin = (commit && commit.min != null) ? commit.min : (meetTimed ? meetTimed.min : null);
    s += timeScore(timedMin, nowMin);
    if (isMeetSpotPost(post) && !(commit && commit.asap) && timedMin == null) s += 6000;
    return s;
  }
  function rankNotes(post, now) {
    const p = asParts(now);
    const notes = [];
    if (post.first_time) notes.push('New Customer');
    const c = commitmentOf(post.text, p);
    if (c && c.asap) notes.push('ASAP');
    else if (c && c.min != null) {
      const delta = c.min - (p.hour * 60 + p.minute);
      notes.push(delta < 0 ? 'By ' + formatMin(c.min) + ' · past due' : 'By ' + formatMin(c.min));
    }
    return notes;
  }

  function isCloseOutcome(value) {
    return CLOSE_OUTCOMES.indexOf(String(value || '')) >= 0;
  }
  function smartCloseOutcome(text) {
    const t = String(text || '');
    if (/\b(?:e[\s-]?transfers?|etransfers?|e-tr|emt)\b/i.test(t)) return 'Paid e-transfer';
    if (/\b(?:owes|will pay)\b/i.test(t)) return 'Delivered / Owes';
    if (/\b(?:trade|trades|traded|exchange|exchanges|exchanged)\b/i.test(t)) return 'Exchanged';
    if (/\b(?:received on account|account payment)\b/i.test(t)) return 'Received on Account';
    if (/\bon account\b/i.test(t) && !/\b(?:received|payment|paid)\b/i.test(t)) return 'Delivered / On Account';
    return 'Paid';
  }
  function doneOutcomeLabel(post) {
    if (post && isCloseOutcome(post.outcome)) return post.outcome;
    return 'Delivered';
  }
  function isDoneStatus(status) {
    return status === 'done' || status === 'delivered';
  }
  function stripDonePhotos(post) {
    if (!post || !isDoneStatus(post.status)) return post;
    const photos = Array.isArray(post.photos) ? post.photos : [];
    if (!photos.length) return Object.assign({}, post, { photos: [] });
    return Object.assign({}, post, { photos: [] });
  }
  function keepOpenPhotos(post) {
    if (!post) return [];
    if (isDoneStatus(post.status)) return [];
    return Array.isArray(post.photos) ? post.photos.slice() : [];
  }
  function isOpenLikeStatus(status) {
    return !status || status === 'open' || status === 'progress' || status === 'in_progress';
  }
  const MONEY_NUM = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?';
  const EXPENSE_RE = /\b(expense|expenses|spent|spend|gas|fuel|parking|bought|paid\s+out|cash\s+out|payout)\b/i;
  const ETRANSFER_RE = /\b(e[\s-]?transfers?|etransfers?|emt|interac)\b/i;
  const CASH_RE = /\b(cash|coins?|bills?)\b/i;
  const UNPAID_RE = /\b(?:still\s+owes|will\s+pay|owes|owe|owing|balance|remaining)\b/i;
  const PAID_RE = /\b(?:paid|collected|collect|received)\b/i;
  const NET_RE = /\b(?:total|net)\b/i;
  const DEDUCT_RE = /\b(?:commission|comm|discount|deduct(?:ion|ed)?|rebate|credit|minus|less)\b/i;

  function moneyValue(raw) {
    return Number(String(raw || '').replace(/,/g, ''));
  }
  function usableMoney(n) {
    return isFinite(n) && n > 0 && n < 1000000;
  }
  function postLines(text) {
    return String(text || '').replace(/\r/g, '').split('\n');
  }
  function splitClauses(line) {
    return String(line || '').split(/;(?=\s)|\s+and\s+|,(?=\s)/i).map(s => s.trim()).filter(Boolean);
  }
  function isExpenseClause(clause) {
    return EXPENSE_RE.test(String(clause || ''));
  }
  function isEtransferClause(clause) {
    return ETRANSFER_RE.test(String(clause || ''));
  }
  function isCashClause(clause) {
    return CASH_RE.test(String(clause || ''));
  }
  function isUnpaidClause(clause) {
    return UNPAID_RE.test(String(clause || ''));
  }
  function isPaidClause(clause) {
    const s = String(clause || '');
    return PAID_RE.test(s) && !isUnpaidClause(s);
  }
  function isNetClause(clause) {
    return NET_RE.test(String(clause || ''));
  }
  function dollarMatches(clause) {
    const out = [];
    const s = String(clause || '');
    const re = new RegExp('(?:(-)\\s*)?\\$\\s*(?:(-)\\s*)?(' + MONEY_NUM + ')|(?:(-)\\s*)?(' + MONEY_NUM + ')\\s*\\$', 'g');
    let m;
    while ((m = re.exec(s))) {
      const n = moneyValue(m[3] || m[5]);
      if (!usableMoney(n)) continue;
      out.push({
        value: n,
        index: m.index,
        length: m[0].length,
        signed: !!(m[1] || m[2] || m[4]),
      });
    }
    return out;
  }
  function keywordAmountMatches(clause) {
    const out = [];
    const s = String(clause || '');
    const re = new RegExp('(?:cash|collected|collect|expense|expenses|spent|spend|gas|fuel|parking|e[\\s-]?transfer|etransfer|emt|interac|paid|payment)\\s*[:\\-]?\\s*(' + MONEY_NUM + ')|(' + MONEY_NUM + ')\\s*(?:cash|e[\\s-]?transfer|etransfer|emt)', 'ig');
    let m;
    while ((m = re.exec(s))) {
      const n = moneyValue(m[1] || m[2]);
      if (!usableMoney(n)) continue;
      const raw = m[1] || m[2];
      const at = m[0].lastIndexOf(raw);
      out.push({ value: n, index: m.index + Math.max(0, at), length: raw.length, signed: false });
    }
    return out;
  }
  function isUnitRateAt(clause, index, length) {
    const s = String(clause || '');
    const before = s.slice(0, index);
    const after = s.slice(index + length);
    if (/@\s*$/.test(before)) return true;
    if (/^\s*(?:each|ea)\b/i.test(after)) return true;
    if (/^\s*\/\s*[A-Za-z]/.test(after)) return true;
    if (/^\s*per\s+[A-Za-z]/i.test(after)) return true;
    return false;
  }
  function collectibleMatches(clause) {
    const dollars = dollarMatches(clause);
    if (dollars.length) {
      return dollars.filter(m => !m.signed && !isUnitRateAt(clause, m.index, m.length));
    }
    return keywordAmountMatches(clause).filter(m => !isUnitRateAt(clause, m.index, m.length));
  }
  function rhsAmount(rhs) {
    const dollars = dollarMatches(rhs).filter(m => !m.signed);
    if (dollars.length) return dollars[dollars.length - 1].value;
    const keys = keywordAmountMatches(rhs);
    if (keys.length) return keys[keys.length - 1].value;
    const bare = String(rhs || '').match(new RegExp('(' + MONEY_NUM + ')'));
    if (!bare) return null;
    const n = moneyValue(bare[1]);
    return usableMoney(n) ? n : null;
  }
  function equationResult(clause) {
    const s = String(clause || '');
    const eq = s.lastIndexOf('=');
    if (eq < 0) return null;
    return rhsAmount(s.slice(eq + 1));
  }
  function subtractionResult(clause) {
    const s = String(clause || '');
    if (s.indexOf('=') >= 0) return null;
    const re = new RegExp('(?:\\$\\s*)?(' + MONEY_NUM + ')\\s*(?:-|minus)\\s*(?:\\$\\s*)?(' + MONEY_NUM + ')', 'i');
    const m = s.match(re);
    if (!m) return null;
    const left = moneyValue(m[1]);
    const right = moneyValue(m[2]);
    if (!usableMoney(left) || !usableMoney(right)) return null;
    return r2(Math.max(0, left - right));
  }
  function isDeductionClause(clause) {
    const s = String(clause || '');
    if (equationResult(s) != null || subtractionResult(s) != null) return false;
    if (/^\s*-\s*\$?\s*\d/.test(s)) return true;
    if (dollarMatches(s).some(m => m.signed)) return true;
    if (DEDUCT_RE.test(s)) return true;
    if (/\$\s*(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*off\b/i.test(s) || /\boff\s+\$/i.test(s)) return true;
    return false;
  }
  function clauseAmount(clause) {
    const eq = equationResult(clause);
    if (eq != null) return eq;
    const sub = subtractionResult(clause);
    if (sub != null) return sub;
    const amts = collectibleMatches(clause).map(m => m.value);
    if (!amts.length) return 0;
    return r2(amts.reduce((a, b) => a + b, 0));
  }
  function analyzedClauses(text) {
    const lines = postLines(text);
    const nonempty = [];
    lines.forEach(line => { if (String(line).trim()) nonempty.push(String(line).trim()); });
    const skipHeader = nonempty.length > 1;
    const clauses = [];
    nonempty.forEach((line, idx) => {
      const header = skipHeader && idx === 0;
      splitClauses(line).forEach(clause => clauses.push({ clause: clause, header: header }));
    });
    return { clauses: clauses, single: nonempty.length <= 1, first: nonempty[0] || '' };
  }
  function saleAmount(text) {
    const info = analyzedClauses(text);
    if (info.single && isExpenseClause(info.first)) return 0;

    const nets = [];
    const paids = [];
    const grosses = [];
    const deductions = [];

    info.clauses.forEach(({ clause, header }) => {
      if (header) return;
      if (isExpenseClause(clause) || isUnpaidClause(clause)) return;

      const eq = equationResult(clause);
      if (eq != null) { nets.push(eq); return; }

      const sub = subtractionResult(clause);
      if (sub != null) { nets.push(sub); return; }

      if (isDeductionClause(clause)) {
        const amts = collectibleMatches(clause).map(m => m.value);
        const signed = dollarMatches(clause).filter(m => m.signed).map(m => m.value);
        const take = amts[0] || signed[0];
        if (take) deductions.push(take);
        return;
      }

      const amt = clauseAmount(clause);
      if (!amt) return;
      if (isNetClause(clause)) { nets.push(amt); return; }
      if (isPaidClause(clause) || isCashClause(clause) || isEtransferClause(clause)) {
        paids.push(amt);
        return;
      }
      grosses.push(amt);
    });

    if (nets.length) return r2(nets[nets.length - 1]);

    const gross = r2(grosses.reduce((a, b) => a + b, 0));
    const paid = r2(paids.reduce((a, b) => a + b, 0));
    const ded = r2(deductions.reduce((a, b) => a + b, 0));

    if (gross && ded) {
      const candidates = grosses.concat(paids);
      for (let i = 0; i < candidates.length; i++) {
        const n = candidates[i];
        const others = r2(grosses.reduce((sum, g) => Math.abs(g - n) < 0.001 ? sum : sum + g, 0));
        if (others && Math.abs(n - r2(Math.max(0, others - ded))) < 0.001) return n;
      }
      const netGuess = r2(Math.max(0, gross - ded));
      if (paid && Math.abs(paid - netGuess) < 0.001) return paid;
      if (paid && paid < gross) return paid;
      return netGuess;
    }
    if (paid) return paid;
    if (gross) return gross;
    return 0;
  }
  function isPickupCash(text) {
    return /\bpick\s*up\s*cash\b/i.test(String(text || ''));
  }
  function hasProductHint(text) {
    const lines = postLines(text).map(s => s.trim()).filter(Boolean);
    const body = lines.length > 1 ? lines.slice(1) : lines;
    return body.some(line => {
      if (/^\$/.test(line)) return false;
      if (/\b(?:boxes?|cartons?|pcs?)\b/i.test(line)) return true;
      if (/^\d+(?:\.\d+)?\s*[A-Za-z]/.test(line)) return true;
      if (/^\d+(?:\.\d+)?\s*$/.test(line)) return true;
      return false;
    });
  }
  function priceHintBody(text) {
    const lines = postLines(text).map(s => s.trim()).filter(Boolean);
    return (lines.length > 1 ? lines.slice(1) : lines).join('\n');
  }
  function hasPriceHint(text) {
    if (saleAmount(text) > 0) return true;
    // Line 1 is the customer name. A $XX carton-price reminder there is not the order total.
    // A bare $ with no digits is also not a total.
    const body = priceHintBody(text);
    return /\$\s*\d/.test(body) || /\d(?:[.,]\d{1,2})?\s*\$/.test(body) || /\b(?:total|price)\b/i.test(body);
  }
  function paidMissing(text) {
    if (isPickupCash(text)) return [];
    const missing = [];
    if (!hasProductHint(text)) missing.push('product');
    if (!hasPriceHint(text)) missing.push('price or total');
    return missing;
  }
  function tallyKey(iso) {
    return 'dsp:tally:' + String(iso || '');
  }
  function parseTally(value) {
    let raw = value;
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw); } catch (e) { return null; }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const questions = Array.isArray(raw.questions) ? raw.questions.map((q, i) => {
      const item = q && typeof q === 'object' ? q : { prompt: String(q || '') };
      return {
        id: String(item.id || ('q' + i)),
        postId: String(item.postId || item.post_id || ''),
        prompt: String(item.prompt || item.message || item.text || ''),
        proposedText: String(item.proposedText || item.proposed_text || item.edit || ''),
      };
    }).filter(q => q.postId && q.proposedText) : [];
    return {
      total: Number(raw.total) || 0,
      cash: Number(raw.cash) || 0,
      etransfer: Number(raw.etransfer) || 0,
      pickups: Number(raw.pickups) || 0,
      expenses: Number(raw.expenses) || 0,
      boxes: Number(raw.boxes) || 0,
      updatedAt: String(raw.updatedAt || raw.updated_at || ''),
      questions: questions,
    };
  }
  function timeAlreadyShown(post, label, meetLook) {
    const want = String(label || '').trim();
    if (!want) return false;
    if (meetLook && (meetLook.label === want || String(meetLook.badge || '').indexOf(want) >= 0)) return true;
    const text = String((post && post.text) || '');
    if (text.indexOf(want) >= 0) return true;
    const compact = want.replace(/\s+/g, '').toLowerCase();
    const hay = text.replace(/\s+/g, '').toLowerCase();
    if (compact && hay.indexOf(compact) >= 0) return true;
    const m = want.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m) {
      const hour = String(+m[1]);
      const ap = m[3].toLowerCase();
      const loose = new RegExp('\\b(?:by|before|at|@|around|after|meet)?\\s*' + hour + '(?::' + m[2] + ')?\\s*' + ap + '?\\b', 'i');
      if (loose.test(text)) return true;
    }
    return false;
  }

  function blankPost(text) {
    return {
      id: '',
      text: String(text || ''),
      created_at: '',
      updated_at: '',
      by: '',
      by_id: '',
      status: 'open',
      first_time: false,
      first_manual: false,
      scheduled_for: '',
      schedule_manual: false,
      surfaced_on: '',
      circle_at: '',
      circle_count: 0,
      completed_at: '',
      done_via: '',
      claimed_by: '',
      claimed_by_id: '',
      kind: '',
      is_note: false,
      outcome: '',
      time_manual: false,
      photos: [],
      meet_time: '',
      meet_time_manual: false,
      meet_spot_id: '',
    };
  }
  function normalizeMeetTime(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const stamped = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (stamped) {
      const h = +stamped[1];
      const min = +stamped[2];
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return pad(h) + ':' + pad(min);
    }
    const parsed = parseMeetTime(raw, null);
    if (!parsed || parsed.min == null) return '';
    return pad(Math.floor(parsed.min / 60)) + ':' + pad(parsed.min % 60);
  }
  function meetMinutes(hhmm) {
    const norm = normalizeMeetTime(hhmm);
    if (!norm) return null;
    const [h, m] = norm.split(':').map(Number);
    return h * 60 + m;
  }
  function maskMeetNoise(text) {
    let t = String(text || '');
    t = t.replace(/\$\s*\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\$\s*\d+(?:\.\d{1,2})?/g, ' ');
    t = t.replace(/(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/g, ' ');
    t = t.replace(/\b\d{3,5}\s+(?:[A-Za-z0-9.'#-]+\s+){0,5}(?:st|street|ave|avenue|rd|road|blvd|boulevard|drive|dr|way|cres|crescent|lane|ln|hwy|highway|place|pl|court|ct|trail|tr|terrace|terr|circle|cir|gate|grove|bay|close|row)\b\.?/gi, ' ');
    t = t.replace(/\b\d{3,}\b/g, ' ');
    return t;
  }
  function meetTimeBlocked(after) {
    const next = String(after || '');
    if (/^\s*(?:boxes?|cartons?|pcs?|pc|x)\b/i.test(next)) return true;
    if (/^\s*[A-Za-z]{2,4}\b/.test(next) && !/^\s*(?:am|pm|a\.m|p\.m)\b/i.test(next)) return true;
    if (/^\s*(?:st|street|ave|avenue|rd|road|blvd|drive|dr|way|cres|lane|ln)\b/i.test(next)) return true;
    return false;
  }
  function parseMeetTime(text, now) {
    const masked = maskMeetNoise(text);
    const nowMin = now ? (asParts(now).hour * 60 + asParts(now).minute) : null;
    const re = /\b(?:meet(?:\s+at)?|at|@|by|before|around|after)\s*(\d{1,2})(?!\d)(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b|\b(\d{1,2})(?!\d):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?\b|\b(\d{1,2})(?!\d)\s*(a\.?m\.?|p\.?m\.?)\b/ig;
    let m;
    while ((m = re.exec(masked))) {
      const after = masked.slice(m.index + m[0].length);
      if (meetTimeBlocked(after)) continue;
      let h, min, ap;
      if (m[1] != null && m[1] !== '') { h = +m[1]; min = m[2] ? +m[2] : 0; ap = m[3]; }
      else if (m[4] != null && m[4] !== '') { h = +m[4]; min = +m[5]; ap = m[6]; }
      else { h = +m[7]; min = 0; ap = m[8]; }
      if (ap) ap = ap.replace(/\./g, '').toLowerCase();
      const mins = toMinutes(h, min, ap, nowMin);
      if (mins == null) continue;
      return { min: mins, hhmm: pad(Math.floor(mins / 60)) + ':' + pad(mins % 60), label: formatMin(mins) };
    }
    return null;
  }
  function meetTimeOf(post, now) {
    if (!post) return null;
    if (post.meet_time_manual) {
      const mins = meetMinutes(post.meet_time);
      if (mins == null) return null;
      return { min: mins, hhmm: pad(Math.floor(mins / 60)) + ':' + pad(mins % 60), label: formatMin(mins), source: 'manual' };
    }
    const stored = meetMinutes(post.meet_time);
    if (stored != null) {
      return { min: stored, hhmm: pad(Math.floor(stored / 60)) + ':' + pad(stored % 60), label: formatMin(stored), source: 'stored' };
    }
    const parsed = parseMeetTime(post.text, now);
    if (!parsed) return null;
    parsed.source = 'auto';
    return parsed;
  }
  function meetTimeInputValue(post, now) {
    const hit = meetTimeOf(post, now);
    return hit ? hit.hhmm : '';
  }
  function isClosedMeetPost(post) {
    if (!post || isNote(post)) return true;
    if (isDoneStatus(post.status)) return true;
    return false;
  }
  function meetSpotLook(post, now, isMeet) {
    if (isClosedMeetPost(post)) return null;
    const parts = asParts(now);
    const nowMin = parts.hour * 60 + parts.minute;
    const time = meetTimeOf(post, parts);
    const futureDay = post.status === 'scheduled' && post.scheduled_for && post.scheduled_for > parts.iso;
    // Future-day cards stay on the plain Future look until that day arrives.
    if (futureDay) return null;
    if (!isMeet && !time) return null;
    function look(tone, badge, delta) {
      return {
        tone: tone,
        urgent: tone === 'red',
        meet: !!isMeet,
        timed: !!time,
        badge: badge,
        hhmm: time ? time.hhmm : '',
        label: time ? time.label : '',
        delta: delta
      };
    }
    if (!time) return look('blue', 'Meet Spot', null);
    const delta = time.min - nowMin;
    const label = time.label;
    if (delta <= 15) {
      let head;
      if (delta === 0) head = isMeet ? 'Meet Spot · Now' : 'Now';
      else if (delta < 0) head = isMeet ? 'Meet Spot · Overdue' : 'Overdue';
      else head = (isMeet ? 'Meet Spot · In ' : 'In ') + delta + ' min';
      return look('red', head + ' · ' + label, delta);
    }
    if (isMeet) {
      if (delta <= 60) return look('yellow', 'Meet Spot · In ' + delta + ' min · ' + label, delta);
      return look('blue', 'Meet Spot · ' + label, delta);
    }
    if (delta <= 60) return look('yellow', 'In ' + delta + ' min · ' + label, delta);
    return look('blue', 'Meet Time · ' + label, delta);
  }
  function isNote(post) {
    return !!(post && (post.is_note || post.kind === 'note'));
  }
  function applyText(post, todayIso) {
    const p = Object.assign(blankPost(''), post, { text: String((post && post.text) || '') });
    p.is_note = isNote(p);
    if (p.is_note) p.kind = 'note';
    if (!p.first_manual) p.first_time = looksFirstTime(p.text);
    if (p.status === 'progress' || p.status === 'in_progress') p.status = 'open';
    if (p.status === 'delivered') p.status = 'done';
    if (!isCloseOutcome(p.outcome)) p.outcome = '';
    if (p.is_note) {
      if (p.schedule_manual && p.scheduled_for && p.scheduled_for > todayIso) {
        p.status = 'scheduled';
        return stripDonePhotos(p);
      }
      if (p.status === 'scheduled' && p.scheduled_for && p.scheduled_for > todayIso) return stripDonePhotos(p);
      if (p.status !== 'scheduled') p.status = isDoneStatus(p.status) ? 'open' : (p.status || 'open');
      if (isDoneStatus(p.status)) p.status = 'open';
      p.completed_at = '';
      p.done_via = '';
      p.outcome = '';
      return stripDonePhotos(p);
    }
    if (p.done_via === 'tap' || p.done_via === 'reopened') return stripDonePhotos(p);
    if (isDoneStatus(p.status)) return stripDonePhotos(p);
    const sched = p.schedule_manual
      ? (p.scheduled_for && p.scheduled_for > todayIso ? p.scheduled_for : '')
      : (parseSchedule(p.text, todayIso) || '');
    if (sched) {
      p.status = 'scheduled';
      p.scheduled_for = sched;
      p.completed_at = '';
      p.done_via = '';
      p.outcome = '';
      return stripDonePhotos(p);
    }
    if (!p.schedule_manual) p.scheduled_for = '';
    if (p.status === 'scheduled') {
      p.status = 'open';
      p.completed_at = '';
      p.done_via = '';
      p.outcome = '';
    }
    return stripDonePhotos(p);
  }

  function setStatus(post, action, nowIso, extra) {
    const p = Object.assign(blankPost(''), post, { updated_at: nowIso || new Date().toISOString() });
    if (p.status === 'progress' || p.status === 'in_progress') p.status = 'open';
    if (p.status === 'delivered') p.status = 'done';
    const closeOutcome = isCloseOutcome(action) ? action
      : (action === 'close' || action === 'delivered')
        ? (isCloseOutcome(extra) ? extra : smartCloseOutcome(p.text))
        : '';
    if (closeOutcome) {
      p.status = 'done';
      p.done_via = 'tap';
      p.completed_at = (p.time_manual && p.created_at) ? p.created_at : p.updated_at;
      p.outcome = closeOutcome;
    } else if (action === 'reopen') {
      p.status = 'open';
      p.done_via = 'reopened';
      p.completed_at = '';
      p.outcome = '';
    } else if (action === 'progress') {
      if (isDoneStatus(p.status) || p.status === 'scheduled') return stripDonePhotos(p);
      p.status = 'open';
      if (p.done_via === 'reopened') p.done_via = '';
    } else if (action === 'circle') {
      if (isDoneStatus(p.status)) return stripDonePhotos(p);
      p.status = 'circle';
      p.circle_at = p.updated_at;
      p.circle_count = Number(p.circle_count || 0) + 1;
      p.done_via = p.done_via === 'tap' ? '' : p.done_via;
    } else if (action === 'resume') {
      p.status = 'open';
      p.done_via = p.done_via === 'tap' ? '' : p.done_via;
    } else if (action === 'first') {
      p.first_time = !p.first_time;
      p.first_manual = true;
    }
    return stripDonePhotos(p);
  }

  function parkPost(post, iso, todayIso, nowIso) {
    const p = Object.assign(blankPost(''), post, { updated_at: nowIso || new Date().toISOString() });
    if (iso && iso > todayIso) {
      p.status = 'scheduled';
      p.scheduled_for = iso;
      p.schedule_manual = true;
      p.completed_at = '';
      if (p.done_via === 'verb') p.done_via = '';
      return p;
    }
    p.schedule_manual = false;
    p.scheduled_for = '';
    p.surfaced_on = todayIso;
    if (p.status === 'scheduled') p.status = 'open';
    return p;
  }

  function surfaceDue(post, todayIso) {
    if (!post || post.status !== 'scheduled') return post;
    if (!post.scheduled_for || post.scheduled_for > todayIso) return post;
    return Object.assign({}, post, {
      status: 'open',
      surfaced_on: todayIso,
    });
  }
  // If the resolved zone's date moves back, a stop that was opened only because the
  // earlier date had arrived goes back to Scheduled. The date itself is kept.
  function resyncForToday(post, todayIso) {
    if (!post) return post;
    if (post.status === 'scheduled') return surfaceDue(post, todayIso);
    if (!post.surfaced_on || !post.scheduled_for || post.scheduled_for <= todayIso) return post;
    if (!isOpenLikeStatus(post.status)) return post;
    return Object.assign({}, post, { status: 'scheduled', surfaced_on: '' });
  }

  function bandOf(post) {
    if (!post) return 'active';
    if (isNote(post) && post.status !== 'scheduled') return 'active';
    if (isDoneStatus(post.status)) return 'done';
    if (post.status === 'scheduled') return 'scheduled';
    if (post.status === 'circle') return 'circle';
    return 'active';
  }
  function completionStamp(post) {
    return String((post && (post.completed_at || post.updated_at || post.created_at)) || '');
  }
  function sortBand(list, band, now) {
    const arr = list.slice();
    if (band === 'done') {
      arr.sort((a, b) => completionStamp(a).localeCompare(completionStamp(b)) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    } else if (band === 'scheduled') {
      arr.sort((a, b) => String(a.scheduled_for || '').localeCompare(String(b.scheduled_for || '')) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    } else if (band === 'circle') {
      arr.sort((a, b) => String(a.circle_at || '').localeCompare(String(b.circle_at || '')) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    } else {
      arr.sort((a, b) => priorityScore(b, now) - priorityScore(a, now) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    }
    return arr;
  }
  function orderPosts(posts, now, frozenIds) {
    const list = (posts || []).slice();
    const byId = new Map(list.map(p => [p.id, p]));
    if (frozenIds) {
      const out = [];
      const seen = new Set();
      frozenIds.forEach(id => {
        const p = byId.get(id);
        if (!p || seen.has(p.id)) return;
        seen.add(p.id);
        out.push(p);
      });
      list.filter(p => !seen.has(p.id)).forEach(p => {
        const b = bandOf(p);
        let idx = -1;
        for (let i = out.length - 1; i >= 0; i--) { if (bandOf(out[i]) === b) { idx = i + 1; break; } }
        if (idx < 0) {
          const bi = BANDS.indexOf(b);
          idx = out.findIndex(x => BANDS.indexOf(bandOf(x)) > bi);
          if (idx < 0) idx = out.length;
        }
        out.splice(idx, 0, p);
      });
      return out;
    }
    const groups = { done: [], scheduled: [], circle: [], active: [] };
    list.forEach(p => groups[bandOf(p)].push(p));
    return BANDS.flatMap(b => sortBand(groups[b], b, now));
  }

  function amountsIn(clause) {
    const dollars = dollarMatches(clause).map(m => m.value);
    if (dollars.length) return dollars.filter(n => usableMoney(n));
    return keywordAmountMatches(clause).map(m => m.value).filter(n => usableMoney(n));
  }
  function parseMoney(text) {
    const res = { cash: 0, etransfer: 0, expense: 0 };
    const info = analyzedClauses(text);
    info.clauses.forEach(({ clause, header }) => {
      if (isExpenseClause(clause)) {
        const amt = clauseAmount(clause);
        if (amt) res.expense = r2(res.expense + amt);
        return;
      }
      if (header) return;
      if (isUnpaidClause(clause) || isDeductionClause(clause)) return;
      const amt = clauseAmount(clause);
      if (!amt) return;
      if (isEtransferClause(clause)) res.etransfer = r2(res.etransfer + amt);
      else if (isCashClause(clause)) res.cash = r2(res.cash + amt);
    });
    return res;
  }
  function postDay(post, timeZone) {
    const stamp = completionStamp(post);
    if (!stamp) return '';
    const parts = zoneParts(stamp, timeZone || 'America/Regina');
    return (parts && parts.iso) || '';
  }
  function isPastDone(post, todayIso, timeZone) {
    if (!post || !isDoneStatus(post.status)) return false;
    const day = postDay(post, timeZone);
    return !!(day && todayIso && day < todayIso);
  }
  function isTodayDone(post, todayIso, timeZone) {
    return !!(post && isDoneStatus(post.status) && postDay(post, timeZone) === todayIso);
  }
  function todayFeedPosts(posts, todayIso, timeZone) {
    return (posts || []).filter(p => !isPastDone(p, todayIso, timeZone));
  }
  function pastDonePosts(posts, todayIso, timeZone) {
    return (posts || []).filter(p => isPastDone(p, todayIso, timeZone)).slice().sort((a, b) => {
      const day = String(postDay(b, timeZone)).localeCompare(String(postDay(a, timeZone)));
      if (day) return day;
      return completionStamp(a).localeCompare(completionStamp(b)) || String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
  }
  function closedDaySet(closedDays) {
    const days = [];
    const add = value => {
      const day = String(value || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && days.indexOf(day) < 0) days.push(day);
    };
    if (!closedDays) return days;
    if (typeof closedDays.has === 'function' && typeof closedDays.forEach === 'function' && !Array.isArray(closedDays)) {
      closedDays.forEach(add);
      return days;
    }
    (Array.isArray(closedDays) ? closedDays : [closedDays]).forEach(row => {
      if (row && typeof row === 'object') add(row.business_date || row.date || row.iso);
      else add(row);
    });
    return days;
  }
  // Done posts from an earlier local day, or from a day whose Night End is saved, stay locked.
  function undoLocked(post, todayIso, timeZone, closedDays) {
    if (!post || isNote(post) || !isDoneStatus(post.status)) return false;
    const day = postDay(post, timeZone);
    if (!day || !todayIso) return false;
    if (day < todayIso) return true;
    return closedDaySet(closedDays).indexOf(day) >= 0;
  }
  function localStampValue(iso, timeZone) {
    if (!iso) return '';
    const p = zoneParts(iso, timeZone || 'America/Regina');
    if (!p || !p.iso || p.hour == null || p.minute == null) return '';
    return p.iso + 'T' + pad(p.hour) + ':' + pad(p.minute);
  }
  // datetime-local value interpreted in the dispatch zone, returned as UTC ISO.
  function zonedIso(value, timeZone) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(value || ''));
    if (!m) return '';
    const zone = validZone(timeZone) ? timeZone : 'America/Regina';
    const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    let off = zoneOffsetHours(new Date(guess), zone);
    let utc = guess - Math.round(off * 3600000);
    const off2 = zoneOffsetHours(new Date(utc), zone);
    if (Math.abs(off2 - off) > 0.001) utc = guess - Math.round(off2 * 3600000);
    const out = new Date(utc);
    return isFinite(out.getTime()) ? out.toISOString() : '';
  }
  function midpointIso(aMs, bMs) {
    let a = aMs;
    let b = bMs;
    if (b < a) { const swap = a; a = b; b = swap; }
    const mid = Math.round((a + b) / 2);
    if (mid > a && mid < b) return new Date(mid).toISOString();
    if (a + 1 < b) return new Date(a + 1).toISOString();
    return new Date(a).toISOString();
  }
  // Timestamp that sorts the new post directly above or below the target in created_at order.
  function insertCreatedAt(posts, targetId, place) {
    const target = (posts || []).find(p => p && p.id === targetId);
    if (!target) return '';
    const t = Date.parse(target.created_at || '');
    if (!isFinite(t)) return '';
    let prevMs = null;
    let nextMs = null;
    (posts || []).forEach(p => {
      if (!p || p.id === targetId) return;
      const ms = Date.parse(p.created_at || '');
      if (!isFinite(ms) || ms === t) return;
      if (ms < t && (prevMs == null || ms > prevMs)) prevMs = ms;
      if (ms > t && (nextMs == null || ms < nextMs)) nextMs = ms;
    });
    const minute = 60000;
    if (place === 'below') {
      if (nextMs == null) return new Date(t + minute).toISOString();
      return midpointIso(t, nextMs);
    }
    if (prevMs == null) return new Date(t - minute).toISOString();
    return midpointIso(prevMs, t);
  }

  function effectiveAccess(saved, email, knownEmails) {
    const known = (knownEmails || []).map(e => String(e || '').toLowerCase());
    const em = String(email || '').toLowerCase();
    const fallback = known.indexOf(em) >= 0
      ? { role: 'full', sections: SECTIONS.slice() }
      : { role: 'driver', sections: ['dispatch'] };
    if (!saved || !saved.role) return fallback;
    if (saved.role === 'full') return { role: 'full', sections: SECTIONS.slice() };
    if (saved.role === 'dispatcher') return { role: 'dispatcher', sections: ['dispatch'] };
    if (saved.role === 'driver') return { role: 'driver', sections: ['dispatch'] };
    if (saved.role === 'custom') {
      const sections = SECTIONS.filter(s => (saved.sections || []).indexOf(s) >= 0);
      return { role: 'custom', sections };
    }
    return fallback;
  }
  function canSeeSection(access, section) {
    const a = access || { role: 'driver', sections: ['dispatch'] };
    if (section === 'home' || section === 'password') return true;
    if (section === 'access') return a.role === 'full';
    if (section === 'accounts-any') return a.sections.indexOf('wholesale') >= 0 || a.sections.indexOf('retailacct') >= 0;
    return a.sections.indexOf(section) >= 0;
  }
  function pageSection(page, a) {
    page = String(page || '').split('?')[0];
    a = String(a || '').split('?')[0];
    if (!page) return 'home';
    if (page === 'password') return 'password';
    if (page === 'access') return 'access';
    if (page === 'dispatch') return 'dispatch';
    if (page === 'owe') return 'dispatch';
    if (page === 'boxtiers') return 'boxtiers';
    if (page === 'mainpay') return 'mainpay';
    if (page === 'accounts') {
      if (a === 'retail') return 'retailacct';
      if (a === 'wholesale') return 'wholesale';
      return 'accounts-any';
    }
    if (['retail', 'nightend', 'monthly', 'cycletotals', 'monthledger', 'cycleledger'].indexOf(page) >= 0) return 'retail';
    return 'inventory';
  }
  function homeButtons(access) {
    return HOME_BUTTONS.filter(b => canSeeSection(access, b.section));
  }
  function fullCount(records, knownEmails) {
    const emails = new Set((knownEmails || []).map(e => String(e || '').toLowerCase()));
    Object.keys(records || {}).forEach(e => emails.add(String(e).toLowerCase()));
    let n = 0;
    emails.forEach(email => {
      if (effectiveAccess((records || {})[email] || null, email, knownEmails).role === 'full') n++;
    });
    return n;
  }
  function roleRecord(role, sections) {
    if (role === 'full') return { role: 'full', sections: SECTIONS.slice() };
    if (role === 'dispatcher') return { role: 'dispatcher', sections: ['dispatch'] };
    if (role === 'driver') return { role: 'driver', sections: ['dispatch'] };
    return { role: 'custom', sections: SECTIONS.filter(s => (sections || []).indexOf(s) >= 0) };
  }
  const DISPATCH_TABS = ['feed', 'map', 'customers', 'meets'];
  function isBlankAppHash(hash) {
    const h = String(hash || '');
    return !h || h === '#' || h === '#/';
  }
  function normalizeAppHash(hash) {
    let h = String(hash || '').trim();
    if (!h || h === '#' || h === '#/') return '#/';
    if (h.charAt(0) !== '#') h = '#' + h;
    if (h === '#dispatch' || h.indexOf('#dispatch/') === 0) h = '#/' + h.slice(1);
    return h;
  }
  function dispatchTabFromHash(hash) {
    const h = normalizeAppHash(hash);
    const parts = h.replace(/^#\/?/, '').split('/');
    if (parts[0] !== 'dispatch') return '';
    const tab = String(parts[1] || '').split('?')[0];
    return DISPATCH_TABS.indexOf(tab) >= 0 ? tab : '';
  }
  function hashForDispatchTab(tab) {
    const id = tab === 'import' ? 'customers' : String(tab || 'feed');
    if (!id || id === 'feed' || DISPATCH_TABS.indexOf(id) < 0) return '#/dispatch';
    return '#/dispatch/' + id;
  }
  function restoreAppHash(currentHash, savedHash) {
    const current = normalizeAppHash(currentHash);
    if (!isBlankAppHash(currentHash) && current !== '#/') return current;
    const saved = normalizeAppHash(savedHash);
    if (saved && saved !== '#/') return saved;
    return '#/';
  }

  const api = {
    SECTIONS, HOME_BUTTONS, SECTION_LABELS, BANDS, CLOSE_OUTCOMES,
    pad, r2, addDays, dow, reginaParts, zoneParts, zoneFromCoords, resolveZone, asParts, clockLabel, clockShort, formatMin, dayLabel,
    parseSchedule, looksCompleted, looksFirstTime, commitmentOf, priorityScore, rankNotes,
    isMeetSpotPost, isPickupCash, paidMissing, tallyKey, parseTally, timeAlreadyShown,
    isCloseOutcome, smartCloseOutcome, doneOutcomeLabel, isDoneStatus, stripDonePhotos, keepOpenPhotos, saleAmount,
    normalizeMeetTime, meetMinutes, parseMeetTime, meetTimeOf, meetTimeInputValue, isClosedMeetPost, meetSpotLook,
    blankPost, isNote, applyText, setStatus, parkPost, surfaceDue, resyncForToday, bandOf, orderPosts,
    completionStamp, postDay, isPastDone, isTodayDone, todayFeedPosts, pastDonePosts, undoLocked, localStampValue, zonedIso, insertCreatedAt,
    parseMoney, amountsIn,
    effectiveAccess, canSeeSection, pageSection, homeButtons, fullCount, roleRecord,
    DISPATCH_TABS, isBlankAppHash, normalizeAppHash, dispatchTabFromHash, hashForDispatchTab, restoreAppHash,
  };
  root.DspLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
