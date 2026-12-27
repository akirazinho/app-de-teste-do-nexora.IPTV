import { netFetch } from './net';
import { addonEpisodes } from './addons';
import type { Channel, Episode, Novelinha, Program, Radio, Rail, SportEvent, Source, Title, Variant } from './types';
import { explicitYear, hash, letterOf, noYear, normalize, pool, rawOf, splitTmdbTag, squash, stripAccents, titleKey, yearsConflict } from './util';
import { parseM3U } from './parse';
import { detectar, ErroCifrado, esquecerDetecoes, foraDaCifra, jaCifrada, lerCifrado } from './cofre';

const IMG500 = 'https://image.tmdb.org/t/p/w500';
const IMG342 = 'https://image.tmdb.org/t/p/w342';

export const withSlash = (u: string) => { const t = u.trim(); return t ? t.replace(/\/+$/, '') + '/' : ''; };

/** Pasta do projeto (public/catalogo/): endereço absoluto e o que existe nela. */
export const LOCAL_DIR = () => new URL('catalogo/', document.baseURI).href;
export async function detectLocal(): Promise<{ vod: boolean; live: boolean }> {
  const base = LOCAL_DIR();
  const has = async (f: string) => { try { const r = await fetch(base + f, { cache: 'no-store' }); if (!r.ok) return false; const t = (await r.text()).trimStart(); return !!t && !t.startsWith('<'); } catch { return false; } };
  const [a, b] = await Promise.all([has('indice.txt'), has('catalogo.txt')]);
  return { vod: a, live: b };
}

/** Relatório do último carregamento (aparece em Ajustes → Diagnóstico do catálogo). */
export type FileDiag = { file: string; status: string; lines: number; used: number; notes: string[] };
export const catalogDiag: { at: number; channels: FileDiag[]; vod: FileDiag[]; notes: string[] } = { at: 0, channels: [], vod: [], notes: [] };
const diagFile = (list: FileDiag[], file: string, status: string, lines = 0, used = 0, notes: string[] = []) => {
  const i = list.findIndex(x => x.file === file);
  const d = { file, status, lines, used, notes: notes.slice(0, 8) };
  if (i >= 0) list[i] = d; else list.push(d);
};
const stripBom = (t: string) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);
/** Cada leitura leva um carimbo na URL: nenhum cache (navegador, CDN ou proxy) devolve uma versão antiga do catálogo. */
const stamp = (file: string) => `${file}${file.includes('?') ? '&' : '?'}_=${Date.now().toString(36)}`;

async function get(base: string, file: string): Promise<string> {
  const caminho = file.split(/[?#]/)[0];
  const cifravel = !foraDaCifra(caminho);
  // pasta que já se viu ser cifrada (c/k): vai direto ao arquivo cifrado
  if (cifravel && jaCifrada(base)) { const d = await detectar(base); if (d?.modo === 'cifrada') return lerCifrado(base, caminho, stamp(''), d.envelope); }
  try {
    const r = await netFetch(base + stamp(file), { cache: 'no-store' });
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    const text = stripBom(await r.text());
    // Hospedagens com "página única" (Cloudflare Pages, Netlify…) devolvem a página inicial, com status 200, quando o arquivo não existe
    if (/^\s*<(?:!doctype\s+html|html[\s>])/i.test(text)) throw new Error(`${file}: HTTP 404 (o endereço devolveu uma página da web, não o arquivo)`);
    return text;
  } catch (e) {
    // sem o arquivo comum: a pasta pode ser a versão cifrada (publica c/k)
    if (cifravel && /HTTP (404|410)/.test((e as Error).message)) {
      const d = await detectar(base);
      if (d?.modo === 'cifrada') return lerCifrado(base, caminho, stamp(''), d.envelope);
    }
    throw e;
  }
}
export const safeGet = (base: string, file: string) => get(base, file).catch(() => '');
/** Como safeGet, mas guarda no diagnóstico por que o arquivo falhou (HTTP, CORS, rede). */
const trackedGet = async (list: FileDiag[], base: string, file: string, optional = false): Promise<string> => {
  try { return await get(base, file); }
  catch (e) {
    const msg = (e as Error).message.replace(`${file}: `, '') || 'sem resposta (rede ou CORS)';
    diagFile(list, file, optional && /404|410/.test(msg) ? 'não publicado (opcional)' : msg, 0, 0, optional ? [] : [`endereço tentado: ${base}${file}`]);
    return '';
  }
};
const lines = (t: string) => t.split(/\r?\n/);
const enc = (letter: string) => (letter === '#' ? '%23' : encodeURIComponent(letter));

// ===================== Canais =====================
export const CATEGORY_ORDER = ['TV Aberta', 'Filmes e Séries', 'Esportes', 'Notícias', 'Infantil', 'Documentários', 'Pluto TV', '24 Horas', 'Variedades'];

const K_NAME = ['canal', 'nome', 'name', 'channel'];
const K_URL = ['fonte', 'url', 'link', 'stream', 'src', 'source'];
const K_CAT = ['categoria', 'grupo', 'group', 'category'];
const K_LOGO = ['logo', 'icone', 'ícone', 'icon', 'imagem'];
const K_QUAL = ['qualidade', 'quality'];
const K_LABEL = ['nome', 'rotulo', 'rótulo', 'label'];
const K_REF = ['referer', 'referrer'];
const K_UA = ['agente', 'useragent', 'user-agent', 'ua'];
const K_KEY = ['chave', 'clearkey'];
const IMG_RE = /\.(png|jpe?g|webp|svg|gif|ico)(\?|$)/i;
const chId = (name: string) => 'ch-' + hash(squash(name));

/** Junta canais de mesmo nome (várias fontes do mesmo canal) e deixa o id único. */
function mergeSameName(list: Channel[]): Channel[] {
  const by = new Map<string, Channel>();
  const out: Channel[] = [];
  for (const c of list) {
    const k = squash(c.name) || c.name;
    const have = by.get(k);
    if (have) { for (const v of c.variants) if (!have.variants.some(x => x.url === v.url)) have.variants.push(v); if (!have.logo && c.logo) have.logo = c.logo; }
    else { by.set(k, c); out.push(c); }
  }
  return out;
}

/** Lista M3U (#EXTINF) no lugar do formato do Saimo: também vale. */
function channelsFromM3U(text: string): Channel[] {
  return mergeSameName(parseM3U(text).filter(e => e.name && e.url).map(e => ({
    id: chId(e.name), number: 0, name: e.name, category: e.group || 'Variedades', logo: e.logo || '',
    variants: [{ url: e.url, ...(e.referer ? { referer: e.referer } : {}), ...(e.userAgent ? { userAgent: e.userAgent } : {}), ...(e.clearKey ? { clearKey: e.clearKey } : {}) }],
  })));
}

/**
 * catalogo.txt: canal / categoria / logo / fonte (+ qualidade, referer, agente, chave).
 * Aceita também nomes de campo parecidos (nome, url, grupo…), linhas "Nome|endereço|logo|categoria" e listas M3U.
 * `report` recebe o motivo de cada linha ou canal que ficou de fora.
 */
export function parseChannels(text: string, report?: (msg: string) => void): Channel[] {
  const body = stripBom(text);
  if (/^\s*#EXTM3U/i.test(body) || /^\s*#EXTINF/im.test(body)) return channelsFromM3U(body);
  // Formato do Saimo (canal:/fonte:) vale como está; os nomes alternativos só entram em arquivos que não usam esses campos.
  const saimo = /^\s*canal\s*:/im.test(body);
  const nameKeys = saimo ? ['canal'] : K_NAME;
  const labelKeys = saimo ? K_LABEL : [];
  const urlKeys = /^\s*fonte\s*:/im.test(body) ? ['fonte'] : K_URL;
  const out: Channel[] = [];
  let cur: Channel | null = null;
  let v: Variant | null = null;
  const flush = () => {
    if (!cur) return;
    if (cur.name && cur.variants.length) out.push(cur);
    else if (cur.name) report?.(`Canal "${cur.name}" ficou de fora: não tem nenhuma linha "fonte:" com o endereço do vídeo.`);
  };
  for (const raw of lines(body)) {
    const l = raw.trim();
    if (!l || l.startsWith('#') || l.startsWith('//')) continue;
    const i = l.indexOf(':');
    const key = i === -1 ? '' : l.slice(0, i).trim().toLowerCase();
    const val = i === -1 ? '' : l.slice(i + 1).trim();
    const known = nameKeys.includes(key) || urlKeys.includes(key) || K_CAT.includes(key) || K_LOGO.includes(key) || K_QUAL.includes(key) || K_REF.includes(key) || K_UA.includes(key) || K_KEY.includes(key) || labelKeys.includes(key);
    if (!known && l.includes('|')) {
      // Nome|endereço|logo|categoria
      const p = l.split('|').map(x => x.trim());
      const u = p.findIndex(x => /^https?:\/\//i.test(x));
      if (u > 0 && p[0]) {
        flush(); cur = null; v = null;
        const rest = p.filter((x, j) => j !== 0 && j !== u && x);
        const logo = rest.find(x => /^https?:\/\//i.test(x) && IMG_RE.test(x)) || '';
        const cat = rest.find(x => x !== logo && !/^https?:\/\//i.test(x));
        out.push({ id: chId(p[0]), number: 0, name: p[0], category: cat || 'Variedades', logo, variants: [{ url: p[u] }] });
        continue;
      }
    }
    if (!known) { report?.(`Linha ignorada (campo "${(key || l).slice(0, 24)}" não existe): ${l.slice(0, 70)}`); continue; }
    if (nameKeys.includes(key)) { flush(); cur = { id: chId(val), number: 0, name: val, category: 'Variedades', logo: '', variants: [] }; v = null; }
    else if (!cur) report?.(`Linha ignorada (vem antes de qualquer "canal:"): ${l.slice(0, 70)}`);
    else if (K_CAT.includes(key)) cur.category = val || cur.category;
    else if (K_LOGO.includes(key)) cur.logo = val;
    else if (urlKeys.includes(key)) { if (val) { v = { url: val }; cur.variants.push(v); } }
    else if (v) { if (labelKeys.includes(key)) v.label = val; else if (K_QUAL.includes(key)) v.quality = val; else if (K_REF.includes(key)) v.referer = val; else if (K_UA.includes(key)) v.userAgent = val; else if (K_KEY.includes(key)) v.clearKey = val; }
  }
  flush();
  return mergeSameName(out);
}

/** Fontes https antes das http (uma página https não toca http); dentro de cada grupo vale a ordem publicada. */
export const httpsFirst = <T extends { url: string }>(v: T[]): T[] => [...v.filter(x => /^https:/i.test(x.url.trim())), ...v.filter(x => !/^https:/i.test(x.url.trim()))];

export function sortChannels(list: Channel[]): Channel[] {
  const rank = (c: Channel) => { const i = CATEGORY_ORDER.indexOf(c.category); return i < 0 ? CATEGORY_ORDER.length : i; };
  const out = list.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(x => x.c);
  out.forEach((c, i) => { c.number = i + 1; c.variants = httpsFirst(c.variants); });
  return out;
}

/** Pastas onde costuma estar o catálogo quando o endereço dado é o da raiz do site (e o arquivo não está na raiz). */
const SUB_CANAIS = ['canais/', 'canal/', 'catalogo/', 'tv/'];
const SUB_FILMES = ['filmes/', 'vod/', 'catalogo/', 'movies/'];
/** Pasta onde os canais foram encontrados de verdade (raiz do endereço ou uma subpasta); radios, guia e eventos leem da mesma. */
const chBase = new Map<string, Promise<string>>();
const baseDosCanais = (u: string) => { const b = withSlash(u); return chBase.get(b) || Promise.resolve(b); };

/** restritos.txt: canais que só aparecem depois de destravar o controle parental (mesmo formato do catalogo.txt). */
export async function loadRestricted(baseUrl: string): Promise<Channel[]> {
  const txt = await safeGet(await baseDosCanais(baseUrl), 'restritos.txt');
  return txt.trim() ? parseChannels(txt).map(c => ({ ...c, id: 'r' + c.id, restricted: true })) : [];
}

export async function loadChannels(baseUrl: string): Promise<Channel[]> {
  const root = withSlash(baseUrl);
  let done!: (b: string) => void;
  chBase.set(root, new Promise<string>(r => { done = r; }));
  let base = root;
  try {
  const dg: FileDiag[] = [];
  let [cat, extra] = await Promise.all([trackedGet(dg, base, 'catalogo.txt'), trackedGet(dg, base, 'canais.txt')]);
  const cifrada = () => dg.find(x => /cifrada/i.test(x.status));
  if (!cat.trim() && !extra.trim() && !cifrada()) {
    // não está na raiz: procura nas pastas de sempre
    for (const sub of SUB_CANAIS) {
      const [c, e] = await Promise.all([safeGet(root + sub, 'catalogo.txt'), safeGet(root + sub, 'canais.txt')]);
      if (c.trim() || e.trim()) { base = root + sub; cat = c; extra = e; dg.length = 0; diagFile(dg, 'pasta', 'ok', 0, 0, [`Os arquivos estão em ${sub}: o site usou ${base}. Dica: ponha o endereço completo nos Ajustes.`]); break; }
    }
  }
  const parse = (file: string, text: string) => {
    if (!text.trim()) { if (!dg.some(x => x.file === file)) diagFile(dg, file, 'vazio ou não existe'); return []; }
    const notes: string[] = [];
    const list = parseChannels(text, m => notes.push(m));
    diagFile(dg, file, 'ok', lines(text).filter(x => x.trim() && !x.trim().startsWith('#')).length, list.length, notes);
    return list;
  };
  const merged = parse('catalogo.txt', cat);
  const byName = new Map(merged.map(c => [squash(c.name), c]));
  for (const c of parse('canais.txt', extra)) {
    const k = squash(c.name), have = byName.get(k);
    if (have) { for (const v of c.variants) if (!have.variants.some(x => x.url === v.url)) have.variants.push(v); }
    else { merged.push(c); byName.set(k, c); }
  }
  catalogDiag.channels = dg; catalogDiag.at = Date.now();
  if (!merged.length && cifrada()) throw new ErroCifrado(cifrada()!.status);
  if (!merged.length) {
    const why = dg.filter(x => x.file !== 'pasta').map(x => `${x.file}: ${x.status}`).join(' · ');
    throw new Error(`Não foi possível ler os canais em ${root} (${why || 'arquivos vazios'}). Procurei também nas pastas ${SUB_CANAIS.join(', ')}. Confira se o endereço é o da pasta onde está o catalogo.txt (abra ${root}catalogo.txt no navegador) e se o servidor libera acesso (CORS).`);
  }
  // se só um dos dois arquivos existe, o outro não é erro
  for (const x of dg) if (x.status.includes('404') && merged.length) { x.status = 'não publicado (opcional)'; x.notes = []; }
  return sortChannels(merged);
  } finally { done(base); }
}

// ===================== Rádios =====================
const STYLES: [string, string[]][] = [
  ['Rock', ['rock', 'metal', 'kiss', 'punk']],
  ['Notícias e esporte', ['news', 'noticia', 'cbn', 'gaucha', 'itatiaia', 'tupi', 'esporte', 'jornal', 'bandnews', 'radio globo', 'eldorado', 'bandeirantes']],
  ['Gospel e católicas', ['gospel', 'evangel', 'catolic', 'crista', 'louvor', 'aleluia', 'cancao nova', 'novo tempo', 'aparecida', 'fe ', 'deus', 'jesus', 'igreja', 'biblia']],
  ['Pop e hits', ['pop', 'hits', 'dance', 'mix', 'jovem pan', 'transamerica', 'energia', 'eletro', 'club', 'pulse', 'top']],
  ['Sertanejo, MPB e samba', ['sertanej', 'mpb', 'samba', 'pagode', 'forro', 'nativa', 'caipira', 'brega', 'axe', 'piseiro', 'moda de viola']],
  ['Clássica e jazz', ['classic', 'jazz', 'cultura', 'educativa', 'universit', 'instrumental', 'blues', 'lounge']],
];
export function radioStyle(name: string): string {
  const n = stripAccents(name).toLowerCase() + ' ';
  for (const [t, words] of STYLES) if (words.some(w => n.includes(w))) return t;
  return 'Outras';
}
export const RADIO_STYLES = [...STYLES.map(s => s[0]), 'Outras'];

export async function loadRadios(baseUrl: string): Promise<Radio[]> {
  const t = await safeGet(await baseDosCanais(baseUrl), 'radios.txt');
  const out: Radio[] = [];
  for (const l of lines(t)) {
    if (!l.trim() || l.startsWith('#')) continue;
    const p = l.split('|');
    if (p.length >= 2 && p[0].trim() && /^https?:/i.test(p[1].trim())) out.push({ id: 'rd-' + hash(p[0] + p[1]), name: p[0].trim(), url: p[1].trim(), logo: (p[2] || '').trim(), genre: (p[3] || '').trim() || radioStyle(p[0]), uf: (p[4] || '').trim().toUpperCase() || undefined });
  }
  return out;
}

// ===================== Guia de programação =====================
const guideCache: { at: number; base: string; map: Map<string, Program[]> } = { at: 0, base: '', map: new Map() };

export async function loadGuide(baseUrl: string): Promise<Map<string, Program[]>> {
  const base = await baseDosCanais(baseUrl);
  if (guideCache.base === base && Date.now() - guideCache.at < 2 * 3600e3 && guideCache.map.size) return guideCache.map;
  // epg.json (com sinopse) é o completo; epg-leve.json é o mesmo guia enxuto — vale o que existir
  const [guia, fullTxt] = await Promise.all([safeGet(base, 'guia.txt'), safeGet(base, 'epg.json')]);
  const centralTxt = fullTxt || await safeGet(base, 'epg-leve.json');
  const map = new Map<string, Program[]>();
  let central: { g?: Record<string, unknown[]>; m?: Record<string, unknown[]> } | null = null;
  try { central = centralTxt ? JSON.parse(centralTxt) : null; } catch { central = null; }
  if (central && (central.g || central.m)) {
    // programa: [início, fim, título, sinopse|gênero] (horários em segundos, UTC)
    const conv = (arr: unknown): Program[] => (Array.isArray(arr) ? arr : []).filter((p): p is [number, number, string, string?] => Array.isArray(p) && p.length >= 3)
      .map(p => ({ start: Number(p[0]) * 1000, stop: Number(p[1]) * 1000, title: String(p[2]), ...(p[3] ? { desc: String(p[3]) } : {}) })).filter(p => p.stop > Date.now()).slice(0, 14);
    const rows = lines(guia).map(l => l.trim().split('\t')).filter(p => p.length >= 3);
    for (const [src, tbl] of [['guiadetv', central.g], ['meuguia', central.m]] as const) {
      if (!tbl) continue;
      for (const r of rows) if (r[0] === src) { const k = squash(r[1]); if (!map.has(k)) { const l = conv(tbl[r[2]]); if (l.length) map.set(k, l); } }
    }
  }
  guideCache.at = Date.now(); guideCache.base = base; guideCache.map = map;
  return map;
}

export function nowNext(guide: Map<string, Program[]> | undefined, name: string, now = Date.now()): { current?: Program; next?: Program; list: Program[] } {
  const list = guide?.get(squash(name)) || [];
  const i = list.findIndex(p => now >= p.start && now < p.stop);
  return i >= 0 ? { current: list[i], next: list[i + 1], list } : { next: list.find(p => p.start > now), list };
}

// ===================== Eventos =====================
function isoMs(t: string): number {
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(t);
  const d = Date.parse(m ? t : t + '-03:00');
  return Number.isFinite(d) ? d : 0;
}

export async function loadEvents(baseUrl: string, channels: Channel[]): Promise<SportEvent[]> {
  let txt = baseUrl ? await safeGet(await baseDosCanais(baseUrl), 'eventos-extra.json') : '';
  if (!txt.trim().startsWith('[')) txt = await netFetch('https://saimo-tv.pages.dev/eventos-extra.json').then(r => (r.ok ? r.text() : '')).catch(() => '');
  let arr: unknown;
  try { arr = JSON.parse(txt); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const names = new Map(channels.map(c => [squash(c.name), c.name]));
  const now = Date.now();
  const out: SportEvent[] = [];
  for (const ev of arr as Record<string, any>[]) {
    const home = ev?.teams?.home, away = ev?.teams?.away;
    if (!home?.name || !away?.name || !ev.time_start) continue;
    const start = isoMs(String(ev.time_start));
    const end = ev.time_end ? isoMs(String(ev.time_end)) : start + 7200e3;
    if (!start || end <= now) continue;
    let channel: string | undefined;
    for (const p of Array.isArray(ev.players) ? ev.players : []) {
      if (typeof p !== 'string') continue;
      const nick = squash(p.split('/').pop() || '');
      if (!nick) continue;
      channel = names.get(nick) || [...names.entries()].find(([k]) => k.includes(nick))?.[1];
      if (channel) break;
    }
    const logo = (s?: string) => (s ? s.replace('w_34,h_34', 'w_256,h_256') : '');
    out.push({ id: 'ev-' + hash(`${home.name}${away.name}${start}`), home: home.name, away: away.name, homeLogo: logo(home.image), awayLogo: logo(away.image), league: ev.league?.name || '', start, end, live: now >= start || ev.estado === 'in', channel });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ===================== Filmes e séries =====================
export type CollectionDef = { id: string; group: string; label: string; count: number };
export type Vod = {
  titles: Title[]; bases: string[]; base: string; rails: Rail[]; novelinhas: Novelinha[]; novBase: string; hasDetails: boolean;
  /** filtros do colecoes.txt (Marvel, Pixar, Natal…), já sem os vazios */
  collections?: CollectionDef[];
  /** marcas.txt: "base:resto" → 4k | fhd | hd | sd */
  marcas?: Map<string, string>;
  /** letras que têm reservado-<LETRA>.txt (4ª coluna do indice.txt) */
  reserved?: string[];
  stats?: { fichas: number; letras: number; novos: number; mesclados: number; separados?: number };
};

export function parseBases(idx: string): string[] {
  const bases: string[] = [];
  for (const l of lines(idx)) {
    if (l.startsWith('base:')) {
      const p = l.slice(5).trim().split(/\s+/);
      if (p.length > 1) bases[Number(p[0])] = p.slice(1).join(' ');
    }
  }
  return bases;
}

/** Linhas de letra do indice.txt: letra ⇥ nº de filmes ⇥ nº de séries ⇥ reservados. `any` = o índice lista letras (senão pede todas). */
export function parseIndexLetters(idx: string): { f: string[]; s: string[]; r: string[]; any: boolean } {
  const out = { f: [] as string[], s: [] as string[], r: [] as string[], any: false };
  for (const l of lines(idx)) {
    if (!l.includes('\t') || /^\s*base\s*:/i.test(l)) continue;
    const c = l.split('\t').map(x => x.trim());
    let L = (c[0] || '').toUpperCase();
    if (L === '0' || L === '%23') L = '#';
    if (!/^[A-Z#]$/.test(L) || c.length < 3) continue;
    out.any = true;
    if ((parseInt(c[1], 10) || 0) > 0) out.f.push(L);
    if ((parseInt(c[2], 10) || 0) > 0) out.s.push(L);
    if ((parseInt(c[3], 10) || 0) > 0) out.r.push(L);
  }
  return out;
}

/** marcas.txt: "base:resto" ⇥ 4k|fhd|hd|sd */
export function parseMarcas(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of lines(text)) {
    if (!l || l[0] === '#') continue;
    const c = l.split('\t');
    const q = (c[1] || '').trim().toLowerCase();
    if (c.length >= 2 && c[0].trim() && /^(4k|uhd|fhd|hd|sd)$/.test(q)) m.set(c[0].trim(), q === 'uhd' ? '4k' : q);
  }
  return m;
}
const markOf = (marcas: Map<string, string> | undefined, raw: string): string | undefined => {
  if (!marcas?.size) return undefined;
  const r = raw.trim();
  return marcas.get(r) || marcas.get(r.replace(/\.mp4$/i, '')) || marcas.get(r + '.mp4');
};

/** colecoes.txt: "filtro ⇥ id ⇥ grupo ⇥ rótulo" e depois "f|s ⇥ título ⇥ ids". */
export function parseColecoes(text: string): { filtros: Omit<CollectionDef, 'count'>[]; map: Map<string, string[]> } {
  const filtros: Omit<CollectionDef, 'count'>[] = [];
  const map = new Map<string, string[]>();
  for (const l of lines(text)) {
    if (!l || l[0] === '#') continue;
    const c = l.split('\t');
    if (c[0].trim() === 'filtro') { if (c.length >= 4 && c[1].trim()) filtros.push({ id: c[1].trim(), group: c[2].trim() || 'Outras', label: c[3].trim() || c[1].trim() }); continue; }
    if (c.length < 3 || (c[0].trim() !== 'f' && c[0].trim() !== 's')) continue;
    const ids = c[2].split(',').map(x => x.trim()).filter(Boolean);
    if (ids.length) map.set(`${c[0].trim()}|${c[1].trim()}`, ids);
  }
  return { filtros, map };
}

/** generos.txt: f|s ⇥ título ⇥ gêneros separados por vírgula */
export function parseGeneros(text: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const l of lines(text)) {
    if (!l || l[0] === '#') continue;
    const c = l.split('\t');
    const g = (c[2] || '').split(',').map(x => x.trim()).filter(Boolean);
    if (c.length >= 3 && g.length) m.set(`${c[0].trim()}|${c[1].trim()}`, g);
  }
  return m;
}

type Ficha = { tmdbId?: number; poster?: string; genres: string[] };
const imgUrl = (p: string, pre = IMG500) => { p = (p || '').trim(); return p ? (/^(https?:)?\/\//i.test(p) ? (p.startsWith('//') ? 'https:' + p : p) : pre + (p.startsWith('/') ? p : '/' + p)) : undefined; };

/** fichas.txt: f|s ⇥ título ⇥ tmdbId ⇥ capa ⇥ gêneros (todas as linhas; nomes repetidos podem ser filmes diferentes) */
type FichaRow = Ficha & { kind: 'f' | 's'; title: string };
function parseFichas(text: string): FichaRow[] {
  const out: FichaRow[] = [];
  let pre = IMG500;
  for (const l of lines(text)) {
    if (!l || l[0] === '#') continue;
    // "capa: <base>" diz onde ficam os pôsteres (caminhos que começam com "/" se juntam a ela)
    if (/^capa\s*:/i.test(l)) { pre = l.replace(/^capa\s*:/i, '').trim().replace(/\/+$/, '') || IMG500; continue; }
    const c = l.split('\t');
    if (c.length < 4) continue;
    const kind = c[0].trim() === 's' ? 's' : 'f', title = c[1].trim();
    if (!title) continue;
    out.push({ kind, title, tmdbId: parseInt(c[2], 10) || splitTmdbTag(title).id, poster: imgUrl(c[3].trim(), pre), genres: (c[4] || '').split(',').map(x => x.trim()).filter(Boolean) });
  }
  return out;
}

type Detalhe = { year: string; rating: number; age: number; pop: number; country: string };
const COUNTRIES: Record<string, string> = { US: 'Estados Unidos', BR: 'Brasil', GB: 'Reino Unido', JP: 'Japão', CA: 'Canadá', FR: 'França', KR: 'Coreia do Sul', DE: 'Alemanha', ES: 'Espanha', CN: 'China', IT: 'Itália', MX: 'México', IN: 'Índia', TR: 'Turquia', AU: 'Austrália', AR: 'Argentina', RU: 'Rússia', SE: 'Suécia', DK: 'Dinamarca', NO: 'Noruega', NL: 'Holanda', PT: 'Portugal', TH: 'Tailândia', HK: 'Hong Kong', TW: 'Taiwan', PL: 'Polônia', BE: 'Bélgica', IE: 'Irlanda', CO: 'Colômbia', CL: 'Chile', PH: 'Filipinas', ID: 'Indonésia', NZ: 'Nova Zelândia', ZA: 'África do Sul', FI: 'Finlândia', CH: 'Suíça', AT: 'Áustria', IL: 'Israel', EG: 'Egito', NG: 'Nigéria', VE: 'Venezuela', PE: 'Peru', UA: 'Ucrânia' };

/** detalhes.txt: f|s ⇥ título ⇥ ano ⇥ nota ⇥ idade (L ou número) ⇥ popularidade ⇥ país */
function parseDetalhes(text: string): Map<string, Detalhe> {
  const m = new Map<string, Detalhe>();
  for (const l of lines(text)) {
    if (!l || l[0] === '#') continue;
    const c = l.split('\t');
    if (c.length < 6) continue;
    const age = c[4] === 'L' ? 0 : c[4] ? Number(c[4]) : -1;
    const cc = (c[6] || '').trim();
    m.set(`${c[0]}|${c[1]}`, { year: Number(c[2]) ? String(Number(c[2])) : '', rating: Number(c[3]) || 0, age: Number.isFinite(age) ? age : -1, pop: Number(c[5]) || 0, country: COUNTRIES[cc] || cc });
  }
  return m;
}

/** categorias.txt: f|s ⇥ título ⇥ categorias separadas por vírgula */
function parseCategorias(text: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const l of lines(text)) {
    if (!l || l[0] === '#') continue;
    const c = l.split('\t');
    if (c.length < 3) continue;
    const cats = c[2].split(',').map(x => x.trim()).filter(Boolean);
    if (cats.length) m.set(`${c[0]}|${c[1]}`, cats);
  }
  return m;
}
const look = <T,>(m: Map<string, T>, kind: string, title: string) => m.get(`${kind}|${title}`) || m.get(`${kind}|${noYear(title)}`);
/** detalhes.txt: se o nome tem ano ("Duna (2021)"), a linha "Duna" de outro ano não vale. */
const lookDet = (m: Map<string, Detalhe>, kind: string, title: string, yearHint = ''): Detalhe | undefined => {
  const exact = m.get(`${kind}|${title}`);
  if (exact && !yearsConflict(exact.year, yearHint)) return exact;
  const loose = m.get(`${kind}|${noYear(title)}`);
  return loose && !yearsConflict(loose.year, explicitYear(splitTmdbTag(title).name) || yearHint) ? loose : undefined;
};

function parseRails(text: string, byKey: Map<string, Title>): Rail[] {
  const rails: Rail[] = [];
  let cur: Rail | null = null;
  let prefix = IMG342;
  for (const raw of lines(text)) {
    const f = raw.trim();
    if (!f || f.startsWith('#')) continue;
    if (f.startsWith('capa:')) { prefix = f.slice(5).trim() || IMG342; continue; }
    if (f.startsWith('fila\t')) { cur = { title: f.slice(5).trim(), items: [] }; rails.push(cur); continue; }
    if (!cur) continue;
    const p = f.split('\t');
    if (p.length < 3) continue;
    const kind: 'f' | 's' = p[0].trim() === 'f' ? 'f' : 's';
    const title = p[1].trim();
    const ry = explicitYear(splitTmdbTag(title).name) || (p[3] || '').trim();
    let found = byKey.get(`${kind}|${title}`);
    if (!found) { const loose = byKey.get(`${kind}|${noYear(title)}`); if (loose && !yearsConflict(loose.year, ry)) found = loose; }
    const poster = (p[4] || '').trim();
    // o destaque traz a capa do próprio catálogo: se o título ainda não tem, usa essa (nunca troca a que já existe)
    if (found) { if (!found.poster && poster) found.poster = /^https?:/i.test(poster) ? poster : prefix.replace(/\/+$/, '') + (poster.startsWith('/') ? poster : '/' + poster); cur.items.push(found); continue; }
    const tg = splitTmdbTag(title);
    cur.items.push({ id: `${kind}-r${hash(kind + '|' + title)}`, kind, title: tg.name, raw: tg.tagged ? title : undefined, tmdbId: tg.id, letter: p[2].trim() || letterOf(tg.name), year: (p[3] || '').trim() || undefined, poster: poster ? (/^https?:/i.test(poster) ? poster : prefix + poster) : undefined, trailer: (p[5] || '').trim() || undefined, genres: [kind === 's' ? 'Série' : 'Filme'], origin: 'saimo' });
  }
  return rails.filter(r => r.items.length);
}

/** base: pode vir como endereço, "2 endereço" ou "2:pasta/" (número = linha "base:" do indice.txt). */
function novBaseOf(raw: string, bases: string[]): string {
  let b = raw.trim();
  const m1 = /^(\d+)\s+(.+)$/.exec(b);
  const m2 = /^(\d+):(?!\/\/)(.*)$/.exec(b);
  if (m1) b = m1[2].trim();
  else if (m2 && bases[Number(m2[1])]) b = withSlash(bases[Number(m2[1])]) + m2[2].replace(/^\/+/, '');
  return b ? withSlash(b) : '';
}

/** novelinhas.txt: id ⇥ título ⇥ pasta ⇥ nº de episódios ⇥ dub|leg ⇥ capa ⇥ gêneros ⇥ sinopse (a linha "base:" diz onde ficam as pastas). */
export function parseNovelinhas(text: string, bases: string[] = [], report?: (msg: string) => void): { base: string; list: Novelinha[] } {
  let base = '';
  const list: Novelinha[] = [];
  const seen = new Set<string>();
  for (const l0 of lines(text)) {
    const l = l0.replace(/\r$/, '');
    if (!l.trim() || l.trim()[0] === '#') continue;
    if (/^base\s*:/i.test(l.trim())) { base = novBaseOf(l.trim().replace(/^base\s*:/i, ''), bases); continue; }
    const c = (l.includes('\t') ? l.split('\t') : l.split('|')).map(x => x.trim());
    const n = parseInt(c[3], 10) || 0;
    if (c.length < 4 || !c[1] || !c[2] || !n) { report?.(`Novelinha ignorada (faltam título, pasta ou nº de episódios): ${l.slice(0, 70)}`); continue; }
    const id = c[0] || hash(c[1]);
    if (seen.has(id)) { report?.(`Novelinha repetida (id ${id}): ${c[1]}`); continue; }
    seen.add(id);
    list.push({ id, title: c[1], folder: c[2].replace(/^\/+|\/+$/g, ''), episodes: n, dubbed: /^(dub|dublad)/i.test(c[4] || ''), poster: imgUrl(c[5] || '', IMG342) || '', genres: (c[6] || '').split(',').map(x => x.trim()).filter(Boolean), overview: c[7] || '' });
  }
  return { base, list };
}
export const novelinhaUrl = (base: string, n: Novelinha, ep: number) => `${withSlash(base)}${n.folder}/episode-${String(ep).padStart(3, '0')}.mp4`;

export function novelinhaTitle(n: Novelinha, base: string): Title {
  const eps: Episode[] = Array.from({ length: n.episodes }, (_, i) => ({ season: 1, episode: i + 1, sources: [{ url: novelinhaUrl(base, n, i + 1), tag: n.dubbed ? 'dub' : 'leg' }] }));
  return { id: 'nov-' + hash(n.id + n.title), kind: 's', title: n.title, letter: letterOf(n.title), poster: n.poster || undefined, genres: n.genres, cats: ['novela', 'novelinha'], overview: n.overview || undefined, origin: 'novelinha', eps, novelinha: n, added: n.added };
}

/** fichas.txt do último carregamento (usado para dar capa aos animes/doramas do redeflix). */
let fichaIndex = new Map<string, FichaRow>();

export async function loadVod(baseUrl: string, onProgress?: (msg: string) => void): Promise<Vod> {
  const root = withSlash(baseUrl);
  let base = root;
  onProgress?.('Lendo catálogo…');
  const dg: FileDiag[] = [];
  let idx = '';
  try { idx = await get(base, 'indice.txt'); }
  catch (e) {
    if (e instanceof ErroCifrado) throw e;
    // não está na raiz: procura nas pastas de sempre
    for (const sub of SUB_FILMES) { const t = await safeGet(root + sub, 'indice.txt'); if (t.trim()) { base = root + sub; idx = t; break; } }
    if (base === root) throw new Error(`${(e as Error).message} — o catálogo de filmes não respondeu em ${root} (procurei também nas pastas ${SUB_FILMES.join(', ')}). Abra ${root}indice.txt no navegador: se não abrir lá, o endereço está errado ou o arquivo não foi publicado.`);
  }
  const [fichasTxt, detTxt, catTxt, destTxt, novTxt, colTxt, genTxt, marTxt] = await Promise.all(['fichas.txt', 'detalhes.txt', 'categorias.txt', 'destaques.txt', 'novelinhas.txt', 'colecoes.txt', 'generos.txt', 'marcas.txt'].map(f => trackedGet(dg, base, f, true)));
  const bases = parseBases(idx);
  const il = parseIndexLetters(idx);
  const fichas = parseFichas(fichasTxt);
  fichaIndex = new Map(fichas.map(f => [`${f.kind}|${f.title}`, f]));
  const det = parseDetalhes(detTxt);
  const cats = parseCategorias(catTxt);
  const colecoes = parseColecoes(colTxt);
  const generos = parseGeneros(genTxt);
  const marcas = parseMarcas(marTxt);
  const rowsOf = (t: string) => lines(t).filter(x => x.trim() && !x.trim().startsWith('#')).length;
  diagFile(dg, 'indice.txt', 'ok', rowsOf(idx), bases.filter(Boolean).length, bases.filter(Boolean).length ? [] : ['Nenhuma linha "base:" encontrada: sem ela não dá para montar os links dos vídeos.']);
  for (const [f, txt, used] of [['fichas.txt', fichasTxt, fichas.length], ['detalhes.txt', detTxt, det.size], ['categorias.txt', catTxt, cats.size], ['colecoes.txt', colTxt, colecoes.map.size], ['generos.txt', genTxt, generos.size], ['marcas.txt', marTxt, marcas.size]] as const) {
    if (!dg.some(x => x.file === f)) diagFile(dg, f, txt.trim() ? 'ok' : 'vazio ou não existe', rowsOf(txt), used);
  }

  const make = (kind: 'f' | 's', raw: string, f?: Ficha, yearArg = ''): Title => {
    const tag = splitTmdbTag(raw), title = tag.name;
    const d = lookDet(det, kind, raw, yearArg);
    const year = explicitYear(title) || yearArg || d?.year;
    return {
      // o id vem do nome do arquivo (com o "[id]"): não muda de uma versão para outra, e favoritos/progresso continuam valendo
      id: `${kind}-${hash(titleKey(kind, raw) + '|' + raw)}`, kind, title, raw: tag.tagged ? raw.trim() : undefined, letter: letterOf(title), year: year || undefined,
      poster: f?.poster, tmdbId: f?.tmdbId || tag.id, genres: f?.genres || [], cats: look(cats, kind, raw.trim()),
      rating: d?.rating ? Math.round(d.rating * 10) / 10 : undefined, age: d && d.age >= 0 ? d.age : undefined, country: d?.country || undefined, pop: d?.pop, origin: 'saimo',
    };
  };

  // ---- monta a lista: todas as fichas + tudo o que existe nos arquivos por letra ----
  const stats = { fichas: fichas.length, letras: 0, novos: 0, mesclados: 0, separados: 0 };
  const merges: string[] = [];
  const titles: Title[] = [];
  const byTmdb = new Map<string, Title>();
  const byName = new Map<string, Title[]>();
  const used = new Set<string>();
  const addAlt = (t: Title, title: string) => {
    if (title === rawOf(t) || title === t.title || (t.alts || []).some(a => a.title === title)) return;
    (t.alts ||= []).push({ title, letter: letterOf(title) });
    const k = `${t.kind}|${normalize(noYear(splitTmdbTag(title).name))}`;
    const l = byName.get(k) || byName.set(k, []).get(k)!;
    if (!l.includes(t)) l.push(t);
  };
  const noteMerge = (title: string, into: Title, why: string) => { if (title !== into.title && merges.length < 40) merges.push(`"${title}" → "${into.title}" (${why})`); };
  /**
   * Só junta dois nomes quando é seguro: mesmo TMDB, mesmo texto, anos que não se contradizem e nenhum outro filme
   * de mesmo nome na disputa. Na dúvida, mantém separado (melhor um título repetido do que a capa de outro filme).
   */
  const add = (kind: 'f' | 's', title: string, f?: FichaRow, fromLetters = false, yearArg = '') => {
    // "A Confissão [41488]": o nome é "A Confissão" e 41488 é o id do TMDB (separa filmes de mesmo nome)
    const tag = splitTmdbTag(title), tid = f?.tmdbId || tag.id;
    const nk = `${kind}|${normalize(noYear(tag.name))}`;
    const d = lookDet(det, kind, title, yearArg);
    const year = explicitYear(tag.name) || yearArg || d?.year || '';
    if (tid) {
      const ex = byTmdb.get(`${kind}|${tid}`);
      if (ex && !yearsConflict(ex.year, year)) { addAlt(ex, title); noteMerge(title, ex, 'mesmo TMDB'); if (!ex.poster && f?.poster) ex.poster = f.poster; stats.mesclados++; return; }
    }
    const all = byName.get(nk) || [];
    const ok = all.filter(c => !yearsConflict(c.year, year) && (!tid || !c.tmdbId || c.tmdbId === tid));
    // o nome sem "[id]" de um filme não pode se juntar a outro com "[id]" diferente: só o mesmo texto do arquivo, ou o único com esse nome
    let cand = ok.find(c => rawOf(c) === title || (c.alts || []).some(a => a.title === title));
    let why = 'mesmo nome';
    if (!cand && ok.length === 1 && all.length === 1) { cand = ok[0]; why = 'único com esse nome'; }
    if (!cand && year) { cand = ok.find(c => c.year === year); why = 'mesmo nome e ano'; }
    if (cand) {
      addAlt(cand, title); noteMerge(title, cand, why);
      if (tid && !cand.tmdbId) { cand.tmdbId = tid; byTmdb.set(`${kind}|${tid}`, cand); }
      if (!cand.poster && f?.poster) cand.poster = f.poster;
      if (f?.genres.length && !cand.genres.length) cand.genres = f.genres;
      stats.mesclados++;
      return;
    }
    if (all.length) { stats.separados++; if (merges.length < 40) merges.push(`"${title}" ficou separado: já existe outro filme com esse nome (${all.map(c => c.year || 's/ ano').join(', ')})`); }
    const t = make(kind, title, f, yearArg);
    let id = t.id, n = 1;
    // mesmo nome (séries de anos diferentes): o sufixo é o ano, que não muda quando a ordem do arquivo muda
    while (used.has(id)) id = t.year && n === 1 && !used.has(`${t.id}-${t.year}`) ? `${t.id}-${t.year}` : `${t.id}-${++n}`;
    t.id = id; used.add(id);
    titles.push(t);
    (byName.get(nk) || byName.set(nk, []).get(nk)!).push(t);
    if (t.tmdbId) byTmdb.set(`${kind}|${t.tmdbId}`, t);
    if (fromLetters) stats.novos++;
  };
  for (const f of fichas) add(f.kind, f.title, f);

  // letras: acrescenta o que não está nas fichas (o catálogo completo)
  // O índice diz em que letras há filmes e séries (e a pasta "roku" usa 0 no lugar de #); sem linhas de letra, pede todas.
  const ALL = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const lettersF = il.any ? il.f : ALL, lettersS = il.any ? il.s : ALL;
  const total = lettersF.length + lettersS.length;
  let done = 0;
  const lettersSeen = { f: 0, s: 0 }, lettersBad: string[] = [];
  const read = (prefix: string, letters: string[]) => pool(letters, 6, async l => {
    let t = await safeGet(base, `${prefix}-${enc(l)}.txt`);
    if (!t && l === '#') t = await safeGet(base, `${prefix}-0.txt`);
    onProgress?.(`Lendo ${prefix}… ${Math.min(++done, total)}/${total}`);
    return t;
  });
  const eachLine = (txt: string, kind: 'f' | 's', file: string) => {
    for (const l of lines(txt)) {
      if (!l.trim() || l.startsWith('@') || l.startsWith('#')) continue;
      // o separador é TAB; se um editor trocou por espaços/"|", ainda dá para ler o nome
      const title = (l.includes('\t') ? l.split('\t')[0] : l.split(/\s{2,}|\|/)[0] || '').trim();
      if (!title || !(l.includes('\t') || /\s{2,}|\|/.test(l))) { if (lettersBad.length < 5) lettersBad.push(`${file}: linha sem separador TAB: ${l.slice(0, 60)}`); continue; }
      if (!l.includes('\t') && lettersBad.length < 5) lettersBad.push(`${file}: "${title}" usa espaços no lugar de TAB (o nome foi lido, mas o link pode falhar)`);
      stats.letras++; lettersSeen[kind]++;
      // série: título ⇥ ano ⇥ pedaço ⇥ episódios (o ano fica numa coluna própria, não no nome)
      const yc = kind === 's' && l.includes('\t') ? (l.split('\t')[1] || '').trim() : '';
      add(kind, title, undefined, true, /^(19|20)\d{2}$/.test(yc) ? yc : '');
    }
  };
  for (const t of await read('filmes', lettersF)) eachLine(t, 'f', 'filmes-?.txt');
  for (const t of await read('series', lettersS)) eachLine(t, 's', 'series-?.txt');
  if (il.any) diagFile(dg, 'indice.txt', 'ok', rowsOf(idx), bases.filter(Boolean).length, [...(bases.filter(Boolean).length ? [] : ['Nenhuma linha "base:" encontrada: sem ela não dá para montar os links dos vídeos.']), `Letras com filmes: ${lettersF.join(' ') || '—'} · com séries: ${lettersS.join(' ') || '—'}`]);
  diagFile(dg, 'filmes-*.txt', 'ok', lettersSeen.f, lettersSeen.f, lettersBad.filter(x => x.startsWith('filmes')));
  diagFile(dg, 'series-*.txt', 'ok', lettersSeen.s, lettersSeen.s, lettersBad.filter(x => x.startsWith('series')));

  if (!titles.length) {
    if (idx.trim().startsWith('#EXTM3U')) throw new Error('M3U');
    throw new Error('O catálogo está vazio. Confira se o endereço de filmes e séries termina onde ficam o indice.txt e o fichas.txt.');
  }

  // coleções (Marvel, Pixar…), gêneros extras e o que só aparece sob um nome alternativo
  const colCount = new Map<string, number>();
  const nameCount = new Map<string, number>();
  for (const t of titles) nameCount.set(`${t.kind}|${t.title}`, (nameCount.get(`${t.kind}|${t.title}`) || 0) + 1);
  for (const t of titles) {
    // o nome sem "[id]" só vale para achar categorias/detalhes quando nenhum outro filme tem esse nome (senão pegaria os dados do homônimo)
    const bare = t.raw && nameCount.get(`${t.kind}|${t.title}`) === 1 ? [t.title] : [];
    for (const nm of [rawOf(t), ...bare, ...(t.alts || []).map(a => a.title)]) {
      if (!t.collections) { const c = look(colecoes.map, t.kind, nm); if (c) t.collections = c; }
      if (!t.genres.length) { const g = look(generos, t.kind, nm); if (g) t.genres = g; }
      if (!t.cats?.length) { const c = look(cats, t.kind, nm); if (c) t.cats = c; }
      if (t.rating === undefined && t.age === undefined && nm !== rawOf(t)) {
        const d = lookDet(det, t.kind, nm, t.year || '');
        if (d) { if (d.rating) t.rating = Math.round(d.rating * 10) / 10; if (d.age >= 0) t.age = d.age; if (d.pop) t.pop = d.pop; if (d.country) t.country = d.country; if (!t.year && d.year) t.year = d.year; }
      }
    }
    for (const c of t.collections || []) colCount.set(c, (colCount.get(c) || 0) + 1);
  }
  const collections: CollectionDef[] = colecoes.filtros.filter(f => colCount.get(f.id)).map(f => ({ ...f, count: colCount.get(f.id) || 0 }));

  const byKey = new Map<string, Title>();
  for (const t of titles) {
    if (!byKey.has(`${t.kind}|${rawOf(t)}`)) byKey.set(`${t.kind}|${rawOf(t)}`, t);
    // "A Confissão" sozinho só aponta para um filme quando não há outro com esse nome
    if (rawOf(t) !== t.title && nameCount.get(`${t.kind}|${t.title}`) === 1 && !byKey.has(`${t.kind}|${t.title}`)) byKey.set(`${t.kind}|${t.title}`, t);
    for (const a of t.alts || []) if (!byKey.has(`${t.kind}|${a.title}`)) byKey.set(`${t.kind}|${a.title}`, t);
  }
  const novNotes: string[] = [];
  const nov = parseNovelinhas(novTxt, bases, m => novNotes.push(m));
  if (novTxt.trim()) diagFile(dg, 'novelinhas.txt', 'ok', rowsOf(novTxt), nov.list.length, [...(nov.base ? [`base: ${nov.base}`] : ['Sem linha "base:" (usando o endereço do catálogo)']), ...novNotes]);
  else if (!dg.some(x => x.file === 'novelinhas.txt')) diagFile(dg, 'novelinhas.txt', 'vazio ou não existe');
  catalogDiag.vod = dg; catalogDiag.notes = merges; catalogDiag.at = Date.now();
  return { titles, bases, base, rails: parseRails(destTxt, byKey), novelinhas: nov.list, novBase: nov.base || base, hasDetails: det.size > 0, collections, marcas: marcas.size ? marcas : undefined, reserved: il.r.length ? il.r : undefined, stats };
}

/**
 * Animes e doramas do redeflix/links-animes.txt e links-doramas.txt: o arquivo traz o título e os episódios juntos
 * ("@título ⇥ ano ⇥ id TMDB" e uma linha por episódio) e não precisa estar no índice, nas letras nem na busca.
 * O arquivo é grande (até uns 20 MB), então só é lido quando a aba é aberta. Devolve o que é novo e o que já existia no catálogo.
 */
export async function loadRedeflix(vod: Pick<Vod, 'base' | 'bases'>, which: 'animes' | 'doramas', existing: Title[]): Promise<{ added: Title[]; touched: Title[]; seen: number }> {
  const text = await redeflixText(vod.base, which);
  const cat = which === 'animes' ? 'anime' : 'dorama';
  const byName = new Map<string, Title[]>();
  for (const t of existing) if (t.kind === 's') { const k = normalize(noYear(t.title)); (byName.get(k) || byName.set(k, []).get(k)!).push(t); }
  const added: Title[] = [], touched: Title[] = [];
  const have = new Set(existing.map(t => t.id));
  let seen = 0;
  type Head = { title: string; year: string; tmdb: number; ok: boolean };
  const done = (h: Head | null) => {
    if (!h || !h.ok) return;
    seen++;
    const hn = splitTmdbTag(h.title).name;
    const ex = (byName.get(normalize(noYear(hn))) || []).find(c => !yearsConflict(c.year, h.year) && (!h.tmdb || !c.tmdbId || c.tmdbId === h.tmdb));
    if (ex) {
      let ch = false;
      if (!(ex.cats || []).includes(cat)) { ex.cats = [...(ex.cats || []), cat]; ch = true; }
      if (!ex.redeflix && ex.origin === 'saimo') { ex.redeflix = which; ch = true; }
      if (!ex.tmdbId && h.tmdb) { ex.tmdbId = h.tmdb; ch = true; }
      if (ch) touched.push(ex);
      return;
    }
    const f = fichaIndex.get(`s|${h.title}`);
    let id = `rf-${hash(`${which}|${h.title}|${h.year}`)}`;
    while (have.has(id)) id += 'x';
    have.add(id);
    const t: Title = {
      id, kind: 's', title: hn, raw: hn !== h.title ? h.title : undefined, letter: letterOf(hn), year: h.year || undefined, tmdbId: h.tmdb || f?.tmdbId, poster: f?.poster,
      genres: f?.genres || [], cats: [cat], origin: 'saimo', redeflix: which,
    };
    added.push(t);
    (byName.get(normalize(noYear(hn))) || byName.set(normalize(noYear(hn)), []).get(normalize(noYear(hn)))!).push(t);
  };
  let cur: Head | null = null;
  for (const l of lines(text)) {
    if (!l) continue;
    if (l[0] === '@') {
      done(cur);
      const h = l.slice(1).split('\t');
      const title = (h[0] || '').trim();
      cur = title ? { title, year: /^(?:19|20)\d{2}$/.test((h[1] || '').trim()) ? h[1].trim() : '', tmdb: parseInt(h[2], 10) || splitTmdbTag(title).id || 0, ok: false } : null;
      continue;
    }
    // só entra a série que tem ao menos um episódio com fonte que dê para montar
    if (cur && !cur.ok) { const c = l.split('\t'); if (c.length >= 4 && c[3].split(',').some(u => buildUrl(u, vod.bases))) cur.ok = true; }
  }
  done(cur);
  return { added, touched, seen };
}

// ---------- fontes de reprodução ----------
const letterCache = new Map<string, Promise<string>>();
function letterFile(base: string, prefix: string, letter: string): Promise<string> {
  const k = `${base}${prefix}-${letter}`;
  let p = letterCache.get(k);
  if (!p) {
    p = (async () => {
      for (const l of letter === '#' ? ['%23', '0'] : [letter]) { const t = await safeGet(base, `${prefix}-${l}.txt`); if (t) return t; }
      return '';
    })();
    letterCache.set(k, p);
  }
  return p;
}
/** redeflix/links-*.txt são grandes (até uns 20 MB): ficam guardados por 3 horas e só saem na atualização forçada. */
const rfCache = new Map<string, { at: number; p: Promise<string> }>();
function redeflixText(base: string, which: 'animes' | 'doramas'): Promise<string> {
  const k = `${base}|${which}`, hit = rfCache.get(k);
  if (hit && Date.now() - hit.at < 3 * 3600e3) return hit.p;
  const p = safeGet(base, `redeflix/links-${which}.txt`);
  rfCache.set(k, { at: Date.now(), p });
  // download que falhou não pode virar "não existe" por 3 horas
  void p.then(t => { if (!t && rfCache.get(k)?.p === p) rfCache.delete(k); });
  return p;
}
export const clearCatalogCache = (hard = false) => { letterCache.clear(); if (hard) { rfCache.clear(); esquecerDetecoes(); } };

/** Monta o endereço: "2:pasta/arquivo" usa a base 2 do indice.txt; sem extensão vira .mp4. */
export function buildUrl(raw: string, bases: string[]): string {
  const v = raw.trim();
  if (!v || v.includes('desativado.invalid')) return '';
  if (/^https?:\/\//i.test(v)) return unwrapProxy(v);
  const i = v.indexOf(':');
  if (i <= 0 || i === v.length - 1) return '';
  const b = bases[parseInt(v.slice(0, i), 10)];
  if (!b || b.includes('desativado.invalid')) return '';
  const tail = v.slice(i + 1).trim();
  return tail.includes('.') ? b + tail : `${b}${tail}.mp4`;
}
function unwrapProxy(u: string): string {
  if (!u.includes('/api/proxy?')) return u;
  const m = /[?&]url=([^&]+)/.exec(u);
  if (!m) return u;
  try { const o = decodeURIComponent(m[1]); return /^https?:/i.test(o) ? o : u; } catch { return u; }
}

/** Ordena: versão preferida primeiro; dentro dela https direto, depois relay (api/stream), depois o resto. */
function orderSources(groups: { tag: string; urls: string[] }[], bases: string[], pref: string, marcas?: Map<string, string>): Source[] {
  const out: Source[] = [];
  const seen = new Set<string>();
  const tags = [...new Set([pref, ...groups.map(g => g.tag)])];
  for (const tag of tags) {
    const https: Source[] = [], relay: Source[] = [], other: Source[] = [];
    for (const g of groups) {
      if (g.tag !== tag) continue;
      for (const raw of g.urls) {
        const url = buildUrl(raw, bases);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const quality = markOf(marcas, raw);
        const src: Source = quality ? { url, tag, quality } : { url, tag };
        if (url.includes('api/stream')) relay.push({ ...src, relay: true });
        else if (/^https:/i.test(url)) https.push(src);
        else other.push(src);
      }
    }
    // marcas.txt: as fontes 4K passam à frente (ordem estável dentro de cada grupo)
    const first4k = (a: Source, b: Source) => Number(b.quality === '4k') - Number(a.quality === '4k');
    https.sort(first4k); other.sort(first4k);
    out.push(...https, ...relay.slice(0, https.length ? 0 : 1), ...other);
  }
  return out;
}

/** Resolve um endereço "relay" (api/stream) para o link final. */
export async function resolveRelay(url: string): Promise<string> {
  const r = await netFetch(url + (url.includes('?') ? '&json=1' : '?json=1'));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as { url?: string };
  if (!j.url) throw new Error('sem link');
  return unwrapProxy(j.url);
}

/** Mesmo texto, ou mesmo nome sem o ano — mas nunca dois filmes com anos diferentes (Duna 1984 ≠ Duna 2021). */
const sameTitle = (a: string, b: string, yearB = '') => {
  if (a === b) return true;
  const x = splitTmdbTag(a), y = splitTmdbTag(b);
  if (x.id && y.id && x.id !== y.id) return false; // "[id]" diferentes: filmes diferentes de mesmo nome
  return normalize(noYear(x.name)) === normalize(noYear(y.name)) && !yearsConflict(explicitYear(x.name), explicitYear(y.name) || yearB);
};

/** Escolhe entre linhas candidatas: texto igual > mesmo ano > sem ano. Se só há outro ano, não devolve nada. */
function pickByTitle<T>(rows: T[], nameOf: (r: T) => string, t: Title): T | undefined {
  const tt = splitTmdbTag(t.title);
  const want = normalize(noYear(t.title));
  const ty = explicitYear(tt.name) || t.year || '';
  const same: T[] = [], loose: T[] = [];
  for (const r of rows) {
    const name = nameOf(r).trim();
    if (name === t.title) return r;
    const nt = splitTmdbTag(name);
    if (normalize(noYear(name)) === want || (!nt.tagged && name.startsWith(t.title) && /^\s*[([]/.test(name.slice(t.title.length)))) { same.push(r); continue; }
    // um lado com "[id]" e o outro sem: mesmo nome, desde que não seja o "[id]" de outro filme
    if ((nt.tagged || tt.tagged) && normalize(noYear(nt.name)) === normalize(noYear(tt.name))) {
      const id = tt.id || t.tmdbId;
      if (!(nt.id && id && nt.id !== id)) loose.push(r);
    }
  }
  const yr = (r: T) => explicitYear(splitTmdbTag(nameOf(r)).name);
  const fit = same.filter(r => !yearsConflict(yr(r), ty));
  const exactYear = ty ? fit.find(r => yr(r) === ty) : undefined;
  if (exactYear) return exactYear;
  // sabemos o ano e o arquivo tem o mesmo nome com OUTRO ano: a linha sem ano é ambígua (pode ser o outro filme) → não arrisca
  if (ty && same.some(r => yearsConflict(yr(r), ty))) return undefined;
  const hit = fit.find(r => !yr(r)) || fit[0];
  if (hit) return hit;
  // sem linha igual: aceita a que difere só pelo "[id]", mas só se não houver dúvida sobre qual é
  const lf = loose.filter(r => !yearsConflict(yr(r), ty));
  const ids = new Set(lf.map(r => splitTmdbTag(nameOf(r)).id || 0));
  return lf.length && ids.size === 1 ? lf[0] : undefined;
}

type ResolveCtx = Pick<Vod, 'base' | 'bases'> & Partial<Pick<Vod, 'marcas' | 'reserved'>>;

async function resolveMovieOne(vod: ResolveCtx, t: Title, pref: string): Promise<Source[]> {
  // filmes-<LETRA>.txt primeiro; reservado-<LETRA>.txt (se o índice o declara) só quando o filme não está lá
  for (const prefix of ['filmes', 'reservado']) {
    if (prefix === 'reservado' && !vod.reserved?.includes(t.letter)) break;
    const text = await letterFile(vod.base, prefix, t.letter);
    const rows = lines(text).map(l => l.split('\t')).filter(c => c.length >= 2 && !c[0].startsWith('@'));
    const hit = pickByTitle(rows, c => c[0], t);
    if (!hit) continue;
    const groups = hit.slice(1).map(f => { const at = f.indexOf('='); return at > 0 ? { tag: f.slice(0, at).trim().toLowerCase(), urls: f.slice(at + 1).split(',') } : { tag: '', urls: f.split(',') }; });
    const r = orderSources(groups, vod.bases, pref, vod.marcas);
    if (r.length) return r;
  }
  return [];
}

/** Linhas dos episódios de uma série dentro de um pedaço. Cada série abre com "@título ⇥ ano [⇥ id TMDB]": o ano do cabeçalho separa séries de mesmo nome. */
function blockOf(chunk: string, title: string, year = ''): string[] {
  const out: string[] = [];
  let inside = false;
  const want = explicitYear(splitTmdbTag(title).name) || year;
  // 1ª passada: texto idêntico; 2ª: mesmo nome sem diferenciar o ano do nome (mas nunca trocando de ano)
  for (const exact of [true, false]) {
    for (const l of lines(chunk)) {
      if (l.startsWith('@')) {
        if (inside) break;
        const h = l.slice(1).split('\t');
        const name = h[0].trim();
        const hy = /^(?:19|20)\d{2}$/.test((h[1] || '').trim()) ? h[1].trim() : '';
        inside = (exact ? name === title : sameTitle(name, title, year)) && !yearsConflict(hy, want);
        continue;
      }
      if (inside) out.push(l);
    }
    if (out.length) break;
    inside = false;
  }
  return out;
}

function parseEpisodeLines(block: string[], bases: string[], pref: string, marcas?: Map<string, string>): Episode[] {
  const map = new Map<string, { season: number; episode: number; groups: { tag: string; urls: string[] }[] }>();
  for (const l of block) {
    const c = l.trim().split('\t');
    if (c.length < 4) continue;
    const season = parseInt(c[0], 10) || 1, episode = parseInt(c[1], 10) || 1;
    const k = `${season}x${episode}`;
    let e = map.get(k);
    if (!e) { e = { season, episode, groups: [] }; map.set(k, e); }
    e.groups.push({ tag: c[2].trim().toLowerCase(), urls: c[3].split(',') });
  }
  return [...map.values()].map(e => ({ season: e.season, episode: e.episode, sources: orderSources(e.groups, bases, pref, marcas) })).filter(e => e.sources.length)
    .sort((a, b) => a.season - b.season || a.episode - b.episode);
}

/** Nome da linha de série do índice (series-X.txt) com o ano da coluna própria, para o desempate por ano. */
const seriesRowName = (c: string[]) => { const y = (c[1] || '').trim(); return /^(?:19|20)\d{2}$/.test(y) && !explicitYear(c[0]) ? `${c[0].trim()} (${y})` : c[0]; };

async function resolveEpisodesOne(vod: ResolveCtx, t: Title, pref: string): Promise<Episode[]> {
  const yr = explicitYear(t.title) || t.year || '';
  // animes e doramas do redeflix: título e episódios no mesmo arquivo
  if (t.redeflix) {
    const eps = parseEpisodeLines(blockOf(await redeflixText(vod.base, t.redeflix), t.title, yr), vod.bases, pref, vod.marcas);
    if (eps.length) return eps;
  }
  const idx = await letterFile(vod.base, 'series', t.letter);
  const rows = lines(idx).map(l => l.split('\t')).filter(c => c.length >= 3 && !c[0].startsWith('@'));
  const row = pickByTitle(rows, seriesRowName, t);
  const chunk = row ? parseInt(row[2], 10) || 0 : 0;
  const rowYear = row && /^(?:19|20)\d{2}$/.test((row[1] || '').trim()) ? row[1].trim() : yr;
  const text = await safeGet(vod.base, `series-${enc(t.letter)}-${chunk}.txt`) || await (t.letter === '#' ? safeGet(vod.base, `series-0-${chunk}.txt`) : Promise.resolve(''));
  let eps = parseEpisodeLines(blockOf(text, row ? row[0].trim() : t.title, rowYear), vod.bases, pref, vod.marcas);
  if (eps.length) return eps;
  for (const k of ['animes', 'doramas'] as const) {
    if (t.redeflix === k) continue;
    eps = parseEpisodeLines(blockOf(await redeflixText(vod.base, k), t.title, yr), vod.bases, pref, vod.marcas);
    if (eps.length) return eps;
  }
  return [];
}

// ---------- classificação / busca ----------
export const KIDS_MAX_AGE = 12;
const has = (t: Title, w: string) => (t.cats || []).some(c => normalize(c).includes(w)) || t.genres.some(g => normalize(g).includes(w));
export type Group = 'todos' | 'filmes' | 'series' | 'animes' | 'doramas' | 'novelas' | 'kids';
export function inGroup(t: Title, g: Group): boolean {
  const anime = has(t, 'anime'), dorama = has(t, 'dorama');
  switch (g) {
    case 'todos': return true;
    case 'filmes': return t.kind === 'f' && !anime && !dorama;
    case 'series': return t.kind === 's' && !anime && !dorama;
    case 'animes': return anime;
    case 'doramas': return dorama;
    case 'novelas': return has(t, 'novela');
    case 'kids': return has(t, 'kids') || has(t, 'infantil') || (t.age !== undefined && t.age <= KIDS_MAX_AGE && has(t, 'animacao'));
  }
}
const KIDS_GENRES = ['animacao', 'familia', 'infantil', 'kids'];
/** Perfil Kids: só títulos com classificação conhecida até 12 anos (ou, sem detalhes.txt, de gênero infantil). */
export function kidsOk(t: Title, hasDetails: boolean): boolean {
  if (t.age !== undefined) return t.age <= KIDS_MAX_AGE;
  return !hasDetails && (t.genres.some(g => KIDS_GENRES.some(k => normalize(g).includes(k))) || has(t, 'kids') || has(t, 'infantil'));
}
const ADULT_RE = /(?:^|[^a-z0-9])(?:adult|adulto|adultos|xxx|porn|porno|sexo|sex|erotic|erotico|hentai)(?:[^a-z0-9]|$)|\+18|18\+/;
export function isAdult(name: string, group = ''): boolean {
  return ADULT_RE.test(stripAccents(`${group} ${name}`).toLowerCase().replace(/adult swim/g, ' '));
}

/** Nomes sob os quais o título pode aparecer nos arquivos do catálogo (o do arquivo, com "[id]", vem primeiro). */
const names = (t: Title): Title[] => [t.raw ? { ...t, title: t.raw, raw: undefined, alts: undefined } : t, ...(t.alts || []).map(a => ({ ...t, title: a.title, raw: undefined, letter: a.letter, alts: undefined }))];

export async function resolveMovie(vod: ResolveCtx, t: Title, pref: string): Promise<Source[]> {
  if (t.direct) return t.direct;
  for (const n of names(t)) { const r = await resolveMovieOne(vod, n, pref); if (r.length) return r; }
  return [];
}
export async function resolveEpisodes(vod: ResolveCtx, t: Title, pref: string): Promise<Episode[]> {
  if (t.eps) return t.eps;
  if (t.addon) return addonEpisodes(t);
  for (const n of names(t)) { const r = await resolveEpisodesOne(vod, n, pref); if (r.length) return r; }
  return [];
}
