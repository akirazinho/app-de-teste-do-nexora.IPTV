// Torrent: dois motores, escolhidos em Ajustes → Torrent.
//  • navegador: WebTorrent dentro da página (torrentEngine.ts) — só enxerga peers WebRTC.
//  • servidor: um TorrServer que o PRÓPRIO usuário roda (PC, servidor, Docker) e que serve o vídeo por HTTP.
// O endereço do servidor e a lista de torrents ficam só neste navegador.
import { getState } from './store';
import type { Episode, Source, TorrentRef } from './types';
import * as engine from './torrentEngine';
import type { P2PStats } from './torrentEngine';

export type TFile = { id: number; path: string; length: number };

export const torrentOn = () => getState().prefs.torrentOn;
export const engineBase = () => getState().prefs.torrentUrl.trim().replace(/\/+$/, '');

// ---------- magnet / infohash ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32ToHex(s: string): string {
  let bits = '';
  for (const c of s.toUpperCase()) { const i = B32.indexOf(c); if (i < 0) return ''; bits += i.toString(2).padStart(5, '0'); }
  let hex = '';
  for (let i = 0; i + 4 <= bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex.slice(0, 40);
}
const toHash = (h: string): string => (/^[0-9a-f]{40}$/i.test(h) ? h.toLowerCase() : /^[A-Z2-7]{32}$/i.test(h) ? b32ToHex(h) : '');

/** Aceita magnet:?xt=urn:btih:… ou só o infohash (40 hex ou 32 base32). */
export function parseTorrentLink(raw: string): { hash: string; magnet: string; name: string } | null {
  const t = raw.trim();
  if (/^magnet:\?/i.test(t)) {
    const m = t.match(/[?&]xt=urn:btih:([^&]+)/i);
    const hash = m ? toHash(m[1]) : '';
    if (!hash) return null;
    let name = '';
    const dn = t.match(/[?&]dn=([^&]+)/i);
    if (dn) { try { name = decodeURIComponent(dn[1].replace(/\+/g, ' ')); } catch { name = dn[1]; } }
    return { hash, magnet: t, name };
  }
  const hash = toHash(t);
  return hash ? { hash, magnet: `magnet:?xt=urn:btih:${hash}`, name: '' } : null;
}

/** Monta um magnet a partir do que os addons Stremio entregam (infoHash + trackers). */
export function magnetFrom(hash: string, name?: string, trackers: string[] = []): string {
  return `magnet:?xt=urn:btih:${hash}` + (name ? `&dn=${encodeURIComponent(name)}` : '') + trackers.slice(0, 12).map(x => `&tr=${encodeURIComponent(x)}`).join('');
}

// ---------- conversa com o motor ----------
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

async function call<T>(path: string, body?: unknown, ms = 15000, base = engineBase()): Promise<T> {
  const ctl = new AbortController(); const t = window.setTimeout(() => ctl.abort(), ms);
  try {
    // fetch direto (não passa pelo proxy do site): o motor é do próprio usuário, em localhost ou na rede dele
    const r = await fetch(base + path, body === undefined ? { cache: 'no-store', signal: ctl.signal } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: ctl.signal });
    if (!r.ok) throw new Error(`O motor respondeu ${r.status}.`);
    const txt = await r.text();
    try { return JSON.parse(txt) as T; } catch { return txt as unknown as T; }
  } finally { window.clearTimeout(t); }
}

const isLoopback = (u: string) => /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:|\/|$)/i.test(u);

/** Testa se o motor responde. Devolve uma mensagem pronta para mostrar ao usuário. */
export async function engineCheck(url: string = engineBase()): Promise<{ ok: boolean; msg: string }> {
  const base = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) return { ok: false, msg: 'Informe o endereço completo, começando com http:// ou https:// (ex.: http://127.0.0.1:8090).' };
  if (location.protocol === 'https:' && base.startsWith('http:') && !isLoopback(base))
    return { ok: false, msg: 'Este site usa https:// e o motor usa http://. O navegador bloqueia essa mistura, exceto para localhost/127.0.0.1. Use o motor no mesmo aparelho (127.0.0.1) ou coloque-o atrás de um endereço https://.' };
  try {
    let ver = '';
    try { ver = String(await call<string>('/echo', undefined, 6000, base)).trim().slice(0, 40); }
    catch { await call('/settings', { action: 'get' }, 6000, base); }
    return { ok: true, msg: `Conectado ao motor${ver && !ver.startsWith('<') ? ` (${ver})` : ''}.` };
  } catch (e) {
    const m = (e as Error).message || '';
    if (/^O motor respondeu/.test(m)) return { ok: false, msg: `${m} O endereço responde, mas não parece ser um TorrServer.` };
    return { ok: false, msg: 'Não consegui falar com o motor. Confira se o TorrServer está aberto neste endereço e, se o Chrome perguntar, permita o acesso a dispositivos da rede local. O Safari não deixa um site https:// falar com http://.' };
  }
}

type RawFile = { id?: number; path?: string; length?: number };
type RawTorrent = { hash?: string; file_stats?: RawFile[] };
const normFiles = (fs: RawFile[] | undefined): TFile[] => (Array.isArray(fs) ? fs : []).map((f, i) => ({ id: typeof f.id === 'number' ? f.id : i + 1, path: String(f.path || ''), length: Number(f.length) || 0 })).filter(f => f.path);

/** Lista os arquivos do torrent pelo motor escolhido em Ajustes. */
export async function loadFiles(magnet: string, hash: string, title: string, onStats?: (s: P2PStats) => void): Promise<TFile[]> {
  if (getState().prefs.torrentMode === 'browser') {
    const fs = await engine.listFiles({ hash, magnet, name: title }, onStats);
    return fs.map(f => ({ id: f.index, path: f.path, length: f.length }));
  }
  return loadFilesServer(magnet, hash, title);
}

/** Servidor externo: adiciona o torrent (sem gravar no banco do servidor) e espera a lista de arquivos. */
export async function loadFilesServer(magnet: string, hash: string, title: string, ms = 60000): Promise<TFile[]> {
  const first = await call<RawTorrent>('/torrents', { action: 'add', link: magnet, title, save_to_db: false }, 20000);
  let fs = normFiles(first?.file_stats);
  const t0 = Date.now();
  while (!fs.length) {
    if (Date.now() - t0 > ms) throw new Error('O torrent não respondeu a tempo (sem peers ou sem metadados). Tente de novo mais tarde.');
    await sleep(1500);
    fs = normFiles((await call<RawTorrent>('/torrents', { action: 'get', hash }, 15000))?.file_stats);
  }
  return fs;
}

export const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|webm|mov|wmv|mpg|mpeg|m2ts|ts)$/i;
const SAMPLE = /(^|[\\/._ -])sample([\\/._ -]|$)/i;

/** Só os arquivos de vídeo (sem "sample"), em ordem natural de nome. */
export function videoFiles(fs: TFile[]): TFile[] {
  const v = fs.filter(f => VIDEO_EXT.test(f.path));
  const noSample = v.filter(f => !(SAMPLE.test(f.path) && f.length < 150 * 1024 * 1024));
  return (noSample.length ? noSample : v).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }));
}

export const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
export function epOf(path: string): { season: number; episode: number } | null {
  const n = baseName(path);
  const m = n.match(/S(\d{1,2})[ ._-]*E(\d{1,3})/i) || n.match(/\b(\d{1,2})x(\d{2,3})\b/i);
  return m ? { season: +m[1], episode: +m[2] } : null;
}

export const streamUrl = (hash: string, f: TFile, base = engineBase()) =>
  `${base}/stream/${encodeURIComponent(baseName(f.path))}?link=${hash}&index=${f.id}&play`;

/** Endereço de reprodução de um torrent (chamado pelo player na hora de tocar). */
export async function resolveTorrent(t: TorrentRef): Promise<string> {
  if (!torrentOn()) throw new Error('O motor de torrent está desligado (Ajustes → Torrent).');
  const files = await loadFilesServer(t.magnet, t.hash, t.name || t.hash);
  let f: TFile | undefined;
  // o índice significa coisas diferentes no navegador e no servidor: o nome do arquivo (quando único) vale para os dois
  const byName = t.name ? files.filter(x => baseName(x.path) === t.name) : [];
  if (byName.length === 1) f = byName[0];
  else if (t.index !== undefined) f = files.find(x => x.id === t.index);
  else if (t.fileIdx !== undefined) { f = [...files].sort((a, b) => a.id - b.id)[t.fileIdx]; if (f && !VIDEO_EXT.test(f.path)) f = undefined; }
  if (!f) f = [...videoFiles(files)].sort((a, b) => b.length - a.length)[0];
  if (!f) throw new Error('Esse torrent não tem arquivo de vídeo.');
  return streamUrl(t.hash, f);
}

export const torrentSource = (ref: TorrentRef, label?: string, detail?: string): Source =>
  ({ url: `torrent:${ref.hash}:${ref.index ?? ref.fileIdx ?? 'auto'}`, tag: 'torrent', torrent: ref, label, detail });

/** Transforma os arquivos de um torrent em episódios (quando os nomes têm SxxEyy) ou em itens soltos. */
export function episodesFrom(hash: string, magnet: string, files: TFile[]): { episodes: Episode[]; series: boolean } {
  const vf = videoFiles(files);
  const parsed = vf.map(f => ({ f, e: epOf(f.path) }));
  const series = parsed.filter(x => x.e).length >= 2;
  const eps: Episode[] = parsed.map((x, i) => ({
    season: series ? (x.e?.season ?? 1) : 1,
    episode: series ? (x.e?.episode ?? i + 1) : i + 1,
    title: baseName(x.f.path).replace(VIDEO_EXT, ''),
    sources: [torrentSource({ hash, magnet, name: baseName(x.f.path), index: x.f.id }, 'Torrent')],
  }));
  eps.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return { episodes: eps, series };
}

export const fmtSize = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1e6).toFixed(0) + ' MB');

/** Se a fonte for um endereço magnet:, devolve a referência do torrent. */
export function refFromUrl(url: string): TorrentRef | undefined {
  const p = /^magnet:\?/i.test(url) ? parseTorrentLink(url) : null;
  return p ? { hash: p.hash, magnet: p.magnet, name: p.name || undefined } : undefined;
}

/** Abre um torrent para tocar: devolve o endereço do vídeo e avisos. Usa o motor escolhido (ou o servidor, se pedido). */
export async function openTorrent(t: TorrentRef, o: { onStats?: (s: P2PStats) => void; forceServer?: boolean } = {}): Promise<{ url: string; warnings: string[]; via: 'browser' | 'server' }> {
  if (!torrentOn()) throw new Error('Torrent: o motor de torrent está desligado (Ajustes → Torrent).');
  const server = o.forceServer || getState().prefs.torrentMode === 'server';
  try {
    if (!server) {
      const r = await engine.streamFile({ hash: t.hash, magnet: t.magnet, name: t.name }, { index: t.index, fileIdx: t.fileIdx, name: t.name }, o.onStats);
      return { url: r.url, warnings: r.warnings, via: 'browser' };
    }
    const url = await resolveTorrent(t);
    const name = decodeURIComponent(url.split('/stream/')[1]?.split('?')[0] || t.name || '');
    return { url, warnings: engine.codecWarnings(name), via: 'server' };
  } catch (e) {
    const m = (e as Error).message || 'falha desconhecida';
    throw new Error(m.startsWith('Torrent:') ? m : 'Torrent: ' + m);
  }
}
