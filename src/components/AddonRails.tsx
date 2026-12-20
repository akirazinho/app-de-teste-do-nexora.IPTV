import { useEffect, useState } from 'react';
import { addonCatalog, catalogsOf } from '../addons';
import type { Addon, AddonCatalog, Title } from '../types';
import { useNav } from '../nav';
import { activeProfile, useStore } from '../store';
import { isAdult } from '../catalog';
import { Row } from '../ui';
import { TitleCard } from './Card';

const mem = new Map<string, Title[]>();

function Rail({ a, c }: { a: Addon; c: AddonCatalog }) {
  const nav = useNav();
  const key = `${a.id}|${c.type}|${c.id}`;
  const [items, setItems] = useState<Title[] | null>(mem.get(key) || null);
  useEffect(() => {
    if (mem.has(key)) return;
    let live = true;
    addonCatalog(a, c).then(r => { mem.set(key, r); if (live) setItems(r); }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = useStore();
  if (!items || !items.length) return null;
  const list = items.filter(t => s.adultOpen || !isAdult(t.title, t.genres.join(' ')));
  return list.length ? <Row title={`${c.name} · ${c.type === 'movie' ? 'Filmes' : 'Séries'} (${a.name})`}>{list.map(t => <TitleCard key={t.id} t={t} onOpen={nav.openTitle} />)}</Row> : null;
}

/** Catálogos dos addons instalados (perfil Kids não mostra, pois não há classificação etária). */
export function AddonRails() {
  const s = useStore();
  if (activeProfile(s).kids) return null;
  const rails = s.addons.flatMap(a => catalogsOf(a).map(c => ({ a, c })));
  return <>{rails.map(({ a, c }) => <Rail key={`${a.id}|${c.type}|${c.id}`} a={a} c={c} />)}</>;
}

/** Resultados de busca dos addons. */
export function AddonSearch({ q, onOpen }: { q: string; onOpen: (t: Title) => void }) {
  const s = useStore();
  const [res, setRes] = useState<Title[]>([]);
  const kids = activeProfile(s).kids;
  useEffect(() => {
    setRes([]);
    if (kids || q.trim().length < 2) return;
    let live = true;
    const jobs = s.addons.flatMap(a => (a.enabled && a.resources.includes('catalog') ? a.catalogs.filter(c => c.search && (c.type === 'movie' || c.type === 'series')).map(c => addonCatalog(a, c, q).catch(() => [] as Title[])) : []));
    void Promise.all(jobs).then(all => { if (live) setRes(all.flat().filter((t, i, arr) => arr.findIndex(x => x.id === t.id) === i)); });
    return () => { live = false; };
  }, [q, s.addons, kids]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = res.filter(t => !isAdult(t.title, t.genres.join(' ')) || s.adultOpen);
  return list.length ? <Row title="Addons">{list.map(t => <TitleCard key={t.id} t={t} onOpen={onOpen} />)}</Row> : null;
}
