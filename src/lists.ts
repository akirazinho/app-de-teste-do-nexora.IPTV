import { netFetch } from './net';
import type { Channel, Title } from './types';
import { AcumuladorCanais, AcumuladorTitulos, entriesToChannels, entriesToTitles, LeitorM3U, parseAnyList, xtApi, xtCheck, xtFromLink, xtLink, xtServer, type Xtream } from './parse';
import { abrirEntrada, lerLinhas, listarZip } from './zipListas';
import { kvDel, kvGet, kvSet } from './db';
import type { UserList } from './store';
import { hash } from './util';

export type ListContent = { channels: Channel[]; titles: Title[] };
const MAX_BYTES = 300 * 1024 * 1024;

async function fetchText(url: string): Promise<string> {
  let r: Response;
  try { r = await netFetch(url, { cache: 'no-store' }); } catch { throw new Error('Não consegui baixar essa lista. O servidor pode estar fora do ar ou bloquear o acesso pelo navegador (CORS).'); }
  if (!r.ok) throw new Error(`Não consegui baixar essa lista (HTTP ${r.status}).`);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('A lista passa de 300 MB.');
  const t = await r.text();
  if (t.length > MAX_BYTES) throw new Error('A lista passa de 300 MB.');
  return t;
}

/** Valida uma conta Xtream (player_api). Lança erro com mensagem em português. */
export async function checkXtream(x: Xtream): Promise<void> {
  let j: unknown;
  try { j = await (await netFetch(xtApi(x), { cache: 'no-store' })).json(); } catch { return; /* sem API acessível: tenta direto o M3U */ }
  const e = xtCheck(j);
  if (e && e !== 'sem-api') throw new Error(e);
}

export async function buildList(input: { name: string; link: string; user?: string; pass?: string }): Promise<{ list: Omit<UserList, 'id'>; content: ListContent }> {
  const user = (input.user || '').trim(), pass = input.pass || '';
  if ((user === '') !== (pass === '')) throw new Error('Usuário e senha andam juntos: preencha os dois, ou deixe os dois em branco se a lista é só um link.');
  let link = input.link.trim();
  let xtream: Xtream | undefined;
  if (user) {
    const base = xtServer(link);
    if (!base) throw new Error('Esse servidor não parece um endereço válido.');
    xtream = { base, user, pass };
    link = xtLink(xtream);
  } else {
    if (!/^https?:\/\//i.test(link)) throw new Error('O link precisa começar com http:// ou https://');
    xtream = xtFromLink(link) || undefined;
  }
  if (xtream) await checkXtream(xtream);
  const entries = parseAnyList(await fetchText(link));
  const channels = entriesToChannels(entries, 'l' + hash(link));
  const titles = entriesToTitles(entries, 'l' + hash(link));
  if (xtream && !channels.length && !titles.length) throw new Error('Essa conta não tem canais ao vivo nem filmes.');
  if (!channels.length && !titles.length) throw new Error('A lista não tem nenhum item que o app reconheça.');
  const name = input.name.trim() || (xtream ? new URL(xtream.base).host : (() => { try { return new URL(link).host; } catch { return 'Lista'; } })());
  return { list: { name, link, xtream, active: true, updatedAt: Date.now(), count: channels.length + titles.length }, content: { channels, titles } };
}

/** Lista M3U/JSON escolhida como arquivo no aparelho (fica só no navegador/app de quem adicionou). */
export async function buildListFromFile(input: { name: string; fileName: string; text: string }): Promise<{ list: Omit<UserList, 'id'>; content: ListContent }> {
  if (input.text.length > MAX_BYTES) throw new Error('O arquivo passa de 300 MB.');
  const link = 'arquivo:' + input.fileName;
  await new Promise(r => setTimeout(r, 30)); // deixa a tela mostrar "Lendo…" antes do processamento pesado
  const entries = parseAnyList(input.text);
  const channels = entriesToChannels(entries, 'l' + hash(link));
  const titles = entriesToTitles(entries, 'l' + hash(link));
  if (!channels.length && !titles.length) throw new Error('Esse arquivo não tem nenhum item que o app reconheça. Confira se é uma lista M3U (começa com #EXTM3U).');
  const name = input.name.trim() || input.fileName.replace(/\.[^.]+$/, '') || 'Lista';
  return { list: { name, link, file: true, active: true, updatedAt: Date.now(), count: channels.length + titles.length }, content: { channels, titles } };
}

// ---------- zip com várias listas M3U ----------
type Dica = 'canais' | 'vod' | 'auto';
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const RE_CANAIS = /(^|[^a-z0-9])(canais|canal|tv|tvs|ao[ _-]?vivo|live|iptv|radios?)([^a-z0-9]|$)/;
const RE_VOD = /(filmes?|series?|novelas?|vod|movies?|animes?|doramas?|desenhos?|acervo)/;
/** O nome da pasta (ou do arquivo) diz o que a lista é: "Canais" só canais; "Filmes-Series" só filmes, séries, novelas. Sem pista, o app decide item a item. */
export function dicaDoNome(nome: string): Dica {
  const n = semAcento(nome);
  const c = RE_CANAIS.test(n), v = RE_VOD.test(n);
  return c && !v ? 'canais' : v && !c ? 'vod' : 'auto';
}

export type ListaDoZip = { list: Omit<UserList, 'id'>; content: ListContent; resumo: string; descartados: number };
export type ResultadoZip = { listas: ListaDoZip[]; ignorados: string[] };
const fmt = (n: number) => n.toLocaleString('pt-BR');

/**
 * Lê um .zip de listas M3U escolhido no aparelho. Cada pasta de primeiro nível vira uma lista do app: pasta "Canais" fica só com
 * canais ao vivo e pasta "Filmes-Series" só com filmes, séries e novelas (o que a lista traz de outro tipo é descartado).
 * Arquivos soltos na raiz seguem o nome do arquivo. Tudo é lido por partes, no navegador.
 */
export async function buildListsFromZip(file: Blob & { name?: string }, aviso: (msg: string) => void = () => {}): Promise<ResultadoZip> {
  const nomeZip = (file.name || 'listas.zip').replace(/\.[^.]+$/, '') || 'Listas';
  const entradas = await listarZip(file);
  const ehLista = (n: string) => /\.(m3u8?|txt)$/i.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n) && !/(^|\/)\._/.test(n);
  const alvo = entradas.filter(e => ehLista(e.nome)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  const ignorados = entradas.filter(e => !ehLista(e.nome) && !/(^|\/)(__MACOSX|\.)/.test(e.nome)).map(e => e.nome);
  if (!alvo.length) throw new Error('Não achei nenhum arquivo .m3u dentro do zip.');
  type G = { chave: string; nome: string; dica: Dica; link: string; canais: AcumuladorCanais; titulos: AcumuladorTitulos; lidos: number; descartados: number; arquivos: number };
  const grupos = new Map<string, G>();
  const doGrupo = (caminho: string): G => {
    const partes = caminho.split('/');
    const arq = partes[partes.length - 1].replace(/\.[^.]+$/, '');
    const pasta = partes.length > 1 ? partes[0] : '';
    const dica = dicaDoNome(pasta) !== 'auto' ? dicaDoNome(pasta) : dicaDoNome(arq);
    const chave = pasta || '(raiz) ' + dica;
    let g = grupos.get(chave);
    if (!g) {
      const link = 'arquivo:' + (file.name || 'listas.zip') + '/' + chave;
      const prefixo = 'l' + hash(link);
      const nome = pasta || (dica === 'canais' ? 'Canais' : dica === 'vod' ? 'Filmes e séries' : nomeZip);
      g = { chave, nome: nome.slice(0, 60), dica, link, canais: new AcumuladorCanais(prefixo), titulos: new AcumuladorTitulos(prefixo), lidos: 0, descartados: 0, arquivos: 0 };
      grupos.set(chave, g);
    }
    return g;
  };
  const total = alvo.reduce((a, e) => a + e.tam, 0);
  let feitos = 0;
  const PARAR = new Error('parar');
  for (let i = 0; i < alvo.length; i++) {
    const e = alvo[i];
    const g = doGrupo(e.nome);
    const leitor = new LeitorM3U();
    let achouCabecalho = !/\.txt$/i.test(e.nome), lidosNoArquivo = 0;
    const base = feitos;
    const rotulo = `Lendo ${e.nome} (${i + 1} de ${alvo.length})`;
    aviso(`${rotulo}…`);
    try {
      await lerLinhas(await abrirEntrada(file, e), l => {
        if (!achouCabecalho) {
          const t = l.trim();
          if (!t) return;
          if (!/^#EXT/i.test(t)) throw PARAR; // .txt que não é lista
          achouCabecalho = true;
        }
        const x = leitor.linha(l);
        if (!x) return;
        lidosNoArquivo++;
        if (g.dica === 'canais') { if (x.kind === 'live') g.canais.add(x); else g.descartados++; }
        else if (g.dica === 'vod') { if (x.kind !== 'live') g.titulos.add(x); else g.descartados++; }
        else { g.canais.add(x); g.titulos.add(x); }
      }, { limite: e.tam, aoProgresso: lidos => aviso(`${rotulo}: ${Math.round((base + lidos) / 1048576)} de ${Math.round(total / 1048576)} MB…`) });
    } catch (err) {
      if (err !== PARAR) throw err;
      ignorados.push(e.nome);
      continue;
    }
    feitos += e.tam;
    g.lidos += lidosNoArquivo; g.arquivos++;
  }
  aviso('Organizando em canais, filmes, séries e novelas…');
  await new Promise(r => setTimeout(r, 30));
  const listas: ListaDoZip[] = [];
  for (const g of grupos.values()) {
    const channels = g.canais.done();
    const titles = g.dica === 'canais' ? [] : g.titulos.done();
    const chs = g.dica === 'vod' ? [] : channels;
    if (!chs.length && !titles.length) { if (g.arquivos) ignorados.push(`${g.nome}: nenhum item reconhecido`); continue; }
    const filmes = titles.filter(t => t.kind === 'f').length;
    const novelas = titles.filter(t => t.kind === 's' && (t.cats || []).includes('novela')).length;
    const series = titles.filter(t => t.kind === 's').length - novelas;
    const partes: string[] = [];
    if (chs.length) partes.push(`${fmt(chs.length)} canais`);
    if (filmes) partes.push(`${fmt(filmes)} filmes`);
    if (series) partes.push(`${fmt(series)} séries`);
    if (novelas) partes.push(`${fmt(novelas)} novelas`);
    listas.push({
      list: { name: g.nome, link: g.link, file: true, active: true, updatedAt: Date.now(), count: chs.length + titles.length },
      content: { channels: chs, titles }, resumo: `${g.nome}: ${partes.join(', ')}`, descartados: g.descartados,
    });
  }
  if (!listas.length) throw new Error('Nenhum item que o app reconheça nas listas do zip. Confira se são M3U (começam com #EXTM3U).');
  return { listas, ignorados };
}

export const saveListContent = (id: string, c: ListContent) => kvSet('list:' + id, c);
export const loadListContent = (id: string) => kvGet<ListContent>('list:' + id);
export const dropListContent = (id: string) => kvDel('list:' + id);
