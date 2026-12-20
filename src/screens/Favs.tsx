import { useMemo, useState } from 'react';
import { Heart } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { useStore } from '../store';
import { Empty } from '../ui';
import { ChannelCard, TitleCard } from '../components/Card';
import { findTitle, stubFromFav, useTitleMap } from './shared';

export default function Favs() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const map = useTitleMap();
  const [tab, setTab] = useState<'titles' | 'channels'>('titles');
  const chans = useMemo(() => d.channels.filter(c => s.p.favChannels.includes(c.name)), [d.channels, s.p.favChannels]);
  const favs = useMemo(() => Object.values(s.p.favTitles).sort((a, b) => b.at - a.at), [s.p.favTitles]);
  return (
    <div className="page">
      <div className="seg wide">
        <button className={tab === 'titles' ? 'on' : ''} onClick={() => setTab('titles')}>Filmes e séries ({favs.length})</button>
        <button className={tab === 'channels' ? 'on' : ''} onClick={() => setTab('channels')}>Canais ({chans.length})</button>
      </div>
      {tab === 'titles' ? (favs.length ? <div className="grid">{favs.map(f => <TitleCard key={f.key} t={findTitle(map, f) || stubFromFav(f)} onOpen={nav.openTitle} />)}</div>
        : <Empty icon={<Heart size={36} />} title="Nenhum favorito ainda">Toque no coração de um filme ou série.</Empty>)
        : chans.length ? <div className="grid ch-grid">{chans.map(c => <ChannelCard key={c.id} c={c} guide={d.guide} onOpen={x => nav.playChannel(x, chans)} />)}</div>
        : <Empty icon={<Heart size={36} />} title="Nenhum canal favorito">Toque no coração de um canal.</Empty>}
    </div>
  );
}
