// v4: a página (HTML) sempre vem da rede primeiro, para as atualizações do app aparecerem logo.
// Arquivos com nome único (JS/CSS) usam cache e se atualizam em segundo plano.
const NX_CACHE = 'nexora-shell-v21';
const NX_SHELL = ['./', './manifest.json'];

// O WebTorrent serve o vídeo por um Service Worker próprio (rotas /webtorrent/…). Só pode haver um worker por escopo,
// então o dele é embutido aqui (o build gera webtorrent-sw.js a partir do pacote webtorrent). Se o arquivo faltar, o site segue normal.
try { importScripts('./webtorrent-sw.js'); } catch (e) { /* sem torrent no navegador */ }

self.addEventListener('install', e => e.waitUntil(caches.open(NX_CACHE).then(c => c.addAll(NX_SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== NX_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Nunca interceptar nem guardar em cache: blob:/data:/ws(s): (só http(s) passa), vídeo/áudio, pedidos com Range
  // (streaming parcial) e as rotas do WebTorrent. Sem respondWith aqui, o navegador (ou o worker do WebTorrent) cuida.
  if (!/^https?:$/.test(url.protocol) || url.origin !== self.location.origin) return;
  if (/\/webtorrent\//.test(url.pathname)) return;
  if (req.headers.has('range') || req.destination === 'video' || req.destination === 'audio' || req.destination === 'track') return;
  if (req.url.endsWith('apoie.json') || /\/(api|catalogo)\//.test(req.url)) return; // proxy e catálogo: sempre da rede
  if (/webtorrent-sw\.js$/.test(url.pathname)) return; // o worker do WebTorrent sempre da rede
  const store = res => { if (res && res.ok) { const copy = res.clone(); caches.open(NX_CACHE).then(c => c.put(req, copy)); } return res; };
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(store).catch(() => caches.match(req).then(r => r || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req).then(cached => {
    const net = fetch(req).then(store).catch(() => cached);
    return cached || net;
  }));
});
