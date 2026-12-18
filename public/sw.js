const CACHE_NAME = 'bizmaticx-shell-v3';
const PRECACHE_ASSETS = ['/audio/payment-due-en.mp3', '/audio/payment-due-hi.mp3'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never cache API calls, Next.js build chunks, or cross-origin requests
  if (
    event.request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_next/') ||
    url.origin !== self.location.origin
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request)),
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'BizmaticX Payment Alert',
    body: 'You have an important update in your BizmaticX portal.',
    url: '/dashboard',
    tag: 'bizmaticx-alert',
    requireInteraction: false,
    silent: false,
    soundCue: 'chime',
    voiceCue: null,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  let targetUrl = payload.url || '/dashboard';
  if (payload.voiceCue === 'payment_due') {
    const separator = targetUrl.includes('?') ? '&' : '?';
    if (!targetUrl.includes('voiceAlert=')) {
      targetUrl = `${targetUrl}${separator}voiceAlert=payment_due`;
    }
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: payload.tag,
        renotify: true,
        requireInteraction: Boolean(payload.requireInteraction),
        silent: Boolean(payload.silent),
        vibrate: payload.silent ? undefined : [180, 90, 180],
        data: { url: targetUrl, voiceCue: payload.voiceCue || null },
      }),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((windowClients) => {
          for (const client of windowClients) {
            client.postMessage({
              type: 'BIZMATICX_PUSH_RECEIVED',
              payload,
            });
          }
        }),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath =
    (event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/dashboard') || '/dashboard';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.navigate(targetPath).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    }),
  );
});
