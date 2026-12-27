// Listas cifradas (formato "protegido" do Saimo).
//
// Quando a pasta do catálogo publica o arquivo `c/k`, os demais arquivos ficam cifrados: o pedido de
// `base + "catalogo.txt"` vira o arquivo de nome embaralhado `base + "c/<hash>"`, que traz
// "SX1\0" + AES-256-GCM(gzip(texto)). Quem publica dá a cada aplicativo um id de 4 letras e uma chave de
// 32 bytes; o `c/k` guarda, para cada id, as duas chaves da pasta (dados e nomes) cifradas com a chave desse app.
//
// O site já traz uma chave padrão (CHAVE_PADRAO); a informada em Ajustes, se houver, vale no lugar dela.
// Atenção: a chave padrão vai no JavaScript publicado, então qualquer visitante consegue lê-la.
// Sem chave (ou com chave que não abre a pasta), a lista é tratada como "cifrada" e o erro diz isso.
import { netFetch } from './net';
import { getState } from './store';

/** Erro de lista cifrada: a tela mostra a mensagem como está (não é "404"). */
export class ErroCifrado extends Error {
  constructor(msg: string) { super(msg); this.name = 'ErroCifrado'; }
}

const te = new TextEncoder(), td = new TextDecoder('utf-8');
const ascii = (b: Uint8Array, de: number, n: number) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[de + i]); return s; };
export const hexToBytes = (h: string): Uint8Array | null => {
  const t = h.replace(/[\s:-]/g, '');
  if (!/^[0-9a-fA-F]+$/.test(t) || t.length % 2) return null;
  const o = new Uint8Array(t.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(t.slice(i * 2, i * 2 + 2), 16);
  return o;
};
const toHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

const bs = (u: Uint8Array) => u as unknown as BufferSource;
const subtle = () => { const s = globalThis.crypto?.subtle; if (!s) throw new ErroCifrado('Este navegador não tem as funções de criptografia (WebCrypto) ou a página não é https: não dá para abrir listas cifradas aqui.'); return s; };

export type Chaves = { dados: Uint8Array; nomes: Uint8Array };

/** nonce (12) + texto cifrado + etiqueta (16); `null` se não confere. */
async function abrirGcm(chave: Uint8Array, bytes: Uint8Array, aad: Uint8Array): Promise<Uint8Array | null> {
  if (bytes.length < 28) return null;
  try {
    const k = await subtle().importKey('raw', bs(chave), 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: bs(bytes.subarray(0, 12)), additionalData: bs(aad) }, k, bs(bytes.subarray(12))));
  } catch (e) {
    if (e instanceof ErroCifrado) throw e;
    return null;
  }
}

/** Abre o `c/k` com a chave deste app. `null` se o id não está na lista ou a chave não confere. */
export async function abrirEnvelope(b: Uint8Array, id: string, chave: Uint8Array): Promise<Chaves | null> {
  const entrada = 4 + 12 + 64 + 16;
  if (b.length < 5 || ascii(b, 0, 4) !== 'SXK1') return null;
  for (let i = 0; i < b[4]; i++) {
    const de = 5 + i * entrada;
    if (de + entrada > b.length) return null;
    if (ascii(b, de, 4) !== id) continue;
    const carga = await abrirGcm(chave, b.subarray(de + 4, de + entrada), te.encode('SXK1' + id));
    if (!carga || carga.length < 64) return null;
    return { dados: carga.slice(0, 32), nomes: carga.slice(32, 64) };
  }
  return null;
}

/** Nome do arquivo na pasta `c/`: os 16 primeiros bytes de HMAC-SHA256(chave dos nomes, caminho), em hexadecimal. */
export async function nomeOpaco(chaves: Chaves, caminho: string): Promise<string> {
  const k = await subtle().importKey('raw', bs(chaves.nomes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await subtle().sign('HMAC', k, bs(te.encode(caminho)))).subarray(0, 16));
}

async function gunzip(gz: Uint8Array): Promise<Uint8Array | null> {
  const DS = (globalThis as { DecompressionStream?: new (f: string) => TransformStream }).DecompressionStream;
  if (!DS) throw new ErroCifrado('Este navegador não sabe descompactar (DecompressionStream): atualize o navegador para abrir listas cifradas.');
  try {
    const out = new Blob([bs(gz)]).stream().pipeThrough(new DS('gzip'));
    return new Uint8Array(await new Response(out).arrayBuffer());
  } catch { return null; }
}

/** `null` se o arquivo foi alterado ou trocado por outro. */
export async function abrirArquivo(chaves: Chaves, caminho: string, bytes: Uint8Array): Promise<string | null> {
  if (bytes.length < 5 || ascii(bytes, 0, 3) !== 'SX1' || bytes[3] !== 0) return null;
  const gz = await abrirGcm(chaves.dados, bytes.subarray(4), te.encode(caminho));
  const claro = gz && (await gunzip(gz));
  if (!claro) return null;
  const t = td.decode(claro);
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}

// ---------- pedido ----------
const lerBytes = async (url: string): Promise<{ status: number; bytes: Uint8Array }> => {
  const r = await netFetch(url, { cache: 'no-store' });
  return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
};

type Estado = { modo: 'comum' } | { modo: 'cifrada'; envelope: Uint8Array };
const estados = new Map<string, Estado>();
const chavesLembradas = new Map<string, { sig: string; chaves: Chaves }>();

/** Chave usada por todos os visitantes sem digitar nada. Para trocar, edite aqui e publique de novo. */
const CHAVE_PADRAO = {
  id: 'a091',
  chave: '783271bc05fe5466c06adcf2f3800ed58d1f1734fd5d76e20930d264a6b50f78',
};

/** Chave para listas cifradas: a de Ajustes → Listas e fontes ou, sem ela, a padrão do site. */
export function chaveInformada(): { id: string; chave: Uint8Array } | null {
  const p = getState().prefs;
  const propria = !!(p.cofreId && p.cofreChave);
  const id = (propria ? p.cofreId! : CHAVE_PADRAO.id).trim();
  const chave = hexToBytes(propria ? p.cofreChave! : CHAVE_PADRAO.chave);
  return id.length === 4 && chave && chave.length === 32 ? { id, chave } : null;
}

/** A pasta publica `c/k`? (lembra a resposta; falha de rede não decide nada) */
export async function detectar(base: string): Promise<Estado | null> {
  const lembrado = estados.get(base);
  if (lembrado) return lembrado;
  let r: { status: number; bytes: Uint8Array };
  try { r = await lerBytes(base + 'c/k'); } catch { return null; }
  if (r.status >= 500) return null;
  const e: Estado = r.status === 200 && ascii(r.bytes, 0, 4) === 'SXK1' ? { modo: 'cifrada', envelope: r.bytes } : { modo: 'comum' };
  estados.set(base, e);
  return e;
}
export const esquecerDetecoes = () => { estados.clear(); chavesLembradas.clear(); };
/** Para saber (sem pedir de novo) se já se viu que a pasta é cifrada. */
export const jaCifrada = (base: string) => estados.get(base)?.modo === 'cifrada';

async function chavesDa(base: string, envelope: Uint8Array): Promise<Chaves> {
  const k = chaveInformada();
  if (!k) throw new ErroCifrado(`Esta lista é cifrada (${base}c/k existe) e o Nexora não tem a chave dela. Se o catálogo é seu, publique também uma cópia sem cifra, ou peça a chave do Nexora a quem publica e coloque em Ajustes → Listas e fontes → Lista cifrada.`);
  const sig = `${k.id}|${toHex(k.chave)}`;
  const lem = chavesLembradas.get(base);
  if (lem && lem.sig === sig) return lem.chaves;
  const chaves = await abrirEnvelope(envelope, k.id, k.chave);
  if (!chaves) throw new ErroCifrado(`A chave informada (id ${k.id}) não abre esta lista cifrada: o id não está em ${base}c/k ou a chave não confere. Confira com quem publica o catálogo.`);
  chavesLembradas.set(base, { sig, chaves });
  return chaves;
}

/** Lê `base + caminho` de uma pasta cifrada; lança `HTTP 404` como o pedido comum quando o arquivo não existe. */
export async function lerCifrado(base: string, caminho: string, consulta: string, envelope: Uint8Array): Promise<string> {
  const chaves = await chavesDa(base, envelope);
  const r = await lerBytes(`${base}c/${await nomeOpaco(chaves, caminho)}${consulta}`);
  if (r.status < 200 || r.status >= 300) throw new Error(`${caminho}: HTTP ${r.status}`);
  // hospedagem de "página única": arquivo que não existe volta como a página inicial (HTML), não como erro
  if (/^\s*<(?:!doctype\s+html|html[\s>])/i.test(td.decode(r.bytes.subarray(0, 64)))) throw new Error(`${caminho}: HTTP 404 (o endereço devolveu uma página da web, não o arquivo)`);
  const t = await abrirArquivo(chaves, caminho, r.bytes);
  if (t === null) throw new ErroCifrado(`${caminho}: lista alterada, incompleta ou de outra pasta (não confere com a chave).`);
  return t;
}

/** Arquivos que ficam fora da cifra mesmo numa pasta cifrada. */
export const foraDaCifra = (caminho: string) => !caminho || caminho === 'versao.json' || caminho === 'apoiadores.txt' || caminho.startsWith('c/');
