import { useSyncExternalStore } from 'react';
import type { Addon, FavTitle, MyTorrent, Profile, Progress } from './types';
import { hash } from './util';

export type Prefs = {
  /** proxy CORS opcional (ex.: Cloudflare Worker); vazio = usa /api/proxy do site, se existir */
  proxy: string;
  openIn: 'home' | 'channel';
  versao: 'dub' | 'leg';
  autoNext: boolean;
  skipIntro: boolean;
  zeroDelay: 'off' | 'balanced' | 'aggressive';
  smartAudio: boolean;
  askProfile: boolean;
  askMigrated?: boolean;
  subFont: 'padrao' | 'classica' | 'mono';
  subSize: number;
  subColor: 'branco' | 'amarelo' | 'verde' | 'ciano';
  subBg: 'nenhum' | 'caixa' | 'sombra';
  subPos: 'baixo' | 'meio' | 'alto';
  accent: string;
  lookV: number;
  bg: 'escuro' | 'grafite' | 'preto' | 'azul';
  anim: 'suaves' | 'reduzidas';
  intro: boolean;
  regionais: 'agrupar' | 'todos' | 'escolher';
  regionaisEsc: string[];
  textSize: 'normal' | 'grande' | 'maior';
  bold: boolean;
  contrast: boolean;
  strongFocus: boolean;
  brightness: number;
  /** motor de torrent próprio (TorrServer): só existe para quem ligar */
  torrentOn: boolean;
  /** browser = WebTorrent dentro do navegador (só peers WebRTC); server = TorrServer externo */
  torrentMode: 'browser' | 'server';
  torrentUrl: string;
  /** listas cifradas (formato protegido do Saimo): id de 4 letras e chave de 32 bytes em hexadecimal, dados por quem publica o catálogo */
  cofreId?: string;
  cofreChave?: string;
  /** id do tema escolhido em Ajustes → Temas (vazio = visual padrão) */
  tema?: string;
};

export const DEFAULT_PREFS: Prefs = {
  openIn: 'home', versao: 'dub', autoNext: true, skipIntro: false, zeroDelay: 'balanced', smartAudio: true, askProfile: true, askMigrated: true,
  subFont: 'padrao', subSize: 1, subColor: 'branco', subBg: 'caixa', subPos: 'baixo',
  accent: '#E5232E', lookV: 2, bg: 'escuro', anim: 'suaves', intro: true, regionais: 'agrupar', regionaisEsc: [], textSize: 'normal', bold: false, contrast: false, strongFocus: false, brightness: 100, proxy: '', torrentOn: false, torrentMode: 'browser', torrentUrl: 'http://127.0.0.1:8090',
};

export type UserList = { id: string; name: string; link: string; file?: boolean; xtream?: { base: string; user: string; pass: string }; active: boolean; updatedAt: number; count: number };

type PData = {
  progress: Record<string, Progress>;
  favTitles: Record<string, FavTitle>;
  favChannels: string[];
  watched: string[];
  doneEps: string[];
  recentRadios: string[];
  searches: string[];
  lastChannel: string;
  chVariant: Record<string, number>;
  seconds: number;
  movies: number;
  epCounts: Record<string, number>;
};
const emptyP = (): PData => ({ progress: {}, favTitles: {}, favChannels: [], watched: [], doneEps: [], recentRadios: [], searches: [], lastChannel: '', chVariant: {}, seconds: 0, movies: 0, epCounts: {} });

export type State = {
  profiles: Profile[];
  active: string;
  prefs: Prefs;
  urls: { canais: string; filmes: string };
  lists: UserList[];
  addons: Addon[];
  torrents: MyTorrent[];
  tmdbKey: string;
  adultPin: string;
  adultOpen: boolean;
  kidsOpen: boolean;
  p: PData;
};

const ls = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? { ...(Array.isArray(d) ? {} : (d as object)), ...JSON.parse(v) } as T : d; } catch { return d; } },
  raw(k: string): string { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* cheio */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* ignora */ } },
};

type G = Pick<State, 'profiles' | 'active' | 'prefs' | 'urls' | 'lists' | 'tmdbKey' | 'adultPin' | 'addons' | 'torrents'>;
const MAIN: Profile = { id: 'principal', name: 'Principal', avatar: 'gato' };

function load(): State {
  const g = ls.get<Partial<G>>('nx:g', {});
  const profiles = g.profiles && g.profiles.length ? g.profiles : [MAIN];
  const active = profiles.some(p => p.id === g.active) ? (g.active as string) : profiles[0].id;
  return {
    profiles, active, prefs: { ...DEFAULT_PREFS, ...(g.prefs || {}), ...(g.prefs && g.prefs.lookV !== 2 ? { lookV: 2, ...(g.prefs.accent === '#4FE3D0' || !g.prefs.accent ? { accent: '#E5232E' } : {}) } : {}), ...(g.prefs && !g.prefs.askMigrated ? { askProfile: true, askMigrated: true } : {}) }, urls: { canais: '', filmes: '', ...(g.urls || {}) }, lists: g.lists || [], addons: g.addons || [], torrents: g.torrents || [],
    tmdbKey: g.tmdbKey || ls.raw('sp-tmdb'), adultPin: g.adultPin || '', adultOpen: false, kidsOpen: false,
    p: { ...emptyP(), ...ls.get<Partial<PData>>(`nx:p:${active}`, {}) },
  };
}

let state: State = load();
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
let tg: number | undefined, tp: number | undefined;

function persistG() {
  window.clearTimeout(tg);
  tg = window.setTimeout(() => ls.set('nx:g', { profiles: state.profiles, active: state.active, prefs: state.prefs, urls: state.urls, lists: state.lists, addons: state.addons, torrents: state.torrents, tmdbKey: state.tmdbKey, adultPin: state.adultPin }), 150);
}
function persistP() {
  window.clearTimeout(tp);
  const id = state.active, data = state.p;
  tp = window.setTimeout(() => ls.set(`nx:p:${id}`, data), 300);
}
function set(patch: Partial<State>, g = false, p = false) {
  state = { ...state, ...patch };
  if (g) persistG();
  if (p) persistP();
  emit();
}
const setP = (patch: Partial<PData>) => set({ p: { ...state.p, ...patch } }, false, true);

export const getState = () => state;
export function useStore(): State { return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state); }

// ---------- códigos ----------
export const hashCode = (id: string, code: string) => hash(`nx-pin:${id}:${code}`);

// ---------- prefs / configurações ----------
export const setPrefs = (patch: Partial<Prefs>) => set({ prefs: { ...state.prefs, ...patch } }, true);
export const setUrls = (patch: Partial<State['urls']>) => set({ urls: { ...state.urls, ...patch } }, true);
export const setAddons = (addons: Addon[]) => set({ addons }, true);
export const setLists = (lists: UserList[]) => set({ lists }, true);
export const setTorrents = (torrents: MyTorrent[]) => set({ torrents }, true);
export const setTmdbKey = (k: string) => { ls.del('sp-tmdb'); set({ tmdbKey: k.trim() }, true); };
export const setAdultPin = (pin: string) => set({ adultPin: pin ? hashCode('adult', pin) : '' }, true);
export const checkAdultPin = (pin: string) => !!state.adultPin && hashCode('adult', pin) === state.adultPin;
export const setAdultOpen = (v: boolean) => set({ adultOpen: v });

// ---------- perfis ----------
export const activeProfile = (s: State = state): Profile => s.profiles.find(p => p.id === s.active) || s.profiles[0];

export function switchProfile(id: string) {
  if (id === state.active) return;
  ls.set(`nx:p:${state.active}`, state.p);
  const p = { ...emptyP(), ...ls.get<Partial<PData>>(`nx:p:${id}`, {}) };
  set({ active: id, p, kidsOpen: false, adultOpen: false }, true);
}
export function saveProfile(pr: Profile) {
  const exists = state.profiles.some(x => x.id === pr.id);
  set({ profiles: exists ? state.profiles.map(x => (x.id === pr.id ? pr : x)) : [...state.profiles, pr] }, true);
}
export function deleteProfile(id: string) {
  if (state.profiles.length <= 1) return;
  ls.del(`nx:p:${id}`);
  const profiles = state.profiles.filter(p => p.id !== id);
  set({ profiles }, true);
  if (state.active === id) switchProfile(profiles[0].id);
}
export const setKidsOpen = (v: boolean) => set({ kidsOpen: v });

// ---------- progresso / assistidos / estatísticas ----------
export function saveProgress(pr: Omit<Progress, 'percent' | 'updatedAt'>) {
  const d = pr.duration, pos = pr.position;
  const next = { ...state.p.progress };
  const watched = new Set(state.p.watched), done = new Set(state.p.doneEps);
  let movies = state.p.movies;
  const frac = d > 0 ? pos / d : 0;
  if (frac >= 0.9) {
    if (pr.kind === 'f') { if (!watched.has(pr.key)) { watched.add(pr.key); movies++; } } else { watched.add(pr.key); done.add(`${pr.key}|${pr.season}|${pr.episode}`); }
  }
  if (pos < 30 || frac > 0.95) delete next[pr.key];
  else next[pr.key] = { ...pr, percent: Math.round(frac * 100), updatedAt: Date.now() };
  setP({ progress: next, watched: [...watched], doneEps: [...done], movies });
}
export function removeProgress(key: string) { const n = { ...state.p.progress }; delete n[key]; setP({ progress: n }); }
export const clearProgress = () => setP({ progress: {} });
export const markWatched = (key: string) => { if (!state.p.watched.includes(key)) setP({ watched: [...state.p.watched, key] }); };
export const addWatchTime = (sec: number) => { if (sec > 0 && sec < 120) state.p.seconds += sec, persistP(); };
export const resetStats = () => setP({ seconds: 0, movies: 0, doneEps: [] });

// ---------- favoritos ----------
export function toggleFavTitle(f: Omit<FavTitle, 'at'>): boolean {
  const n = { ...state.p.favTitles };
  const had = !!n[f.key];
  if (had) delete n[f.key]; else n[f.key] = { ...f, at: Date.now() };
  setP({ favTitles: n });
  return !had;
}
export function toggleFavChannel(name: string): boolean {
  const had = state.p.favChannels.includes(name);
  setP({ favChannels: had ? state.p.favChannels.filter(x => x !== name) : [...state.p.favChannels, name] });
  return !had;
}
export const setEpCount = (key: string, n: number) => { if (state.p.epCounts[key] !== n) setP({ epCounts: { ...state.p.epCounts, [key]: n } }); };

// ---------- recentes ----------
export const setLastChannel = (name: string) => { if (state.p.lastChannel !== name) setP({ lastChannel: name }); };
export const setChVariant = (name: string, i: number) => { if (state.p.chVariant[name] !== i) setP({ chVariant: { ...state.p.chVariant, [name]: i } }); };
export const addRecentRadio = (id: string) => setP({ recentRadios: [id, ...state.p.recentRadios.filter(x => x !== id)].slice(0, 12) });
export const addSearch = (q: string) => { const t = q.trim(); if (t.length > 1) setP({ searches: [t, ...state.p.searches.filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 10) }); };
export const clearSearches = () => setP({ searches: [] });

// ---------- backup ----------
export function exportBackup(): string {
  ls.set(`nx:p:${state.active}`, state.p);
  const perfis: Record<string, unknown> = {};
  for (const p of state.profiles) perfis[p.id] = p.id === state.active ? state.p : ls.get(`nx:p:${p.id}`, emptyP());
  return JSON.stringify({ app: 'nexora-iptv', versao: 2, g: { profiles: state.profiles, active: state.active, prefs: state.prefs, urls: state.urls, lists: state.lists, addons: state.addons, torrents: state.torrents, tmdbKey: state.tmdbKey, adultPin: state.adultPin }, perfis }, null, 1);
}
export function importBackup(text: string) {
  const j = JSON.parse(text);
  if (j?.app !== 'nexora-iptv' || !j.g) throw new Error('Este arquivo não é um backup do Nexora.IPTV.');
  for (const [id, data] of Object.entries(j.perfis || {})) ls.set(`nx:p:${id}`, data);
  ls.set('nx:g', j.g);
  state = load();
  emit();
}
