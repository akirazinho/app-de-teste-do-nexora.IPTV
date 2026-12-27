import type { Meta, Title } from './types';
import { normalize, noYear } from './util';
import { cleanTitle } from './parse';
import { kvGet, kvSet } from './db';
import { getState } from './store';

const TMDB = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
/** Chave opcional embutida na hora do build (VITE_TMDB_KEY); o usuário pode trocar nos Ajustes. */
const BUILT_IN_KEY = (import.meta.env.VITE_TMDB_KEY as string | undefined) || '';
export const tmdbKey = () => (getState().tmdbKey || BUILT_IN_KEY).trim();

const GENRES: Record<number, string> = {
  28: 'Ação', 12: 'Aventura', 16: 'Animação', 35: 'Comédia', 80: 'Crime', 99: 'Documentário', 18: 'Drama', 10751: 'Família',
  14: 'Fantasia', 36: 'História', 27: 'Terror', 10402: 'Música', 9648: 'Mistério', 10749: 'Romance', 878: 'Ficção científica',
  10770: 'Cinema TV', 53: 'Suspense', 10752: 'Guerra', 37: 'Faroeste', 10759: 'Ação e aventura', 10762: 'Infantil',
  10763: 'Notícias', 10764: 'Reality', 10765: 'Ficção e fantasia', 10766: 'Novela', 10767: 'Talk show', 10768: 'Guerra e política',
};

async function getJSON<T>(url: string, headers?: Record<string, string>): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally { clearTimeout(t); }
}
function tget<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const key = tmdbKey();
  const q = new URLSearchParams({ language: 'pt-BR', ...params });
  const bearer = key.length > 40;
  if (!bearer) q.set('api_key', key);
  return getJSON<T>(`${TMDB}${path}?${q}`, bearer ? { Authorization: `Bearer ${key}` } : undefined);
}
export const img = (path: string | null | undefined, size = 'w342') => (path ? `${IMG}${size}${path}` : undefined);

/** Testa uma chave do TMDB; null = ok, senão a mensagem de erro. */
export async function testTmdbKey(key: string): Promise<string | null> {
  const q = new URLSearchParams({ language: 'pt-BR' });
  const bearer = key.length > 40;
  if (!bearer) q.set('api_key', key);
  try { await getJSON(`${TMDB}/configuration?${q}`, bearer ? { Authorization: `Bearer ${key}` } : undefined); return null; }
  catch (e) { return /401/.test((e as Error).message) ? 'Chave inválida (HTTP 401).' : `Não foi possível validar a chave: ${(e as Error).message}`; }
}

// ---------- TMDB ----------
type Hit = { id: number; title?: string; name?: string; original_title?: string; original_name?: string; overview?: string; poster_path?: string | null; backdrop_path?: string | null; release_date?: string; first_air_date?: string; vote_average?: number; vote_count?: number; genre_ids?: number[] };
const yearOf = (h: Hit) => (h.release_date || h.first_air_date || '').slice(0, 4);
/** Diferença de ano de até 1 vale (estreia em dezembro, festivais…); mais que isso é outro filme com o mesmo nome. */
const yearNear = (a: string, b: string) => !a || !b || Math.abs(Number(a) - Number(b)) <= 1;
/**
 * Escolhe o resultado do TMDB. Só aceita o nome igual (ou parecido, quando o ano bate) e nunca um filme de outro ano:
 * sem isso, "Carrie" ou "Duna" traziam a capa de outro filme com o mesmo nome.
 */
function pickBest(hits: Hit[], title: string, year: string, anim = false, notAnim = false): Hit | undefined {
  const n = normalize(title);
  const rated = hits.map(h => {
    const names = [h.title, h.name, h.original_title, h.original_name].filter(Boolean).map(x => normalize(x as string));
    const exact = names.includes(n);
    const near = !exact && names.some(x => x.includes(n) || n.includes(x));
    const hy = yearOf(h);
    let s = exact ? 10 : near ? 4 : 0;
    if (year && hy === year) s += 5;
    if (h.poster_path) s += 1;
    const isAnim = (h.genre_ids || []).includes(16);
    if (anim && isAnim) s += 8;            // catálogo diz que é anime/animação: prefere o desenho, não o live action
    if (anim && !isAnim) s -= 3;
    if (notAnim && isAnim) s -= 2;
    const ok = (exact || (near && !!year && hy === year)) && (!year || yearNear(year, hy));
    return { h, s, ok };
  }).filter(x => x.ok);
  return rated.sort((a, b) => b.s - a.s)[0]?.h;
}

async function tmdbById(id: number, tv: boolean): Promise<Meta> {
  const d = await tget<any>(`/${tv ? 'tv' : 'movie'}/${id}`, { append_to_response: tv ? 'credits,videos,content_ratings' : 'credits,videos,release_dates', include_video_language: 'pt,en,null' });
  let vids: any[] = d.videos?.results || [];
  if (!vids.some(v => v.site === 'YouTube')) {
    // Sem vídeos nesses idiomas: tenta qualquer idioma
    try { vids = (await tget<any>(`/${tv ? 'tv' : 'movie'}/${id}/videos`, { include_video_language: 'pt,en,es,fr,de,it,ja,null' })).results || []; } catch { /* sem trailer */ }
  }
  const pontos = (v: any) => (v.site === 'YouTube' ? 100 : 0) + (v.type === 'Trailer' ? 40 : v.type === 'Teaser' ? 15 : 0) + (v.iso_639_1 === 'pt' ? 20 : v.iso_639_1 === 'en' ? 10 : 0) + (v.official ? 5 : 0);
  const vid = [...vids].filter(v => v.site === 'YouTube').sort((a, b) => pontos(b) - pontos(a))[0];
  let cert = '';
  if (tv) cert = (d.content_ratings?.results || []).find((r: any) => r.iso_3166_1 === 'BR')?.rating || '';
  else {
    const br = (d.release_dates?.results || []).find((r: any) => r.iso_3166_1 === 'BR');
    cert = br?.release_dates?.map((x: any) => x.certification).find(Boolean) || '';
  }
  const crew: any[] = d.credits?.crew || [];
  return {
    source: 'tmdb', tmdbId: id,
    poster: img(d.poster_path, 'w500'), backdrop: img(d.backdrop_path, 'w1280'),
    overview: d.overview || undefined, tagline: d.tagline || undefined,
    rating: d.vote_count ? Math.round((d.vote_average || 0) * 10) / 10 : undefined,
    year: (d.release_date || d.first_air_date || '').slice(0, 4) || undefined,
    genres: (d.genres || []).map((g: any) => g.name),
    runtime: d.runtime || d.episode_run_time?.[0] || undefined,
    cast: (d.credits?.cast || []).slice(0, 12).map((c: any) => ({ id: c.id, name: c.name, character: c.character })),
    director: tv ? undefined : crew.filter(c => c.job === 'Director').map(c => c.name).join(', ') || undefined,
    creators: tv ? (d.created_by || []).map((c: any) => c.name).join(', ') || undefined : undefined,
    seasons: d.number_of_seasons || undefined,
    status: tv ? ({ 'Returning Series': 'Em exibição', 'In Production': 'Em produção', Ended: 'Finalizada', Canceled: 'Cancelada' } as Record<string, string>)[d.status] || d.status : undefined,
    certification: cert || undefined,
    country: (d.production_countries?.[0]?.name || d.origin_country?.[0]) || undefined,
    trailer: vid ? `https://www.youtube.com/watch?v=${vid.key}` : undefined,
  };
}

/** Título que já tem id do TMDB (ficha): busca direto pelo id, sem adivinhar pelo nome. */
async function tmdbPoster(id: number, tv: boolean): Promise<Meta> {
  const d = await tget<any>(`/${tv ? 'tv' : 'movie'}/${id}`);
  return { source: 'tmdb', tmdbId: id, poster: img(d.poster_path, 'w500'), backdrop: img(d.backdrop_path, 'w1280'), overview: d.overview || undefined, year: (d.release_date || d.first_air_date || '').slice(0, 4) || undefined, genres: (d.genres || []).map((g: any) => g.name) };
}

async function tmdbSearch(t: Title): Promise<Meta> {
  const c = cleanTitle(t.title);
  const y = t.year || c.year;
  const tv = t.kind === 's';
  const params: Record<string, string> = { query: noYear(c.title), include_adult: 'false' };
  if (y) params[tv ? 'first_air_date_year' : 'year'] = y;
  let res = await tget<{ results: Hit[] }>(tv ? '/search/tv' : '/search/movie', params);
  if (!res.results.length && y) { delete params[tv ? 'first_air_date_year' : 'year']; res = await tget<{ results: Hit[] }>(tv ? '/search/tv' : '/search/movie', params); }
  const anim = [...(t.genres || []), ...(t.cats || [])].some(g => /anim[ea]|desenho|animação|animacao/i.test(g)) || /anime/i.test(t.country || '');
  const h = pickBest(res.results, c.title, y, anim, !anim && (t.genres || []).length > 0);
  if (!h) return { none: true };
  return {
    source: 'tmdb', tmdbId: h.id, poster: img(h.poster_path, 'w500'), backdrop: img(h.backdrop_path, 'w1280'), overview: h.overview || undefined,
    rating: h.vote_count ? Math.round((h.vote_average || 0) * 10) / 10 : undefined, year: (h.release_date || h.first_air_date || '').slice(0, 4) || undefined,
    genres: (h.genre_ids || []).map(g => GENRES[g]).filter(Boolean),
  };
}

// ---------- reservas (sem chave do TMDB) ----------
async function itunes(t: Title): Promise<Meta> {
  const c = cleanTitle(t.title);
  const r = await getJSON<{ results: any[] }>(`https://itunes.apple.com/search?${new URLSearchParams({ term: c.title, media: 'movie', entity: 'movie', country: 'BR', limit: '5' })}`);
  const n = normalize(c.title);
  const list = r.results.filter(x => x.trackName);
  // só o filme de mesmo nome e (quando se sabe) do mesmo ano; sem ano, só se houver um único com esse nome
  const y = t.year || c.year;
  const same = list.filter(x => normalize(x.trackName) === n);
  // título com "[id]" = há outro filme de mesmo nome no catálogo: sem ano (ou id do TMDB) não dá para saber qual capa é
  if (t.raw && !y) return { none: true };
  const h = y ? same.find(x => yearNear(y, (x.releaseDate || '').slice(0, 4)) && (x.releaseDate || '').slice(0, 4) !== '') : same.length === 1 ? same[0] : undefined;
  if (!h) return { none: true };
  return {
    source: 'itunes', poster: h.artworkUrl100 ? String(h.artworkUrl100).replace(/\/\d+x\d+bb/, '/400x600bb') : undefined,
    overview: h.longDescription || h.shortDescription || undefined, year: (h.releaseDate || '').slice(0, 4) || undefined,
    genres: h.primaryGenreName ? [h.primaryGenreName] : undefined, runtime: h.trackTimeMillis ? Math.round(h.trackTimeMillis / 60000) : undefined, director: h.artistName || undefined,
  };
}
const stripHtml = (s?: string | null) => (s ? s.replace(/<[^>]+>/g, '').trim() : undefined);
async function tvmaze(t: Title): Promise<Meta> {
  const c = cleanTitle(t.title);
  const r = await getJSON<{ show: any }[]>(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(c.title)}`);
  const y = t.year || c.year;
  const n = normalize(c.title);
  const same = r.filter(x => normalize(x.show.name || '') === n || normalize(x.show.name || '') === normalize(noYear(c.title)));
  if (t.raw && !y) return { none: true };
  const h = y ? same.find(x => yearNear(y, (x.show.premiered || '').slice(0, 4)) && !!x.show.premiered) : same.length === 1 ? same[0] : same.find(x => x === r[0]);
  if (!h) return { none: true };
  const s = h.show;
  return {
    source: 'tvmaze', poster: s.image?.original || s.image?.medium || undefined, overview: stripHtml(s.summary), rating: s.rating?.average || undefined,
    year: (s.premiered || '').slice(0, 4) || undefined, genres: s.genres?.length ? s.genres : undefined, runtime: s.runtime || s.averageRuntime || undefined,
    status: s.status === 'Running' ? 'Em exibição' : s.status === 'Ended' ? 'Finalizada' : undefined,
  };
}

// ---------- cache e fila ----------
const cache = new Map<string, Meta>();
const pending = new Map<string, Promise<Meta>>();
let loaded: Promise<void> | null = null;
let saveTimer: number | undefined;
const cacheKey = (t: Title) => `${tmdbKey() ? 't' : 'f'}|${t.kind}|${t.tmdbId || normalize(noYear(t.title))}|${t.year || ''}`;
function ensureLoaded() {
  // v3: as capas guardadas pela versão anterior podiam ser de outro filme com o mesmo nome; recomeça do zero
  if (!loaded) void kvSet('meta2', {});
  if (!loaded) loaded = kvGet<Record<string, Meta>>('meta3').then(o => { if (o) for (const [k, v] of Object.entries(o)) if (!cache.has(k)) cache.set(k, v); });
  return loaded;
}
function scheduleSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { void kvSet('meta3', Object.fromEntries([...cache].slice(-1500))); }, 1500);
}
export const clearMetaCache = () => { cache.clear(); void kvSet('meta3', {}); };

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 4) await new Promise<void>(r => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}

/** Capa quando o título não tem ficha própria (listas M3U): consulta TMDB/iTunes/TVMaze aos poucos. */
export const cachedCover = (t: Title) => cache.get(cacheKey(t));
export async function getCover(t: Title): Promise<Meta> {
  await ensureLoaded();
  const k = cacheKey(t);
  const hit = cache.get(k);
  if (hit) return hit;
  const run = pending.get(k);
  if (run) return run;
  const p = slot(async () => {
    let m: Meta;
    try { m = tmdbKey() ? (t.tmdbId ? await tmdbPoster(t.tmdbId, t.kind === 's') : await tmdbSearch(t)) : t.kind === 's' ? await tvmaze(t) : await itunes(t); } catch { return { none: true } as Meta; }
    cache.set(k, m); scheduleSave();
    return m;
  }).finally(() => pending.delete(k));
  pending.set(k, p);
  return p;
}

/** Detalhes completos para a tela do título. */
export async function getDetails(t: Title): Promise<Meta> {
  await ensureLoaded();
  const k = 'd2|' + cacheKey(t);
  const hit = cache.get(k);
  if (hit) return hit;
  let m: Meta = { none: true };
  try {
    if (tmdbKey()) {
      let id = t.tmdbId;
      if (!id) id = (await getCover(t)).tmdbId;
      m = id ? await tmdbById(id, t.kind === 's') : { none: true };
    } else if (t.kind === 's') m = await tvmaze(t);
    else m = await itunes(t);
  } catch { /* sem rede: mostra o que já tem */ }
  if (!m.none) { cache.set(k, m); scheduleSave(); }
  return m;
}

/** Filmografia de uma pessoa (TMDB): títulos para cruzar com o acervo. Precisa de chave. */
export async function personCredits(personId: number): Promise<{ title: string; tv: boolean; year: string }[]> {
  if (!tmdbKey()) return [];
  const j = await tget<{ cast?: any[]; crew?: any[] }>(`/person/${personId}/combined_credits`);
  const all = [...(j.cast || []), ...(j.crew || [])].sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  const seen = new Set<string>(), out: { title: string; tv: boolean; year: string }[] = [];
  for (const c of all) {
    const title = c.title || c.name;
    if (!title) continue;
    const k = `${c.media_type}|${title}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ title, tv: c.media_type === 'tv', year: (c.release_date || c.first_air_date || '').slice(0, 4) });
    if (out.length >= 300) break;
  }
  return out;
}
export async function searchPerson(name: string): Promise<number | undefined> {
  if (!tmdbKey()) return undefined;
  const j = await tget<{ results: { id: number }[] }>('/search/person', { query: name, include_adult: 'false' });
  return j.results[0]?.id;
}

/** IMDb id de um título (TMDB, quando há chave). */
export async function imdbFromTmdb(id: number, tv: boolean): Promise<string> {
  try { const d = await tget<any>(`/${tv ? 'tv' : 'movie'}/${id}/external_ids`); return d.imdb_id || ''; } catch { return ''; }
}
export { tmdbKey as hasTmdbKey };
export async function tmdbIdOf(t: Title): Promise<number | undefined> { return t.tmdbId || (await getCover(t)).tmdbId; }
