// Minewdjhu service worker. It exists for one reason: so phones will offer "Install" / "Add to Home Screen".
// It deliberately caches NOTHING and never answers a request itself. The site finds its server through the tunnel address in
// js/config.js, and that address changes whenever the tunnel restarts; a cached copy of it would leave an installed app stuck on a dead
// address. Every request goes straight to the network, exactly as if there were no service worker.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);   // remove anything an older version might have stored
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", () => { /* no respondWith: the browser handles the request normally */ });
