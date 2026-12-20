// VERSION est remplacée par build_mobile.py : une nouvelle publication renouvelle le cache.
const PREFIX = location.pathname.includes("/test/") ? "mrtest-" : "mesrepas-";
const CACHE = PREFIX + "cbe4adce0613";
const FILES = ["./", "./index.html", "./style.css", "./app.js", "./logic.js", "./share.js", "./vendor/jsQR.js", "./vendor/qrcode.js",
  "./data/catalog.json", "./data/ingredients.json", "./manifest.webmanifest", "./icon-180.png"];
self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Seuls les fichiers de l'app passent par le cache ; la synchro va directement sur le réseau.
self.addEventListener("fetch", e => new URL(e.request.url).origin === location.origin && e.respondWith(
  caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request))));
