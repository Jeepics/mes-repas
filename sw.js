// VERSION est remplacée par build_mobile.py : une nouvelle publication renouvelle le cache.
const CACHE = "mesrepas-ffb5130dc871";
const FILES = ["./", "./index.html", "./style.css", "./app.js", "./logic.js", "./vendor/jsQR.js",
  "./data/catalog.json", "./data/ingredients.json", "./manifest.webmanifest", "./icon-180.png"];
self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("mesrepas-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => e.respondWith(
  caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request))));
