/* Offline shell (v4K.2): the app opens from the copy saved on the phone at once, whatever the signal; data calls go to the network (Apps Script).
   A new version arrives when this file changes (CACHE name): the browser checks it, the new files are downloaded in the background,
   and the next opening uses them. A failed download never replaces a saved file. */
const CACHE = 'sds-v64';
const SHELL = ['./', 'index.html', 'app.js', 'building.js', 'students.js', 'attendance.js', 'staffing.js', 'timetable.js', 'impl.js', 'dash.js', 'scheme.js', 'pdf.js', 'challan.js', 'marks.js', 'agforms.js', 'emblems.js', 'cards.js', 'verifiers.js', 'cal.js', 'entry.js', 'regcopy.js', 'choices.js', 'home.js', 'vendor/jspdf.umd.min.js', 'vendor/qrcode.js', 'fonts/plex-400.woff2', 'fonts/plex-500.woff2', 'fonts/plex-600.woff2', 'fonts/naskh.woff2', 'fonts/naskh-b.woff2', 'config.js', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const CORE = ['./', 'index.html', 'app.js', 'config.js'];   // without these the app cannot open; the rest is saved one by one
const good = r => r && r.ok && r.type === 'basic';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    const results = await Promise.all(SHELL.map(f => fetch(f, { cache: 'reload' }).then(r => { if (!good(r)) throw new Error(f); return c.put(f, r).then(() => true); }).catch(() => f)));
    const failed = results.filter(x => x !== true);
    if (failed.some(f => CORE.includes(f))) throw new Error('core files not downloaded');   // keep the old version until a full download succeeds
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;     // API calls: straight to network
  if (/\/verify\.html$/.test(u.pathname)) return;                              // the card check page: always live, never the app
  const nav = e.request.mode === 'navigate';
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(nav ? 'index.html' : e.request, { ignoreSearch: true });
    if (hit) return hit;                                                         // saved copy first: opens at once on a weak signal
    try { const r = await fetch(e.request); if (good(r)) c.put(e.request, r.clone()); return r; }   // not saved yet (e.g. AG form images): fetch and keep
    catch (err) { return (await c.match('index.html')) || Response.error(); }
  })());
});
