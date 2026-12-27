import { useEffect } from 'react';
import { CalendarX, Radio, Trophy } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { Empty } from '../ui';
import { hhmm } from '../util';
import { toast } from '../ui';

const day = (ms: number) => {
  const d = new Date(ms), t = new Date(), tm = new Date(Date.now() + 864e5);
  if (d.toDateString() === t.toDateString()) return 'Hoje';
  if (d.toDateString() === tm.toDateString()) return 'Amanhã';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
};

export default function Events() {
  const d = useData();
  const nav = useNav();
  const { refreshEvents } = d;
  useEffect(() => { void refreshEvents(); const t = setInterval(() => void refreshEvents(), 300000); return () => clearInterval(t); }, [refreshEvents]);

  const groups = new Map<string, typeof d.events>();
  for (const e of d.events) { const k = day(e.start); groups.set(k, [...(groups.get(k) || []), e]); }
  const open = (name?: string) => {
    const c = d.channels.find(x => x.name === name);
    if (c) nav.playChannel(c, d.channels); else toast('Este jogo ainda não tem canal na sua lista.');
  };
  if (!d.events.length) return <div className="page"><Empty icon={<CalendarX size={36} />} title="Sem jogos por enquanto">Quando houver eventos esportivos na agenda, eles aparecem aqui.</Empty></div>;
  return (
    <div className="page">
      {[...groups.entries()].map(([k, list]) => (
        <section key={k} className="sec">
          <h2 className="sec-title"><Trophy size={18} /> {k}</h2>
          <div className="events">
            {list.map(e => (
              <button key={e.id} className={`event ${e.live ? 'live' : ''}`} onClick={() => open(e.channel)}>
                <small className="league">{e.league}</small>
                <div className="teams">
                  <span>{e.homeLogo && <img src={e.homeLogo} alt="" referrerPolicy="no-referrer" loading="lazy" />}<b>{e.home}</b></span>
                  <em>x</em>
                  <span>{e.awayLogo && <img src={e.awayLogo} alt="" referrerPolicy="no-referrer" loading="lazy" />}<b>{e.away}</b></span>
                </div>
                <div className="when">{e.live ? <span className="livetag"><Radio size={12} /> AO VIVO</span> : <span>{hhmm(e.start)}</span>}{e.channel && <small>{e.channel}</small>}</div>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
