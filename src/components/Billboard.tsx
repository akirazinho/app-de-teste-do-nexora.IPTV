import { useEffect, useRef, useState } from 'react';
import { Info, Play, Plus, Check } from 'lucide-react';
import type { Title } from '../types';
import { getDetails } from '../meta';
import { toggleFavTitle, useStore } from '../store';
import { tkey } from '../util';
import { useNav } from '../nav';
import { toast } from '../ui';

// Destaque grande no topo: slides com troca suave, zoom lento e pontos.
// Visual inspirado no AntunesPlayer (MIT) — código próprio.
export default function Billboard({ items }: { items: Title[] }) {
  const nav = useNav();
  const s = useStore();
  const [i, setI] = useState(0);
  const [bg, setBg] = useState<Record<string, string>>({});
  const paused = useRef(false);
  const touch = useRef(0);
  const list = items.slice(0, 7);
  const n = list.length;
  const reduced = s.prefs.anim === 'reduzidas';

  useEffect(() => {
    let live = true;
    list.forEach(t => {
      if (t.backdrop || bg[t.id]) return;
      void getDetails(t).then(m => { if (live && m.backdrop) setBg(b => ({ ...b, [t.id]: m.backdrop as string })); }).catch(() => undefined);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  useEffect(() => {
    if (n < 2 || reduced) return;
    const id = window.setInterval(() => { if (!paused.current && !document.hidden) setI(x => (x + 1) % n); }, 7500);
    return () => window.clearInterval(id);
  }, [n, reduced]);

  if (!n) return null;
  const go = (d: number) => setI(x => (x + d + n) % n);
  return (
    <section className="bb" aria-label="Destaques"
      onMouseEnter={() => { paused.current = true; }} onMouseLeave={() => { paused.current = false; }}
      onTouchStart={e => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={e => { const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }}>
      {list.map((t, k) => {
        const back = t.backdrop || bg[t.id];
        const fav = !!s.p.favTitles[tkey(t)];
        return (
          <div key={t.id} className={`bb-slide ${k === i ? 'on' : ''}`} aria-hidden={k !== i}>
            <div className="bb-art">
              {back ? <img className="bb-img" src={back} alt="" referrerPolicy="no-referrer" /> : t.poster ? <img className="bb-img blur" src={t.poster} alt="" referrerPolicy="no-referrer" /> : null}
            </div>
            {!back && t.poster && <img className="bb-poster" src={t.poster} alt="" referrerPolicy="no-referrer" />}
            <div className="bb-shade" />
            <div className="bb-info">
              <span className="bb-kind">{t.kind === 's' ? 'Série' : 'Filme'}</span>
              <h2>{t.title}</h2>
              <p>{[t.year, t.rating ? `★ ${t.rating.toFixed(1)}` : '', ...t.genres.slice(0, 2)].filter(Boolean).join(' · ')}</p>
              <div className="bb-btns">
                <button className="pill main" tabIndex={k === i ? 0 : -1} onClick={() => (t.kind === 's' ? nav.openTitle(t) : nav.playTitle(t))}><Play size={18} fill="currentColor" /> Assistir</button>
                <button className="pill" tabIndex={k === i ? 0 : -1} onClick={() => toast(toggleFavTitle({ key: tkey(t), kind: t.kind, title: t.title, year: t.year, poster: t.poster }) ? 'Adicionado à sua lista.' : 'Removido da sua lista.')}>{fav ? <Check size={18} /> : <Plus size={18} />} Minha lista</button>
                <button className="pill" tabIndex={k === i ? 0 : -1} onClick={() => nav.openTitle(t)}><Info size={18} /> Detalhes</button>
              </div>
            </div>
          </div>
        );
      })}
      {n > 1 && <div className="bb-dots">{list.map((t, k) => <button key={t.id} className={k === i ? 'on' : ''} aria-label={`Destaque ${k + 1}`} onClick={() => setI(k)} />)}</div>}
    </section>
  );
}
