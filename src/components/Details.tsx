import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Film, Heart, Play, RotateCcw, Star, Users } from 'lucide-react';
import type { Episode, Meta, Title } from '../types';
import { getDetails, personCredits, searchPerson, tmdbKey } from '../meta';
import { resolveEpisodes } from '../catalog';
import { useData } from '../data';
import { useNav } from '../nav';
import { markWatched, toggleFavTitle, useStore } from '../store';
import { useBackClose } from '../backClose';
import { fmtDuration, noYear, normalize, tkey } from '../util';
import { Modal, Spinner, toast } from '../ui';
import { TrailerDialog } from './Trailer';
import { TitleCard } from './Card';

export function Details({ t, onClose }: { t: Title; onClose: () => void }) {
  useBackClose(onClose);
  const s = useStore();
  const { vod, titles } = useData();
  const nav = useNav();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [eps, setEps] = useState<Episode[] | null>(null);
  const [epErr, setEpErr] = useState('');
  const [season, setSeason] = useState<number | null>(null);
  const [person, setPerson] = useState<{ name: string; id?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [trailer, setTrailer] = useState(false);
  const key = tkey(t);
  const prog = s.p.progress[key];
  const fav = !!s.p.favTitles[key];
  const seen = s.p.watched.includes(key);

  useEffect(() => {
    let live = true;
    setMeta(null);
    if (t.origin === 'novelinha') { setMeta({ none: true }); return; }
    void getDetails(t).then(m => { if (live) setMeta(m); });
    return () => { live = false; };
  }, [t]);

  useEffect(() => {
    let live = true;
    setEps(null); setEpErr('');
    if (t.kind !== 's') return;
    resolveEpisodes(vod || { base: '', bases: [] }, t, s.prefs.versao).then(e => {
      if (!live) return;
      setEps(e);
      if (!e.length) setEpErr('Nenhum episódio encontrado para esta série.');
      const want = prog?.season ?? e[0]?.season ?? 1;
      setSeason(e.some(x => x.season === want) ? want : e[0]?.season ?? 1);
    }).catch(() => { if (live) { setEps([]); setEpErr('Não consegui ler os episódios desta série.'); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, vod]);

  const m = meta && !meta.none ? meta : null;
  const poster = t.poster || m?.poster;
  const overview = t.overview || m?.overview;
  const rating = t.rating || m?.rating;
  const year = t.year || m?.year;
  const genres = t.genres.length ? t.genres : m?.genres || [];
  const seasons = useMemo(() => (eps ? [...new Set(eps.map(e => e.season))] : []), [eps]);
  const shown = eps && season !== null ? eps.filter(e => e.season === season) : [];
  const extras: [string, string | undefined][] = [
    ['Duração', m?.runtime ? fmtDuration(m.runtime * 60) : undefined],
    ['Lançamento', year],
    ['Direção', m?.director],
    ['Criação', m?.creators],
    ['Temporadas', m?.seasons ? String(m.seasons) : seasons.length > 1 ? String(seasons.length) : undefined],
    ['Situação', m?.status],
    ['Classificação', m?.certification ? (/^\d+$/.test(m.certification) ? `${m.certification} anos` : m.certification) : t.age !== undefined ? (t.age === 0 ? 'Livre' : `${t.age} anos`) : undefined],
    ['País', t.country || m?.country],
  ];

  const play = async (ep?: Episode) => {
    setBusy(true);
    try { await nav.playTitle(t, { episodes: eps || undefined, episode: ep }); onClose(); } finally { setBusy(false); }
  };
  const startLabel = t.kind === 's' ? (prog ? `Continuar T${prog.season} E${prog.episode}` : 'Assistir') : prog ? `Continuar (${prog.percent}%)` : 'Assistir';

  return (
    <div className="details" role="dialog" aria-modal="true" aria-label={t.title}>
      <div className="details-bg" style={m?.backdrop ? { backgroundImage: `url(${m.backdrop})` } : undefined} />
      <div className="details-in">
        <button className="back" onClick={onClose}><ArrowLeft size={18} /> Voltar</button>
        <div className="details-head">
          <div className="details-poster">{poster ? <img src={poster} alt="" referrerPolicy="no-referrer" /> : <span className="ph"><em>{t.title}</em></span>}</div>
          <div className="details-info">
            <h1>{t.title}</h1>
            {m?.tagline && <p className="tagline">{m.tagline}</p>}
            <div className="chips">
              {year && <span className="chip">{year}</span>}
              {rating ? <span className="chip rate"><Star size={12} fill="currentColor" /> {rating.toFixed(1)}</span> : null}
              {t.age !== undefined && <span className={`chip age a${t.age}`}>{t.age === 0 ? 'Livre' : `${t.age}+`}</span>}
              {m?.runtime ? <span className="chip">{fmtDuration(m.runtime * 60)}</span> : null}
              <span className="chip">{t.kind === 's' ? 'Série' : 'Filme'}</span>
              {genres.slice(0, 4).map(g => <span key={g} className="chip soft">{g}</span>)}
            </div>
            {meta === null ? <Spinner label="Buscando informações…" /> : overview ? <p className="overview">{overview}</p> : <p className="overview muted">{tmdbKey() ? 'Sem sinopse disponível.' : 'Sinopse, elenco e trailer aparecem quando você coloca uma chave do TMDB em Ajustes → Listas e fontes.'}</p>}
            <div className="btns">
              <button className="btn primary" disabled={busy || (t.kind === 's' && !eps?.length && eps !== null)} onClick={() => void play()}><Play size={18} fill="currentColor" /> {busy ? 'Abrindo…' : startLabel}</button>
              {prog && <button className="btn ghost" onClick={() => void nav.playTitle(t, { episodes: eps || undefined, episode: prog.episode && eps ? eps.find(e => e.season === prog.season && e.episode === prog.episode) : undefined }).then(onClose)} style={{ display: 'none' }} />}
              <button className={`btn ghost ${fav ? 'on' : ''}`} onClick={() => toast(toggleFavTitle({ key, kind: t.kind, title: t.title, year: t.year, poster }) ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.')}><Heart size={16} fill={fav ? 'currentColor' : 'none'} /> {fav ? 'Favorito' : 'Favoritar'}</button>
              <button className="btn ghost" onClick={() => setTrailer(true)}><Film size={16} /> Trailer</button>
              {!seen ? <button className="btn ghost" onClick={() => { markWatched(key); toast('Marcado como assistido.'); }}><Check size={16} /> Marcar assistido</button> : <span className="chip soft"><Check size={12} /> Assistido</span>}
            </div>
          </div>
        </div>

        {extras.some(e => e[1]) && (
          <dl className="extras">{extras.filter(e => e[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        )}

        {m?.cast && m.cast.length > 0 && (
          <section className="sec">
            <h2><Users size={18} /> Elenco</h2>
            <div className="cast">{m.cast.map(c => <button key={c.id ?? c.name} className="cast-chip" onClick={() => setPerson({ name: c.name, id: c.id })}><b>{c.name}</b>{c.character && <small>{c.character}</small>}</button>)}</div>
          </section>
        )}

        {t.kind === 's' && (
          <section className="sec">
            <div className="sec-head">
              <h2>Episódios</h2>
              {seasons.length > 1 && <select value={season ?? ''} onChange={e => setSeason(Number(e.target.value))} aria-label="Temporada">{seasons.map(x => <option key={x} value={x}>Temporada {x}</option>)}</select>}
            </div>
            {eps === null ? <Spinner label="Carregando episódios…" /> : epErr ? <p className="muted">{epErr}</p> : (
              <ul className="eps">
                {shown.map(e => {
                  const done = s.p.doneEps.includes(`${key}|${e.season}|${e.episode}`);
                  const cur = prog && prog.season === e.season && prog.episode === e.episode;
                  return (
                    <li key={`${e.season}-${e.episode}`}>
                      <button onClick={() => void play(e)} disabled={busy}>
                        <span className="num">{e.episode}</span>
                        <span className="grow"><b>Episódio {e.episode}{e.title ? ` · ${e.title}` : ''}</b>{cur && <small>Parou em {prog!.percent}%</small>}{!cur && done && <small>Assistido</small>}</span>
                        {done ? <Check size={16} /> : <Play size={16} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {t.kind === 's' && prog && <p className="muted small"><RotateCcw size={12} /> Você parou em T{prog.season} E{prog.episode}.</p>}
      </div>

      {trailer && <TrailerDialog title={t.title} year={year} url={m?.trailer || t.trailer} onClose={() => setTrailer(false)} />}
      {person && <PersonModal person={person} titles={titles} onClose={() => setPerson(null)} onOpen={x => { setPerson(null); nav.openTitle(x); }} />}
    </div>
  );
}

function PersonModal({ person, titles, onClose, onOpen }: { person: { name: string; id?: number }; titles: Title[]; onClose: () => void; onOpen: (t: Title) => void }) {
  const [found, setFound] = useState<Title[] | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    (async () => {
      if (!tmdbKey()) { setMsg('Para ver os títulos desta pessoa, coloque uma chave do TMDB em Ajustes.'); setFound([]); return; }
      try {
        const id = person.id ?? (await searchPerson(person.name));
        const credits = id ? await personCredits(id) : [];
        const idx = new Map<string, Title[]>();
        for (const t of titles) { const k = normalize(noYear(t.title)); const a = idx.get(k); if (a) a.push(t); else idx.set(k, [t]); }
        const out: Title[] = [], seen = new Set<string>();
        for (const c of credits) for (const t of idx.get(normalize(c.title)) || []) if (!seen.has(t.id) && (t.kind === 's') === c.tv) { seen.add(t.id); out.push(t); }
        if (live) setFound(out);
      } catch { if (live) { setMsg('Não consegui consultar o TMDB agora.'); setFound([]); } }
    })();
    return () => { live = false; };
  }, [person, titles]);
  return (
    <Modal title={person.name} onClose={onClose} wide>
      {found === null ? <Spinner label="Procurando no seu acervo…" /> : found.length ? <div className="grid">{found.map(t => <TitleCard key={t.id} t={t} onOpen={onOpen} />)}</div> : <p className="muted">{msg || 'Nenhum título desta pessoa no seu acervo.'}</p>}
    </Modal>
  );
}
