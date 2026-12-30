/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Keeps a copy of the page on the device, so the trainer also opens without the internet (an icon on the iPhone Home Screen,
// a plane, a cellar). Online the page itself always comes from the network, so a new release shows up at once.
// VERSION is the ?v= number of the release. After a change run: node tools/check-versions.mjs --write (it fills in CODE).
const VERSION = '13';
const CACHE = 'morse-' + VERSION;
// Checksums of the scripts and styles. For a minute or two after a release some servers still hand out the previous files,
// and a copy mixed from two releases would stay on the device until the next one.
const CODE = {
  'styles.css': 'ccbe9d2ee9e79f46',
  'js/app.js': '6551712b86061511',
  'js/audio.js': 'ffc1afcff8544e99',
  'js/core.js': '2ce4867d27a4ebe7',
  'js/i18n.js': 'acab5c739ae319a8',
  'js/theme.js': 'ea6aeb216c36503f',
  'js/training.js': 'c038cf23ff0507b7',
  'js/treeview.js': 'aedfb79711d3a07b',
};
const FILES = ['/', ...Object.keys(CODE).map((f) => `/${f}?v=${VERSION}`),
  '/fonts/noto-serif-bold.woff', '/fonts/cutive-mono.woff', '/icon.svg', '/icon-180.png', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest'];
const WAIT_MS = 3000;   // a very weak signal: after this long the saved page opens

async function checksum(text) {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.replace(/\r\n/g, '\n')));
  return [...new Uint8Array(sum)].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function download(file) {
  const r = await fetch(new Request(file, { cache: 'reload' }));
  if (!r.ok) throw new Error(`${r.status} ${file}`);
  // read to the end at once: a file left half read keeps its connection busy, and a browser has only six of them for one site
  const text = new TextDecoder().decode(await r.clone().arrayBuffer()), expected = CODE[file.slice(1).split('?')[0]];
  if (expected ? await checksum(text) !== expected : file === '/' && !text.includes('?v=' + VERSION)) throw new Error('not this release yet: ' + file);
  return [file, r];
}
// All files or nothing: until the whole release is there, the previous copy stays, and the next visit tries again.
async function save() {
  const files = await Promise.all(FILES.map(download)), cache = await caches.open(CACHE);
  await Promise.all(files.map(([file, r]) => cache.put(file, r)));
}
self.addEventListener('install', (e) => { e.waitUntil(save().then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('morse-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

const saved = async (path) => (await caches.open(CACHE)).match(path, { ignoreVary: true });

async function page(request) {
  const copy = await saved('/');
  if (!copy) return fetch(request);
  let timer;
  const tooLong = new Promise((resolve) => { timer = setTimeout(resolve, WAIT_MS, null); });
  try {
    const fresh = await Promise.race([fetch(request), tooLong]);
    return fresh && fresh.status < 500 ? fresh : copy;
  } catch (e) { return copy; } finally { clearTimeout(timer); }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') { if (url.pathname === '/') e.respondWith(page(e.request)); return; }
  const path = url.pathname + url.search;
  if (FILES.includes(path)) e.respondWith(saved(path).then((copy) => copy || fetch(e.request)));
});
