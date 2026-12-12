/**
 * SmartMed Care - Service Worker (v2)
 * Stale-while-revalidate asset caching, offline fallback, and push notification handling.
 */

const CACHE_NAME = 'smartmed-cache-v2';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './admin.html',
  './css/styles.css',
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
  './manifest.webmanifest',
  './icons/icon-192.svg',
  './icons/icon-512.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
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

  // Never cache external Firebase/API calls in SW asset cache
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    caches.match(e.request).then((cachedResponse) => {
      const fetchPromise = fetch(e.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
        }
        return networkResponse;
      }).catch(() => cachedResponse || caches.match('./index.html'));

      return cachedResponse || fetchPromise;
    })
  );
});

self.addEventListener('push', (e) => {
  let data = { title: 'SmartMed Reminder', body: 'Time to check medicine schedule!' };
  if (e.data) {
    try {
      data = e.data.json();
    } catch (err) {
      data.body = e.data.text();
    }
  }

  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: './icons/icon-192.svg',
      badge: './icons/icon-192.svg',
      vibrate: [500, 250, 500, 250, 500],
      requireInteraction: true,
      data: data.data || {}
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./index.html');
    })
  );
});
