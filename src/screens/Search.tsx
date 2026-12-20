import { AddonSearch } from '../components/AddonRails';
import { useMemo, useState } from 'react';
import { MessageCircle, Radio as RadioIcon, Search as SearchIcon, X } from 'lucide-react';
import { msgPedido, openWhats } from '../whatsapp';
import { useData } from '../data';
import { useNav } from '../nav';
import { activeProfile, addSearch, clearSearches, useStore } from '../store';
import { Empty, Row, useDebounced, useInfinite } from '../ui';
import { ChannelCard, TitleCard } from '../components/Card';
import { normalize } from '../util';
import { useWeakKeys } from './searchKeys';

export default function Search() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const kids = !!activeProfile().kids;
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const key = useWeakKeys();
  const n = normalize(dq);

  const res = useMemo(() => {
    if (n.length < 2) return null;
    const words = n.split(' ');
    const match = (hay: string) => words.every(w => hay.includes(w));
    const starts = (a: string, b: string) => (a.startsWith(n) ? 0 : 1) - (b.startsWith(n) ? 0 : 1);
    const titles = [...d.titles, ...d.novelinhas].filter(t => match(key(t))).sort((a, b) => starts(normalize(a.title), normalize(b.title)));
    const channels = d.channels.filter(c => match(normalize(c.name)));
    const radios = d.radios.filter(r => match(normalize(r.name)));
    return { titles, channels, radios };
  }, [n, d.titles, d.novelinhas, d.channels, d.radios, key]);

  const inf = useInfinite(res ? res.titles.length : 0, 60, dq);
  const commit = () => addSearch(q);
  return (
    <div className="page">
      <form className="bigsearch" onSubmit={e => { e.preventDefault(); commit(); }}>
        <SearchIcon size={20} />
        <input autoFocus type="search" placeholder="Buscar filmes, séries, canais e rádios" value={q} onChange={e => setQ(e.target.value)} onBlur={commit} />
        {q && <button type="button" className="icon" onClick={() => setQ('')} aria-label="Limpar"><X size={18} /></button>}
      </form>

      {!res && s.p.searches.length > 0 && (
        <div className="recent"><div className="row-head"><h2>Buscas recentes</h2><button className="link" onClick={clearSearches}>Limpar</button></div>
          <div className="chips-row">{s.p.searches.map(x => <button key={x} className="chip-btn" onClick={() => setQ(x)}>{x}</button>)}</div></div>
      )}
      {!res && !s.p.searches.length && <Empty icon={<SearchIcon size={36} />} title="O que você quer assistir?">Digite pelo menos duas letras.</Empty>}

      {res && !s.addons.some(a => a.enabled) && !res.titles.length && !res.channels.length && !res.radios.length && <Empty title="Nada encontrado">Tente outro nome{!kids ? ' ou peça para adicionarmos.' : '.'}</Empty>}
      {res && res.channels.length > 0 && <Row title="Canais">{res.channels.map(c => <ChannelCard key={c.id} c={c} guide={d.guide} onOpen={x => { commit(); nav.playChannel(x, res.channels); }} />)}</Row>}
      {res && res.radios.length > 0 && <Row title="Rádios">{res.radios.map(r => <button key={r.id} className="card rcard" onClick={() => { commit(); nav.playRadio(r, res.radios); }}><span className="poster logo">{r.logo ? <img src={r.logo} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <span className="ph"><RadioIcon size={30} /></span>}</span><span className="card-text"><b>{r.name}</b><small>{r.genre}</small></span></button>)}</Row>}
      {res && <AddonSearch q={dq} onOpen={x => { commit(); nav.openTitle(x); }} />}
      {res && res.titles.length > 0 && (<><h2 className="sec-title">Filmes e séries</h2><div className="grid">{res.titles.slice(0, inf.count).map(t => <TitleCard key={t.id} t={t} onOpen={x => { commit(); nav.openTitle(x); }} />)}</div><div ref={inf.sentinel} style={{ height: 1 }} /></>)}
      {res && !kids && <div className="ask-zap"><span>Não achou o que queria?</span><button className="btn ghost sm" onClick={() => openWhats(msgPedido(q.trim()))}><MessageCircle size={16} /> Pedir “{q.trim().slice(0, 40)}” no WhatsApp</button></div>}
    </div>
  );
}
