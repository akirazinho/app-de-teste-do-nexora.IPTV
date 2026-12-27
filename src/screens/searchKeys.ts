import { useMemo } from 'react';
import type { Title } from '../types';
import { normalize } from '../util';

/** Texto de busca de cada título, calculado uma única vez (45 mil títulos). */
export function useWeakKeys(): (t: Title) => string {
  return useMemo(() => {
    const cache = new WeakMap<Title, string>();
    return (t: Title) => {
      let k = cache.get(t);
      if (k === undefined) { k = normalize(t.title); cache.set(t, k); }
      return k;
    };
  }, []);
}
