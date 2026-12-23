// My Garage app shell. Network first: the newest page, icons and install file every time.
// The cache is only the fallback for when there's no connection. Data and photos never go through it.
// (v1 served icons and the manifest cache-first and never refreshed them, so a browser that met My Garage early
// kept the old icons and a manifest Chrome wouldn't install. Don't go back to cache-first.)
// (v2 filed every page load under "my-garage.html". The CHECK tab loads /check/ in a frame, which is a page load too,
// so it would have overwritten My Garage's own saved page. v3 files each under its own name.)
const CACHE = "my-garage-shell-v4";
const SHELL = ["my-garage.html", "my-garage.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/_blob/")) return;
  // A page load is saved under one fixed name, so the key in the address never lands in the cache:
  // My Garage itself as "my-garage.html", the CHECK tab's frame as "check/".
  const page = e.request.mode === "navigate";
  const name = !page ? e.request : u.pathname.startsWith("/check/") ? "check/" : "my-garage.html";
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(name, copy)); }
    return r;
  }).catch(() => caches.match(name, { ignoreSearch: true }).then(hit => hit || Response.error())));
});
