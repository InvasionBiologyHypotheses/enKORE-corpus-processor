// Service worker: the app shell opens offline; API answers are fetched fresh, with the last answer as the fallback.
const CACHE = "enkore-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon.svg"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  const fresh = url.pathname.startsWith("/api/");
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!fresh) {
      const hit = await cache.match(request);
      if (hit) return hit;
    }
    try {
      const res = await fetch(request);
      if (res.ok) cache.put(request, res.clone());
      return res;
    } catch {
      // offline: the last answer, or the shell for a page the user opens directly
      return (await cache.match(request)) ?? (request.mode === "navigate" ? await cache.match("/") : undefined) ?? Response.error();
    }
  })());
});
