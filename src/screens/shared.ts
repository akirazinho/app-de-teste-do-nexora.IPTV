import { useMemo } from 'react';
import type { Progress, Title } from '../types';
import { useData } from '../data';
import { noYear, tkey } from '../util';
import { LOCAL_DIR } from '../catalog';
import { setUrls } from '../store';

/** Aponta as fontes para a pasta public/catalogo/ do projeto. */
export function applyLocal(r: { vod: boolean; live: boolean }) {
  const dir = LOCAL_DIR();
  setUrls({ filmes: r.vod ? dir : '', canais: r.live ? dir : '' });
}

/**
 * Título pela chave de favoritos/progresso. A chave não tem o ano, então dois filmes de mesmo nome dividem a mesma chave:
 * para não mostrar a capa de um no lugar do outro, o nome exato (`#f|Duna (2021)`) tem prioridade.
 */
export function useTitleMap(): Map<string, Title> {
  const { titles, novelinhas } = useData();
  return useMemo(() => {
    const m = new Map<string, Title>();
    for (const t of [...titles, ...novelinhas]) {
      const k = tkey(t);
      if (!m.has(k)) m.set(k, t);
      const e = `#${t.kind}|${t.title}`;
      if (!m.has(e)) m.set(e, t);
    }
    return m;
  }, [titles, novelinhas]);
}
export const findTitle = (m: Map<string, Title>, p: { key: string; kind: 'f' | 's'; title: string }): Title | undefined => m.get(`#${p.kind}|${p.title}`) || m.get(p.key);

export const stubFromProgress = (p: Progress): Title => ({ id: 'p-' + p.key, kind: p.kind, title: p.title, letter: p.title.charAt(0).toUpperCase(), year: p.year, poster: p.poster, genres: [], origin: 'saimo' });
export const stubFromFav = (f: { key: string; kind: 'f' | 's'; title: string; year?: string; poster?: string }): Title => ({ id: 'f-' + f.key, kind: f.kind, title: f.title, letter: f.title.charAt(0).toUpperCase(), year: f.year, poster: f.poster, genres: [], origin: 'saimo' });
export const baseTitle = noYear;

export function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
