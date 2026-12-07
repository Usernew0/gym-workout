// Gym Workout Service Worker — Background Notifications & Focus Handling
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

let restAlertTimer = null;

function showRestNotification(data) {
  if (!self.registration || typeof self.registration.showNotification !== 'function') return;
  const options = {
    body: String(data.body || ''),
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: String(data.tag || 'gym-workout-rest'),
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200],
    data: { url: data.url || '/' },
  };
  return self.registration.showNotification(String(data.title || 'Rest complete'), options);
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SCHEDULE_REST_ALERT') {
    if (restAlertTimer) clearTimeout(restAlertTimer);
    const delay = Math.max(0, Number(data.at || 0) - Date.now());
    restAlertTimer = setTimeout(() => {
      restAlertTimer = null;
      showRestNotification(data);
    }, delay);
    event.waitUntil(
      self.clients.matchAll({ includeUncontrolled: true }).then((clients) =>
        clients.forEach((client) => client.postMessage({ type: 'REST_ALERT_SCHEDULED', at: data.at, delay }))
      )
    );
    return;
  }
  if (data.type === 'CANCEL_REST_ALERT') {
    if (restAlertTimer) {
      clearTimeout(restAlertTimer);
      restAlertTimer = null;
    }
    return;
  }
  if (data.type === 'SHOW_NOTIFICATION' && self.registration && typeof self.registration.showNotification === 'function') {
    const title = String(data.title || 'Gym Workout Alert');
    const options = {
      body: String(data.body || ''),
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: String(data.tag || 'gym-workout-alert'),
      renotify: true,
      requireInteraction: Boolean(data.requireInteraction),
      vibrate: [200, 100, 200],
      data: { url: data.url || '/' },
    };
    event.waitUntil(self.registration.showNotification(title, options));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
