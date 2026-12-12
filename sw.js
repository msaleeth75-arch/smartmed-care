/**
 * SmartMed Care - Service Worker (v3)
 * Stale-while-revalidate caching, mobile notification action buttons, and offline support.
 */

const CACHE_NAME = 'smartmed-cache-v6';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './app.html',
  './admin.html',
  './css/styles.css?v=6',
  './js/utils.js',
  './js/config.example.js',
  './js/i18n.js',
  './js/audio.js',
  './js/voice.js',
  './js/notifications.js',
  './js/firebase-config.js',
  './js/auth.js',
  './js/storage.js',
  './js/app.js',
  './js/tutorial-player.js',
  './media/tutorial-en.vtt',
  './manifest.webmanifest',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './images/hero-family-group.jpg',
  './images/family-care-parents.jpg',
  './images/senior-smartphone.jpg',
  './images/doctor-senior-care.jpg',
  './images/oldage-care-wallpaper.jpg',
  './images/hero-smartmed-3d.jpg',
  './images/devices-alert-3d.jpg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(ASSETS_TO_CACHE.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keyList) => Promise.all(
      keyList.map((key) => (key !== CACHE_NAME ? caches.delete(key) : null))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  const isHtml = e.request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/');

  // Network-first for HTML pages so new deployments show up immediately
  if (isHtml) {
    e.respondWith(
      fetch(e.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
        }
        return networkResponse;
      }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then((cachedResponse) => {
      const fetchPromise = fetch(e.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
        }
        return networkResponse;
      }).catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});

self.addEventListener('push', (e) => {
  let data = { title: 'SmartMed Reminder', body: 'Time to check medicine schedule!' };
  if (e.data) {
    try { data = e.data.json(); } catch (err) { data.body = e.data.text(); }
  }

  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: './icons/icon-192.svg',
      badge: './icons/icon-192.svg',
      vibrate: [500, 200, 500, 200, 600],
      requireInteraction: true,
      renotify: true,
      silent: false,
      actions: [
        { action: 'taken', title: '✅ Mark Taken' },
        { action: 'snooze', title: '⏳ Snooze 5m' }
      ],
      data: data.data || {}
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  const notifData = e.notification.data || {};
  const action = e.action || 'open';
  e.notification.close();

  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          if (action === 'taken' || action === 'snooze') {
            client.postMessage({ type: 'NOTIFICATION_ACTION', action, ...notifData });
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('./index.html');
      }
    })
  );
});
