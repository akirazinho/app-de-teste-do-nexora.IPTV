/** Hash curto e estável (o mesmo item gera sempre o mesmo id). */
export function hash(s: string): string {
  let h1 = 5381, h2 = 52711;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = (h1 * 33) ^ c;
    h2 = (h2 * 33) ^ c;
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

export const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normalize = (s: string) => stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Nome de canal sem acentos, espaços ou símbolos (para casar guia, eventos e rádios). */
export const squash = (s: string) => stripAccents(s).toLowerCase().replace(/[^a-z0-9]/g, '');
export const noYear = (t: string) => t.replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/, '').trim();
/** Ano escrito no fim do nome: "Duna (2021)" → "2021". */
export const explicitYear = (t: string) => /\(\s*((?:19|20)\d{2})\s*\)\s*$/.exec(t)?.[1] || '';
/** Dois anos conhecidos e diferentes (±0): são filmes diferentes com o mesmo nome. */
export const yearsConflict = (a?: string, b?: string) => !!a && !!b && a !== b;
export const letterOf = (t: string) => { const c = stripAccents(t.trim()).charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };
export const titleKey = (kind: 'f' | 's', title: string) => `${kind}|${normalize(noYear(title))}`;
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

export function fmtTime(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0:00';
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = Math.floor(n % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min` : 'menos de 1 min';
}
export const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Executa tarefas com no máximo `n` requisições ao mesmo tempo. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/** Itens que entraram no catálogo nos últimos 7 dias ganham o selo "Novo" e aparecem em "Novidades". */
export const FRESH_MS = 7 * 24 * 3600 * 1000;
export const isFresh = (x: { added?: number }) => !!x.added && Date.now() - x.added < FRESH_MS;
/** Chave de favoritos/progresso. Novelinhas têm chave própria para não se misturar com a série de mesmo nome. */
export const tkey = (t: { kind: 'f' | 's'; title: string; origin?: string }) => (t.origin === 'novelinha' ? `n|${normalize(t.title)}` : titleKey(t.kind, t.title));
