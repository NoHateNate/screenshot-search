// Precaches the app shell, including the English OCR files, so the page opens
// offline after the first visit. Spanish, French, Portuguese, and German are
// not in this list. The fetch handler below caches a language pack after the
// page has downloaded it. Bump CACHE when the precache list or a cached file changes.
const CACHE = "screenshot-search-v10";

const SHELL = [
  "./",
  "./index.html",
  "./theme.css",
  "./theme.js",
  "./styles.css",
  "./app.js",
  "./search.js",
  "./files.js",
  "./folder.js",
  "./install.js",
  "./db.js",
  "./ocr.js",
  "./languages.js",
  "./preprocess.js",
  "./favicon.svg",
  "./logo.svg",
  "./glow-band.png",
  "./og.png",
  "./fonts/inter-latin.woff2",
  "./fonts/OFL.txt",
  "./docs/demo.gif",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./vendor/tesseract/tesseract.esm.min.js",
  "./vendor/tesseract/worker.min.js",
  "./vendor/tesseract/core/tesseract-core-lstm.wasm.js",
  "./vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js",
  "./vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "./vendor/tessdata/eng.traineddata.gz",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  event.respondWith(fromNetworkThenCache(request));
});

async function fromNetworkThenCache(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.status === 200 && response.type === "basic") {
      try {
        await cache.put(request, response.clone());
      } catch {
        // A cache write must not turn a good response into a failed load.
      }
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") {
      const shell = (await cache.match("./")) || (await cache.match("./index.html"));
      if (shell) return shell;
    }
    throw error;
  }
}
