import { memo, useEffect, useRef, useState } from 'react';
import { Check, Heart, Info, Play, Tv, Star, X, Film, Clapperboard } from 'lucide-react';
import type { Channel, Program, Progress, Title } from '../types';
import { cachedCover, getCover } from '../meta';
import { toggleFavChannel, toggleFavTitle, useStore } from '../store';
import { tkey, hhmm, isFresh } from '../util';
import { nowNext } from '../catalog';
import { toast } from '../ui';

type CardProps = { t: Title; onOpen: (t: Title) => void; progress?: Progress; onRemove?: () => void; compact?: boolean };

export const TitleCard = memo(function TitleCard({ t, onOpen, progress, onRemove }: CardProps) {
  const s = useStore();
  const key = tkey(t);
  const fav = !!s.p.favTitles[key];
  const seen = s.p.watched.includes(key);
  const holder = useRef<HTMLDivElement | null>(null);
  const [url, setUrl] = useState<string | undefined>(t.poster || cachedCover(t)?.poster);
  const [bad, setBad] = useState(false);
  const tried = useRef(false);
  useEffect(() => { setUrl(t.poster || cachedCover(t)?.poster); setBad(false); tried.current = false; }, [t]);
  useEffect(() => {
    if ((url && !bad) || tried.current) return;
    const el = holder.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let live = true;
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      tried.current = true;
      void getCover(t).then(m => { if (live && m.poster) { setUrl(m.poster); setBad(false); } });
    }, { rootMargin: '300px' });
    io.observe(el);
    return () => { live = false; io.disconnect(); };
  }, [t, url, bad]);
  const Fallback = t.kind === 's' ? Clapperboard : Film;
  return (
    <div className="card" ref={holder}>
      <button className="poster" onClick={() => onOpen(t)} aria-label={t.title}>
        {url && !bad ? <img src={url} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setBad(true)} /> : <span className="ph"><Fallback size={34} /><em>{t.title}</em></span>}
        {isFresh(t) && <span className="badge new">Novo</span>}
        {t.rating ? <span className="badge rate"><Star size={11} fill="currentColor" />{t.rating.toFixed(1)}</span> : null}
        {t.age !== undefined && <span className={`badge age a${t.age}`}>{t.age === 0 ? 'L' : t.age}</span>}
        {seen && <span className="badge seen"><Check size={12} /></span>}
        {progress && <span className="pbar"><i style={{ width: `${progress.percent}%` }} /></span>}
        {progress && <span className="playhint"><Play fill="currentColor" size={22} /></span>}
      </button>
      <button className={`fav ${fav ? 'on' : ''}`} aria-label="Favoritar" onClick={() => toast(toggleFavTitle({ key, kind: t.kind, title: t.title, year: t.year, poster: url || t.poster }) ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.')}>
        <Heart size={16} fill={fav ? 'currentColor' : 'none'} />
      </button>
      {onRemove && <button className="rm" aria-label="Remover" onClick={onRemove}><X size={14} /></button>}
      <div className="card-text">
        <b title={t.title}>{t.title}</b>
        <small>{progress ? (t.kind === 's' && progress.episode ? `T${progress.season} E${progress.episode} · ${progress.percent}%` : `${progress.percent}% assistido`) : [t.year, t.kind === 's' ? 'Série' : t.genres[0]].filter(Boolean).join(' · ')}</small>
      </div>
    </div>
  );
});

export const ChannelCard = memo(function ChannelCard({ c, onOpen, guide }: { c: Channel; onOpen: (c: Channel) => void; guide?: Map<string, Program[]> }) {
  const s = useStore();
  const fav = s.p.favChannels.includes(c.name);
  const [bad, setBad] = useState(false);
  const np = guide ? nowNext(guide, c.name) : null;
  return (
    <div className="card ch">
      <button className="poster logo" onClick={() => onOpen(c)} aria-label={c.name}>
        {c.logo && !bad ? <img src={c.logo} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setBad(true)} /> : <span className="ph"><Tv size={30} /></span>}
        <span className="badge num">{c.number}</span>
        {isFresh(c) && <span className="badge new">Novo</span>}
        {c.variants.length > 1 && <span className="badge srcs">{c.variants.length} fontes</span>}
      </button>
      <button className={`fav ${fav ? 'on' : ''}`} aria-label="Favoritar" onClick={() => toast(toggleFavChannel(c.name) ? 'Canal favoritado.' : 'Removido dos favoritos.')}><Heart size={16} fill={fav ? 'currentColor' : 'none'} /></button>
      <div className="card-text">
        <b title={c.name}>{c.name}</b>
        <small>{np?.current ? `${hhmm(np.current.start)} · ${np.current.title}` : c.category}</small>
        {np?.current && <i className="bar"><i style={{ width: `${Math.min(100, ((Date.now() - np.current.start) / (np.current.stop - np.current.start)) * 100)}%` }} /></i>}
      </div>
    </div>
  );
});

// Cartão "Continuar a ver": botão de play central, barra de progresso e ações.
export const ContinueCard = memo(function ContinueCard({ t, progress, onOpen, onInfo, onRemove }: { t: Title; progress: Progress; onOpen: () => void; onInfo: () => void; onRemove: () => void }) {
  const [url, setUrl] = useState<string | undefined>(t.poster || cachedCover(t)?.poster);
  useEffect(() => { setUrl(t.poster || cachedCover(t)?.poster); }, [t]);
  const sub = t.kind === 's' && progress.episode ? `T${progress.season} E${progress.episode}` : `${progress.percent}% assistido`;
  return (
    <div className="card cw">
      <button className="poster" onClick={onOpen} aria-label={`Continuar ${t.title}`}>
        {url ? <img src={url} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setUrl(undefined)} /> : <span className="ph"><Film size={34} /><em>{t.title}</em></span>}
        <span className="cw-play"><Play fill="currentColor" size={22} /></span>
        <span className="pbar"><i style={{ width: `${progress.percent}%` }} /></span>
      </button>
      <div className="card-text">
        <b title={t.title}>{t.title}</b>
        <small>{sub}</small>
      </div>
      <div className="cw-acts">
        <button aria-label="Detalhes" onClick={onInfo}><Info size={16} /></button>
        <button aria-label="Remover" onClick={onRemove}><X size={16} /></button>
      </div>
    </div>
  );
});

// Item do Top 10: número grande ao lado do pôster.
export const TopItem = ({ t, n, onOpen }: { t: Title; n: number; onOpen: (t: Title) => void }) => (
  <div className="top-item"><span className="top-n" aria-hidden>{n}</span><TitleCard t={t} onOpen={onOpen} /></div>
);
