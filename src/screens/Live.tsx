import { useMemo, useState } from 'react';
import { CalendarClock, History, LayoutGrid, Search, Tv } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { useStore } from '../store';
import { Empty, Spinner, useDebounced, useInfinite } from '../ui';
import { ChannelCard } from '../components/Card';
import { nowNext } from '../catalog';
import { hhmm, normalize } from '../util';

export default function Live() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 200);
  const [cat, setCat] = useState('Todos');
  const [orig, setOrig] = useState<'todas' | 'catalogo' | 'minhas'>('todas');
  const [mode, setMode] = useState<'grid' | 'guide'>('grid');

  const cats = useMemo(() => ['Todos', ...(d.newChannels.length ? ['Novos'] : []), 'Favoritos', ...new Set(d.channels.map(c => c.category))], [d.channels, d.newChannels.length]);
  const hasMine = useMemo(() => d.channels.some(c => c.mine), [d.channels]);
  const shown = useMemo(() => {
    const n = normalize(dq);
    const fresh = new Set(d.newChannels.map(c => c.id));
    return d.channels.filter(c => (orig === 'todas' || (orig === 'minhas' ? !!c.mine : !c.mine)) && (cat === 'Todos' || (cat === 'Novos' ? fresh.has(c.id) : cat === 'Favoritos' ? s.p.favChannels.includes(c.name) : c.category === cat)) && (!n || normalize(c.name).includes(n)));
  }, [d.channels, d.newChannels, cat, dq, orig, s.p.favChannels]);
  const { count, sentinel } = useInfinite(shown.length, 60, `${cat}|${dq}|${mode}|${orig}`);
  const last = d.channels.find(c => c.name === s.p.lastChannel);

  if (d.status.phase === 'loading' && !d.channels.length) return <div className="page"><Spinner label={d.status.msg || 'Carregando canais…'} /></div>;

  return (
    <div className="page">
      <div className="toolbar">
        <label className="search"><Search size={16} /><input type="search" placeholder="Buscar canal" value={q} onChange={e => setQ(e.target.value)} /></label>
        {hasMine && <select value={orig} onChange={e => setOrig(e.target.value as typeof orig)} aria-label="Lista"><option value="todas">Todas as listas</option><option value="catalogo">Catálogo do site</option><option value="minhas">Minhas listas</option></select>}
        {cats.length > 12 ? (
          <select value={cat} onChange={e => setCat(e.target.value)} aria-label="Categoria">{cats.map(c => <option key={c}>{c}</option>)}</select>
        ) : null}
        <div className="seg">
          <button className={mode === 'grid' ? 'on' : ''} onClick={() => setMode('grid')}><LayoutGrid size={15} /> Canais</button>
          <button className={mode === 'guide' ? 'on' : ''} onClick={() => setMode('guide')}><CalendarClock size={15} /> Guia</button>
        </div>
        {last && <button className="btn ghost" onClick={() => nav.playChannel(last, d.channels)}><History size={15} /> {last.name}</button>}
      </div>
      {cats.length <= 12 && <div className="chips-row">{cats.map(c => <button key={c} className={`chip-btn ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>}

      {!shown.length ? (
        <Empty icon={<Tv size={36} />} title={cat === 'Favoritos' ? 'Nenhum canal favorito' : cat === 'Novos' ? 'Nenhum canal novo' : 'Nenhum canal encontrado'}>
          {d.channels.length ? 'Tente outra categoria ou outra busca.' : 'Adicione o endereço dos canais ou uma lista em Ajustes.'}
        </Empty>
      ) : mode === 'grid' ? (
        <>
          <div className="grid ch-grid">{shown.slice(0, count).map(c => <ChannelCard key={c.id} c={c} guide={d.guide} onOpen={x => nav.playChannel(x, shown)} />)}</div>
          <div ref={sentinel} style={{ height: 1 }} />
        </>
      ) : (
        <>
          <ul className="guide">
            {shown.slice(0, count).map(c => {
              const np = nowNext(d.guide, c.name);
              const cur = np.current;
              return (
                <li key={c.id}>
                  <button onClick={() => nav.playChannel(c, shown)}>
                    <span className="num">{c.number}</span>
                    {c.logo ? <img src={c.logo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} /> : <span className="ph"><Tv size={18} /></span>}
                    <span className="grow"><b>{c.name}</b><small>{cur ? `${hhmm(cur.start)} – ${hhmm(cur.stop)} · ${cur.title}` : 'Sem programação'}</small>{cur && <i className="bar"><i style={{ width: `${Math.min(100, ((Date.now() - cur.start) / (cur.stop - cur.start)) * 100)}%` }} /></i>}</span>
                    {np.next && <span className="next"><small>Depois</small>{hhmm(np.next.start)} · {np.next.title}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <div ref={sentinel} style={{ height: 1 }} />
        </>
      )}
    </div>
  );
}
