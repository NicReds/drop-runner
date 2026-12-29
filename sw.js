// Keeps Sondad Drop Runner working with a poor signal: app files come from the phone,
// and the page itself is refreshed from the web whenever there is a connection.
const VERSION = "fdr-v41";
// The note reader (11 MB) has its own store that updates leave alone. Change this name only if the ocr files change.
const READER = "fdr-reader-1";
const CORE = ["./", "index.html", "config.js", "manifest.webmanifest", "ukpc.json", "towns.json", "tesseract.min.js",
  "jspdf.umd.min.js", "icons/sondad2-192.png", "icons/sondad2-512.png", "icons/sondad2-apple-180.png"];
const HEAVY = ["ocr/worker.min.js", "ocr/core/tesseract-core-simd-lstm.wasm.js", "ocr/core/tesseract-core-lstm.wasm.js", "ocr/lang/eng-data.wasm", "pdf/pdf.min.js", "pdf/pdf.worker.min.js"];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE.map(u => new Request(u, { cache: "reload" })));
    const rd = await caches.open(READER);
    await Promise.allSettled(HEAVY.map(async u => {
      if (await rd.match(u)) return;
      const have = await caches.match(u);          // already on the phone from an earlier version
      if (have) await rd.put(u, have); else await rd.add(u);
    }));
  })());
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== READER && k !== "fdr-shared").map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  // A PDF, photo or email shared to the app: keep it for the page to pick up, then open Expenses.
  if (req.method === "POST" && url.origin === location.origin && url.pathname.endsWith("/share-receipt")) {
    e.respondWith((async () => {
      try {
        const f = await req.formData(), c = await caches.open("fdr-shared"); let n = 0;
        for (const v of f.getAll("files")) if (v && v.size) await c.put("shared-" + Date.now() + "-" + n++, new Response(v, { headers: { "content-type": v.type || "application/octet-stream", "x-name": encodeURIComponent(v.name || "file") } }));
        const t = ["title", "text", "url"].map(k => f.get(k)).filter(Boolean).join("\n");
        if (!n && t) await c.put("shared-text-" + Date.now(), new Response(t));
      } catch (err) { console.error(err); }
      return Response.redirect("./?shared=1", 303);
    })());
    return;
  }
  if (req.method !== "GET") return;
  const same = url.origin === location.origin;
  const fonts = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !fonts) return;
  const fresh = same && (req.mode === "navigate" || /\/icons\/|manifest\.webmanifest/.test(url.pathname) || /\/(index\.html|config\.js)?$/.test(url.pathname) || url.pathname.endsWith("config.js"));
  if (fresh) {
    // Use the stored copy if the network is slow, so the app never sits on the splash screen.
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const stored = await cache.match(req) || (req.mode === "navigate" ? (await cache.match("./")) || (await cache.match("index.html")) : null);
      const net = fetch(req).then(r => { if (r && r.ok) cache.put(req, r.clone()); return r; });
      if (!stored) return net.catch(() => cache.match("index.html"));
      net.catch(() => {});
      return Promise.race([net.catch(() => stored), new Promise(res => setTimeout(() => res(stored), 2500))]);
    })());
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(/\/(ocr|pdf)\//.test(url.pathname) ? READER : VERSION).then(c => c.put(req, copy)); }
    return r;
  })));
});

// Tapping the "Break over" notification brings the app back to the front.
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const open = list.find(c => "focus" in c);
    return open ? open.focus() : self.clients.openWindow("./");
  }));
});
