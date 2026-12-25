/* Depot service worker: Dispatch Web Push, Home Screen icon badge, notification tap, and cha-ching precache. */
const APP_VERSION = 'v20261225b';
const DISPATCH_URL = './#/dispatch';
const ICON = './icons/icon-192.png';
const SOUND_CACHE = 'depot-sounds-' + APP_VERSION;
const SOUND_PATH = 'sounds/cha-ching.mp3';
const SOUND_URL = './' + SOUND_PATH;

function isChaChingRequest(request) {
  try {
    const url = new URL(request.url);
    return url.pathname.endsWith('/' + SOUND_PATH) || url.pathname.endsWith(SOUND_PATH);
  } catch (e) { return false; }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SOUND_CACHE);
      await cache.add(SOUND_URL);
    } catch (e) { /* the clip can still load from the network */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(key => key.indexOf('depot-sounds-') === 0 && key !== SOUND_CACHE).map(key => caches.delete(key)));
    } catch (e) { /* keep going so push still claims clients */ }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (isChaChingRequest(event.request)) {
    event.respondWith((async () => {
      const cache = await caches.open(SOUND_CACHE);
      const cached = await cache.match(SOUND_URL, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const fresh = await fetch(event.request);
        if (fresh && fresh.ok) {
          try { await cache.put(SOUND_URL, fresh.clone()); } catch (e) { /* play from the network copy */ }
        }
        return fresh;
      } catch (e) {
        return cached || Response.error();
      }
    })());
    return;
  }
  event.respondWith(fetch(event.request));
});

function parsePush(event) {
  const fallback = { title: 'New Dispatch Post', body: '', url: DISPATCH_URL, unreadCount: 1, tag: 'dispatch' };
  if (!event.data) return fallback;
  try {
    const data = event.data.json();
    if (data && typeof data === 'object') return Object.assign({}, fallback, data);
  } catch (e) { /* try text next */ }
  try {
    const text = event.data.text();
    if (text) {
      try {
        const data = JSON.parse(text);
        if (data && typeof data === 'object') return Object.assign({}, fallback, data);
      } catch (e) {
        fallback.body = text;
      }
    }
  } catch (e) { /* keep fallback */ }
  return fallback;
}

self.addEventListener('push', event => {
  const data = parsePush(event);
  const title = data.title || 'New Dispatch Post';
  const unreadCount = Number(data.unreadCount);
  event.waitUntil((async () => {
    await self.registration.showNotification(title, {
      body: data.body || '',
      icon: ICON,
      badge: ICON,
      tag: data.tag || 'dispatch',
      data: { url: data.url || DISPATCH_URL },
    });
    if (Number.isFinite(unreadCount) && unreadCount > 0 && self.registration.setAppBadge) {
      try { await self.registration.setAppBadge(unreadCount); } catch (e) { /* badge is optional */ }
    }
  })());
});

function dispatchTarget(url) {
  const raw = String(url || DISPATCH_URL);
  if (raw.indexOf('#/dispatch') >= 0 || raw.indexOf('#dispatch') >= 0) return DISPATCH_URL;
  return raw || DISPATCH_URL;
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = dispatchTarget(event.notification && event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    if (self.registration.clearAppBadge) {
      try { await self.registration.clearAppBadge(); } catch (e) { /* badge is optional */ }
    }
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) {
          try { await client.navigate(target); } catch (e) { /* older browsers keep the focused window */ }
        } else if (client.postMessage) {
          client.postMessage({ type: 'depot-open-dispatch', url: target });
        }
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
