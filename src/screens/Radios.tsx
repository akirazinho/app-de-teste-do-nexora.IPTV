import { useMemo, useState } from 'react';
import { Radio as RadioIcon, Search } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { useStore } from '../store';
import { Empty, Row } from '../ui';
import { RADIO_STYLES } from '../catalog';
import { normalize } from '../util';
import type { Radio } from '../types';

function RadioCard({ r, onPlay }: { r: Radio; onPlay: (r: Radio) => void }) {
  const [bad, setBad] = useState(false);
  return (
    <button className="card rcard" onClick={() => onPlay(r)}>
      <span className="poster logo">{r.logo && !bad ? <img src={r.logo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} /> : <span className="ph"><RadioIcon size={30} /></span>}</span>
      <span className="card-text"><b title={r.name}>{r.name}</b><small>{r.genre}{r.uf ? ` · ${r.uf}` : ""}</small></span>
    </button>
  );
}

export default function Radios() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const [q, setQ] = useState('');
  const [style, setStyle] = useState('Todas');
  const [uf, setUf] = useState('Todos');
  const ufs = useMemo(() => [...new Set(d.radios.map(r => r.uf).filter(Boolean) as string[])].sort(), [d.radios]);
  const styles = useMemo(() => [...RADIO_STYLES, ...[...new Set(d.radios.map(r => r.genre))].filter(g => !RADIO_STYLES.includes(g)).sort()], [d.radios]);
  const n = normalize(q);
  const shown = useMemo(() => d.radios.filter(r => (style === 'Todas' || r.genre === style) && (uf === 'Todos' || r.uf === uf) && (!n || normalize(r.name).includes(n))), [d.radios, style, uf, n]);
  const recents = useMemo(() => s.p.recentRadios.map(id => d.radios.find(r => r.id === id)).filter(Boolean) as Radio[], [s.p.recentRadios, d.radios]);
  const groups = useMemo(() => styles.map(g => [g, shown.filter(r => r.genre === g)] as const).filter(x => x[1].length), [shown]);
  const play = (r: Radio) => nav.playRadio(r, shown);

  if (!d.radios.length) return <div className="page"><Empty icon={<RadioIcon size={36} />} title="Nenhuma rádio">O endereço dos canais precisa ter o arquivo radios.txt.</Empty></div>;
  return (
    <div className="page">
      <div className="toolbar">
        <label className="search"><Search size={16} /><input type="search" placeholder="Buscar rádio" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select value={style} onChange={e => setStyle(e.target.value)} aria-label="Estilo"><option>Todas</option>{styles.map(g => <option key={g}>{g}</option>)}</select>
        {ufs.length > 0 && <select value={uf} onChange={e => setUf(e.target.value)} aria-label="Estado"><option>Todos</option>{ufs.map(u => <option key={u}>{u}</option>)}</select>}
      </div>
      {!n && style === 'Todas' && uf === 'Todos' && recents.length > 0 && <Row title="Ouvidas recentemente">{recents.map(r => <RadioCard key={r.id} r={r} onPlay={x => nav.playRadio(x, recents)} />)}</Row>}
      {groups.map(([g, list]) => <Row key={g} title={g}>{list.map(r => <RadioCard key={r.id} r={r} onPlay={play} />)}</Row>)}
      {!shown.length && <Empty title="Nenhuma rádio encontrada" />}
    </div>
  );
}
