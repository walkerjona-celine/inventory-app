/* Dispatch Web Push helpers, unread badge, and Alerts subscription.
   The VAPID public key is safe in the browser. The private key stays in
   Supabase Edge Function secrets and is never stored in this repo. */
(function (root) {
  const VAPID_PUBLIC_KEY = 'BHrRIbYUUtRxAdqQjUUy4UBf6Rc8-XfcT7xGp7vw0kGJvn_FM4nCGDZ-yLwRyMfp6dUSChS7pz5PZfGJlL8vTt4';
  const LAST_SEEN_KEY = 'depot.dsp.lastSeenDispatchAt';
  const DEVICE_KEY = 'depot.dsp.deviceId';
  const PUSH_ON_KEY = 'depot.dsp.pushOn';
  const PUSH_PREFIX = 'dsp:push:';
  const DISPATCH_HASH = '#/dispatch';
  const IOS_HINT = 'On iPhone, tap Share → Add to Home Screen first, then open Depot from your Home Screen to enable alerts.';

  function store() {
    try { return root.localStorage; } catch (e) { return null; }
  }
  function readText(key) {
    const ls = store();
    if (!ls) return '';
    try { return ls.getItem(key) || ''; } catch (e) { return ''; }
  }
  function writeText(key, value) {
    const ls = store();
    if (!ls) return false;
    try {
      if (value == null || value === '') ls.removeItem(key);
      else ls.setItem(key, String(value));
      return true;
    } catch (e) { return false; }
  }

  function urlBase64ToUint8Array(base64String) {
    const raw = String(base64String || '');
    const padding = '='.repeat((4 - (raw.length % 4)) % 4);
    const base64 = (raw + padding).replace(/-/g, '+').replace(/_/g, '/');
    const decoded = typeof atob === 'function' ? atob(base64) : Buffer.from(base64, 'base64').toString('binary');
    const out = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) out[i] = decoded.charCodeAt(i);
    return out;
  }

  function previewSnippet(text) {
    const line = String(text || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
    if (!line) return 'New Dispatch post';
    return line.length > 80 ? line.slice(0, 77) + '...' : line;
  }

  function postStamp(post) {
    const raw = (post && (post.created_at || post.updated_at)) || '';
    const n = Date.parse(raw);
    return Number.isFinite(n) ? n : 0;
  }

  function isActiveDispatchPost(post) {
    if (!post || typeof post !== 'object') return false;
    const status = post.status;
    if (status === 'done' || status === 'delivered' || status === 'scheduled') return false;
    return true;
  }

  function unreadDispatchCount(posts, lastSeenAt) {
    const seen = Date.parse(lastSeenAt || '') || 0;
    let n = 0;
    (posts || []).forEach(post => {
      if (isActiveDispatchPost(post) && postStamp(post) > seen) n += 1;
    });
    return n;
  }

  function lastSeenDispatchAt() { return readText(LAST_SEEN_KEY); }
  function markDispatchSeen(at) {
    const stamp = at || new Date().toISOString();
    writeText(LAST_SEEN_KEY, stamp);
    return stamp;
  }

  function deviceId() {
    let id = readText(DEVICE_KEY);
    if (id) return id;
    id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    writeText(DEVICE_KEY, id);
    return id;
  }

  function pushKey(id) { return PUSH_PREFIX + String(id || deviceId()); }
  function isPushKey(key) { return String(key || '').indexOf(PUSH_PREFIX) === 0; }

  function detectPlatform(nav) {
    const n = nav || (typeof navigator !== 'undefined' ? navigator : {});
    const ua = String(n.userAgent || '');
    if (/iPhone|iPad|iPod/i.test(ua) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    return 'other';
  }

  function isIos(nav) { return detectPlatform(nav) === 'ios'; }

  function isStandalone(win) {
    const w = win || root;
    try {
      if (w.matchMedia && w.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) { /* ignore */ }
    return !!(w.navigator && w.navigator.standalone);
  }

  function needsIosHomeScreen(win) {
    const w = win || root;
    if (w.__dspForceIosSafari) return true;
    return isIos(w.navigator) && !isStandalone(w);
  }

  function alertsOn() { return readText(PUSH_ON_KEY) === '1'; }
  function setAlertsOn(on) {
    writeText(PUSH_ON_KEY, on ? '1' : '');
    return alertsOn();
  }

  function buildDispatchPushRequest(post, opts) {
    const o = opts || {};
    return {
      postId: (post && post.id) || o.postId || '',
      title: 'New Dispatch Post',
      preview: previewSnippet(post && post.text),
      senderDeviceId: o.senderDeviceId || deviceId(),
    };
  }

  function buildDispatchPushPayload(input) {
    const src = input || {};
    const unread = Number(src.unreadCount);
    return {
      title: src.title || 'New Dispatch Post',
      body: previewSnippet(src.preview || src.body || ''),
      url: src.url || './#/dispatch',
      unreadCount: Number.isFinite(unread) && unread > 0 ? unread : 0,
      tag: src.tag || (src.postId ? ('dispatch-' + src.postId) : 'dispatch'),
    };
  }

  function paymentPreview(text) {
    const line = String(text || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
    if (!line) return 'Cha-Ching! Payment received';
    return line.length > 80 ? line.slice(0, 77) + '...' : line;
  }

  function buildPaymentPushRequest(event, opts) {
    const src = event || {};
    const o = opts || {};
    return {
      kind: 'payment',
      paymentId: src.paymentId || src.id || o.paymentId || '',
      title: 'Cha-Ching!',
      preview: paymentPreview(src.summary || src.preview || src.body || ''),
      url: src.url || './#/dispatch',
      senderDeviceId: o.senderDeviceId || deviceId(),
    };
  }

  function buildPaymentPushPayload(input) {
    const src = input || {};
    return {
      title: src.title || 'Cha-Ching!',
      body: paymentPreview(src.preview || src.body || src.summary || ''),
      url: src.url || './#/dispatch',
      unreadCount: 0,
      tag: src.tag || (src.paymentId ? ('payment-' + src.paymentId) : 'payment'),
    };
  }

  function applyAppBadge(count) {
    const n = Number(count) || 0;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav) return Promise.resolve(false);
    try {
      if (n > 0 && typeof nav.setAppBadge === 'function') return Promise.resolve(nav.setAppBadge(n)).then(() => true).catch(() => false);
      if (n <= 0 && typeof nav.clearAppBadge === 'function') return Promise.resolve(nav.clearAppBadge()).then(() => true).catch(() => false);
    } catch (e) { /* badge is optional */ }
    return Promise.resolve(false);
  }

  function paintHomeBadge(count) {
    const badge = typeof document !== 'undefined' ? document.getElementById('home-dispatch-badge') : null;
    const n = Number(count) || 0;
    if (badge) {
      if (n > 0) {
        badge.hidden = false;
        badge.textContent = n > 99 ? '99+' : String(n);
        badge.setAttribute('aria-label', n + ' unread Dispatch post' + (n === 1 ? '' : 's'));
      } else {
        badge.hidden = true;
        badge.textContent = '';
        badge.removeAttribute('aria-label');
      }
    }
    const tile = typeof document !== 'undefined' ? document.querySelector('button[data-h="#/dispatch"]') : null;
    if (tile) tile.setAttribute('aria-label', n > 0 ? ('Dispatch, ' + n + ' unread') : 'Dispatch');
    applyAppBadge(n);
    return n;
  }

  async function loadPostsForUnread() {
    try {
      if (typeof dspLoad === 'function' && typeof dspOnline === 'function' && dspOnline()) {
        return await dspLoad();
      }
    } catch (e) { /* fall back to the phone cache */ }
    if (root.DspSync && DspSync.readCache) return DspSync.readCache().posts || [];
    return [];
  }

  async function refreshHomeUnread() {
    const posts = await loadPostsForUnread();
    const count = unreadDispatchCount(posts, lastSeenDispatchAt());
    return paintHomeBadge(count);
  }

  async function markDispatchSeenAndClear() {
    markDispatchSeen();
    paintHomeBadge(0);
    applyAppBadge(0);
  }

  function functionUrl() {
    const cfg = root.APP_CONFIG || {};
    const base = String(cfg.url || '').replace(/\/$/, '');
    return base ? (base + '/functions/v1/dispatch-push') : '';
  }

  function postPushRequest(body) {
    try {
      const cfg = root.APP_CONFIG || {};
      const url = functionUrl();
      const key = cfg.key;
      if (!url || !key || typeof fetch !== 'function') return;
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + key,
          apikey: key,
        },
        body: JSON.stringify(body),
      }).catch(() => { /* posting stays instant if the function or network is down */ });
    } catch (e) { /* posting stays instant */ }
  }

  function fireDispatchPush(post) {
    try { postPushRequest(buildDispatchPushRequest(post)); } catch (e) { /* posting stays instant */ }
  }

  function firePaymentPush(event) {
    try { postPushRequest(buildPaymentPushRequest(event)); } catch (e) { /* payment save stays instant */ }
  }

  function registerServiceWorker() {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker || !navigator.serviceWorker.register) {
      return Promise.resolve(null);
    }
    // A new worker may take over, but Dispatch must stay put. Never reload the page
    // from controllerchange when the phone comes back to this Home Screen app.
    return navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => null);
  }

  async function currentRegistration() {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return null;
    try {
      if (navigator.serviceWorker.getRegistration) {
        const existing = await navigator.serviceWorker.getRegistration('./');
        if (existing) return existing;
      }
      const regs = navigator.serviceWorker.getRegistrations ? await navigator.serviceWorker.getRegistrations() : [];
      if (regs && regs[0]) return regs[0];
    } catch (e) { /* fall through */ }
    return null;
  }

  async function currentSubscription() {
    try {
      const reg = await currentRegistration();
      if (!reg || !reg.pushManager) return null;
      return await reg.pushManager.getSubscription();
    } catch (e) { return null; }
  }

  async function saveSubscription(subscription) {
    if (typeof sb === 'undefined' || typeof q !== 'function') return null;
    const rec = {
      subscription: subscription && subscription.toJSON ? subscription.toJSON() : subscription,
      deviceId: deviceId(),
      updatedAt: new Date().toISOString(),
      platform: detectPlatform(),
    };
    await q(sb.from('app_settings').upsert({
      key: pushKey(rec.deviceId),
      value: JSON.stringify(rec),
      updated_at: rec.updatedAt,
    }));
    return rec;
  }

  async function removeSubscription() {
    if (typeof sb === 'undefined' || typeof q !== 'function') return;
    try { await q(sb.from('app_settings').delete().eq('key', pushKey())); } catch (e) { /* still turn alerts off on this phone */ }
  }

  function paintAlertsButton(btn) {
    const el = btn || (typeof document !== 'undefined' ? document.getElementById('dsp-push-alerts') : null);
    if (!el) return alertsOn();
    const on = alertsOn();
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.setAttribute('aria-label', on ? 'Alerts On' : 'Alerts');
    el.innerHTML = on
      ? '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 3a6 6 0 0 1 6 6v3.2l1.4 2.3A1 1 0 0 1 18.5 16h-13a1 1 0 0 1-.9-1.5L6 12.2V9a6 6 0 0 1 6-6zm0 18a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 21z"/></svg><span class="dsp-bell-state">On</span>'
      : '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M12 4a5.5 5.5 0 0 1 5.5 5.5v3.1l1.2 2A1 1 0 0 1 17.8 16H6.2a1 1 0 0 1-.9-1.4l1.2-2V9.5A5.5 5.5 0 0 1 12 4zm0 16.2a2.2 2.2 0 0 0 2.1-1.7H9.9A2.2 2.2 0 0 0 12 20.2z"/></svg><span class="dsp-bell-state">Off</span>';
    return on;
  }

  function showIosHint() {
    if (typeof document === 'undefined') return;
    let wrap = document.getElementById('dsp-push-hint');
    if (wrap) wrap.remove();
    wrap = document.createElement('div');
    wrap.id = 'dsp-push-hint';
    wrap.className = 'dsp-push-hint';
    wrap.innerHTML = '<div class="dsp-push-hint-card" role="dialog" aria-label="Add Depot to the Home Screen">'
      + '<p>' + IOS_HINT + '</p>'
      + '<button type="button" class="chip on" id="dsp-push-hint-ok">OK</button>'
      + '</div>';
    document.body.appendChild(wrap);
    const close = () => { if (wrap && wrap.parentNode) wrap.remove(); };
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    const ok = document.getElementById('dsp-push-hint-ok');
    if (ok) ok.onclick = close;
  }

  async function enableAlerts() {
    if (needsIosHomeScreen()) {
      showIosHint();
      return { ok: false, reason: 'ios-home-screen' };
    }
    if (typeof Notification === 'undefined' || !Notification.requestPermission) {
      if (typeof dspToast === 'function') dspToast('This phone cannot show Dispatch alerts.');
      return { ok: false, reason: 'unsupported' };
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      if (typeof dspToast === 'function') dspToast('Alerts stay off until notifications are allowed.');
      return { ok: false, reason: 'denied' };
    }
    await registerServiceWorker();
    const reg = await currentRegistration() || (navigator.serviceWorker ? await Promise.race([
      navigator.serviceWorker.ready,
      new Promise(resolve => setTimeout(() => resolve(null), 4000)),
    ]) : null);
    if (!reg || !reg.pushManager) {
      if (typeof dspToast === 'function') dspToast('This phone cannot subscribe to Dispatch alerts.');
      return { ok: false, reason: 'no-push' };
    }
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    try { await saveSubscription(subscription); } catch (e) {
      if (typeof dspToast === 'function') dspToast('Alerts are on for this phone. Saving the subscription can retry later.');
    }
    setAlertsOn(true);
    paintAlertsButton();
    return { ok: true, subscription: subscription };
  }

  async function disableAlerts() {
    try {
      const sub = await currentSubscription();
      if (sub && sub.unsubscribe) await sub.unsubscribe();
    } catch (e) { /* still clear the saved row */ }
    await removeSubscription();
    setAlertsOn(false);
    paintAlertsButton();
    return { ok: true };
  }

  async function toggleAlerts() {
    if (alertsOn()) return disableAlerts();
    return enableAlerts();
  }

  async function syncAlertsButton() {
    try {
      const sub = await currentSubscription();
      if (sub) setAlertsOn(true);
    } catch (e) { /* keep the saved toggle */ }
    return paintAlertsButton();
  }

  function bindAlertsButton(btn) {
    const el = btn || (typeof document !== 'undefined' ? document.getElementById('dsp-push-alerts') : null);
    if (!el || el._dspPushBound) return el;
    el._dspPushBound = true;
    el.onclick = () => { toggleAlerts(); };
    syncAlertsButton();
    return el;
  }

  function openDispatchFromNotice() {
    if (typeof go === 'function') go(DISPATCH_HASH);
    else if (typeof location !== 'undefined') location.hash = DISPATCH_HASH;
  }

  function openUrlFromNotice(url) {
    const raw = String(url || '');
    const hashAt = raw.indexOf('#');
    const hash = hashAt >= 0 ? raw.slice(hashAt) : '';
    if (!hash || hash.indexOf('#/dispatch') === 0 || hash === '#dispatch') {
      openDispatchFromNotice();
      return;
    }
    if (typeof go === 'function') go(hash);
    else if (typeof location !== 'undefined') location.hash = hash;
  }

  function onNoticeMessage(event) {
    const data = event && event.data;
    if (!data) return;
    if (data.type === 'depot-open-dispatch') openDispatchFromNotice();
    else if (data.type === 'depot-open-url') openUrlFromNotice(data.url);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('message', onNoticeMessage);
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', onNoticeMessage);
    }
  }

  const api = {
    VAPID_PUBLIC_KEY, LAST_SEEN_KEY, DEVICE_KEY, PUSH_ON_KEY, PUSH_PREFIX, DISPATCH_HASH, IOS_HINT,
    urlBase64ToUint8Array, previewSnippet, postStamp, isActiveDispatchPost, unreadDispatchCount,
    lastSeenDispatchAt, markDispatchSeen, deviceId, pushKey, isPushKey,
    detectPlatform, isIos, isStandalone, needsIosHomeScreen, alertsOn, setAlertsOn,
    buildDispatchPushRequest, buildDispatchPushPayload, paymentPreview,
    buildPaymentPushRequest, buildPaymentPushPayload, applyAppBadge, paintHomeBadge,
    loadPostsForUnread, refreshHomeUnread, markDispatchSeenAndClear, fireDispatchPush, firePaymentPush,
    registerServiceWorker, currentSubscription, saveSubscription, removeSubscription,
    paintAlertsButton, showIosHint, enableAlerts, disableAlerts, toggleAlerts,
    syncAlertsButton, bindAlertsButton, openDispatchFromNotice, openUrlFromNotice,
  };
  root.DspPush = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
