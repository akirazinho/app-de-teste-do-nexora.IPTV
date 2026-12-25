/**
 * Leitura de um .zip escolhido no aparelho, sem carregar o arquivo inteiro na memória:
 * lê só o índice no fim do zip e abre cada arquivo por partes (descompacta em fluxo).
 * Serve para o zip de listas M3U; nada daqui sai do navegador.
 */
export type EntradaZip = { nome: string; metodo: number; comp: number; tam: number; desloc: number };

const MAX_ARQUIVO = 600 * 1024 * 1024; // tamanho descompactado de um arquivo
const MAX_ENTRADAS = 5000;

const u32 = (v: DataView, p: number) => v.getUint32(p, true);
const u16 = (v: DataView, p: number) => v.getUint16(p, true);

type DS = new (f: string) => TransformStream<Uint8Array, Uint8Array>;
const dsDoNavegador = () => (globalThis as { DecompressionStream?: DS }).DecompressionStream;

/** Lê o índice do zip (diretório central). Lança Error em português se não for um zip aceito. */
export async function listarZip(blob: Blob): Promise<EntradaZip[]> {
  if (blob.size < 22) throw new Error('O arquivo não é um zip.');
  const cauda = Math.min(blob.size, 22 + 65535);
  const fim = new Uint8Array(await blob.slice(blob.size - cauda).arrayBuffer());
  const vf = new DataView(fim.buffer, fim.byteOffset, fim.byteLength);
  let i = fim.length - 22;
  for (; i >= 0; i--) if (u32(vf, i) === 0x06054b50) break;
  if (i < 0) throw new Error('O arquivo não parece um zip (não achei o índice no final).');
  const n = u16(vf, i + 10);
  const tamDir = u32(vf, i + 12);
  const iniDir = u32(vf, i + 16);
  if (n === 0xffff || tamDir === 0xffffffff || iniDir === 0xffffffff) throw new Error('Zip grande demais (zip64). Divida em zips menores ou tire arquivos que não são listas.');
  if (iniDir + tamDir > blob.size) throw new Error('O zip está estragado (índice fora do arquivo).');
  if (n > MAX_ENTRADAS) throw new Error(`O zip tem arquivos demais (${n}). O limite é ${MAX_ENTRADAS}.`);
  const dir = new Uint8Array(await blob.slice(iniDir, iniDir + tamDir).arrayBuffer());
  const v = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const lista: EntradaZip[] = [];
  const dec = new TextDecoder('utf-8');
  let p = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > dir.length || u32(v, p) !== 0x02014b50) throw new Error('O zip está estragado (índice inválido).');
    const flags = u16(v, p + 8), metodo = u16(v, p + 10), comp = u32(v, p + 20), tam = u32(v, p + 24);
    const nl = u16(v, p + 28), el = u16(v, p + 30), cl = u16(v, p + 32), desloc = u32(v, p + 42);
    // sem o bit 11 o nome vem em CP437 (zips antigos); para ASCII dá o mesmo
    const nome = (flags & 0x800 ? dec : new TextDecoder('latin1')).decode(dir.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');
    p += 46 + nl + el + cl;
    if (!nome || nome.endsWith('/') || nome.startsWith('/') || nome.split('/').includes('..')) continue;
    if (comp === 0xffffffff || tam === 0xffffffff) throw new Error(`${nome} passa de 4 GB (zip64): não é aceito.`);
    lista.push({ nome, metodo, comp, tam, desloc });
  }
  return lista;
}

/** Fluxo com o conteúdo descompactado de um arquivo do zip. */
export async function abrirEntrada(blob: Blob, e: EntradaZip): Promise<ReadableStream<Uint8Array>> {
  if (e.tam > MAX_ARQUIVO) throw new Error(`${e.nome} passa de ${MAX_ARQUIVO / 1048576} MB descompactado.`);
  const cab = new DataView(await blob.slice(e.desloc, e.desloc + 30).arrayBuffer());
  if (cab.byteLength < 30 || u32(cab, 0) !== 0x04034b50) throw new Error(`${e.nome}: o zip está estragado.`);
  const ini = e.desloc + 30 + u16(cab, 26) + u16(cab, 28);
  const dados = blob.slice(ini, ini + e.comp).stream() as ReadableStream<Uint8Array>;
  if (e.metodo === 0) return dados;
  if (e.metodo !== 8) throw new Error(`${e.nome}: esse tipo de compactação não é aceito (use zip comum).`);
  const DS = dsDoNavegador();
  if (!DS) throw new Error('Este navegador não abre arquivos zip (falta DecompressionStream). Atualize o navegador ou adicione os arquivos M3U um por um.');
  return dados.pipeThrough(new DS('deflate-raw'));
}

/**
 * Entrega o texto do fluxo linha a linha. `aoProgresso(bytesLidos)` é chamado de tempos em tempos, e o laço
 * cede a vez ao navegador para a tela atualizar. Para na hora se a leitura passar de `limite` bytes (zip malicioso).
 */
export async function lerLinhas(fluxo: ReadableStream<Uint8Array>, aLinha: (l: string) => void, opcoes: { limite?: number; aoProgresso?: (lidos: number) => void } = {}): Promise<void> {
  const leitor = fluxo.getReader();
  const dec = new TextDecoder('utf-8');
  const limite = opcoes.limite ?? MAX_ARQUIVO;
  let resto = '', lidos = 0, ultimoAviso = 0, primeira = true, ultimaPausa = Date.now();
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      lidos += value.byteLength;
      if (lidos > limite * 1.02 + 1024) throw new Error('O arquivo dentro do zip é maior do que o zip diz: leitura interrompida.');
      let txt = resto + dec.decode(value, { stream: true });
      if (primeira) { txt = txt.replace(/^\uFEFF/, ''); primeira = false; }
      let de = 0;
      for (;;) {
        const nl = txt.indexOf('\n', de);
        if (nl < 0) break;
        let fim = nl;
        if (fim > de && txt.charCodeAt(fim - 1) === 13) fim--;
        aLinha(txt.slice(de, fim));
        de = nl + 1;
      }
      resto = txt.slice(de);
      if (opcoes.aoProgresso && lidos - ultimoAviso > 2 * 1048576) { ultimoAviso = lidos; opcoes.aoProgresso(lidos); }
      if (Date.now() - ultimaPausa > 40) { await new Promise<void>(r => setTimeout(r, 0)); ultimaPausa = Date.now(); }
    }
    resto += dec.decode();
    if (resto) aLinha(resto.replace(/\r$/, ''));
  } finally {
    try { await leitor.cancel(); } catch { /* já terminou */ }
  }
}
