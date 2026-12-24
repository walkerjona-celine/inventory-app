/* Depot service worker: Dispatch Web Push, Home Screen icon badge, and notification tap. */
const APP_VERSION = 'v20261224r';
const DISPATCH_URL = './#/dispatch';
const ICON = './icons/icon-192.png';

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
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
