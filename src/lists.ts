import { netFetch } from './net';
import type { Channel, Title } from './types';
import { entriesToChannels, entriesToTitles, parseAnyList, xtApi, xtCheck, xtFromLink, xtLink, xtServer, type Xtream } from './parse';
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

export const saveListContent = (id: string, c: ListContent) => kvSet('list:' + id, c);
export const loadListContent = (id: string) => kvGet<ListContent>('list:' + id);
export const dropListContent = (id: string) => kvDel('list:' + id);
