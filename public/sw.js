// The export step fills in this build's paths and revision in out/sw.js.
const revision = '__EXPORT_REVISION__';
const files = /* EXPORTED_FILES */ ['./', 'icon.svg', 'manifest.webmanifest'];
const scope = self.registration.scope;
const prefix = `rixu-cache:${encodeURIComponent(scope)}:`;
const cacheName = prefix + 'v1:' + revision;
const assetURLs = new Set(files.map(file => new URL(file, scope).href));

self.addEventListener('install', event => {
  // Installation succeeds only when the entire offline workspace is available.
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...assetURLs].map(url => new Request(url, { cache: 'reload' })))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function navigate(request) {
  let unavailable;
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response.status < 500) return response;
    unavailable = response;
  } catch {
    // Keep the last fully installed HTML and its matching chunks together.
  }
  const offline = await caches.match(scope, { cacheName });
  return offline || unavailable || Response.error();
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      !url.href.startsWith(scope) || request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
    return;
  }
  // Cache only exported assets. API calls, including weather, pass through.
  if (url.href !== scope && assetURLs.has(url.href)) {
    event.respondWith(caches.match(request, { cacheName }).then(hit => hit || fetch(request)));
  }
});
