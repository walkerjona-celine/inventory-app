/* Remote Cha-Ching and payment alerts.
   Dispatch and Accounts sync through app_settings polling, not realtime.
   This watcher runs on every Depot screen so a payment posted on one phone
   can sound Cha-Ching on other phones that still have the app open. */
(function (root) {
  const PAYMENT_OUTCOMES = ['Paid', 'Paid e-transfer', 'Received on Account'];
  const POLL_MS = 4000;
  const LOCAL_HOLD_MS = 20000;

  let primedDispatch = false;
  let primedAccounts = false;
  let dispatchSeen = {};
  let accountSeen = {};
  let localUntil = {};
  let pollTimer = null;
  let started = false;
  let ticking = false;
  let visBound = false;

  function nowMs() { return Date.now(); }

  function isPaymentOutcome(outcome) {
    return PAYMENT_OUTCOMES.indexOf(String(outcome || '')) >= 0;
  }

  function isDoneStatus(status) {
    return status === 'done' || status === 'delivered';
  }

  function isDispatchPayment(post) {
    if (!post || typeof post !== 'object') return false;
    if (!isDoneStatus(post.status)) return false;
    return isPaymentOutcome(post.outcome);
  }

  function isAccountPayment(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.kind === 'balance_edit' || entry.kind === 'statement') return false;
    if (entry.type === 'delivery' || entry.kind === 'trade') return false;
    return Number(entry.payment || 0) > 0;
  }

  function dispatchKey(post) {
    return 'dsp:' + String((post && post.id) || '');
  }

  function accountKey(entry) {
    const acct = String((entry && (entry.acct || entry.account)) || '');
    const id = String((entry && entry.id) || '');
    return 'acct:' + acct + ':' + id;
  }

  function moneyTxt(n) {
    const v = Math.round((Number(n) || 0) * 100) / 100;
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function firstLine(text) {
    const line = String(text || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
    return line.length > 60 ? line.slice(0, 57) + '...' : line;
  }

  function dispatchAmount(post) {
    try {
      if (root.DspLogic && typeof DspLogic.saleAmount === 'function') {
        const n = Number(DspLogic.saleAmount(post && post.text));
        if (Number.isFinite(n) && n > 0) return n;
      }
    } catch (e) { /* summary still works without a parsed total */ }
    return 0;
  }

  function dispatchPaymentSummary(post) {
    const outcome = (post && post.outcome) || 'Paid';
    const bits = [outcome];
    const amount = dispatchAmount(post);
    if (amount > 0) bits.push(moneyTxt(amount));
    const line = firstLine(post && post.text);
    if (line) bits.push(line);
    return bits.join(' · ');
  }

  function accountPaymentSummary(entry, accountName) {
    const bits = ['Payment Received', moneyTxt(entry && entry.payment)];
    const name = String(accountName || '').trim();
    if (name) bits.push(name);
    return bits.join(' · ');
  }

  function dispatchEvent(post) {
    return {
      kind: 'dispatch',
      id: dispatchKey(post),
      postId: String((post && post.id) || ''),
      outcome: (post && post.outcome) || '',
      summary: dispatchPaymentSummary(post),
      url: './#/dispatch',
    };
  }

  function accountEvent(entry, accountName) {
    const acct = String((entry && entry.acct) || '');
    return {
      kind: 'account',
      id: accountKey(entry),
      entryId: String((entry && entry.id) || ''),
      acct: acct,
      summary: accountPaymentSummary(entry, accountName),
      url: acct ? ('./#/accounts/payposts/' + acct) : './#/accounts/wholesale',
    };
  }

  function snapshotDispatch(posts) {
    const map = {};
    (posts || []).forEach(post => {
      if (!post || !post.id) return;
      map[String(post.id)] = {
        payment: isDispatchPayment(post),
        outcome: String(post.outcome || ''),
        status: String(post.status || ''),
      };
    });
    return map;
  }

  function snapshotAccounts(entries) {
    const map = {};
    (entries || []).forEach(entry => {
      if (!entry || !entry.id) return;
      map[accountKey(entry)] = {
        payment: isAccountPayment(entry),
        amount: Number(entry.payment || 0),
      };
    });
    return map;
  }

  function pruneLocal(now) {
    const t = now == null ? nowMs() : now;
    Object.keys(localUntil).forEach(key => {
      if (localUntil[key] <= t) delete localUntil[key];
    });
  }

  function isLocalKey(key, now) {
    pruneLocal(now);
    return !!(key && localUntil[key]);
  }

  function noteLocalPayment(key, holdMs) {
    const id = String(key || '');
    if (!id) return id;
    localUntil[id] = nowMs() + (holdMs == null ? LOCAL_HOLD_MS : Number(holdMs) || LOCAL_HOLD_MS);
    return id;
  }

  function noteLocalDispatchPayment(post) {
    return noteLocalPayment(dispatchKey(post));
  }

  function noteLocalAccountPayment(entry) {
    return noteLocalPayment(accountKey(entry));
  }

  function detectDispatchPayments(prevMap, posts, opts) {
    const o = opts || {};
    if (!o.primed) return [];
    const prev = prevMap || {};
    const skipLocal = o.skipLocal !== false;
    const found = [];
    (posts || []).forEach(post => {
      if (!isDispatchPayment(post)) return;
      const id = String(post.id || '');
      if (!id) return;
      const key = dispatchKey(post);
      if (skipLocal && isLocalKey(key, o.now)) return;
      const old = prev[id];
      if (old && old.payment) return;
      found.push(dispatchEvent(post));
    });
    return found;
  }

  function detectAccountPayments(prevMap, entries, opts) {
    const o = opts || {};
    if (!o.primed) return [];
    const prev = prevMap || {};
    const skipLocal = o.skipLocal !== false;
    const names = o.accountNames || {};
    const found = [];
    (entries || []).forEach(entry => {
      if (!isAccountPayment(entry)) return;
      const key = accountKey(entry);
      if (!entry.id) return;
      if (skipLocal && isLocalKey(key, o.now)) return;
      const old = prev[key];
      if (old && old.payment) return;
      found.push(accountEvent(entry, names[entry.acct] || entry.accountName || ''));
    });
    return found;
  }

  function detectRemotePayments(prev, next, opts) {
    const o = opts || {};
    const before = prev || {};
    const after = next || {};
    return detectDispatchPayments(before.dispatch, after.posts, {
      primed: o.primedDispatch != null ? o.primedDispatch : o.primed,
      skipLocal: o.skipLocal,
      now: o.now,
    }).concat(detectAccountPayments(before.accounts, after.entries, {
      primed: o.primedAccounts != null ? o.primedAccounts : o.primed,
      skipLocal: o.skipLocal,
      now: o.now,
      accountNames: after.accountNames || o.accountNames,
    }));
  }

  function playRemoteChaChing() {
    try {
      if (root.ChaChing && typeof ChaChing.play === 'function') ChaChing.play();
    } catch (e) { /* blocked or muted audio never stops sync */ }
  }

  function applyRemoteSnapshot(snap, opts) {
    const o = opts || {};
    const bag = snap || {};
    const events = [];
    if (bag.posts) {
      events.push.apply(events, detectDispatchPayments(dispatchSeen, bag.posts, {
        primed: primedDispatch,
        now: o.now,
      }));
      dispatchSeen = snapshotDispatch(bag.posts);
      primedDispatch = true;
    }
    if (bag.entries) {
      events.push.apply(events, detectAccountPayments(accountSeen, bag.entries, {
        primed: primedAccounts,
        now: o.now,
        accountNames: bag.accountNames || {},
      }));
      accountSeen = snapshotAccounts(bag.entries);
      primedAccounts = true;
    }
    if (o.play !== false) events.forEach(() => playRemoteChaChing());
    return events;
  }

  function resetWatcherState() {
    primedDispatch = false;
    primedAccounts = false;
    dispatchSeen = {};
    accountSeen = {};
    localUntil = {};
  }

  function watcherState() {
    return {
      primedDispatch: primedDispatch,
      primedAccounts: primedAccounts,
      started: started,
      dispatchSeen: dispatchSeen,
      accountSeen: accountSeen,
    };
  }

  async function loadDispatchPosts() {
    if (typeof dspLoad === 'function') return await dspLoad();
    if (typeof sb === 'undefined' || typeof q !== 'function') return [];
    const rows = await q(sb.from('app_settings').select('key,value').like('key', 'dsp:%').limit(5000));
    const posts = [];
    (rows || []).forEach(r => {
      const key = String(r.key || '');
      if (key.indexOf('dsp:') !== 0) return;
      if (key.indexOf('dsp:cust:') === 0 || key.indexOf('dsp:meet:') === 0 || key.indexOf('dsp:meet-seed:') === 0) return;
      if (key.indexOf('dsp:push:') === 0 || key.indexOf('dsp:tally:') === 0 || key.indexOf('dsp:scan:') === 0) return;
      if (key === 'dsp:sms_templates') return;
      let v; try { v = JSON.parse(r.value); } catch (e) { return; }
      if (!v || typeof v !== 'object' || Array.isArray(v)) return;
      if (!v.id) v.id = key.slice(4);
      posts.push(v);
    });
    return posts;
  }

  async function loadAccountBag() {
    if (typeof sb === 'undefined' || typeof q !== 'function') return { entries: [], accountNames: {} };
    const rows = await q(sb.from('app_settings').select('key,value').like('key', 'acct%').limit(5000));
    const entries = [];
    const accountNames = {};
    (rows || []).forEach(r => {
      const key = String(r.key || '');
      if (key.indexOf('acctlog:') === 0) return;
      let v; try { v = JSON.parse(r.value); } catch (e) { return; }
      if (!v || typeof v !== 'object') return;
      if (key.indexOf('acct:') === 0) {
        if (v.id) accountNames[v.id] = v.name || '';
      } else if (key.indexOf('acctentry:') === 0) {
        entries.push(v);
      }
    });
    return { entries: entries, accountNames: accountNames };
  }

  function signedIn() {
    try { return typeof S !== 'undefined' && !!(S && S.user); } catch (e) { return false; }
  }

  async function tick() {
    if (!started || ticking) return [];
    if (!signedIn()) return [];
    ticking = true;
    const events = [];
    try {
      try {
        const posts = await loadDispatchPosts();
        events.push.apply(events, applyRemoteSnapshot({ posts: posts }, { play: false }));
      } catch (e) { /* keep the last Dispatch snapshot; a failed poll is not a payment */ }
      try {
        const bag = await loadAccountBag();
        events.push.apply(events, applyRemoteSnapshot({ entries: bag.entries, accountNames: bag.accountNames }, { play: false }));
      } catch (e) { /* keep the last Account snapshot */ }
      events.forEach(() => playRemoteChaChing());
    } finally {
      ticking = false;
    }
    return events;
  }

  function onVisible() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') tick();
  }

  function start() {
    if (started) {
      tick();
      return started;
    }
    started = true;
    resetWatcherState();
    tick();
    if (typeof setInterval === 'function') pollTimer = setInterval(tick, POLL_MS);
    if (typeof document !== 'undefined' && !visBound) {
      document.addEventListener('visibilitychange', onVisible);
      visBound = true;
    }
    return started;
  }

  function stop() {
    started = false;
    if (pollTimer && typeof clearInterval === 'function') clearInterval(pollTimer);
    pollTimer = null;
    if (typeof document !== 'undefined' && visBound) {
      document.removeEventListener('visibilitychange', onVisible);
      visBound = false;
    }
    resetWatcherState();
    return started;
  }

  function announceLocalDispatchPayment(post) {
    try { noteLocalDispatchPayment(post); } catch (e) { /* local skip is best-effort */ }
    try {
      if (root.DspPush && typeof DspPush.firePaymentPush === 'function') {
        DspPush.firePaymentPush(dispatchEvent(post));
      }
    } catch (e) { /* posting stays instant if push is down */ }
  }

  function announceLocalAccountPayment(entry, accountName) {
    try { noteLocalAccountPayment(entry); } catch (e) { /* local skip is best-effort */ }
    try {
      if (root.DspPush && typeof DspPush.firePaymentPush === 'function') {
        DspPush.firePaymentPush(accountEvent(entry, accountName));
      }
    } catch (e) { /* saving stays instant if push is down */ }
  }

  function boot() {
    if (signedIn()) start();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  const api = {
    PAYMENT_OUTCOMES, POLL_MS, LOCAL_HOLD_MS,
    isPaymentOutcome, isDispatchPayment, isAccountPayment,
    dispatchKey, accountKey, moneyTxt, dispatchPaymentSummary, accountPaymentSummary,
    dispatchEvent, accountEvent, snapshotDispatch, snapshotAccounts,
    noteLocalPayment, noteLocalDispatchPayment, noteLocalAccountPayment, isLocalKey,
    detectDispatchPayments, detectAccountPayments, detectRemotePayments,
    applyRemoteSnapshot, playRemoteChaChing, resetWatcherState, watcherState,
    loadDispatchPosts, loadAccountBag, tick, start, stop,
    announceLocalDispatchPayment, announceLocalAccountPayment,
  };
  root.PaymentAlerts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
