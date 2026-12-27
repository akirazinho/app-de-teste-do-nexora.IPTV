// Motor de torrent DENTRO do navegador (WebTorrent).
//
// Limite importante: no navegador o WebTorrent só conversa com peers WebRTC (e webseeds). Ele NÃO entra em
// enxames de torrent comuns (TCP/UDP). Por isso, quando não achar peers, o player oferece o servidor externo
// (TorrServer) configurado em Ajustes → Torrent.
//
// Como o vídeo chega ao <video>: o WebTorrent serve o arquivo por HTTP em /webtorrent/<infoHash>/<arquivo> através de
// um Service Worker. O worker do WebTorrent é embutido no sw.js do site (build gera webtorrent-sw.js).
// O pacote é carregado sob demanda (import dinâmico): quem não usa torrent nunca baixa essa biblioteca.

export type P2PStats = {
  phase: 'lib' | 'sw' | 'metadata' | 'buffering';
  numPeers: number;
  downloadSpeed: number; // bytes/s
  uploadSpeed: number;   // bytes/s
  progress: number;      // 0..1
  ready: boolean;        // metadados e armazenamento prontos
  elapsed: number;       // ms desde que começou a conectar
};
export type EngineFile = { index: number; name: string; path: string; length: number };
export type EngineRef = { hash: string; magnet: string; name?: string };
export type EnginePick = { index?: number; fileIdx?: number; name?: string };

/** Trackers WebSocket públicos (os únicos que o navegador consegue usar). Podem sair do ar; o magnet também pode trazer os seus. */
export const WSS_TRACKERS = [
  'wss://tracker.webtorrent.dev',
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.files.fm:7073/announce',
];

// ---------- tipos mínimos da biblioteca (não dependemos dos tipos do pacote) ----------
type Listener = (...a: unknown[]) => void;
interface WTFile { name: string; path: string; length: number; streamURL: string; select(priority?: number): void; deselect(): void }
interface WTTorrent {
  infoHash: string; magnetURI: string; name: string; files: WTFile[];
  numPeers: number; downloadSpeed: number; uploadSpeed: number; progress: number; ready: boolean;
  destroy(opts?: { destroyStore?: boolean }, cb?: () => void): void;
  on(ev: string, fn: Listener): unknown;
}
interface WTClient {
  add(id: string | Uint8Array, opts?: Record<string, unknown>, cb?: (t: WTTorrent) => void): WTTorrent;
  createServer(opts: { controller: ServiceWorkerRegistration }): unknown;
  destroy(cb?: (err?: unknown) => void): void;
  on(ev: string, fn: Listener): unknown;
}
type WTCtor = new (opts?: Record<string, unknown>) => WTClient;

const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Torrent:\s*/, '');
const fail = (m: string): Error => new Error('Torrent: ' + m);

// ---------- carregamento sob demanda ----------
let libP: Promise<WTCtor> | undefined;
function loadLib(): Promise<WTCtor> {
  if (!libP) {
    libP = import('webtorrent-browser').then(m => {
      const C = (m as { default?: unknown }).default ?? m;
      if (typeof C !== 'function') throw fail('o pacote webtorrent não está instalado neste build (rode npm install e publique de novo).');
      return C as WTCtor;
    }).catch((e: unknown) => { libP = undefined; throw e instanceof Error && e.message.startsWith('Torrent:') ? e : fail('não consegui carregar o motor P2P (' + msgOf(e) + ').'); });
  }
  return libP;
}

/** O motor do navegador precisa de Service Worker e de https/localhost. */
export function engineSupported(): { ok: boolean; reason: string } {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return { ok: false, reason: 'este navegador não tem Service Worker.' };
  if (!window.isSecureContext) return { ok: false, reason: 'precisa de https:// ou localhost.' };
  if (import.meta.env.DEV) return { ok: false, reason: 'no modo de desenvolvimento (npm run dev) o Service Worker fica desligado. Use o site publicado ou npm run build && npm run preview.' };
  return { ok: true, reason: '' };
}

// ---------- sessão: um torrent por vez ----------
type Session = {
  client: WTClient; hash: string; t0: number; phase: P2PStats['phase'];
  server: boolean; torrent?: WTTorrent; ready?: Promise<WTTorrent>;
  stats?: (s: P2PStats) => void; timer?: number;
};
let sess: Session | undefined;
let killTimer: number | undefined;

function emit(s: Session): void {
  const t = s.torrent;
  s.stats?.({ phase: s.phase, numPeers: t?.numPeers ?? 0, downloadSpeed: t?.downloadSpeed ?? 0, uploadSpeed: t?.uploadSpeed ?? 0, progress: t?.progress ?? 0, ready: !!t?.ready, elapsed: Date.now() - s.t0 });
}

async function destroyNow(): Promise<void> {
  window.clearTimeout(killTimer); killTimer = undefined;
  const s = sess; sess = undefined;
  if (!s) return;
  window.clearInterval(s.timer);
  try { s.torrent?.destroy({ destroyStore: true }); } catch { /* já destruído */ }
  await new Promise<void>(res => {
    const t = window.setTimeout(res, 2000);
    try { s.client.destroy(() => { window.clearTimeout(t); res(); }); } catch { window.clearTimeout(t); res(); }
  });
}

/** Libera o torrent (e a memória/armazenamento dele) logo depois de fechar o player. O atraso evita recomeçar do zero se a mesma fonte for reaberta em seguida. */
export function releaseTorrent(delay = 4000): void {
  window.clearTimeout(killTimer);
  killTimer = window.setTimeout(() => { void destroyNow(); }, delay);
}

async function acquire(ref: EngineRef, onStats?: (s: P2PStats) => void, ms = 60000): Promise<{ s: Session; t: WTTorrent }> {
  window.clearTimeout(killTimer); killTimer = undefined;
  if (sess && sess.hash === ref.hash && sess.ready) { // mesma fonte já em andamento: reaproveita
    if (onStats) sess.stats = onStats;
    return { s: sess, t: await sess.ready };
  }
  await destroyNow();
  const t0 = Date.now();
  onStats?.({ phase: 'lib', numPeers: 0, downloadSpeed: 0, uploadSpeed: 0, progress: 0, ready: false, elapsed: 0 });
  const C = await loadLib();
  const s: Session = { client: new C({}), hash: ref.hash, t0, phase: 'metadata', server: false, stats: onStats };
  sess = s;
  s.timer = window.setInterval(() => emit(s), 1000);
  s.ready = new Promise<WTTorrent>((resolve, reject) => {
    const to = window.setTimeout(() => reject(fail(`nenhum peer WebRTC respondeu em ${Math.round(ms / 1000)} s. O navegador só conecta a peers WebRTC; torrents comuns precisam do servidor externo (Ajustes → Torrent).`)), ms);
    const done = (fn: () => void) => { window.clearTimeout(to); fn(); };
    s.client.on('error', (e: unknown) => done(() => reject(fail(msgOf(e)))));
    const t = s.client.add(ref.magnet, { announce: WSS_TRACKERS, deselect: true, destroyStoreOnDestroy: true });
    s.torrent = t;
    t.on('error', (e: unknown) => done(() => reject(fail(msgOf(e)))));
    t.on('ready', () => done(() => resolve(t)));
  });
  s.ready.catch(() => { if (sess === s) void destroyNow(); });
  emit(s);
  return { s, t: await s.ready };
}

/** Liga o servidor HTTP do WebTorrent (usa o Service Worker do site). */
async function ensureServer(s: Session): Promise<void> {
  if (s.server) return;
  const sup = engineSupported();
  if (!sup.ok) throw fail(sup.reason);
  s.phase = 'sw'; emit(s);
  const head = await fetch(new URL('webtorrent-sw.js', document.baseURI).href, { method: 'HEAD', cache: 'no-store' }).catch(() => undefined);
  if (!head || !head.ok || !/javascript/i.test(head.headers.get('content-type') || ''))
    throw fail('o Service Worker do WebTorrent não está neste build (arquivo webtorrent-sw.js ausente). Confirme que o pacote webtorrent foi instalado no deploy.');
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, rej) => window.setTimeout(() => rej(fail('o Service Worker do site ainda não está ativo. Recarregue a página e tente de novo.')), 8000)),
  ]);
  if (!navigator.serviceWorker.controller) await new Promise<void>(res => { navigator.serviceWorker.addEventListener('controllerchange', () => res(), { once: true }); window.setTimeout(res, 3000); });
  s.client.createServer({ controller: reg });
  s.server = true;
}

// ---------- arquivos ----------
const VIDEO = /\.(mp4|m4v|webm|mkv|mov|avi|ogv)$/i;
const mapFiles = (t: WTTorrent): EngineFile[] => t.files.map((f, index) => ({ index, name: f.name, path: f.path, length: f.length }));

/** Escolhe o arquivo: pelo nome (se único), pelo índice, ou o maior vídeo. */
export function chooseFile(files: EngineFile[], pick: EnginePick = {}): number {
  if (pick.name) { const m = files.filter(f => f.name === pick.name); if (m.length === 1) return m[0].index; }
  if (pick.index !== undefined && files[pick.index]) return pick.index;
  if (pick.fileIdx !== undefined && files[pick.fileIdx] && VIDEO.test(files[pick.fileIdx].name)) return pick.fileIdx;
  const big = files.filter(f => VIDEO.test(f.name)).sort((a, b) => b.length - a.length)[0];
  return big ? big.index : -1;
}

/** Avisos sobre o que o navegador provavelmente não toca (lidos do nome do arquivo). */
export function codecWarnings(name: string): string[] {
  const w: string[] = [];
  if (/\.mkv$/i.test(name)) w.push('Arquivo .mkv: o Chrome e o Edge costumam tocar, o Safari e o Firefox não.');
  if (/\b(dts(-?hd)?|true-?hd|atmos|e-?ac-?3|ac-?3|dd\+?[ .]?[257][ .][01])\b/i.test(name)) w.push('O áudio parece AC3/DTS/Atmos: o navegador pode tocar sem som.');
  if (/\b(x265|h[ .]?265|hevc)\b/i.test(name)) w.push('O vídeo parece HEVC/H.265: o navegador pode ficar sem imagem.');
  return w;
}

/** Entra no torrent, espera os metadados e devolve a lista de arquivos (a conexão fica aberta para o player reaproveitar). */
export async function listFiles(ref: EngineRef, onStats?: (s: P2PStats) => void): Promise<EngineFile[]> {
  const { t } = await acquire(ref, onStats);
  return mapFiles(t);
}

/** Prepara o streaming de um arquivo e devolve o endereço para o <video>. */
export async function streamFile(ref: EngineRef, pick: EnginePick, onStats?: (s: P2PStats) => void): Promise<{ url: string; file: EngineFile; warnings: string[] }> {
  const { s, t } = await acquire(ref, onStats);
  const files = mapFiles(t);
  const i = chooseFile(files, pick);
  if (i < 0) throw fail('esse torrent não tem arquivo de vídeo.');
  await ensureServer(s);
  t.files.forEach(x => x.deselect());
  t.files[i].select(); // baixa só o arquivo escolhido
  s.phase = 'buffering'; emit(s);
  return { url: t.files[i].streamURL, file: files[i], warnings: codecWarnings(files[i].name) };
}

/** Lê um arquivo .torrent e devolve o magnet dele (para guardar na lista). */
export async function torrentFromFile(file: File): Promise<{ hash: string; magnet: string; name: string }> {
  const C = await loadLib();
  const client = new C({});
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return await new Promise<{ hash: string; magnet: string; name: string }>((resolve, reject) => {
      const to = window.setTimeout(() => reject(fail('não consegui ler esse arquivo .torrent.')), 10000);
      client.on('error', (e: unknown) => { window.clearTimeout(to); reject(fail(msgOf(e))); });
      const t = client.add(bytes, { announce: [], deselect: true });
      t.on('metadata', () => { window.clearTimeout(to); resolve({ hash: t.infoHash, magnet: t.magnetURI, name: t.name }); });
    });
  } finally { try { client.destroy(); } catch { /* ignora */ } }
}

// ---------- texto da sobreposição ----------
const speed = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB/s' : Math.round(n / 1e3) + ' KB/s');
export function p2pLabel(s: P2PStats): string {
  const base = `${s.numPeers} ${s.numPeers === 1 ? 'peer' : 'peers'} • ${speed(s.downloadSpeed)}`;
  if (s.phase === 'lib') return 'Carregando o motor P2P…';
  if (s.phase === 'sw') return 'Preparando o player P2P…';
  if (s.phase === 'metadata') return `Conectando aos peers… (${base})`;
  return `Enchendo o buffer… (${base} • ${Math.round(s.progress * 100)}%)`;
}
