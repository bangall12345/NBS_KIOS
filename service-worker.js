const CACHE = 'nbs-kios-pos-v22';
const FILES = ['./', './index.html', './admin.html', './daftar.html', './daftar.js', './auth.css', './nbs-pos.css', './common.js', './pos.js', './drawer.js', './anim.js', './anim.css', './theme.css', './fitur.js', './scan.js', './scan.css', './glass.css', './logo-nbs.jpg', './admin-pos.js',
  './supabase-config.js', './manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Selalu ambil versi terbaru dari jaringan; cache hanya cadangan saat offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
