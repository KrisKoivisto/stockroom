// Garage app shell. Network first: the newest page, icons and install file every time.
// The cache is only the fallback for when there's no connection. Data and photos never go through it.
// (v1 served icons and the manifest cache-first and never refreshed them, so a browser that met Garage early
// kept the old icons and a manifest Chrome wouldn't install. Don't go back to cache-first.)
const CACHE = "garage-shell-v2";
const SHELL = ["garage.html", "garage.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/_blob/")) return;
  const nav = e.request.mode === "navigate";
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(nav ? "garage.html" : e.request, copy)); }
    return r;
  }).catch(() => caches.match(nav ? "garage.html" : e.request, { ignoreSearch: true }).then(hit => hit || Response.error())));
});
