/*
 * Wardrobed service worker (minimal, production-only).
 *
 * Versioned cache; network-first for HTML navigations so deploys are picked
 * up immediately, cache-first for same-origin static assets. Never touches
 * /api or weather endpoints. Registered only from production builds.
 */

const VERSION = "wardrobed-demo-v1";
const STATIC_CACHE = `${VERSION}-static`;

const PRECACHE = ["/favicon.svg", "/apple-touch-icon.png", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API or weather traffic.
  if (url.pathname.startsWith("/api") || url.pathname.includes("weather")) return;

  if (request.mode === "navigate") {
    // Network-first for navigations: fresh HTML on every deploy, with the
    // cached copy (or an offline error page shell) only as a fallback.
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put("/", copy));
          return response;
        })
        .catch(() => caches.match("/")),
    );
    return;
  }

  // Cache-first for same-origin static assets (hashed build output, fonts, icons).
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
