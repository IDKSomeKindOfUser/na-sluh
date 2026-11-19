// Сначала сеть, при отсутствии сети отдаём из кэша. Так обновления страницы приходят сразу.
// Если сеть не ответила на открытие страницы за 4 секунды, показываем сохранённую копию.
const V = "nasluh-v2";
self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(["./", "manifest.webmanifest", "icon-192.png"])));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const nav = r.mode === "navigate";
  const net = fetch(r).then(res => {
    if (res.ok && (new URL(r.url).origin === location.origin || /fonts\.(googleapis|gstatic)\.com/.test(r.url))) {
      const copy = res.clone();
      e.waitUntil(caches.open(V).then(c => c.put(r, copy)));
    }
    return res;
  });
  // Страницу без сети заменяем главной, остальные файлы без сети и кэша отдаём как ошибку
  const fromCache = () => caches.match(r).then(m => m || (nav ? caches.match("./") : undefined)).then(m => m || Response.error());
  if (!nav) {
    e.respondWith(net.catch(fromCache));
    return;
  }
  net.catch(() => {}); // ошибку сети обрабатывает race ниже
  const slow = new Promise(ok => setTimeout(ok, 4000)).then(() => caches.match(r)).then(m => m || net);
  e.respondWith(Promise.race([net, slow]).catch(fromCache));
});
