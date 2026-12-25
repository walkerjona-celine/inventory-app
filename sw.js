/* Depot service worker: Dispatch Web Push, Home Screen icon badge, notification tap, and sound precache. */
const APP_VERSION = 'v20261225f';
const DISPATCH_URL = './#/dispatch';
const ICON = './icons/icon-192.png';
const SOUND_CACHE = 'depot-sounds-' + APP_VERSION;
const SOUND_PATHS = ['sounds/cha-ching.mp3', 'sounds/warning-horn.mp3'];
const SOUND_URLS = SOUND_PATHS.map(path => './' + path);

function soundPathFor(request) {
  try {
    const url = new URL(request.url);
    return SOUND_PATHS.find(path => url.pathname.endsWith('/' + path) || url.pathname.endsWith(path)) || '';
  } catch (e) { return ''; }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SOUND_CACHE);
      await Promise.all(SOUND_URLS.map(url => cache.add(url).catch(() => {})));
    } catch (e) { /* the clips can still load from the network */ }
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
  const soundPath = soundPathFor(event.request);
  if (soundPath) {
    const soundUrl = './' + soundPath;
    event.respondWith((async () => {
      const cache = await caches.open(SOUND_CACHE);
      const cached = await cache.match(soundUrl, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const fresh = await fetch(event.request);
        if (fresh && fresh.ok) {
          try { await cache.put(soundUrl, fresh.clone()); } catch (e) { /* play from the network copy */ }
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

function noticeTarget(url) {
  const raw = String(url || DISPATCH_URL);
  if (raw.indexOf('#/dispatch') >= 0 || raw.indexOf('#dispatch') >= 0) return DISPATCH_URL;
  return raw || DISPATCH_URL;
}

function noticeMessage(target) {
  const raw = String(target || DISPATCH_URL);
  if (raw.indexOf('#/dispatch') >= 0 || raw.indexOf('#dispatch') >= 0) {
    return { type: 'depot-open-dispatch', url: DISPATCH_URL };
  }
  return { type: 'depot-open-url', url: raw };
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = noticeTarget(event.notification && event.notification.data && event.notification.data.url);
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
          client.postMessage(noticeMessage(target));
        }
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
