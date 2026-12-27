// Canais regionais das redes Globo, SBT, Record e Band.
// Ideia e regras de nome adaptadas do Saimo TV (MIT) — código reescrito para a Nexora.
import type { Channel, Variant } from './types';

export type ModoRegional = 'agrupar' | 'todos' | 'escolher';
export const REDES = ['Globo', 'SBT', 'Record', 'Band'];
const NAO_REGIONAL = new Set(['news', 'sports', 'sport', 'play', 'filmes', 'kids', 'mais', 'series', 'novelas', 'cine', 'noticias', 'plus', 'msc']);
const ETIQUETAS = new Set(['hd', 'fhd', 'sd', '4k', 'uhd', 'h265', 'hevc']);
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const REDES_N = new Map(REDES.map(r => [norm(r), r]));

/** { rede, praca } se o nome é de um canal regional das quatro redes; praça vazia = nacional. */
export function regionalDe(nome: string): { rede: string; praca: string } | null {
  const palavras = norm(nome).split(' ').filter(Boolean);
  const rede = REDES_N.get(palavras[0]);
  if (!rede) return null;
  const resto = palavras.slice(1);
  while (resto.length && ETIQUETAS.has(resto[resto.length - 1])) resto.pop();
  if (resto.length && NAO_REGIONAL.has(resto[0])) return null;
  const original = nome.trim().split(/\s+/).slice(1);
  while (original.length && ETIQUETAS.has(norm(original[original.length - 1]))) original.pop();
  return { rede, praca: original.join(' ') };
}

/** Nomes dos canais que são de uma praça (para a tela de escolha). */
export const pracasDe = (canais: Channel[]): string[] => canais.filter(c => (regionalDe(c.name)?.praca ?? '') !== '').map(c => c.name).sort((a, b) => a.localeCompare(b));

export function aplicarRegionais(canais: Channel[], modo: ModoRegional, escolhidas: string[]): Channel[] {
  if (modo === 'todos') return canais;
  if (modo === 'escolher') {
    const ok = new Set(escolhidas);
    return canais.filter(c => { const r = regionalDe(c.name); return !r || r.praca === '' || ok.has(c.name); });
  }
  const grupos = new Map<string, { c: Channel; praca: string }[]>();
  const pos = new Map<string, number>();
  const out: Channel[] = [];
  for (const c of canais) {
    const r = regionalDe(c.name);
    if (!r) { out.push(c); continue; }
    if (!grupos.has(r.rede)) { pos.set(r.rede, out.length); out.push(c); grupos.set(r.rede, []); }
    grupos.get(r.rede)!.push({ c, praca: r.praca });
  }
  const peso = (m: { praca: string }) => (m.praca === '' ? 0 : norm(m.praca) === 'sp' ? 1 : 2);
  for (const [rede, membros] of grupos) {
    membros.sort((a, b) => peso(a) - peso(b) || a.c.name.localeCompare(b.c.name));
    const variants: Variant[] = membros.flatMap(({ c, praca }) => c.variants.map((v, i, todas) => ({ ...v, label: `${praca || 'Nacional'}${v.label ? ` · ${v.label}` : todas.length > 1 ? ` · ${i + 1}` : ''}` })));
    const base = membros[0].c;
    out[pos.get(rede)!] = { ...base, name: rede, variants, logo: membros.find(m => m.c.logo)?.c.logo || '', category: membros.find(m => m.c.category)?.c.category || base.category };
  }
  return out;
}
