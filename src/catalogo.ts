import { setUrls } from './store';
import { toast } from './ui';

/** Catálogo oficial do site. Para trocar os endereços, mude aqui (ou o arquivo public/catalogo.json, que tem prioridade). */
export const CATALOGO_PADRAO = { nome: 'Mix', canais: 'https://mix-canais.pages.dev/', filmes: 'https://mix-filmes.pages.dev/' };

export type CatalogoSite = typeof CATALOGO_PADRAO;

export async function catalogoDoSite(): Promise<CatalogoSite> {
  try {
    const r = await fetch('./catalogo.json', { cache: 'no-store' });
    if (r.ok) {
      const j = await r.json() as Partial<CatalogoSite>;
      if (j && typeof j.canais === 'string' && typeof j.filmes === 'string' && /^https?:\/\//i.test(j.canais) && /^https?:\/\//i.test(j.filmes)) return { nome: j.nome || CATALOGO_PADRAO.nome, canais: j.canais, filmes: j.filmes };
    }
  } catch { /* usa o padrão */ }
  return CATALOGO_PADRAO;
}

/** Preenche os endereços em Ajustes e carrega. Devolve o catálogo usado. */
export async function usarCatalogoDoSite(): Promise<CatalogoSite> {
  const c = await catalogoDoSite();
  setUrls({ canais: c.canais, filmes: c.filmes });
  toast(`Catálogo ${c.nome} ativado. Carregando…`);
  return c;
}
