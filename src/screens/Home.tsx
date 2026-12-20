import { useEffect, useMemo, useState } from 'react';
import { Plus, Radio, RefreshCw, Settings, Sparkles, Tv } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { activeProfile, removeProgress, useStore } from '../store';
import { Row, Spinner, toast } from '../ui';
import { hhmm } from '../util';
import { ChannelCard, TitleCard } from '../components/Card';
import { applyLocal, findTitle, greeting, stubFromFav, stubFromProgress, useTitleMap } from './shared';
import { nowNext, detectLocal } from '../catalog';

export default function Home() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const map = useTitleMap();
  const prof = activeProfile(s);

  const continuing = useMemo(() => Object.values(s.p.progress).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20), [s.p.progress]);
  const favCh = useMemo(() => d.channels.filter(c => s.p.favChannels.includes(c.name)), [d.channels, s.p.favChannels]);
  const live = useMemo(() => {
    const withGuide = d.channels.filter(c => nowNext(d.guide, c.name).current);
    return (withGuide.length >= 6 ? withGuide : d.channels).slice(0, 16);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.channels, d.guide, d.tick]);
  const favTitles = useMemo(() => Object.values(s.p.favTitles).sort((a, b) => b.at - a.at).slice(0, 20), [s.p.favTitles]);
  // amostra variada do catálogo (fixa por sessão): popularidade + embaralhado
  const sample = useMemo(() => {
    const pool = d.titles.filter(t => t.poster || t.rating).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 600);
    const src = pool.length >= 36 ? pool : d.titles;
    const out: typeof d.titles = []; const seen = new Set<string>();
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < src.length * 3 && out.length < 36; i++) { const t = src[Math.floor(rnd() * src.length)]; if (t && !seen.has(t.id)) { seen.add(t.id); out.push(t); } }
    return out;
  }, [d.titles]);
  const loading = d.status.phase === 'loading' && !d.titles.length && !d.channels.length;

  const [local, setLocal] = useState<{ vod: boolean; live: boolean } | null>(null);
  useEffect(() => { if (!d.hasSource) void detectLocal().then(r => { setLocal(r); if (r.vod || r.live) applyLocal(r); }); }, [d.hasSource]);
  if (!d.hasSource) {
    return (
      <div className="page">
        <div className="welcome">
          <Sparkles size={34} />
          <h1>{greeting()}, {prof.name}!</h1>
          <p>Para começar, coloque o endereço da sua lista em Ajustes. Pode ser o catálogo de canais e de filmes e séries, ou uma lista M3U / Xtream.</p>
          <div className="btns">
            {local && (local.vod || local.live) && <button className="btn primary" onClick={() => applyLocal(local)}>Carregar catálogo do projeto</button>}
            <button className="btn primary" onClick={() => nav.go('settings')}><Settings size={16} /> Abrir Ajustes</button>
            <button className="btn ghost" onClick={() => d.loadDemo()}><Plus size={16} /> Ver com conteúdo de demonstração</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="hero">
        <div><small>{greeting()}</small><h1>{prof.name}, o que vamos assistir?</h1></div>
        <div className="quick">
          <button className="btn ghost" onClick={() => nav.go('live')}><Tv size={16} /> Ao vivo</button>
          <button className="btn ghost" onClick={() => nav.go('vod')}>Filmes e séries</button>
          {!d.kids && <button className="btn ghost" onClick={() => nav.go('radios')}><Radio size={16} /> Rádios</button>}
          <button className="btn ghost" onClick={() => { void d.reload(true); toast('Atualizando o catálogo…'); }} disabled={d.status.phase === 'loading'} title={d.updatedAt ? `Atualizado às ${hhmm(d.updatedAt)}` : 'Atualizar o catálogo'}><RefreshCw size={16} /> Atualizar{d.updatedAt ? ` · ${hhmm(d.updatedAt)}` : ''}</button>
        </div>
      </header>

      {loading && <Spinner label={d.status.msg || 'Carregando…'} />}
      {d.status.phase === 'error' && <div className="notice err">{d.status.error.split('\n').map((l, i) => <p key={i}>{l}</p>)}<button className="btn" onClick={() => void d.reload(true)}>Tentar de novo</button></div>}

      {d.newTitles.length > 0 && <Row title="Novidades no catálogo" action={<button className="link" onClick={() => nav.go('vod')}>Ver todas</button>}>{d.newTitles.slice(0, 30).map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</Row>}
      {d.newChannels.length > 0 && <Row title="Canais novos" action={<button className="link" onClick={() => nav.go('live')}>Ver todos</button>}>{d.newChannels.slice(0, 30).map(c => <ChannelCard key={c.id} c={c} guide={d.guide} onOpen={x => nav.playChannel(x, d.newChannels)} />)}</Row>}
      {continuing.length > 0 && (
        <Row title="Continuar assistindo">
          {continuing.map(p => <TitleCard key={p.key} t={findTitle(map, p) || stubFromProgress(p)} progress={p} onOpen={() => nav.resume(p)} onRemove={() => removeProgress(p.key)} />)}
        </Row>
      )}
      {live.length > 0 && (
        <Row title="Ao vivo agora" action={<button className="link" onClick={() => nav.go('live')}>Ver todos</button>}>
          {live.map(c => <ChannelCard key={c.id} c={c} guide={d.guide} onOpen={x => nav.playChannel(x, d.channels)} />)}
        </Row>
      )}
      {favCh.length > 0 && (
        <Row title="Canais favoritos">{favCh.map(c => <ChannelCard key={c.id} c={c} guide={d.guide} onOpen={x => nav.playChannel(x, favCh)} />)}</Row>
      )}
      {favTitles.length > 0 && (
        <Row title="Meus favoritos" action={<button className="link" onClick={() => nav.go('favs')}>Ver todos</button>}>
          {favTitles.map(f => <TitleCard key={f.key} t={findTitle(map, f) || stubFromFav(f)} onOpen={nav.openTitle} />)}
        </Row>
      )}
      {d.rails.map(r => <Row key={r.title} title={r.title}>{r.items.slice(0, 30).map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</Row>)}
      {d.novelinhas.length > 0 && <Row title="Novelinhas" action={<button className="link" onClick={() => nav.go('vod')}>Ver todas</button>}>{d.novelinhas.slice(0, 30).map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</Row>}
      {sample.length > 0 && (
        <section className="home-grid">
          <div className="row-head"><h2>Catálogo</h2><button className="link" onClick={() => nav.go('vod')}>Ver todos ({d.titles.length.toLocaleString('pt-BR')})</button></div>
          <div className="grid">{sample.map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</div>
          <div className="btns" style={{ justifyContent: 'center', marginTop: 14 }}><button className="btn ghost" onClick={() => nav.go('vod')}>Abrir On Demand com todos os títulos</button></div>
        </section>
      )}
    </div>
  );
}
