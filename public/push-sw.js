/* Push notification handlers. Loaded into the generated service worker (see workbox.importScripts in vite.config.ts). */

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const title = payload.title || 'School notification';
  const options = {
    body: payload.body || '',
    icon: '/api/icon?size=192',
    badge: '/api/icon?size=192',
    tag: payload.tag || undefined,
    data: { url: payload.url || '/' },
  };

  // Always show a notification: iOS revokes push permission if a push arrives without one.
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })()
  );
});
