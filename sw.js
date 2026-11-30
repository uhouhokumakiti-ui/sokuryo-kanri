/* 地質調査用測量管理アプリ — オフライン用のサービスワーカー
   ファイルを更新したら、下の版を app.js の APP.ver と同じ値に上げてください。 */
const VERSION = "0.4.1";
const PREFIX = "sokuryo-kanri-";           // 日報アプリなど、同じアカウントの他アプリのキャッシュと混ざらないための名前
const CACHE = PREFIX + VERSION;
const ASSETS = [
  "./",
  "./index.html",
  "./css/app.css",
  "./js/geo.js",
  "./js/pdf.js",
  "./js/app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", e => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).catch(() => req.mode === "navigate" ? caches.match("./index.html") : Response.error());
    })
  );
});
