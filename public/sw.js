// The old site kept its pages in the cache under /sw.js.
// Installed copies pick this worker up on their next visit: it clears every cache,
// removes itself and reloads the open tabs so they load the new site without the old worker.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      await self.registration.unregister();
      for (const client of clients) {
        try {
          await client.navigate(client.url);
        } catch {
          // A tab that is closing or not navigable is left alone.
        }
      }
    })(),
  );
});
