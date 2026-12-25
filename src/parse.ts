import { hash, normalize, squash } from './util';
import type { Channel, Episode, Source, Title, Variant } from './types';
import { categoriasEspeciaisDoGrupo, classificarItem, limparRotuloGrupo, letraDoTitulo, tituloDaSerie, tituloDoFilme, type MarcaEpisodio } from './classify';

export type Entry = { name: string; logo: string; group: string; url: string; kind: 'live' | 'movie' | 'series'; /** marca S01E02 etc. quando é episódio */ marca?: MarcaEpisodio; referer?: string; userAgent?: string; clearKey?: string };

function attrs(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w-]+)=(?:"([^"]*)"|'([^']*)'|([^\s",]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '').trim();
  return out;
}

/** O título é o texto depois da última vírgula que está fora de aspas. */
function titleOf(line: string): string {
  let inQ = '';
  let last = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) { if (ch === inQ) inQ = ''; } else if (ch === '"' || ch === "'") inQ = ch;
    else if (ch === ',') last = i;
  }
  return last >= 0 ? line.slice(last + 1).trim() : '';
}

/** Descobre se é canal, filme ou série (regras do Saimo: marca de episódio, extensão de vídeo, endereço /movie/ /series/ /live/ e grupo). */
export function guessKind(url: string, category: string, name = '', declared = ''): Entry['kind'] {
  const t = classificarItem(url, name, category, declared).tipo;
  return t === 'canal' ? 'live' : t === 'filme' ? 'movie' : 'series';
}

/** Tira "(2019)", "[Dublado]", "1080p", etc. do nome e devolve também o ano. */
export function cleanTitle(raw: string): { title: string; year: string } {
  let t = raw;
  let year = '';
  const ym = t.match(/[([{]\s*((?:19|20)\d{2})\s*[)\]}]/) || t.match(/\b((?:19|20)\d{2})\s*$/);
  if (ym) year = ym[1];
  t = t.replace(/[([{][^)\]}]*[)\]}]/g, ' ');
  t = t.replace(/\b(dublado|dual audio|dual|legendado|leg|dub|nacional|4k|uhd|fhd|hd|sd|hdr|1080p|720p|480p|2160p|web-?dl|bluray|brrip|hdrip|webrip|hdtv|cam|h\.?26[45]|x26[45])\b/gi, ' ');
  t = t.replace(/^\s*(filmes?|series?|s[eé]ries?)\s*[|:\-]\s*/i, ' ');
  t = t.replace(/\b((?:19|20)\d{2})\s*$/, ' ');
  t = t.replace(/[\s._-]+/g, ' ').trim();
  return { title: t || raw.trim(), year };
}

/** Lê um M3U linha a linha, sem guardar o texto todo (listas de centenas de MB). Cada endereço devolve a entrada pronta. */
export class LeitorM3U {
  private meta = ''; private group = ''; private referer = ''; private ua = ''; private key = '';
  linha(raw: string): Entry | null {
    const l = raw.trim();
    if (!l) return null;
    if (l.startsWith('#EXTINF')) { this.meta = l; return null; }
    if (l.startsWith('#EXTGRP:')) { this.group = l.slice(8).trim(); return null; }
    if (/^#EXTVLCOPT:http-referrer=/i.test(l)) { this.referer = l.split('=').slice(1).join('=').trim(); return null; }
    if (/^#EXTVLCOPT:http-user-agent=/i.test(l)) { this.ua = l.split('=').slice(1).join('=').trim(); return null; }
    if (/^#KODIPROP:inputstream\.adaptive\.license_key=/i.test(l)) { this.key = l.split('=').slice(1).join('=').trim(); return null; }
    if (l.startsWith('#')) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(l)) return null;
    const a = attrs(this.meta);
    const name = titleOf(this.meta) || a['tvg-name'] || l;
    const g = a['group-title'] || this.group || 'Outros';
    // endereço com opções do VLC ("url|User-Agent=…") não conta para a classificação
    const bar = l.indexOf('|');
    const clean = bar > 0 && l.slice(bar + 1).includes('=') ? l.slice(0, bar).trim() : l;
    const cl = classificarItem(clean, name, g, a['tvg-type'] || a['type'] || a['media-type'] || '');
    const e: Entry = { name, logo: a['tvg-logo'] || a['logo'] || '', group: g, url: clean, kind: cl.tipo === 'canal' ? 'live' : cl.tipo === 'filme' ? 'movie' : 'series' };
    if (cl.tipo === 'episodio') e.marca = cl.marca;
    if (this.referer) e.referer = this.referer;
    if (this.ua) e.userAgent = this.ua;
    if (this.key && !/^https?:/i.test(this.key)) e.clearKey = this.key;
    this.meta = ''; this.group = ''; this.referer = ''; this.ua = ''; this.key = '';
    return e;
  }
}

export function parseM3U(text: string): Entry[] {
  const out: Entry[] = [];
  const r = new LeitorM3U();
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const e = r.linha(raw);
    if (e) out.push(e);
  }
  return out;
}

/** Canais de uma lista M3U: o mesmo nome vira um canal só, com várias fontes. */
export class AcumuladorCanais {
  private map = new Map<string, Channel>();
  constructor(private prefix = 'mine') {}
  add(e: Entry): void {
    if (e.kind !== 'live') return;
    const k = normalize(e.name);
    const v: Variant = { url: e.url, referer: e.referer, userAgent: e.userAgent, clearKey: e.clearKey };
    const q = e.name.match(/\b(4k|uhd|fhd|hd|sd|1080p|720p|480p)\b/i);
    if (q) v.quality = q[1].toUpperCase();
    const c = this.map.get(k);
    if (c) { if (!c.variants.some(x => x.url === e.url)) c.variants.push(v); return; }
    this.map.set(k, { id: `${this.prefix}-${hash(k)}`, number: 0, name: e.name, category: e.group || 'Minhas listas', logo: e.logo, variants: [v], mine: true });
  }
  done(): Channel[] { return [...this.map.values()]; }
}

export function entriesToChannels(entries: Entry[], prefix = 'mine'): Channel[] {
  const a = new AcumuladorCanais(prefix);
  for (const e of entries) a.add(e);
  return a.done();
}

const VERSAO = (v: string) => (v === 'leg' ? 'leg' : 'dub');

/**
 * Filmes e séries de uma lista M3U, agrupados como o Saimo faz: o mesmo filme em dublado e legendado vira um título com as duas
 * versões; os episódios do mesmo programa (e ano) ficam juntos. Capa repetida em mais de 3 títulos é marca do servidor e é descartada.
 */
export class AcumuladorTitulos {
  private out: Title[] = [];
  private movies = new Map<string, Title>();
  private shows = new Map<string, { t: Title; eps: Map<string, Episode> }>();
  private used = new Set<string>();
  private logoUse = new Map<string, number>();
  constructor(private prefix = 'mine') {}
  private uniqueId(base: string) { let id = base; while (this.used.has(id)) id += 'x'; this.used.add(id); return id; }
  private noteLogo(t: Title, logo: string) {
    if (!logo) return;
    if (!t.poster) { t.poster = logo; this.logoUse.set(logo, (this.logoUse.get(logo) || 0) + 1); }
  }
  add(e: Entry): void {
    if (e.kind === 'live') return;
    const prefix = this.prefix;
    const genre = limparRotuloGrupo(e.group).replace(/,/g, ' ').trim();
    const extra = categoriasEspeciaisDoGrupo(e.group);
    const addMeta = (t: Title) => {
      this.noteLogo(t, e.logo);
      if (genre && !t.genres.includes(genre)) t.genres.push(genre);
      for (const c of extra) if (!(t.cats || []).includes(c)) (t.cats ||= []).push(c);
    };
    if (e.kind === 'movie') {
      const m = tituloDoFilme(e.name, e.group);
      if (!m.titulo) return;
      const k = squash(m.titulo);
      let t = this.movies.get(k);
      if (!t) {
        t = { id: this.uniqueId(`${prefix}-f-${hash(k)}`), kind: 'f', title: m.titulo, letter: letraDoTitulo(m.titulo), year: m.ano || undefined, genres: [], cats: [e.group], origin: 'list', direct: [] };
        this.movies.set(k, t); this.out.push(t);
      }
      addMeta(t);
      const v = VERSAO(m.versao);
      if (!(t.direct as Source[]).some(x => x.url === e.url)) (t.direct as Source[]).push({ url: e.url, tag: v });
      return;
    }
    const marca: MarcaEpisodio = e.marca || { temporada: 1, episodio: 1, inicio: e.name.length, forte: false };
    const sr = tituloDaSerie(e.name, marca.inicio, e.group);
    if (!sr.titulo) return;
    const k = `${squash(sr.titulo)}|${sr.ano}`;
    let reg = this.shows.get(k);
    if (!reg) {
      const t: Title = { id: this.uniqueId(`${prefix}-s-${hash(k)}`), kind: 's', title: sr.titulo, letter: letraDoTitulo(sr.titulo), year: sr.ano || undefined, genres: [], cats: [e.group], origin: 'list', eps: [] };
      reg = { t, eps: new Map() };
      this.shows.set(k, reg); this.out.push(t);
    }
    addMeta(reg.t);
    const ek = `${marca.temporada}|${marca.episodio}`;
    let ep = reg.eps.get(ek);
    if (!ep) { ep = { season: marca.temporada, episode: marca.episodio, sources: [] }; reg.eps.set(ek, ep); (reg.t.eps as Episode[]).push(ep); }
    if (!ep.sources.some(x => x.url === e.url)) ep.sources.push({ url: e.url, tag: VERSAO(sr.versao) });
  }
  done(): Title[] {
    // dublado antes de legendado dentro de cada episódio; episódios em ordem
    for (const { t } of this.shows.values()) {
      for (const ep of t.eps as Episode[]) ep.sources.sort((a, b) => Number(b.tag === 'dub') - Number(a.tag === 'dub'));
      (t.eps as Episode[]).sort((a, b) => a.season - b.season || a.episode - b.episode);
    }
    for (const t of this.out) if (t.poster && (this.logoUse.get(t.poster) || 0) > 3) t.poster = undefined;
    return this.out.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  }
}

export function entriesToTitles(entries: Entry[], prefix = 'mine'): Title[] {
  const a = new AcumuladorTitulos(prefix);
  for (const e of entries) a.add(e);
  return a.done();
}

// ---------- Xtream Codes ----------
const enc = encodeURIComponent;
export type Xtream = { base: string; user: string; pass: string };
export const xtLink = (x: Xtream) => `${x.base}/get.php?username=${enc(x.user)}&password=${enc(x.pass)}&type=m3u_plus&output=ts`;
export const xtApi = (x: Xtream, action = '') => `${x.base}/player_api.php?username=${enc(x.user)}&password=${enc(x.pass)}${action ? `&action=${action}` : ''}`;

/** Normaliza o endereço do servidor ("servidor.com:8080" → "http://servidor.com:8080"). */
export function xtServer(text: string): string | null {
  let t = (text || '').trim();
  if (!t || /\s/.test(t)) return null;
  if (!t.includes('://')) t = 'http://' + t;
  const m = /^(https?):\/\/([^/?#]+)([^?#]*)/i.exec(t);
  if (!m) return null;
  if (!/^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/.test(m[2])) return null;
  let path = m[3];
  if (['/get.php', '/player_api.php', '/panel_api.php', '/c', '/c/'].includes(path.toLowerCase())) path = '';
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}${path.replace(/\/+$/, '')}`;
}

/** Extrai servidor/usuário/senha de um link get.php ou player_api.php. */
export function xtFromLink(link: string): Xtream | null {
  const m = /^(https?:\/\/[^/?#]+(?:\/[^?#]*?)?)\/(?:get|player_api)\.php\?(.*)$/i.exec((link || '').trim());
  if (!m) return null;
  const q = new URLSearchParams(m[2].replace(/#.*$/, ''));
  const user = q.get('username'), pass = q.get('password');
  const base = xtServer(m[1]);
  return user && pass && base ? { base, user, pass } : null;
}

/** Mensagem de erro (em português) para a resposta do player_api; null = conta ok. */
export function xtCheck(json: unknown): string | null {
  const info = (json as { user_info?: Record<string, unknown> } | null)?.user_info;
  if (!info) return 'sem-api';
  const auth = String(info.auth ?? '').toLowerCase();
  if (auth !== '1' && auth !== 'true') return 'Usuário ou senha incorretos';
  const status = String(info.status ?? '');
  if (status && status.toLowerCase() !== 'active') return 'Essa conta não está ativa';
  const exp = Number(info.exp_date ?? 0);
  if (exp > 0 && exp <= Date.now() / 1000) return 'Essa conta venceu';
  return null;
}

// ---------- listas JSON simples ----------
export function parseJsonList(s: string): Entry[] {
  const j = JSON.parse(s);
  const a = Array.isArray(j) ? j : j.items || j.channels || j.results || j.movies;
  if (!Array.isArray(a)) throw Error('JSON sem lista de itens.');
  const out: Entry[] = [];
  for (const x of a as Record<string, unknown>[]) {
    const url = String(x.streamUrl || x.url || x.stream || '');
    if (!url) continue;
    const group = String(x.category || x.group || 'Outros');
    const t = String(x.type || '');
    const name = String(x.title ?? x.name ?? url);
    const cl = classificarItem(url, name, group, t);
    out.push({ name, logo: String(x.logo || x.poster || x.cover || x.image || ''), group, url, kind: cl.tipo === 'canal' ? 'live' : cl.tipo === 'filme' ? 'movie' : 'series', ...(cl.tipo === 'episodio' ? { marca: cl.marca } : {}) });
  }
  return out;
}

export function parseAnyList(text: string): Entry[] {
  const s = text.trim();
  if (s.startsWith('{') || s.startsWith('[')) return parseJsonList(s);
  if (!s.includes('#EXTINF')) throw Error('Formato não reconhecido. Use uma lista M3U.');
  return parseM3U(s);
}
