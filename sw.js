// Offline cache for the installed app (Add to Home Screen).
// The app opens from the cache at once, so it works with no network. When online, each file is
// refetched in the background, so a changed config.js or task.js takes effect at the next launch.
const CACHE = 'circle-search-v1';
const FILES = ['./', 'index.html', 'task.js', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = new Request(url.origin + url.pathname);  // ?subject=... shares one cache entry
  const net = fetch(e.request).then(res => {
    if (res.ok) caches.open(CACHE).then(c => c.put(key, res.clone()));
    return res;
  });
  e.respondWith(caches.match(key).then(hit => hit || net));
  e.waitUntil(net.then(() => {}, () => {}));
});
