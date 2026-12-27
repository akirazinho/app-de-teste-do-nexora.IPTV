import { aplicarRegionais, pracasDe } from './regionais';
import { netFetch } from './net';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Channel, Novelinha, Program, Radio, Rail, SportEvent, Title } from './types';
import { loadChannels, loadEvents, loadGuide, loadRadios, loadRedeflix, loadRestricted, loadVod, novelinhaTitle, sortChannels, withSlash, isAdult, kidsOk, clearCatalogCache, type Vod } from './catalog';
import { kvGet, kvSet } from './db';
import { buildList, buildListFromFile, buildListsFromZip, dropListContent, loadListContent, saveListContent, type ListContent } from './lists';
import { activeProfile, getState, setLists, useStore, type UserList } from './store';
import { parseM3U, entriesToChannels, entriesToTitles } from './parse';
import { FRESH_MS, hash, isFresh } from './util';

type Status = { phase: 'idle' | 'loading' | 'ready' | 'error'; msg: string; error: string };

type Data = {
  status: Status;
  vod: Vod | null;
  channels: Channel[];
  titles: Title[];
  novelinhas: Title[];
  rails: Rail[];
  radios: Radio[];
  pracas: string[];
  guide: Map<string, Program[]>;
  events: SportEvent[];
  kids: boolean;
  hasSource: boolean;
  /** itens que entraram no catálogo nos últimos 7 dias */
  newTitles: Title[];
  newChannels: Channel[];
  /** quando o catálogo foi baixado da internet pela última vez (0 = ainda não) */
  updatedAt: number;
  tick: number;
  reload: (force?: boolean, silent?: boolean) => Promise<void>;
  /** lê redeflix/links-animes.txt ou links-doramas.txt (arquivo grande: só quando a aba é aberta) */
  loadExtra: (which: 'animes' | 'doramas') => Promise<void>;
  extraLoading: boolean;
  refreshEvents: () => Promise<void>;
  addList: (input: { name: string; link: string; user?: string; pass?: string }) => Promise<void>;
  addListFile: (input: { name: string; fileName: string; text: string }) => Promise<void>;
  /** Zip com várias listas M3U (pasta Canais, pasta Filmes-Series…). Devolve um resumo do que entrou. */
  addListsZip: (file: File, aviso?: (msg: string) => void) => Promise<string[]>;
  updateList: (id: string) => Promise<void>;
  toggleList: (id: string, active: boolean) => void;
  renameList: (id: string, name: string) => void;
  removeList: (id: string) => void;
  loadDemo: () => void;
  demo: boolean;
};

const Ctx = createContext<Data | null>(null);
export const useData = () => { const d = useContext(Ctx); if (!d) throw new Error('DataProvider ausente'); return d; };

type VodCache = Omit<Vod, never> & { at: number };

/**
 * Descobre o que entrou no catálogo desde a última leitura. Guarda no navegador os ids já vistos; o que aparece e não estava
 * lá ganha a data de hoje (vira "Novo" por 7 dias). Na primeira leitura de um endereço só registra, sem marcar nada.
 * A lista de ids só cresce: se um arquivo falhar numa leitura, o que voltar na seguinte não conta como novo.
 */
async function markNew(key: string, base: string, ids: string[]): Promise<Record<string, number>> {
  const now = Date.now();
  const prev = await kvGet<{ base: string; all: string[]; fresh: Record<string, number> } | null>(key).catch(() => null);
  const mine = new Set(ids);
  const fresh: Record<string, number> = {};
  let all = ids;
  if (prev && prev.base === base && Array.isArray(prev.all)) {
    const had = new Set(prev.all);
    for (const [id, ts] of Object.entries(prev.fresh || {})) if (now - ts < FRESH_MS && mine.has(id)) fresh[id] = ts;
    for (const id of ids) if (!had.has(id)) fresh[id] = now;
    all = [...prev.all, ...ids.filter(id => !had.has(id))].slice(-200000);
  }
  await kvSet(key, { base, all, fresh }).catch(() => undefined);
  return fresh;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const s = useStore();
  const [status, setStatus] = useState<Status>({ phase: 'idle', msg: '', error: '' });
  const [vod, setVod] = useState<Vod | null>(null);
  const [saimoCh, setSaimoCh] = useState<Channel[]>([]);
  const [mine, setMine] = useState<Record<string, ListContent>>({});
  const [radios, setRadios] = useState<Radio[]>([]);
  const [guide, setGuide] = useState<Map<string, Program[]>>(new Map());
  const [events, setEvents] = useState<SportEvent[]>([]);
  const [tick, setTick] = useState(0);
  const [demo, setDemo] = useState(false);
  const gen = useRef(0);
  const [updatedAt, setUpdatedAt] = useState(0);
  const lastLoad = useRef(Date.now());
  // animes e doramas do redeflix (lidos sob demanda) e canais restritos (só com o controle parental destravado)
  const [extras, setExtras] = useState<Title[]>([]);
  const [extraRev, setExtraRev] = useState(0);
  const [extraLoading, setExtraLoading] = useState(false);
  const extraWanted = useRef(new Set<'animes' | 'doramas'>());
  const [restrictedCh, setRestrictedCh] = useState<Channel[]>([]);

  const kids = !!activeProfile(s).kids;
  const canais = withSlash(s.urls.canais), filmes = withSlash(s.urls.filmes);

  // relógio (atualiza "no ar agora")
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60000); return () => clearInterval(t); }, []);

  const loadMine = useCallback(async () => {
    const out: Record<string, ListContent> = {};
    for (const l of s.lists) if (l.active) { const c = await loadListContent(l.id); if (c) out[l.id] = c; }
    setMine(out);
  }, [s.lists]);
  useEffect(() => { void loadMine(); }, [loadMine]);

  const reload = useCallback(async (force = false, silent = false) => {
    const my = ++gen.current;
    lastLoad.current = Date.now();
    const stale = () => my !== gen.current;
    if (!silent) setStatus({ phase: 'loading', msg: 'Carregando…', error: '' });
    if (force) { clearCatalogCache(true); await kvSet('cache-vod2', null); await kvSet('cache-ch', null); }
    if (silent) clearCatalogCache(); // atualização automática: também renova os endereços de reprodução
    // 1) abre rápido com o que já foi baixado antes
    if (!force && !silent) {
      const cv = await kvGet<VodCache | null>('cache-vod2');
      if (cv && cv.base === filmes && !stale()) setVod(cv);
      const cc = await kvGet<{ base: string; channels: Channel[] } | null>('cache-ch');
      if (cc && cc.base === canais && !stale()) setSaimoCh(cc.channels);
      if ((cv && cv.base === filmes) || (cc && cc.base === canais)) setStatus({ phase: 'ready', msg: 'Atualizando…', error: '' });
    }
    // 2) baixa a versão nova
    const errors: string[] = [];
    const jobs: Promise<void>[] = [];
    if (canais) jobs.push(loadChannels(canais).then(async c => {
      const fresh = await markNew('seen-ch', canais, c.map(x => x.id));
      for (const x of c) if (fresh[x.id]) x.added = fresh[x.id];
      if (stale()) return;
      setSaimoCh(c); setUpdatedAt(Date.now());
      void kvSet('cache-ch', { base: canais, channels: c });
    }).catch(e => { errors.push(`Canais: ${(e as Error).message}`); }));
    else setSaimoCh([]);
    if (filmes) jobs.push((async () => {
      try {
        const v = await loadVod(filmes, m => { if (!stale()) setStatus(x => ({ ...x, msg: m })); });
        const novId = (n: Novelinha) => 'nov-' + hash(n.id + n.title);
        const fresh = await markNew('seen-vod', filmes, [...v.titles.map(x => x.id), ...v.novelinhas.map(novId)]);
        for (const x of v.titles) if (fresh[x.id]) x.added = fresh[x.id];
        for (const n of v.novelinhas) if (fresh[novId(n)]) n.added = fresh[novId(n)];
        if (stale()) return;
        setVod(v); setUpdatedAt(Date.now());
        void kvSet('cache-vod2', { ...v, at: Date.now() });
      } catch (e) {
        if ((e as Error).message === 'M3U') {
          // o endereço é uma lista M3U única, não um catálogo Saimo
          const t = await netFetch(filmes.replace(/\/$/, ''), { cache: 'no-store' }).then(r => r.text());
          const en = parseM3U(t);
          const content: ListContent = { channels: entriesToChannels(en, 'u' + hash(filmes)), titles: entriesToTitles(en, 'u' + hash(filmes)) };
          if (!stale()) setMine(m => ({ ...m, __url: content }));
        } else errors.push(`Filmes e séries: ${(e as Error).message}`);
      }
    })());
    else setVod(null);
    await Promise.all(jobs);
    if (stale()) return;
    if (silent && !errors.length) setStatus(x => (x.phase === 'error' ? { phase: 'ready', msg: '', error: '' } : x));
    else setStatus(errors.length ? { phase: 'error', msg: '', error: errors.join('\n') } : { phase: 'ready', msg: '', error: '' });
    if (canais) {
      loadRadios(canais).then(r => { if (!stale()) setRadios(r); }).catch(() => undefined);
      setTimeout(() => { if (!stale()) loadGuide(canais).then(g => { if (!stale()) setGuide(g); }).catch(() => undefined); }, 2500);
    } else setRadios([]);
  }, [canais, filmes]);

  useEffect(() => { void reload(false); }, [reload]);

  // animes/doramas do redeflix: já pedidos antes são relidos (do cache de 3 h) quando o catálogo é atualizado
  const vodRef = useRef(vod); vodRef.current = vod;
  const loadExtra = useCallback(async (which: 'animes' | 'doramas') => {
    extraWanted.current.add(which);
    const v = vodRef.current;
    if (!v) return;
    setExtraLoading(true);
    try {
      const r = await loadRedeflix(v, which, v.titles);
      setExtras(prev => { const have = new Set(prev.map(t => t.id)); return [...prev, ...r.added.filter(t => !have.has(t.id))]; });
      setExtraRev(x => x + 1);
    } catch { /* sem o arquivo, a aba mostra só o que há no catálogo */ } finally { setExtraLoading(false); }
  }, []);
  useEffect(() => {
    if (!vod) { setExtras([]); return; }
    setExtras([]);
    for (const w of extraWanted.current) void loadExtra(w);
  }, [vod, loadExtra]);

  useEffect(() => {
    let alive = true;
    if (canais && s.adultOpen && !kids) void loadRestricted(canais).then(c => { if (alive) setRestrictedCh(c); }).catch(() => undefined);
    else setRestrictedCh([]);
    return () => { alive = false; };
  }, [canais, s.adultOpen, kids]);

  // atualização automática do catálogo a cada 15 minutos (filmes novos aparecem sem recarregar a página)
  const reloadRef = useRef(reload); reloadRef.current = reload;
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void reloadRef.current(false, true); }, 15 * 60 * 1000);
    // ao voltar para a aba/aplicativo depois de um tempo, já confere se há algo novo
    const onVis = () => { if (!document.hidden && Date.now() - lastLoad.current > 3 * 60 * 1000) void reloadRef.current(false, true); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  const mineChannels = useMemo(() => Object.values(mine).flatMap(c => c.channels), [mine]);
  const mineTitles = useMemo(() => Object.values(mine).flatMap(c => c.titles), [mine]);

  const channels = useMemo(() => {
    let all = [...saimoCh];
    const have = new Set(all.map(c => c.id));
    for (const c of mineChannels) if (!have.has(c.id)) all.push({ ...c });
    for (const c of restrictedCh) if (!have.has(c.id)) all.push({ ...c });
    if (demo) all.push(...DEMO_CHANNELS);
    if (!s.adultOpen || kids) all = all.filter(c => !isAdult(c.name, c.category));
    if (kids) all = all.filter(c => c.category === 'Infantil');
    return sortChannels(aplicarRegionais(all.map(c => ({ ...c })), s.prefs.regionais, s.prefs.regionaisEsc));
  }, [saimoCh, mineChannels, restrictedCh, s.adultOpen, kids, demo, s.prefs.regionais, s.prefs.regionaisEsc]);
  const pracas = useMemo(() => pracasDe([...saimoCh, ...mineChannels, ...restrictedCh]), [saimoCh, mineChannels, restrictedCh]);

  const hasDetails = !!vod?.hasDetails;
  const titles = useMemo(() => {
    const all = [...(vod?.titles || []), ...extras, ...mineTitles, ...(demo ? DEMO_TITLES : [])];
    return kids ? all.filter(t => kidsOk(t, hasDetails)) : all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vod, extras, extraRev, mineTitles, kids, hasDetails, demo]);

  const novelinhas = useMemo(() => (kids || !vod ? [] : vod.novelinhas.map((n: Novelinha) => novelinhaTitle(n, vod.novBase))), [vod, kids]);
  const rails = useMemo(() => {
    if (!vod) return [];
    return kids ? vod.rails.map(r => ({ ...r, items: r.items.filter(t => kidsOk(t, hasDetails)) })).filter(r => r.items.length) : vod.rails;
  }, [vod, kids, hasDetails]);

  const newTitles = useMemo(() => [...titles, ...novelinhas].filter(isFresh).sort((a, b) => (b.added || 0) - (a.added || 0)), [titles, novelinhas]);
  const newChannels = useMemo(() => channels.filter(isFresh).sort((a, b) => (b.added || 0) - (a.added || 0)), [channels]);

  const refreshEvents = useCallback(async () => { setEvents(await loadEvents(canais, saimoCh).catch(() => [])); }, [canais, saimoCh]);

  const addList = useCallback(async (input: { name: string; link: string; user?: string; pass?: string }) => {
    if (s.lists.length >= 10) throw new Error('Já são 10 listas: remova uma antes.');
    const { list, content } = await buildList(input);
    const id = 'l' + Date.now().toString(36);
    await saveListContent(id, content);
    setLists([...s.lists, { ...list, id }]);
  }, [s.lists]);

  const addListFile = useCallback(async (input: { name: string; fileName: string; text: string }) => {
    if (getState().lists.length >= 10) throw new Error('Já são 10 listas: remova uma antes.');
    const { list, content } = await buildListFromFile(input);
    const id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    await saveListContent(id, content);
    setLists([...getState().lists, { ...list, id }]);
  }, []);

  const addListsZip = useCallback(async (file: File, aviso?: (msg: string) => void) => {
    const { listas, ignorados } = await buildListsFromZip(file, aviso);
    const atuais = getState().lists;
    const novas = listas.filter(l => !atuais.some(x => x.link === l.list.link));
    if (atuais.length + novas.length > 10) throw new Error(`O zip tem ${listas.length} listas e só cabem 10 no total (você já tem ${atuais.length}). Remova algumas em Listas e fontes e tente de novo.`);
    aviso?.('Guardando no aparelho…');
    let lista = [...atuais];
    for (const l of listas) {
      const igual = lista.find(x => x.link === l.list.link);
      const id = igual ? igual.id : 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      try { await saveListContent(id, l.content); } catch { throw new Error(`Não coube no armazenamento do navegador (${l.resumo}). Tire listas antigas ou adicione só os arquivos que você quer.`); }
      lista = igual ? lista.map(x => (x.id === id ? { ...x, ...l.list, id, name: x.name, active: x.active } as UserList : x)) : [...lista, { ...l.list, id }];
    }
    setLists(lista);
    return [...listas.map(l => l.resumo + (l.descartados ? ` (${l.descartados.toLocaleString('pt-BR')} itens de outro tipo ficaram de fora)` : '')), ...(ignorados.length ? [`Ignorados: ${ignorados.slice(0, 4).join(', ')}${ignorados.length > 4 ? '…' : ''}`] : [])];
  }, []);

  const updateList = useCallback(async (id: string) => {
    const l = s.lists.find(x => x.id === id);
    if (!l) return;
    if (l.file) throw new Error('Lista de arquivo: para atualizar, remova e adicione o arquivo de novo.');
    const x = l.xtream;
    const { list, content } = await buildList({ name: l.name, link: x ? x.base : l.link, user: x?.user, pass: x?.pass });
    await saveListContent(id, content);
    setLists(s.lists.map(y => (y.id === id ? ({ ...y, ...list, id, name: l.name, active: l.active } as UserList) : y)));
  }, [s.lists]);

  const toggleList = useCallback((id: string, active: boolean) => setLists(s.lists.map(l => (l.id === id ? { ...l, active } : l))), [s.lists]);
  const removeList = useCallback((id: string) => { void dropListContent(id); setLists(s.lists.filter(l => l.id !== id)); }, [s.lists]);
  const loadDemo = useCallback(() => setDemo(true), []);

  const hasSource = !!(canais || filmes || s.lists.some(l => l.active) || demo);
  const renameList = useCallback((id: string, name: string) => { const n = name.trim().slice(0, 60); if (n) setLists(s.lists.map(l => (l.id === id ? { ...l, name: n } : l))); }, [s.lists]);
  const value: Data = { renameList, pracas, addListFile, addListsZip, status, vod, channels, titles, novelinhas, rails, radios, guide, events, kids, hasSource, newTitles, newChannels, updatedAt, tick, reload, loadExtra, extraLoading, refreshEvents, addList, updateList, toggleList, removeList, loadDemo, demo };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const DEMO_TITLES: Title[] = [
  { id: 'demo-bbb', kind: 'f', title: 'Big Buck Bunny', letter: 'B', year: '2008', genres: ['Animação'], poster: 'https://peach.blender.org/wp-content/uploads/title_anouncement.jpg?x11217', origin: 'list', overview: 'Vídeo aberto de demonstração.', direct: [{ url: 'https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4', tag: '' }], age: 0 },
  { id: 'demo-tears', kind: 'f', title: 'Tears of Steel', letter: 'T', year: '2012', genres: ['Ficção científica'], poster: 'https://mango.blender.org/wp-content/uploads/2013/05/01_thom_celia_bridge.jpg', origin: 'list', direct: [{ url: 'https://storage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4', tag: '' }] },
  { id: 'demo-sintel', kind: 'f', title: 'Sintel', letter: 'S', year: '2010', genres: ['Animação'], poster: 'https://durian.blender.org/wp-content/uploads/2010/05/03_sintel_poster.jpg', origin: 'list', direct: [{ url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8', tag: '' }], age: 10 },
];
const DEMO_CHANNELS: Channel[] = [{ id: 'demo-live', number: 0, name: 'Canal de demonstração', category: 'Variedades', logo: '', variants: [{ url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', quality: 'HD' }] }];
