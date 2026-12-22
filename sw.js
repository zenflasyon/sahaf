'use strict';
// Uygulama dosyalarını cihazda saklar; Sahaf internet olmadan açılır. Kitaplar burada değil, IndexedDB'dedir.
const SURUM = 'sahaf-82ce730d4c', DOSYALAR = ["./", "fonts/atkinson-hyperlegible-next-latin-ext-wght-italic.woff2", "fonts/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2", "fonts/atkinson-hyperlegible-next-latin-wght-italic.woff2", "fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2", "fonts/eb-garamond-latin-ext-wght-italic.woff2", "fonts/eb-garamond-latin-ext-wght-normal.woff2", "fonts/eb-garamond-latin-wght-italic.woff2", "fonts/eb-garamond-latin-wght-normal.woff2", "fonts/literata-latin-ext-wght-italic.woff2", "fonts/literata-latin-ext-wght-normal.woff2", "fonts/literata-latin-wght-italic.woff2", "fonts/literata-latin-wght-normal.woff2", "fonts/lora-latin-ext-wght-italic.woff2", "fonts/lora-latin-ext-wght-normal.woff2", "fonts/lora-latin-wght-italic.woff2", "fonts/lora-latin-wght-normal.woff2", "fonts/merriweather-latin-ext-wght-italic.woff2", "fonts/merriweather-latin-ext-wght-normal.woff2", "fonts/merriweather-latin-wght-italic.woff2", "fonts/merriweather-latin-wght-normal.woff2", "fonts/nunito-sans-latin-ext-wght-italic.woff2", "fonts/nunito-sans-latin-ext-wght-normal.woff2", "fonts/nunito-sans-latin-wght-italic.woff2", "fonts/nunito-sans-latin-wght-normal.woff2", "fonts/opendyslexic-latin-400-italic.woff2", "fonts/opendyslexic-latin-400-normal.woff2", "fonts/opendyslexic-latin-700-italic.woff2", "fonts/opendyslexic-latin-700-normal.woff2", "icon.png", "ipad.css", "js/app.js", "js/epub.js", "js/ipad.js", "js/reader.js", "js/store.js", "js/themes.js", "js/zip.js", "manifest.webmanifest", "simge-180.png", "simge-192.png", "simge-512-dolgulu.png", "simge-512.png", "style.css"];
self.addEventListener('install', e => e.waitUntil(caches.open(SURUM).then(c => c.addAll(DOSYALAR.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('sahaf-') && k !== SURUM) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'gec') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(SURUM);
    return await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request);
  })());
});
