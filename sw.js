const CACHE = "ledger-v1.13.0-r2";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./apple-touch-icon.png", "./icon-192.png", "./icon-512.png"];
const NET_TIMEOUT_MS = 3500;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(req, ms) {
  if (typeof AbortController === "undefined") return fetch(req);
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(id));
}

// Reject venue Wi-Fi captive portals or error pages before caching or serving them.
async function isValidAssetResponse(req, res) {
  if (!res || !res.ok || res.type !== "basic" || res.redirected) return false;
  const url = new URL(req.url);
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const isDoc = req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
  if (isDoc) {
    if (ct && !ct.includes("text/html")) return false;
    try {
      const text = await res.clone().text();
      return text.includes("<title>Ledger</title>") && text.includes('id="hdr-title"');
    } catch (e) {
      return false;
    }
  }
  if (url.pathname.endsWith(".webmanifest")) {
    try {
      const data = await res.clone().json();
      return !!(data && typeof data.short_name === "string");
    } catch (e) {
      return false;
    }
  }
  if (/\.(png|svg|ico)$/i.test(url.pathname)) {
    return !ct || ct.startsWith("image/");
  }
  return true;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Stale-while-revalidate: open immediately from cache on lie-fi / bad venue Wi-Fi,
  // while refreshing the cache in the background only when the response passes validation.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request) ||
      (event.request.mode === "navigate" ? await cache.match("./index.html") : null);

    const refresh = fetchWithTimeout(event.request, NET_TIMEOUT_MS)
      .then(async (res) => {
        if (await isValidAssetResponse(event.request, res)) {
          await cache.put(event.request, res.clone()).catch(() => {});
          return res;
        }
        return null;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(refresh);
      return cached;
    }
    const fresh = await refresh;
    if (fresh) return fresh;
    return (await cache.match("./index.html")) || new Response("Offline", { status: 503 });
  })());
});
