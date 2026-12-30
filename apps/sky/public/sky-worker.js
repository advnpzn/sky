// Only cache this build's UI. Never intercept observations, API calls or map tiles.
const scope = new URL(self.registration.scope);
const prefix = "sky-shell-" + scope.pathname;
const cacheName =
  prefix + "|" + new URL(self.location.href).searchParams.get("v");
// Default activation waits for old controlled tabs to close.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                k !== cacheName && (k === prefix || k.startsWith(prefix + "|")),
            )
            .map((k) => caches.delete(k)),
        ),
      ),
  );
});
const shell = scope.href;
const assets = new URL("sky-assets/", scope).href;
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  const page = request.mode === "navigate" && url.pathname === scope.pathname;
  if (!page && !url.href.startsWith(assets)) return;
  const key = page ? shell : request;
  let write;
  const result = (async () => {
    const cache = await caches.open(cacheName);
    if (!page) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    try {
      const response = await fetch(request);
      if (response.status === 200 && !response.redirected) {
        const copy = response.clone();
        write = (async () => {
          if (!page || (await copy.clone().text()).includes("./sky-assets/"))
            await cache.put(key, copy);
        })().catch(() => {});
      }
      return response;
    } catch (error) {
      const previous = await cache.match(key);
      if (previous) return previous;
      throw error;
    }
  })();
  event.respondWith(result);
  event.waitUntil(
    result.then(
      () => write,
      () => {},
    ),
  );
});
