// Faz o app abrir sem internet e atualizar sozinho quando há versão nova.
const VERSION = 'c47d9db337';
const CORE = 'fin-app-' + VERSION, VENDOR = 'fin-vendor-1';
const CORE_FILES = ["./","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","index.html","manifest.webmanifest","vendor/font/libre-franklin-latin-wght-normal.woff2"];
self.addEventListener('install', e => { e.waitUntil(caches.open(CORE).then(c => c.addAll(CORE_FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('fin-app-') && k !== CORE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/tesseract/') || url.pathname.includes('/vendor/pdf/')) {
    // leitores de PDF e de imagem: baixados na primeira vez que forem usados e guardados
    e.respondWith(caches.open(VENDOR).then(async c => (await c.match(req)) || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  // o resto: tenta a rede (para pegar versão nova) e cai para a cópia guardada sem internet
  e.respondWith(fetch(req).then(r => { if (r.ok) caches.open(CORE).then(c => c.put(req, r.clone())); return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
