import { addonStreams } from './addons';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Heart, Home as HomeIcon, Menu, Radio as RadioIcon, Search as SearchIcon, Settings as SettingsIcon, Tv, Clapperboard, HandHeart, UserRound, Magnet, MessageCircle, Download, Sparkles } from 'lucide-react';
import { DataProvider, useData } from './data';
import { NavCtx, type Nav, type Tab } from './nav';
import { activeProfile, checkAdultPin, hashCode, setKidsOpen, useStore } from './store';
import type { Channel, PlayItem, Progress, Radio, Title } from './types';
import { resolveEpisodes, resolveMovie } from './catalog';
import { Modal, PinField, ToastHost, toast } from './ui';
import { tkey } from './util';
import { Player } from './components/Player';
import { Details } from './components/Details';
import { IntroSplash } from './components/IntroSplash';
import { Boundary } from './components/Boundary';
import Home from './screens/Home';
import Live from './screens/Live';
import Vod from './screens/Vod';
import Favs from './screens/Favs';
import Search from './screens/Search';
import Settings from './screens/Settings';
import Torrents from './screens/Torrents';
import Support, { useSupportConfig } from './screens/Support';
import { openApps, showApps } from './apps';
import { Novidades } from './components/Novidades';
import { VERSAO, novidadeNova } from './novidades';
import { aplicarDestaque, sincronizarTema, temaDefineCor } from './temas';
import { MSG_SUPORTE, openWhats } from './whatsapp';
import { Avatar, ProfilePicker } from './screens/Profiles';
import { findTitle, stubFromProgress, useTitleMap } from './screens/shared';

const Radios = lazy(() => import('./screens/Radios'));
const Events = lazy(() => import('./screens/Events'));

const NAV: { id: Tab; label: string; icon: typeof HomeIcon }[] = [
  { id: 'home', label: 'Início', icon: HomeIcon },
  { id: 'live', label: 'Ao vivo', icon: Tv },
  { id: 'vod', label: 'On Demand', icon: Clapperboard },
  { id: 'events', label: 'Eventos', icon: CalendarDays },
  { id: 'radios', label: 'Rádios', icon: RadioIcon },
  { id: 'search', label: 'Buscar', icon: SearchIcon },
  { id: 'favs', label: 'Favoritos', icon: Heart },
  { id: 'torrents', label: 'Torrents', icon: Magnet },
  { id: 'settings', label: 'Ajustes', icon: SettingsIcon },
];
const MOBILE_MAIN: Tab[] = ['home', 'live', 'vod', 'search'];

export default function App() {
  return <DataProvider><Shell /></DataProvider>;
}

function Shell() {
  const s = useStore();
  const d = useData();
  const map = useTitleMap();
  const support = useSupportConfig();
  const prof = activeProfile(s);
  const [tab, setTab] = useState<Tab>('home');
  const [title, setTitle] = useState<Title | null>(null);
  const [play, setPlay] = useState<(PlayItem & { n: number }) | null>(null);
  const [picker, setPicker] = useState(s.prefs.askProfile);
  const [more, setMore] = useState(false);
  const [news, setNews] = useState(false);
  const [fresh, setFresh] = useState(novidadeNova());
  const [pin, setPin] = useState<{ kind: 'kids' | 'adult'; ok: () => void } | null>(null);
  const counter = useRef(0);
  const scroller = useRef<HTMLElement>(null);

  // ----- aparência -----
  useEffect(() => {
    const r = document.documentElement, p = s.prefs;
    if (!p.tema || !temaDefineCor()) aplicarDestaque(p.accent);
    r.dataset.bg = p.bg; r.dataset.text = p.textSize; r.dataset.bold = String(p.bold); r.dataset.contrast = String(p.contrast); r.dataset.focus = String(p.strongFocus); r.dataset.anim = p.anim;
    r.style.setProperty('--dim', String(1 - p.brightness / 100));
    void sincronizarTema(p.tema);
  }, [s.prefs]);

  // ----- navegação -----
  const requestPin = useCallback((kind: string, ok: () => void) => setPin({ kind: kind === 'adult' ? 'adult' : 'kids', ok }), []);
  const go = useCallback((t: Tab) => {
    const enter = () => { setTab(t); setMore(false); setTitle(null); scroller.current?.scrollTo({ top: 0 }); };
    if (t === 'settings' && prof.kids && !s.kidsOpen) { setPin({ kind: 'kids', ok: () => { setKidsOpen(true); enter(); } }); return; }
    enter();
  }, [prof.kids, s.kidsOpen]);

  const openProfiles = useCallback(() => {
    if (prof.kids && !s.kidsOpen) { setPin({ kind: 'kids', ok: () => { setKidsOpen(true); setPicker(true); } }); return; }
    setPicker(true);
  }, [prof.kids, s.kidsOpen]);

  const start = useCallback((item: PlayItem) => setPlay({ ...item, n: ++counter.current } as PlayItem & { n: number }), []);
  const playChannel = useCallback((c: Channel, list: Channel[]) => start({ type: 'channel', channel: c, list }), [start]);
  const playRadio = useCallback((r: Radio, list: Radio[]) => start({ type: 'radio', radio: r, list }), [start]);

  const playTitle = useCallback(async (t: Title, o?: { episodes?: import('./types').Episode[]; episode?: import('./types').Episode }) => {
    const vodLike = d.vod || { base: '', bases: [] };
    const key = tkey(t);
    const prog = s.p.progress[key];
    try {
      if (t.kind === 'f') {
        let sources = t.addon ? [] : await resolveMovie(vodLike, t, s.prefs.versao);
        if (!sources.length) sources = await addonStreams(t);
        if (!sources.length) { toast(s.addons.some(a => a.enabled) ? 'Nenhuma fonte encontrada na sua lista nem nos addons.' : 'Esse filme não tem fonte na sua lista.'); return; }
        start({ type: 'vod', title: t, sources, resume: prog?.position || 0 });
        return;
      }
      const episodes = o?.episodes || await resolveEpisodes(vodLike, t, s.prefs.versao);
      if (!episodes.length) { toast('Nenhum episódio encontrado.'); return; }
      let ep = o?.episode;
      if (!ep && prog) ep = episodes.find(e => e.season === prog.season && e.episode === prog.episode);
      if (!ep) ep = episodes.find(e => !s.p.doneEps.includes(`${key}|${e.season}|${e.episode}`)) || episodes[0];
      const resume = !o?.episode && prog && prog.season === ep.season && prog.episode === ep.episode ? prog.position : o?.episode && prog && prog.season === ep.season && prog.episode === ep.episode ? prog.position : 0;
      start({ type: 'vod', title: t, sources: ep.sources, episode: ep, episodes, resume });
    } catch (e) { toast(`Não consegui abrir: ${(e as Error).message}`); }
  }, [d.vod, s.p.progress, s.p.doneEps, s.prefs.versao, start]);

  const resume = useCallback((p: Progress) => { void playTitle(findTitle(map, p) || stubFromProgress(p)); }, [map, playTitle]);

  const nav: Nav = useMemo(() => ({ tab, go, openTitle: setTitle, play: start, playChannel, playRadio, playTitle, resume, openProfiles, requestPin }), [tab, go, start, playChannel, playRadio, playTitle, resume, openProfiles, requestPin]);

  // abrir no último canal
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || s.prefs.openIn !== 'channel' || !s.p.lastChannel || !d.channels.length) return;
    opened.current = true;
    const c = d.channels.find(x => x.name === s.p.lastChannel);
    if (c) playChannel(c, d.channels);
  }, [d.channels, s.prefs.openIn, s.p.lastChannel, playChannel]);

  // fecha a ficha com a tecla Esc
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && title && !play) setTitle(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [title, play]);

  const items = NAV.filter(n => !(prof.kids && (n.id === 'events' || n.id === 'radios' || n.id === 'torrents')) && !(n.id === 'torrents' && !s.prefs.torrentOn));
  const mobileMain = items.filter(n => MOBILE_MAIN.includes(n.id));
  const mobileMore = items.filter(n => !MOBILE_MAIN.includes(n.id));
  const showSupport = !!support && !prof.kids;

  return (
    <NavCtx.Provider value={nav}>
      <div className="app">
        <nav className="rail" aria-label="Menu">
          <div className="brand"><img src="./icon-192.png" alt="" /><b>Nexora<span>.IPTV</span></b></div>
          {items.map(n => <button key={n.id} className={tab === n.id ? 'on' : ''} onClick={() => go(n.id)}><n.icon size={20} /><span>{n.label}</span></button>)}
          {showSupport && <button className={tab === 'support' ? 'on' : ''} onClick={() => go('support')}><HandHeart size={20} /><span>Apoie</span></button>}
          {!prof.kids && <button onClick={() => openWhats(MSG_SUPORTE)}><MessageCircle size={20} /><span>Suporte</span></button>}
          {!prof.kids && showApps() && <button onClick={openApps}><Download size={20} /><span>Aplicativos</span></button>}
          <button className="newsbtn" onClick={() => { setNews(true); setFresh(false); }}><Sparkles size={20} /><span>O que há de novo? <small>v{VERSAO}</small>{fresh && <i className="dot" />}</span></button>
          <button className="who" onClick={openProfiles}><Avatar name={prof.avatar} size={30} /><span>{prof.name}</span></button>
        </nav>

        <header className="topbar">
          <div className="brand"><img src="./icon-192.png" alt="" /><b>Nexora<span>.IPTV</span></b></div>
          <button className="icon" onClick={openProfiles} aria-label="Trocar perfil"><Avatar name={prof.avatar} size={32} /></button>
        </header>

        <main ref={scroller}>
          <Boundary resetKey={tab} label="Não consegui abrir esta tela">
          <Suspense fallback={<div className="page"><div className="loading"><span className="ring" /></div></div>}>
            {tab === 'home' && <Home />}
            {tab === 'live' && <Live />}
            {tab === 'vod' && <Vod />}
            {tab === 'events' && <Events />}
            {tab === 'radios' && <Radios />}
            {tab === 'search' && <Search />}
            {tab === 'favs' && <Favs />}
            {tab === 'torrents' && <Torrents />}
            {tab === 'settings' && <Settings />}
            {tab === 'support' && support && <Support cfg={support} />}
          </Suspense>
          </Boundary>
        </main>

        <nav className="bottom" aria-label="Menu">
          {mobileMain.map(n => <button key={n.id} className={tab === n.id ? 'on' : ''} onClick={() => go(n.id)}><n.icon size={22} /><span>{n.label}</span></button>)}
          <button className={mobileMore.some(n => n.id === tab) || tab === 'support' ? 'on' : ''} onClick={() => setMore(m => !m)}><Menu size={22} /><span>Mais</span></button>
        </nav>
        {more && (
          <div className="more-back" onClick={() => setMore(false)}>
            <div className="more" onClick={e => e.stopPropagation()}>
              {mobileMore.map(n => <button key={n.id} className={tab === n.id ? 'on' : ''} onClick={() => go(n.id)}><n.icon size={22} /><span>{n.label}</span></button>)}
              {showSupport && <button onClick={() => go('support')}><HandHeart size={22} /><span>Apoie</span></button>}
              {!prof.kids && <button onClick={() => { setMore(false); openWhats(MSG_SUPORTE); }}><MessageCircle size={22} /><span>Suporte</span></button>}
              {!prof.kids && showApps() && <button onClick={() => { setMore(false); openApps(); }}><Download size={22} /><span>Aplicativos</span></button>}
              <button className="newsbtn" onClick={() => { setMore(false); setNews(true); setFresh(false); }}><Sparkles size={22} /><span>O que há de novo? <small>v{VERSAO}</small>{fresh && <i className="dot" />}</span></button>
              <button onClick={() => { setMore(false); openProfiles(); }}><UserRound size={22} /><span>Perfis</span></button>
            </div>
          </div>
        )}
      </div>

      {title && <Boundary onBack={() => setTitle(null)} label="Não consegui abrir esta ficha" resetKey={title.id}><Details t={title} onClose={() => setTitle(null)} /></Boundary>}
      {play && <Boundary onBack={() => setPlay(null)} label="O player encontrou um erro" resetKey={play.n}><Player key={play.n} item={play} onClose={() => setPlay(null)} /></Boundary>}
      {picker && <ProfilePicker onClose={() => setPicker(false)} />}
      {pin && <PinModal kind={pin.kind} profileId={prof.id} code={prof.code} onOk={() => { pin.ok(); setPin(null); }} onClose={() => setPin(null)} />}
      <IntroSplash />
      {news && <Novidades onClose={() => setNews(false)} />}
      <ToastHost />
      <div className="dim" aria-hidden="true" />
    </NavCtx.Provider>
  );
}

function PinModal({ kind, profileId, code, onOk, onClose }: { kind: 'kids' | 'adult'; profileId: string; code?: string; onOk: () => void; onClose: () => void }) {
  const [v, setV] = useState('');
  const submit = (x: string) => {
    const ok = kind === 'adult' ? checkAdultPin(x) : !!code && hashCode(profileId, x) === code;
    if (ok) onOk(); else { toast('Código incorreto.'); setV(''); }
  };
  return (
    <Modal title={kind === 'kids' ? 'Código do perfil Kids' : 'Código de conteúdo adulto'} onClose={onClose}>
      <PinField label="Digite o código de 4 números" value={v} autoFocus onChange={x => { setV(x); if (x.length === 4) submit(x); }} />
    </Modal>
  );
}
