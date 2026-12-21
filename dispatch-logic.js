/* Dispatch rules (pure, no DOM). Storage is app_settings, same as Accounts.
   Regina time is fixed UTC-6 (America/Regina, CST, no daylight saving).
   No base locations and no GPS or stop-location history are stored. */
(function (root) {
  const SECTIONS = ['inventory', 'boxtiers', 'retail', 'mainpay', 'wholesale', 'retailacct', 'dispatch'];
  const HOME_BUTTONS = [
    { section: 'dispatch', label: 'Dispatch', hash: '#/dispatch', primary: true },
    { section: 'inventory', label: 'Inventory', hash: '#/inventory', primary: true },
    { section: 'boxtiers', label: 'Box Count Tiers', hash: '#/boxtiers', primary: true },
    { section: 'retail', label: 'Retail Night End', hash: '#/retail', primary: true },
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

  // Fixed UTC-6. getUTC* on the shifted instant is the Regina wall clock.
  function reginaParts(date) {
    const d = date instanceof Date ? date : new Date(date);
    const t = d.getTime();
    if (!isFinite(t)) return reginaParts(new Date(0));
    const shifted = new Date(t - 6 * 60 * 60 * 1000);
    const year = shifted.getUTCFullYear();
    const month = shifted.getUTCMonth() + 1;
    const day = shifted.getUTCDate();
    const hour = shifted.getUTCHours();
    const minute = shifted.getUTCMinutes();
    const second = shifted.getUTCSeconds();
    return {
      year, month, day, hour, minute, second,
      dow: shifted.getUTCDay(),
      iso: year + '-' + pad(month) + '-' + pad(day),
      ts: t,
    };
  }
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
    return WEEK_SHORT[p.dow] + ' ' + MONTH_SHORT[p.month - 1] + ' ' + p.day + ' · ' + h + ':' + pad(p.minute) + ':' + pad(p.second) + ' ' + ap + ' CST';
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
  function looksRush(text) {
    return /\b(rush|asap|a\.s\.a\.p\.?|urgent|priority)\b/i.test(String(text || ''));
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

  function priorityScore(post, now) {
    const p = asParts(now);
    const nowMin = p.hour * 60 + p.minute;
    let s = 0;
    const commit = commitmentOf(post && post.text, p);
    if (post && post.rush) s += 20000;
    if (commit && commit.asap) s += 15000;
    if (post && post.first_time) s += 9000;
    if (post && post.status === 'progress') s += 800;
    if (commit && commit.min != null) {
      const delta = commit.min - nowMin;
      if (delta <= 0) s += 12000 + Math.min(240, -delta);
      else if (delta <= 60) s += 8000 + (60 - delta);
      else if (delta <= 180) s += 5000 + (180 - delta);
      else s += 2000;
    }
    return s;
  }
  function rankNotes(post, now) {
    const p = asParts(now);
    const notes = [];
    if (post.rush) notes.push('Rush');
    if (post.first_time) notes.push('New customer');
    const c = commitmentOf(post.text, p);
    if (c && c.asap) notes.push('ASAP');
    else if (c && c.min != null) {
      const delta = c.min - (p.hour * 60 + p.minute);
      notes.push(delta < 0 ? 'By ' + formatMin(c.min) + ' · past due' : 'By ' + formatMin(c.min));
    }
    if (post.status === 'progress') notes.push('In progress');
    return notes;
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
      rush: false,
      rush_manual: false,
      first_time: false,
      first_manual: false,
      scheduled_for: '',
      schedule_manual: false,
      surfaced_on: '',
      circle_at: '',
      circle_count: 0,
      completed_at: '',
      done_via: '',
    };
  }
  function applyText(post, todayIso) {
    const p = Object.assign(blankPost(''), post, { text: String((post && post.text) || '') });
    if (!p.rush_manual) p.rush = looksRush(p.text);
    if (!p.first_manual) p.first_time = looksFirstTime(p.text);
    if (p.done_via === 'tap' || p.done_via === 'reopened') return p;
    const sched = p.schedule_manual
      ? (p.scheduled_for && p.scheduled_for > todayIso ? p.scheduled_for : '')
      : (parseSchedule(p.text, todayIso) || '');
    if (sched) {
      p.status = 'scheduled';
      p.scheduled_for = sched;
      p.completed_at = '';
      p.done_via = '';
      return p;
    }
    if (!p.schedule_manual) p.scheduled_for = '';
    if (looksCompleted(p.text)) {
      p.status = 'done';
      p.completed_at = p.completed_at || new Date().toISOString();
      p.done_via = 'verb';
      return p;
    }
    if (p.status === 'done' || p.status === 'scheduled') {
      p.status = 'open';
      p.completed_at = '';
      p.done_via = '';
    }
    return p;
  }

  function setStatus(post, action, nowIso) {
    const p = Object.assign(blankPost(''), post, { updated_at: nowIso || new Date().toISOString() });
    if (action === 'delivered') {
      p.status = 'done';
      p.done_via = 'tap';
      p.completed_at = p.updated_at;
    } else if (action === 'reopen') {
      p.status = 'open';
      p.done_via = 'reopened';
      p.completed_at = '';
    } else if (action === 'progress') {
      if (p.status === 'done' || p.status === 'scheduled') return p;
      p.status = p.status === 'progress' ? 'open' : 'progress';
      if (p.done_via === 'reopened') p.done_via = '';
    } else if (action === 'circle') {
      if (p.status === 'done') return p;
      p.status = 'circle';
      p.circle_at = p.updated_at;
      p.circle_count = Number(p.circle_count || 0) + 1;
      p.done_via = p.done_via === 'tap' ? '' : p.done_via;
    } else if (action === 'resume') {
      p.status = 'open';
      p.done_via = p.done_via === 'tap' ? '' : p.done_via;
    } else if (action === 'rush') {
      p.rush = !p.rush;
      p.rush_manual = true;
    } else if (action === 'first') {
      p.first_time = !p.first_time;
      p.first_manual = true;
    }
    return p;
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
      scheduled_for: '',
      schedule_manual: false,
      surfaced_on: todayIso,
    });
  }

  function bandOf(post) {
    if (!post) return 'active';
    if (post.status === 'done') return 'done';
    if (post.status === 'scheduled') return 'scheduled';
    if (post.status === 'circle') return 'circle';
    return 'active';
  }
  function sortBand(list, band, now) {
    const arr = list.slice();
    if (band === 'done') {
      arr.sort((a, b) => String(b.completed_at || b.updated_at || '').localeCompare(String(a.completed_at || a.updated_at || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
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
    const out = [];
    const money = /\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,6}(?:\.\d{1,2})?)\s*\$/g;
    let m;
    while ((m = money.exec(clause))) out.push(Number(m[1] || m[2]));
    if (!out.length) {
      const near = /(?:cash|collected|collect|expense|expenses|spent|spend|gas|fuel|parking|e[\s-]?transfer|etransfer|emt|interac|paid|payment)\s*[:\-]?\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,6}(?:\.\d{1,2})?)\s*(?:cash|e[\s-]?transfer|etransfer|emt)/ig;
      while ((m = near.exec(clause))) out.push(Number(m[1] || m[2]));
    }
    return out.filter(n => isFinite(n) && n > 0 && n < 1000000);
  }
  function parseMoney(text) {
    const res = { cash: 0, etransfer: 0, expense: 0 };
    String(text || '').split(/\n|;(?=\s)|\s+and\s+|,(?=\s)/i).forEach(clause => {
      const amts = amountsIn(clause);
      if (!amts.length) return;
      const sum = amts.reduce((a, b) => a + b, 0);
      if (/\b(expense|expenses|spent|spend|gas|fuel|parking|bought|paid\s+out|cash\s+out|payout)\b/i.test(clause)) res.expense = r2(res.expense + sum);
      else if (/\b(e[\s-]?transfers?|etransfers?|emt|interac)\b/i.test(clause)) res.etransfer = r2(res.etransfer + sum);
      else if (/\b(cash|coins?|bills?)\b/i.test(clause)) res.cash = r2(res.cash + sum);
    });
    return res;
  }
  function pocketToday(posts, todayIso) {
    let cash = 0, etransfer = 0, expense = 0;
    (posts || []).forEach(p => {
      const day = reginaParts(p.created_at || 0).iso;
      if (day !== todayIso) return;
      const future = p.status === 'scheduled' && p.scheduled_for && p.scheduled_for > todayIso;
      if (future) return;
      const money = parseMoney(p.text);
      expense = r2(expense + money.expense);
      const inhand = p.status === 'done' || looksCompleted(p.text);
      if (!inhand) return;
      cash = r2(cash + money.cash);
      etransfer = r2(etransfer + money.etransfer);
    });
    return { cash, etransfer, expense, pocket: r2(cash - expense) };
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

  const api = {
    SECTIONS, HOME_BUTTONS, SECTION_LABELS, BANDS,
    pad, r2, addDays, dow, reginaParts, asParts, clockLabel, formatMin, dayLabel,
    parseSchedule, looksCompleted, looksFirstTime, looksRush, commitmentOf, priorityScore, rankNotes,
    blankPost, applyText, setStatus, parkPost, surfaceDue, bandOf, orderPosts,
    parseMoney, pocketToday, amountsIn,
    effectiveAccess, canSeeSection, pageSection, homeButtons, fullCount, roleRecord,
  };
  root.DspLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
