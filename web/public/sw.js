/* GHOSTNET — service worker : notifications push uniquement.
   Le serveur n'envoie que des textes génériques ; le contenu des messages reste chiffré. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  event.waitUntil(
    (async () => {
      // Inutile de notifier si l'app est déjà sous les yeux du joueur.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (windows.some((w) => w.focused && w.visibilityState === 'visible')) return;
      await self.registration.showNotification(data.title || 'GHOSTNET', {
        body: data.body || 'Nouvelle activité sur le réseau.',
        tag: data.tag || 'ghostnet',
        renotify: true,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        data: { url: '/#/home' },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if ('focus' in w) return w.focus();
      }
      return self.clients.openWindow((event.notification.data && event.notification.data.url) || '/');
    })(),
  );
});
