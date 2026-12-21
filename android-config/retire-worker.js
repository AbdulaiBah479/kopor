/* global self */
// Served only in the APK at the legacy /sw.js URL. Leave IndexedDB and caches intact.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const windows = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  for (const client of windows) await client.navigate(client.url);
})()));
