// Addons no protocolo Stremio (o mesmo que o Saimo usa): manifest.json, catalog, meta e stream.
// Toca fontes HTTP diretas. Fontes de torrent (infoHash) só aparecem se o usuário ligar o motor de torrent próprio; Debrid não é suportado.
import type { Addon, AddonCatalog, Episode, Source, Title } from './types';
import { getState, setAddons } from './store';
import { hasTmdbKey, imdbFromTmdb, tmdbIdOf } from './meta';
import { hash, letterOf, normalize, noYear } from './util';
import { netFetch } from './net';
import { magnetFrom, torrentOn, torrentSource } from './torrent';
import { kvGet, kvSet } from './db';

const JS_REPO = 'Este endereço é de um repositório de scripts, não de um addon Stremio. Informe a URL de um addon (/manifest.json).';

export function normalizeAddonUrl(raw: string): { base: string; query: string } | null {
  let u = raw.trim().replace(/^stremio:\/\//i, 'https://');
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const x = new URL(u);
    let path = x.pathname.replace(/\/manifest\.json$/i, '').replace(/\/+$/, '');
    return { base: x.origin + path, query: x.search };
  } catch { return null; }
}
const endpoint = (a: Pick<Addon, 'url'>, path: string) => {
  const [base, query = ''] = a.url.split('?');
  return base.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '') + (query ? '?' + query : '');
};
async function getJson<T>(url: string, ms = 12000): Promise<T> {
  const ctl = new AbortController(); const t = window.setTimeout(() => ctl.abort(), ms);
  try {
    const r = await netFetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json() as T;
  } finally { window.clearTimeout(t); }
}

export async function fetchManifest(raw: string): Promise<Addon> {
  const n = normalizeAddonUrl(raw);
  if (!n) throw new Error('Endereço inválido.');
  const url = n.base + (n.query ? n.query : '');
  let m: any;
  try { m = await getJson<any>(n.base + '/manifest.json' + n.query); }
  catch (e) { throw new Error(/\.(js|json)$/i.test(n.base) ? JS_REPO : `Não consegui ler o manifest (${(e as Error).message}).`); }
  if (!m || typeof m !== 'object' || !Array.isArray(m.resources)) throw new Error(JS_REPO);
  const resources = m.resources.map((r: any) => (typeof r === 'string' ? r : r?.name)).filter(Boolean) as string[];
  const types = (m.types || []) as string[];
  const catalogs: AddonCatalog[] = (m.catalogs || []).map((c: any) => {
    const extra: any[] = c.extra || (c.extraSupported || []).map((n: string) => ({ name: n }));
    const req = extra.some(e => e.isRequired && e.name !== 'skip');
    return { type: c.type, id: c.id, name: c.name || c.id, search: extra.some(e => e.name === 'search'), needsExtra: req };
  });
  const prefixes = m.idPrefixes || m.resources.flatMap((r: any) => (typeof r === 'object' ? r.idPrefixes || [] : []));
  return {
    id: hash(url), url, name: m.name || new URL(n.base).hostname, version: m.version, description: m.description,
    logo: m.logo, types, resources, idPrefixes: prefixes.length ? prefixes : undefined, catalogs, enabled: true,
  };
}
export async function installAddon(raw: string): Promise<Addon> {
  const a = await fetchManifest(raw);
  const cur = getState().addons;
  setAddons([...cur.filter(x => x.id !== a.id), a]);
  return a;
}
export const removeAddon = (id: string) => setAddons(getState().addons.filter(a => a.id !== id));
export const toggleAddon = (id: string) => setAddons(getState().addons.map(a => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
export async function refreshAddons(): Promise<number> {
  let n = 0; const next: Addon[] = [];
  for (const a of getState().addons) {
    try { const f = await fetchManifest(a.url); next.push({ ...f, enabled: a.enabled }); n++; } catch { next.push(a); }
  }
  setAddons(next); return n;
}

// ---------- IMDb id ----------
const imdbCache = new Map<string, string>();
let loaded = false;
async function loadImdb() { if (loaded) return; loaded = true; try { const o = await kvGet<Record<string, string>>('imdb1'); if (o) for (const k in o) imdbCache.set(k, o[k]); } catch { /* sem cache */ } }
const saveImdb = () => { void kvSet('imdb1', Object.fromEntries(imdbCache)).catch(() => undefined); };

export async function imdbOf(t: Title): Promise<string> {
  if (t.imdb) return t.imdb;
  if (t.addon && /^tt\d+/.test(t.addon.id)) return t.addon.id.split(':')[0];
  await loadImdb();
  const key = `${t.kind}|${normalize(noYear(t.title))}|${t.year || ''}`;
  const hit = imdbCache.get(key); if (hit !== undefined) return hit;
  let id = '';
  try {
    if (hasTmdbKey()) { const tm = await tmdbIdOf(t); if (tm) id = await imdbFromTmdb(tm, t.kind === 's'); }
    if (!id) {
      const q = encodeURIComponent(noYear(t.title));
      const r = await getJson<{ metas?: any[] }>(`https://v3-cinemeta.strem.io/catalog/${t.kind === 's' ? 'series' : 'movie'}/top/search=${q}.json`, 8000);
      const want = normalize(noYear(t.title));
      const list = r.metas || [];
      const m = list.find(x => normalize(x.name || '') === want && (!t.year || String(x.releaseInfo || x.year || '').startsWith(String(t.year)))) || list.find(x => normalize(x.name || '') === want);
      id = m?.imdb_id || m?.id || '';
    }
  } catch { return ''; }
  imdbCache.set(key, id); saveImdb();
  return id;
}

// ---------- fontes ----------
function toSource(a: Addon, st: any): Source | null {
  const hints = st.behaviorHints || {};
  if (!st.url && typeof st.infoHash === 'string' && /^[0-9a-f]{40}$/i.test(st.infoHash)) {
    if (!torrentOn()) return null; // sem o motor de torrent ligado, essas fontes nem aparecem
    const hash = st.infoHash.toLowerCase();
    const trackers = (Array.isArray(st.sources) ? st.sources : []).filter((x: unknown): x is string => typeof x === 'string' && x.startsWith('tracker:')).map((x: string) => x.slice(8));
    const lines = String(st.title || st.description || '').split('\n').map((x: string) => x.trim()).filter(Boolean);
    const name = String(hints.filename || lines[0] || '').slice(0, 120);
    const q = String(st.name || '').replace(/\s+/g, ' ').trim();
    return torrentSource({ hash, magnet: magnetFrom(hash, name, trackers), name, fileIdx: typeof st.fileIdx === 'number' ? st.fileIdx : undefined },
      `🧲 ${a.name}${q && q !== a.name ? ' · ' + q : ''}`.slice(0, 60), lines.slice(0, 2).join(' · ').slice(0, 110));
  }
  if (!st.url || typeof st.url !== 'string' || !/^https?:\/\//i.test(st.url)) return null; // torrent, YouTube, externos: fora
  if (hints.notWebReady && hints.proxyHeaders) return null;
  const lines = String(st.title || st.description || '').split('\n').map(x => x.trim()).filter(Boolean);
  const label = (st.name ? String(st.name).replace(/\s+/g, ' ').trim() : a.name);
  return { url: st.url, tag: 'addon', label: `${a.name}${label && label !== a.name ? ' · ' + label : ''}`.slice(0, 60), detail: lines.slice(0, 2).join(' · ').slice(0, 110) };
}
const supports = (a: Addon, res: string, type: string, id: string) =>
  a.enabled && a.resources.includes(res) && (!a.types.length || a.types.includes(type)) && (!a.idPrefixes || a.idPrefixes.some(p => id.startsWith(p)));

export async function addonStreams(t: Title, ep?: { season: number; episode: number; id?: string }): Promise<Source[]> {
  const addons = getState().addons.filter(a => a.enabled);
  if (!addons.length) return [];
  const type = t.kind === 's' ? 'series' : 'movie';
  let base = t.addon?.id || '';
  if (!base) base = await imdbOf(t);
  if (!base) return [];
  const id = type === 'series' ? (ep?.id || `${base.split(':')[0]}:${ep?.season ?? 1}:${ep?.episode ?? 1}`) : base;
  const out: Source[] = [];
  await Promise.all(addons.filter(a => supports(a, 'stream', type, id)).map(async a => {
    try {
      const r = await getJson<{ streams?: any[] }>(endpoint(a, `stream/${type}/${encodeURIComponent(id)}.json`));
      for (const st of r.streams || []) { const s = toSource(a, st); if (s && !out.some(x => x.url === s.url)) out.push(s); }
    } catch { /* addon fora do ar */ }
  }));
  return [...out.filter(x => !x.torrent), ...out.filter(x => x.torrent)]; // torrents por último: demoram mais para começar
}

// ---------- catálogos ----------
const toTitle = (a: Addon, type: string, m: any): Title | null => {
  const name = m.name || m.title; if (!name || !m.id) return null;
  const kind = type === 'movie' ? 'f' : 's';
  const g: string[] = (m.genres || m.genre || []).filter((x: unknown) => typeof x === 'string');
  return {
    id: `addon|${a.id}|${m.id}`, kind, title: String(name), letter: letterOf(String(name)), year: m.year ? String(m.year).slice(0, 4) : (m.releaseInfo ? String(m.releaseInfo).slice(0, 4) : undefined),
    poster: m.poster, backdrop: m.background, genres: g, rating: m.imdbRating ? parseFloat(m.imdbRating) : undefined,
    overview: m.description, origin: 'list', addon: { addonId: a.id, type, id: String(m.id) }, imdb: /^tt\d+$/.test(m.id) ? m.id : undefined,
  };
};
export async function addonCatalog(a: Addon, c: AddonCatalog, search = '', skip = 0): Promise<Title[]> {
  const extra = [search ? `search=${encodeURIComponent(search)}` : '', skip ? `skip=${skip}` : ''].filter(Boolean).join('&');
  const r = await getJson<{ metas?: any[] }>(endpoint(a, `catalog/${c.type}/${encodeURIComponent(c.id)}${extra ? '/' + extra : ''}.json`));
  return (r.metas || []).map(m => toTitle(a, c.type, m)).filter((x): x is Title => !!x);
}
export const catalogsOf = (a: Addon) => (a.enabled && a.resources.includes('catalog') ? a.catalogs.filter(c => !c.needsExtra && (c.type === 'movie' || c.type === 'series')) : []);

/** Episódios de uma série de addon (campo videos do meta). Fontes chegam depois, via addonStreams. */
export async function addonEpisodes(t: Title): Promise<Episode[]> {
  const ref = t.addon; if (!ref) return [];
  const a = getState().addons.find(x => x.id === ref.addonId); if (!a) return [];
  const r = await getJson<{ meta?: any }>(endpoint(a, `meta/series/${encodeURIComponent(ref.id)}.json`));
  const vids: any[] = r.meta?.videos || [];
  return vids.filter(v => v.season !== undefined && v.episode !== undefined && v.season >= 0)
    .map(v => ({ season: +v.season, episode: +v.episode, title: v.title || v.name, sources: [], id: v.id } as Episode & { id?: string }))
    .sort((x, y) => x.season - y.season || x.episode - y.episode);
}

// ---------- legendas dos addons (recurso "subtitles" do Stremio) ----------
export type ExtSub = { id: string; label: string; url: string };
const LANG: Record<string, string> = { por: 'Português', pob: 'Português (BR)', pt: 'Português', 'pt-br': 'Português (BR)', eng: 'Inglês', en: 'Inglês', spa: 'Espanhol', es: 'Espanhol', fre: 'Francês', fra: 'Francês', ita: 'Italiano', ger: 'Alemão', deu: 'Alemão', jpn: 'Japonês' };
export async function addonSubtitles(t: Title, ep?: { season: number; episode: number; id?: string }): Promise<ExtSub[]> {
  const addons = getState().addons.filter(a => a.enabled && a.resources.includes('subtitles'));
  if (!addons.length) return [];
  const type = t.kind === 's' ? 'series' : 'movie';
  const base = t.addon?.id?.split(':')[0] || await imdbOf(t);
  if (!base) return [];
  const id = type === 'series' ? (ep?.id || `${base}:${ep?.season ?? 1}:${ep?.episode ?? 1}`) : base;
  const out: ExtSub[] = [];
  await Promise.all(addons.map(async a => {
    try {
      const r = await getJson<{ subtitles?: any[] }>(endpoint(a, `subtitles/${type}/${encodeURIComponent(id)}.json`));
      for (const x of r.subtitles || []) {
        if (!x.url || typeof x.url !== 'string') continue;
        const lang = String(x.lang || '').toLowerCase();
        out.push({ id: `${a.id}|${x.id || x.url}`, label: `${LANG[lang] || x.lang || 'Legenda'} · ${a.name}`, url: x.url });
      }
    } catch { /* addon fora do ar */ }
  }));
  const rank = (l: string) => (/Português/.test(l) ? 0 : /Inglês/.test(l) ? 1 : 2);
  return out.sort((a, b) => rank(a.label) - rank(b.label)).slice(0, 24);
}

/** SRT → WebVTT */
export function srtToVtt(txt: string): string {
  const t = txt.replace(/^\uFEFF/, '').replace(/\r/g, '');
  if (/^WEBVTT/.test(t)) return t;
  return 'WEBVTT\n\n' + t.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
}
