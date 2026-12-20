import { useEffect, useMemo, useState } from 'react';
import { Filter, Film } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { useStore } from '../store';
import { Empty, Row, Spinner, useInfinite } from '../ui';
import { TitleCard } from '../components/Card';
import { AddonRails } from '../components/AddonRails';
import { inGroup, type Group } from '../catalog';
import { tkey, normalize } from '../util';
import type { Title } from '../types';

type G = Group | 'novelinhas' | 'novos';
const GROUPS: [G, string][] = [['todos', 'Todos os conteúdos'], ['novos', 'Novos'], ['filmes', 'Filmes'], ['series', 'Séries'], ['animes', 'Animes'], ['doramas', 'Doramas'], ['novelas', 'Novelas'], ['novelinhas', 'Novelinhas'], ['kids', 'Kids']];
const SORTS: [string, string][] = [['destaques', 'Destaques'], ['recentes', 'Adicionados recentemente'], ['novos', 'Mais novos'], ['populares', 'Mais populares'], ['melhores', 'Mais bem avaliados'], ['az', 'A–Z']];
const SUGGEST = ['Animação', 'Terror', 'Suspense', 'Crime', 'Guerra'];
const DECADES: [string, string][] = [['', 'Qualquer ano'], ['2020', '2020 em diante'], ['2010', '2010–2019'], ['2000', '2000–2009'], ['1990', '1990–1999'], ['1980', '1980–1989'], ['1900', 'Antes de 1980']];
const AGES: [string, string][] = [['', 'Qualquer'], ['0', 'Livre'], ['10', 'Até 10 anos'], ['12', 'Até 12 anos'], ['14', 'Até 14 anos'], ['16', 'Até 16 anos'], ['18', 'Até 18 anos']];
/** Grupos do colecoes.txt que viram fileiras no fim do catálogo, com o máximo de fileiras de cada um. */
const COLLECTION_ROWS: [string, number][] = [['Franquias', 12], ['Estúdios e canais', 6], ['Temas', 4]];
const decadeOk = (year: string | undefined, dec: string) => {
  const y = Number(year || 0);
  if (!y) return false;
  const d = Number(dec);
  return d === 2020 ? y >= 2020 : d === 1900 ? y < 1980 : y >= d && y < d + 10;
};

export default function Vod() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const [group, setGroup] = useState<G>('todos');
  const [sort, setSort] = useState('destaques');
  const [genre, setGenre] = useState('');
  const [country, setCountry] = useState('');
  const [minRate, setMinRate] = useState(0);
  const [decade, setDecade] = useState('');
  const [age, setAge] = useState('');
  const [coll, setColl] = useState('');
  const [origin, setOrigin] = useState<'todos' | 'saimo' | 'list'>('todos');
  const [seen, setSeen] = useState<'todos' | 'vistos' | 'novos'>('todos');
  const [audio, setAudio] = useState<'todos' | 'dub' | 'leg'>('todos');
  const [open, setOpen] = useState(false);

  // animes e doramas do redeflix ficam num arquivo grande: só são lidos quando a aba é aberta
  useEffect(() => { if (group === 'animes' || group === 'doramas') void d.loadExtra(group); }, [group, d.loadExtra, d.vod]); // eslint-disable-line react-hooks/exhaustive-deps
  const collections = d.vod?.collections || [];
  const pool = group === 'novelinhas' ? d.novelinhas : group === 'novos' ? d.newTitles : d.titles;
  const genres = useMemo(() => {
    const c = new Map<string, number>();
    for (const t of d.titles) for (const g of t.genres) c.set(g, (c.get(g) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(x => x[0]);
  }, [d.titles]);
  const countries = useMemo(() => [...new Set(d.titles.map(t => t.country).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'pt-BR')), [d.titles]);

  const items = useMemo(() => {
    const watched = new Set(s.p.watched);
    let a: Title[] = pool.filter(t => {
      if (group !== 'novelinhas' && group !== 'novos' && !inGroup(t, group as Group)) return false;
      if (group === 'novelinhas' && audio !== 'todos' && (audio === 'dub') !== !!t.novelinha?.dubbed) return false;
      if (genre && !t.genres.includes(genre) && !(t.cats || []).some(c => normalize(c) === normalize(genre))) return false;
      if (country && t.country !== country) return false;
      if (minRate && (t.rating || 0) < minRate) return false;
      if (decade && !decadeOk(t.year, decade)) return false;
      if (age !== '' && !(t.age !== undefined && t.age <= Number(age))) return false;
      if (coll && !(t.collections || []).includes(coll)) return false;
      if (origin !== 'todos' && (origin === 'saimo' ? t.origin === 'list' : t.origin !== 'list')) return false;
      if (seen !== 'todos') { const v = watched.has(tkey(t)); if ((seen === 'vistos') !== v) return false; }
      return true;
    });
    if (sort === 'recentes') a = [...a].sort((x, y) => (y.added || 0) - (x.added || 0));
    else if (sort === 'novos') a = [...a].sort((x, y) => Number(y.year || 0) - Number(x.year || 0));
    else if (sort === 'populares') a = [...a].sort((x, y) => (y.pop || 0) - (x.pop || 0));
    else if (sort === 'melhores') a = [...a].sort((x, y) => (y.rating || 0) - (x.rating || 0));
    else if (sort === 'az') a = [...a].sort((x, y) => x.title.localeCompare(y.title, 'pt-BR'));
    return a;
  }, [pool, group, genre, country, minRate, decade, age, coll, origin, seen, audio, sort, s.p.watched]);
  const { count, sentinel } = useInfinite(items.length, 60, `${group}|${sort}|${genre}|${country}|${minRate}|${decade}|${age}|${coll}|${origin}|${seen}|${audio}`);
  const filtered = !!(genre || country || minRate || decade || age || coll || origin !== 'todos' || seen !== 'todos' || audio !== 'todos');
  const showRails = group === 'todos' && sort === 'destaques' && !filtered && d.rails.length > 0;
  // fileiras das principais coleções (Marvel, Pixar, Natal…): até 12 franquias, 6 estúdios e 4 temas
  const collRows = useMemo(() => {
    if (!collections.length || group !== 'todos' || sort !== 'destaques' || filtered) return [];
    const out: { id: string; label: string; items: Title[] }[] = [];
    for (const [grp, max] of COLLECTION_ROWS) {
      let n = 0;
      for (const c of collections.filter(x => x.group === grp)) {
        if (n >= max) break;
        const items = d.titles.filter(t => (t.collections || []).includes(c.id)).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 30);
        if (items.length >= 2 && !d.rails.some(r => r.title.trim().toLowerCase() === c.label.trim().toLowerCase())) { out.push({ id: c.id, label: c.label, items }); n++; }
      }
    }
    return out;
  }, [collections, d.titles, d.rails, group, sort, filtered]);

  if (d.status.phase === 'loading' && !d.titles.length) return <div className="page"><Spinner label={d.status.msg || 'Carregando filmes e séries…'} /></div>;
  if (!d.titles.length && !d.novelinhas.length && !s.addons.some(a => a.enabled)) return <div className="page"><Empty icon={<Film size={36} />} title="Nenhum filme ou série">Coloque o endereço do catálogo em Ajustes → Listas e fontes.</Empty></div>;

  return (
    <div className="page">
      <div className="chips-row">
        {GROUPS.filter(([g]) => !(g === 'novelinhas' && !d.novelinhas.length) && !(g === 'novos' && !d.newTitles.length) && !(d.kids && g === 'kids')).map(([g, l]) => <button key={g} className={`chip-btn ${group === g ? 'on' : ''}`} onClick={() => setGroup(g)}>{l}</button>)}
      </div>
      <div className="toolbar">
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Ordenar">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select value={genre} onChange={e => setGenre(e.target.value)} aria-label="Gênero"><option value="">Todos os gêneros</option>{[...new Set([...SUGGEST.filter(x => genres.includes(x)), ...genres])].map(g => <option key={g}>{g}</option>)}</select>
        <button className={`btn ghost ${open || filtered ? 'on' : ''}`} onClick={() => setOpen(o => !o)}><Filter size={15} /> Filtros{filtered ? ' •' : ''}</button>
        <span className="muted count">{items.length.toLocaleString('pt-BR')} títulos</span>
      </div>
      {open && (
        <div className="filters">
          {countries.length > 0 && <label className="field"><span>País de origem</span><select value={country} onChange={e => setCountry(e.target.value)}><option value="">Todos</option>{countries.map(c => <option key={c}>{c}</option>)}</select></label>}
          <label className="field"><span>Ano</span><select value={decade} onChange={e => setDecade(e.target.value)}>{DECADES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field"><span>Classificação</span><select value={age} onChange={e => setAge(e.target.value)}>{AGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {collections.length > 0 && <label className="field"><span>Coleção</span><select value={coll} onChange={e => setColl(e.target.value)}><option value="">Todas</option>{[...new Set(collections.map(c => c.group))].map(g => <optgroup key={g} label={g}>{collections.filter(c => c.group === g).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>)}</select></label>}
          {d.titles.some(t => t.origin === 'list') && d.titles.some(t => t.origin === 'saimo') && <label className="field"><span>Origem</span><select value={origin} onChange={e => setOrigin(e.target.value as 'todos')}><option value="todos">Tudo</option><option value="saimo">Catálogo</option><option value="list">Minhas listas</option></select></label>}
          <label className="field"><span>Nota mínima</span><select value={minRate} onChange={e => setMinRate(Number(e.target.value))}>{[0, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n ? `${n}+` : 'Qualquer'}</option>)}</select></label>
          <label className="field"><span>Assistidos</span><select value={seen} onChange={e => setSeen(e.target.value as 'todos')}><option value="todos">Todos</option><option value="novos">Ainda não assisti</option><option value="vistos">Já assisti</option></select></label>
          {group === 'novelinhas' && <label className="field"><span>Áudio</span><select value={audio} onChange={e => setAudio(e.target.value as 'todos')}><option value="todos">Todos</option><option value="dub">Dubladas</option><option value="leg">Legendadas</option></select></label>}
          <button className="btn ghost" onClick={() => { setGenre(''); setCountry(''); setMinRate(0); setDecade(''); setAge(''); setColl(''); setOrigin('todos'); setSeen('todos'); setAudio('todos'); }}>Limpar filtros</button>
        </div>
      )}

      {(group === 'animes' || group === 'doramas') && d.extraLoading && <div className="muted pad" role="status">Lendo a lista de {group}… (arquivo grande, só na primeira vez)</div>}
      {showRails && d.rails.map(r => <Row key={r.title} title={r.title}>{r.items.slice(0, 30).map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</Row>)}
      {group === 'todos' && !filtered && <AddonRails />}
      {collRows.map(r => <Row key={'c' + r.id} title={r.label} action={<button className="link" onClick={() => setColl(r.id)}>Ver todos</button>}>{r.items.map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</Row>)}
      {(showRails || collRows.length > 0) && <h2 className="sec-title">Todo o catálogo</h2>}
      {!items.length && s.addons.some(a => a.enabled) && !d.titles.length ? null : !items.length ? <Empty icon={<Film size={36} />} title="Nada com esses filtros">Tente limpar os filtros.</Empty> : (
        <>
          <div className="grid">{items.slice(0, count).map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</div>
          <div ref={sentinel} style={{ height: 1 }} />
        </>
      )}
    </div>
  );
}
