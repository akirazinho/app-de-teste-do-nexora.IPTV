/**
 * Onde começam e acabam a abertura, a recapitulação, a prévia e os créditos de um episódio.
 * Os tempos vêm do TheIntroDB (theintrodb.org), um banco aberto em que a comunidade marca esses trechos; a consulta é pelo id do TMDB.
 * (Mesma regra do Saimo; as marcações fora do normal são descartadas para o botão não pular o episódio de verdade.)
 */
export type TipoTrecho = 'abertura' | 'recapitulacao' | 'creditos' | 'previa';
export type Trecho = { tipo: TipoTrecho; inicio: number; fim: number | null };

const guardadas = new Map<string, Trecho[]>();

export async function buscarPulos(tmdbId?: number, temporada = 0, episodio = 0): Promise<Trecho[]> {
  if (!tmdbId) return [];
  const chave = `${tmdbId}|${temporada}|${episodio}`;
  const pronta = guardadas.get(chave);
  if (pronta) return pronta;
  let url = `https://api.theintrodb.org/v3/media?tmdb_id=${tmdbId}`;
  if (temporada > 0) url += `&season=${temporada}&episode=${episodio}`;
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) return [];
    const json = await r.json();
    const out: Trecho[] = [];
    const campos: [string, TipoTrecho][] = [['intro', 'abertura'], ['recap', 'recapitulacao'], ['credits', 'creditos'], ['preview', 'previa']];
    for (const [campo, tipo] of campos) {
      for (const t of (json?.[campo] ?? []) as { start_ms: number | null; end_ms: number | null }[]) {
        const inicio = (t.start_ms ?? 0) / 1000;
        const fim = t.end_ms == null ? null : t.end_ms / 1000;
        if (fim != null && fim - inicio < 3) continue;                 // menos de 3 s é marcação errada
        if (tipo !== 'creditos' && fim == null) continue;              // só os créditos podem ficar sem fim
        if (tipo === 'recapitulacao' && fim != null && (inicio > 300 || fim - inicio > 300 || fim > 420)) continue; // recap só no comecinho
        out.push({ tipo, inicio, fim });
      }
    }
    guardadas.set(chave, out);
    return out;
  } catch {
    return [];
  }
}

/** O trecho (que não seja créditos) em que o vídeo está agora. */
export const trechoEm = (trechos: Trecho[], t: number): Trecho | null =>
  trechos.find(x => x.tipo !== 'creditos' && x.fim != null && t >= x.inicio && t < x.fim - 1) ?? null;

/** Onde começam os créditos, se estiverem na segunda metade do vídeo. */
export function inicioDosCreditos(trechos: Trecho[], duracao: number): number | null {
  const c = trechos.find(x => x.tipo === 'creditos');
  return c && duracao > 0 && c.inicio > duracao / 2 ? c.inicio : null;
}

export const rotuloTrecho: Record<TipoTrecho, string> = {
  abertura: 'Pular abertura',
  recapitulacao: 'Pular recapitulação',
  previa: 'Pular prévia',
  creditos: 'Pular créditos',
};
