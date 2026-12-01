const scope = self.registration.scope;
const cacheName = 'mahlzeit-v11:' + scope;
const assets = ['','index.html','app.js?v=11','browser-store.js?v=11','nutrition.js?v=11','style.css?v=11','manifest.json','apple-touch-icon.png','icon.svg'];
const urls = new Set(assets.map(file => new URL(file,scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(file => new URL(file,scope)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('mahlzeit-v') && key.endsWith(':'+scope) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !urls.has(request.url)) return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(request,{cacheName})) || Response.error()));
});
