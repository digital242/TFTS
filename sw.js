/* Thermodrain Work Tracker — service worker.
   Makes the app installable and lets it open without a connection.
   The page itself is fetched network-first so updates arrive straight away;
   Google Sheet (Apps Script) calls are never cached. Bump VERSION when the file list changes. */
const VERSION = 'tdt-v2';
const SHELL = ['./', 'index.html', 'logo.png', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'icons/apple-touch-icon.png', 'icons/favicon-64.png'];
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // The app page: network first, cached copy when offline.
  if (req.mode === 'navigate' || (url.origin === location.origin && /\/(index\.html)?$/.test(url.pathname))){
    e.respondWith(fetch(req).then(res => {
      if (res.ok){ const copy = res.clone(); caches.open(VERSION).then(c => c.put('index.html', copy)); }
      return res;
    }).catch(() => caches.match('index.html')));
    return;
  }

  // Figtree font: cache first, refresh in the background.
  if (FONTS.test(req.url)){
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; });
      if (hit){ net.catch(() => {}); return hit; }
      return net;
    }));
    return;
  }

  // Our own files (logo, icons): cache first. Everything else (the Google Sheet) goes straight to the network.
  if (url.origin === location.origin){
    e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
  }
});
