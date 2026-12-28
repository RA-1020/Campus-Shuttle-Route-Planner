// Service worker: opens the app without a connection, or while the free server is waking up,
// and keeps the last timetable so trips can still be planned.
//
// Kept:      the page, its scripts and styles, the stops and routes, and the current alerts.
// Never kept: accounts, saved trips, live positions, or anything that changes data.
const PAGES = 'shuttle-pages-v1';
const FILES = 'shuttle-files-v1';
const DATA = 'shuttle-data-v1';
const PATIENCE = 4000; // ms to wait for the network before using the kept copy
const MAX_FILES = 40;
const EXTRAS = ['/theme.js', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png'];

// While the server wakes, the host answers with its own loading page. Only keep our own.
const isApp = async (res) => res.ok && (await res.clone().text()).includes('id="root"');
const isJson = async (res) => res.ok && (res.headers.get('content-type') || '').includes('application/json');

async function keepPage() {
  const res = await fetch('/', { cache: 'no-cache' });
  if (!(await isApp(res))) return;
  const html = await res.clone().text();
  await (await caches.open(PAGES)).put('/', res);
  // The scripts and styles this page needs, so the first visit is enough to work offline.
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await (await caches.open(FILES)).addAll([...files, ...EXTRAS]);
  const data = await caches.open(DATA);
  await Promise.all(['/api/network', '/api/alerts?status=current'].map(async (path) => {
    const answer = await fetch(path);
    if (await isJson(answer)) await data.put(path.split('?')[0], answer);
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(keepPage().catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  const current = [PAGES, FILES, DATA];
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('shuttle-') && !current.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Network first. The kept copy steps in when the network fails, is slow, or answers with something else.
async function freshOrKept(event, name, key, good) {
  const cache = await caches.open(name);
  const fresh = fetch(event.request).then(async (res) => {
    if (!(await good(res))) return { res, ok: false };
    await cache.put(key, res.clone());
    return { res, ok: true };
  });
  event.waitUntil(fresh.catch(() => {}));
  const kept = await cache.match(key);
  if (!kept) return (await fresh).res;
  const late = new Promise((resolve) => { setTimeout(() => resolve(null), PATIENCE); });
  const first = await Promise.race([fresh.catch(() => null), late]);
  return first?.ok ? first.res : kept;
}

// Built files have a hash in their name, so a kept copy is never out of date.
async function keptOrFetch(event) {
  const cache = await caches.open(FILES);
  const kept = await cache.match(event.request);
  if (kept) return kept;
  const res = await fetch(event.request);
  if (res.ok) {
    await cache.put(event.request, res.clone());
    const old = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
    await Promise.all(old.slice(0, Math.max(0, old.length - MAX_FILES)).map((r) => cache.delete(r)));
  }
  return res;
}

// Small files the page waits for before it can draw: use the kept copy at once, refresh it for next time.
async function keptThenRefresh(event) {
  const cache = await caches.open(FILES);
  const kept = await cache.match(event.request);
  const fresh = fetch(event.request).then(async (res) => {
    if (res.ok) await cache.put(event.request, res.clone());
    return res;
  });
  event.waitUntil(fresh.catch(() => {}));
  return kept || fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') event.respondWith(freshOrKept(event, PAGES, '/', isApp));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(keptOrFetch(event));
  else if (url.pathname === '/api/network' || (url.pathname === '/api/alerts' && url.search === '?status=current')) {
    event.respondWith(freshOrKept(event, DATA, url.pathname, isJson));
  } else if (EXTRAS.includes(url.pathname)) {
    event.respondWith(keptThenRefresh(event));
  }
});
