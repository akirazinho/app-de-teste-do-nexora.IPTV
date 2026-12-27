// Temas do Nexora: cores, fonte e fundo.
//
// O arquivo de tema é um JSON (ou um pacote .saimo/.zip com um tema.json dentro e as imagens ao lado) no mesmo
// jeito de escrever dos temas do Saimo TV (licença MIT): `cores`, `tipografia` e `fundos`. Só vale o que o Nexora
// sabe mostrar; o resto (painéis do Ao vivo, sons, efeitos, vídeo de fundo…) é ignorado e aparece na lista
// "Não usado" depois de importar. O tema é resolvido uma vez, na importação, para variáveis CSS prontas.
import { kvGet, kvSet } from './db';
import { getState } from './store';

export type TemaSalvo = {
  id: string;
  nome: string;
  autor?: string;
  descricao?: string;
  base: 'escuro' | 'claro';
  /** variáveis CSS prontas (--bg, --panel, --text, --accent…) */
  vars: Record<string, string>;
  fundo?: { imagem?: string; cor?: string; escurecer: number; desfoque: number; ajuste: 'cover' | 'contain' | 'repeat' };
  fonte?: { stack: string; face?: { nome: string; url: string } };
  cantos?: number;
  /** o que o arquivo trazia e o Nexora não usa */
  ignorados: string[];
  embutido?: boolean;
};

export const MAX_TEMAS = 12;
const MAX_ZIP = 40 * 1024 * 1024, MAX_ARQ = 12 * 1024 * 1024, MAX_IMG = 8 * 1024 * 1024, MAX_FONTE = 3 * 1024 * 1024;

// ---------- cores ----------
type Rgb = { r: number; g: number; b: number; a: number };
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export function parseHex(h: string): Rgb | null {
  const m = HEX.exec(h.trim());
  if (!m) return null;
  let x = m[1];
  if (x.length <= 4) x = x.split('').map(c => c + c).join('');
  const n = (i: number) => parseInt(x.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: x.length === 8 ? n(6) / 255 : 1 };
}
const lum = (c: Rgb) => { const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
export const contraste = (a: string, b: string): number => {
  const x = parseHex(a), y = parseHex(b);
  if (!x || !y) return 21;
  const l1 = lum(x), l2 = lum(y);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};
const toHex = (c: Rgb) => '#' + [c.r, c.g, c.b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('') + (c.a < 1 ? Math.round(c.a * 255).toString(16).padStart(2, '0') : '');
const misturar = (a: string, b: string, t: number): string => { const x = parseHex(a), y = parseHex(b); if (!x || !y) return a; return toHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: 1 }); };

type Cor = string | { gradiente: string[]; angulo?: number; tipo?: string };
type Resolvida = { css: string; solida: string };
/** Cor do arquivo → CSS. Aceita "#RRGGBB[AA]", "@outra" e "@outra/40" (opacidade) e gradiente (a cor sólida é a primeira). */
function resolverCor(v: unknown, cores: Record<string, unknown>, onde: string, fundo = 0): Resolvida {
  if (fundo > 4) throw new Error(`Cor em volta em ${onde}.`);
  if (typeof v === 'string') {
    const ref = /^@([a-zA-Z]+)(?:\/(\d{1,3}))?$/.exec(v.trim());
    if (ref) {
      if (cores[ref[1]] === undefined) throw new Error(`${onde}: "${v}" aponta para uma cor que não existe.`);
      const base = resolverCor(cores[ref[1]], cores, onde, fundo + 1).solida;
      const c = parseHex(base)!;
      const a = ref[2] ? Math.min(100, Number(ref[2])) / 100 : c.a;
      const h = toHex({ ...c, a });
      return { css: h, solida: h };
    }
    if (!HEX.test(v.trim())) throw new Error(`${onde}: "${v}" não é uma cor. Use hexadecimal, como #1E40AF.`);
    const h = v.trim().toLowerCase();
    return { css: h, solida: h };
  }
  if (v && typeof v === 'object' && Array.isArray((v as Cor & { gradiente: string[] }).gradiente)) {
    const g = (v as { gradiente: unknown[]; angulo?: number; tipo?: string });
    const cs = g.gradiente.slice(0, 4).map((x, i) => resolverCor(x, cores, `${onde}[${i}]`, fundo + 1));
    if (cs.length < 2) throw new Error(`${onde}: o gradiente precisa de 2 a 4 cores.`);
    const ang = typeof g.angulo === 'number' ? ((g.angulo % 360) + 360) % 360 : 180;
    return { css: g.tipo === 'radial' ? `radial-gradient(${cs.map(c => c.css).join(',')})` : `linear-gradient(${ang}deg,${cs.map(c => c.css).join(',')})`, solida: cs[0].solida };
  }
  throw new Error(`${onde}: cor inválida.`);
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tema';

// ---------- fontes ----------
const FONTES: Record<string, string> = {
  inter: 'Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
  roboto: 'Roboto,system-ui,"Segoe UI",Arial,sans-serif',
  poppins: 'Poppins,"Segoe UI",system-ui,sans-serif',
  montserrat: 'Montserrat,"Segoe UI",system-ui,sans-serif',
  bebas: '"Bebas Neue",Impact,"Arial Narrow",sans-serif',
  nunito: 'Nunito,"Trebuchet MS",system-ui,sans-serif',
  mono: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
};
export const FONTES_DISPONIVEIS = Object.keys(FONTES);

// ---------- pacote (.saimo = zip) ----------
type EntradaZip = { nome: string; metodo: number; comp: number; tam: number; desloc: number };
export type Pacote = { arquivos: Map<string, EntradaZip>; ler: (nome: string) => Promise<Uint8Array> };

export function abrirZip(b: Uint8Array): Pacote {
  if (b.length > MAX_ZIP) throw new Error('O pacote é grande demais (limite de 40 MB).');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fim = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error('O arquivo não é um pacote de tema (zip) nem um JSON.');
  const n = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  if (n === 0xffff || p === 0xffffffff) throw new Error('Pacote zip64 não é aceito.');
  const arquivos = new Map<string, EntradaZip>();
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('Pacote de tema estragado.');
    const metodo = v.getUint16(p + 10, true), comp = v.getUint32(p + 20, true), tam = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), desloc = v.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');
    p += 46 + nl + el + cl;
    if (!nome || nome.endsWith('/') || nome.startsWith('/') || nome.split('/').includes('..')) continue;
    arquivos.set(nome, { nome, metodo, comp, tam, desloc });
  }
  const ler = async (nome: string): Promise<Uint8Array> => {
    const e = arquivos.get(nome);
    if (!e) throw new Error(`Falta o arquivo ${nome} no pacote.`);
    if (e.tam > MAX_ARQ) throw new Error(`${nome} é grande demais.`);
    if (v.getUint32(e.desloc, true) !== 0x04034b50) throw new Error('Pacote de tema estragado.');
    const ini = e.desloc + 30 + v.getUint16(e.desloc + 26, true) + v.getUint16(e.desloc + 28, true);
    const dados = b.subarray(ini, ini + e.comp);
    if (e.metodo === 0) return dados;
    if (e.metodo !== 8) throw new Error(`${nome}: compactação não aceita.`);
    const DS = (globalThis as { DecompressionStream?: new (f: string) => TransformStream }).DecompressionStream;
    if (!DS) throw new Error('Este navegador não abre pacotes zip (falta DecompressionStream): atualize o navegador ou use um tema .json.');
    const out = new Uint8Array(await new Response(new Blob([dados as unknown as BlobPart]).stream().pipeThrough(new DS('deflate-raw'))).arrayBuffer());
    if (out.length > MAX_ARQ) throw new Error(`${nome} é grande demais.`);
    return out;
  };
  return { arquivos, ler };
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
function dataUrl(b: Uint8Array, ext: string): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)));
  return `data:${MIME[ext] || 'application/octet-stream'};base64,${btoa(s)}`;
}
const extOf = (n: string) => (n.split('.').pop() || '').toLowerCase();

// ---------- importar ----------
const CAMPOS_USADOS = new Set(['formato', 'id', 'nome', 'autor', 'versao', 'descricao', 'idioma', 'etiquetas', 'base', 'licenca', 'cores', 'tipografia', 'fundos', 'cantos']);
const IGNORADOS: Record<string, string> = {
  layout: 'layout (menu, cartões, Ao vivo em painéis, fileiras)', textos: 'textos trocados', icones: 'ícones próprios', materiais: 'vidro/fosco/metal', efeitosFundo: 'efeitos de fundo (neve, chuva…)',
  efeitosBotao: 'efeitos ao clicar', acumulo: 'neve acumulada', foco: 'estilo de foco', animacoes: 'animações', sons: 'sons', marca: 'abertura animada', controleRemoto: 'controle remoto',
  telas: 'ajustes por tela', aparelhos: 'ajustes por aparelho', barras: 'barras de progresso', enfeites: 'enfeites',
};

/** Lê um arquivo de tema (JSON ou pacote zip) e devolve o tema já resolvido. Lança Error com a explicação em português. */
export async function importarTema(bytes: Uint8Array, nomeArquivo = ''): Promise<TemaSalvo> {
  let json: Record<string, unknown>;
  let pac: Pacote | null = null;
  const texto = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^﻿/, '');
  const ehZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  try {
    if (ehZip) {
      pac = abrirZip(bytes);
      const nome = [...pac.arquivos.keys()].find(n => n === 'tema.json') || [...pac.arquivos.keys()].find(n => /(^|\/)tema\.json$/.test(n));
      if (!nome) throw new Error('O pacote não tem o arquivo tema.json.');
      json = JSON.parse(texto(await pac.ler(nome)));
    } else {
      if (bytes.length > 2 * 1024 * 1024) throw new Error('Arquivo de tema grande demais para um JSON (use um pacote .saimo).');
      json = JSON.parse(texto(bytes));
    }
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('O arquivo não é um JSON válido: ' + e.message);
    throw e;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('O arquivo de tema precisa ser um objeto JSON.');
  if (json.formato !== undefined && json.formato !== 1) throw new Error(`Formato de tema ${String(json.formato)} não é aceito (use o formato 1).`);
  const nome = String(json.nome || '').trim() || nomeArquivo.replace(/\.[^.]+$/, '').trim();
  if (!nome) throw new Error('O tema precisa de um "nome".');
  const base: 'escuro' | 'claro' = json.base === 'claro' ? 'claro' : 'escuro';
  const cores = (json.cores && typeof json.cores === 'object' ? json.cores : {}) as Record<string, unknown>;
  const vars: Record<string, string> = {};
  const c = (k: string) => (cores[k] === undefined ? undefined : resolverCor(cores[k], cores, `cores.${k}`));
  const fundoC = c('fundo'), sup = c('superficie'), alta = c('superficieAlta'), txt = c('texto'), sec = c('textoSecundario'), pri = c('primaria'), priT = c('primariaTexto'), borda = c('borda');
  if (fundoC) { vars['--bg'] = fundoC.solida; }
  if (sup) vars['--panel'] = sup.solida;
  if (alta) vars['--panel2'] = alta.solida;
  else if (sup) vars['--panel2'] = misturar(sup.solida.slice(0, 7), (txt?.solida || '#ffffff').slice(0, 7), 0.08);
  if (txt) vars['--text'] = txt.solida;
  if (sec) vars['--muted'] = sec.solida;
  if (borda) vars['--line'] = borda.solida;
  if (pri) vars['--accent'] = pri.solida;
  const err = c('erro'), ok = c('sucesso');
  if (err) vars['--danger'] = err.solida;
  if (ok) vars['--ok'] = ok.solida;
  if (fundoC && sup) vars['--bg2'] = misturar(fundoC.solida.slice(0, 7), sup.solida.slice(0, 7), 0.45);
  else if (fundoC) vars['--bg2'] = fundoC.solida;
  if (pri) {
    const on = priT?.solida || (lum(parseHex(pri.solida)!) > 0.4 ? '#061310' : '#ffffff');
    vars['--onacc'] = on;
    if (contraste(on, pri.solida) < 3) throw new Error('O texto sobre a cor primária (primariaTexto) quase não aparece: escolha uma cor com mais contraste.');
  }
  // legibilidade: o texto precisa aparecer sobre o fundo e sobre as superfícies
  if (txt && fundoC && contraste(txt.solida.slice(0, 7), fundoC.solida.slice(0, 7)) < 3.5) throw new Error(`O texto (${txt.solida}) quase não aparece sobre o fundo (${fundoC.solida}): o contraste é ${contraste(txt.solida.slice(0, 7), fundoC.solida.slice(0, 7)).toFixed(1)} e o mínimo é 3,5.`);
  if (txt && sup && sup.solida.length === 7 && contraste(txt.solida.slice(0, 7), sup.solida) < 3.5) throw new Error(`O texto (${txt.solida}) quase não aparece sobre as superfícies (${sup.solida}): escolha cores com mais contraste.`);
  if (!Object.keys(vars).length && !json.fundos && !json.tipografia && json.cantos === undefined) throw new Error('O tema não muda nada que o Nexora use: faltam "cores", "fundos" ou "tipografia".');

  // fundo
  const ignorados = Object.keys(json).filter(k => !CAMPOS_USADOS.has(k) && IGNORADOS[k]).map(k => IGNORADOS[k]);
  let fundo: TemaSalvo['fundo'];
  const fundos = (json.fundos && typeof json.fundos === 'object' ? json.fundos : {}) as Record<string, Record<string, unknown>>;
  if (fundos.padrao || fundos.imagem || fundos.cor) {
    const p = (fundos.padrao || (fundos as unknown as Record<string, unknown>)) as Record<string, unknown>;
    fundo = { escurecer: Math.max(0, Math.min(0.9, Number(p.escurecer ?? 0.35))), desfoque: Math.max(0, Math.min(30, Number(p.desfoque ?? 0))), ajuste: p.ajuste === 'conter' ? 'contain' : p.ajuste === 'repetir' ? 'repeat' : 'cover' };
    if (p.cor !== undefined) fundo.cor = resolverCor(p.cor, cores, 'fundos.padrao.cor').css;
    const img = typeof p.imagem === 'string' ? p.imagem : '';
    if (img) {
      if (/^data:image\//i.test(img) || /^https:\/\//i.test(img)) fundo.imagem = img;
      else if (pac && pac.arquivos.has(img)) {
        const e = pac.arquivos.get(img)!;
        if (e.tam > MAX_IMG) throw new Error(`A imagem de fundo (${img}) é grande demais (limite de 8 MB).`);
        if (!MIME[extOf(img)] || !MIME[extOf(img)].startsWith('image/')) throw new Error(`${img}: só imagens png, jpg, webp ou gif.`);
        fundo.imagem = dataUrl(await pac.ler(img), extOf(img));
      } else throw new Error(`Falta a imagem de fundo "${img}" no pacote.`);
    }
    if (fundos.inicio && (fundos.inicio as Record<string, unknown>).video) ignorados.push('vídeo de fundo');
    if (!fundo.imagem && !fundo.cor) fundo = undefined;
  }
  // "cores.fundo" em gradiente (e sem imagem): o gradiente vira o fundo da tela
  if (!fundo && fundoC && fundoC.css !== fundoC.solida) fundo = { cor: fundoC.css, escurecer: 0, desfoque: 0, ajuste: 'cover' };
  // fonte
  let fonte: TemaSalvo['fonte'];
  const tip = (json.tipografia && typeof json.tipografia === 'object' ? json.tipografia : {}) as { fontes?: Record<string, string> };
  const f = tip.fontes?.texto || tip.fontes?.titulo;
  if (typeof f === 'string' && f) {
    const emb = /^embutida:(\w+)$/.exec(f);
    if (emb) { if (!FONTES[emb[1]]) throw new Error(`Fonte embutida "${emb[1]}" não existe. Use: ${FONTES_DISPONIVEIS.join(', ')}.`); fonte = { stack: FONTES[emb[1]] }; }
    else if (pac && pac.arquivos.has(f)) {
      const e = pac.arquivos.get(f)!;
      if (e.tam > MAX_FONTE) throw new Error(`A fonte ${f} é grande demais (limite de 3 MB).`);
      if (!['ttf', 'otf', 'woff', 'woff2'].includes(extOf(f))) throw new Error(`${f}: só fontes ttf, otf, woff ou woff2.`);
      const fam = 'NxTema' + slug(nome).replace(/-/g, '');
      fonte = { stack: `"${fam}",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`, face: { nome: fam, url: dataUrl(await pac.ler(f), extOf(f)) } };
    } else if (!pac) throw new Error('Fonte por arquivo só funciona dentro de um pacote .saimo. No JSON use "embutida:inter" (ou roboto, poppins, montserrat, bebas, nunito, mono).');
    else throw new Error(`Falta o arquivo de fonte "${f}" no pacote.`);
  }
  const cantos = json.cantos === undefined ? undefined : Math.max(0, Math.min(28, Math.round(Number(json.cantos))));
  if (json.cantos !== undefined && !Number.isFinite(cantos)) throw new Error('"cantos" precisa ser um número (0 a 28).');
  return { id: slug(String(json.id || nome)), nome, autor: json.autor ? String(json.autor).slice(0, 60) : undefined, descricao: json.descricao ? String(json.descricao).slice(0, 200) : undefined, base, vars, fundo, fonte, cantos, ignorados: [...new Set(ignorados)] };
}

// ---------- aplicar ----------
const ID_STYLE = 'nx-tema';
let aplicado: TemaSalvo | null = null;
let chavesAplicadas: string[] = [];
let inicialDefineCor = false;

/** Cor de destaque (Ajustes → Aparência) e a cor do texto que fica em cima dela. */
export function aplicarDestaque(accent: string): void {
  if (typeof document === 'undefined') return;
  const r = document.documentElement;
  r.style.setProperty('--accent', accent);
  const h = accent.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  r.style.setProperty('--onacc', l > 0.6 ? '#06130f' : '#fff');
}
/** O tema ativo traz a própria cor de destaque (então a de Ajustes não vale)? */
export const temaDefineCor = (): boolean => (aplicado ? aplicado.vars['--accent'] !== undefined : inicialDefineCor);

export function aplicarTema(t: TemaSalvo | null): void {
  if (typeof document === 'undefined') return;
  const r = document.documentElement;
  for (const k of chavesAplicadas) r.style.removeProperty(k);
  r.style.removeProperty('--r'); r.style.removeProperty('--fd');
  aplicado = t; inicialDefineCor = false;
  chavesAplicadas = t ? Object.keys(t.vars) : [];
  let st = document.getElementById(ID_STYLE) as HTMLStyleElement | null;
  if (!t) {
    st?.remove(); delete r.dataset.tema; delete r.dataset.temaBase;
    try { localStorage.removeItem('nx:tema-ini'); } catch { /* sem localStorage */ }
    aplicarDestaque(getState().prefs.accent);
    return;
  }
  for (const [k, v] of Object.entries(t.vars)) r.style.setProperty(k, v);
  if (t.vars['--accent'] === undefined) aplicarDestaque(getState().prefs.accent);
  if (t.cantos !== undefined) r.style.setProperty('--r', t.cantos + 'px');
  if (t.fonte) r.style.setProperty('--fd', t.fonte.stack);
  r.dataset.tema = t.id; r.dataset.temaBase = t.base;
  if (!st) { st = document.createElement('style'); st.id = ID_STYLE; document.head.appendChild(st); }
  const css: string[] = [];
  if (t.fonte?.face) css.push(`@font-face{font-family:"${t.fonte.face.nome}";src:url(${t.fonte.face.url});font-display:swap}`);
  if (t.fonte) css.push(`html[data-tema] body,html[data-tema] button,html[data-tema] input,html[data-tema] select{font-family:${t.fonte.stack}}`);
  if (t.base === 'claro') css.push('html[data-tema-base=claro]{color-scheme:light}html[data-tema-base=claro] .icon:hover{background:#0000001a}');
  if (t.fundo) {
    const f = t.fundo;
    const img = f.imagem ? `url("${f.imagem.replace(/"/g, '%22')}") ${f.ajuste === 'repeat' ? '0 0/auto repeat' : `center/${f.ajuste} no-repeat`}` : '';
    const camadas = [img, f.cor || ''].filter(Boolean).join(',');
    const e = f.desfoque ? `-${f.desfoque * 2}px` : '0';
    css.push(`html[data-tema] body::before{content:"";position:fixed;inset:${e};z-index:-1;pointer-events:none;background:${camadas};${f.desfoque ? `filter:blur(${f.desfoque}px);` : ''}}`);
    if (f.escurecer > 0) css.push(`html[data-tema] body::after{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:rgba(0,0,0,${f.escurecer})}`);
    css.push('html[data-tema] .app,html[data-tema] main{background:transparent}');
  }
  st.textContent = css.join('\n');
  try { localStorage.setItem('nx:tema-ini', JSON.stringify({ id: t.id, base: t.base, vars: t.vars, cantos: t.cantos, stack: t.fonte?.stack })); } catch { /* sem localStorage */ }
}

/** Primeira pintura sem piscar: aplica só as cores guardadas, antes de o tema completo (com imagens) ser lido do disco. */
export function aplicarTemaInicial(): void {
  if (typeof document === 'undefined') return;
  try {
    const j = JSON.parse(localStorage.getItem('nx:tema-ini') || 'null') as { id: string; base: 'escuro' | 'claro'; vars: Record<string, string>; cantos?: number; stack?: string } | null;
    if (!j) return;
    const r = document.documentElement;
    for (const [k, v] of Object.entries(j.vars)) r.style.setProperty(k, v);
    if (j.cantos !== undefined) r.style.setProperty('--r', j.cantos + 'px');
    if (j.stack) r.style.setProperty('--fd', j.stack);
    r.dataset.tema = j.id; r.dataset.temaBase = j.base;
    chavesAplicadas = Object.keys(j.vars); inicialDefineCor = j.vars['--accent'] !== undefined;
  } catch { /* nada guardado */ }
}

// ---------- galeria ----------
const mk = (id: string, nome: string, c: { bg: string; bg2: string; panel: string; panel2: string; line: string; text: string; muted: string; accent: string; onacc: string }, extra: Partial<TemaSalvo> = {}): TemaSalvo => ({
  id, nome, autor: 'Nexora', base: 'escuro', embutido: true, ignorados: [],
  vars: { '--bg': c.bg, '--bg2': c.bg2, '--panel': c.panel, '--panel2': c.panel2, '--line': c.line, '--text': c.text, '--muted': c.muted, '--accent': c.accent, '--onacc': c.onacc }, ...extra,
});
export const TEMAS_EMBUTIDOS: TemaSalvo[] = [
  mk('meia-noite', 'Meia-noite', { bg: '#070b1a', bg2: '#0b1128', panel: '#111a38', panel2: '#18244d', line: '#25356b', text: '#eef2ff', muted: '#9aa8d6', accent: '#6C8CFF', onacc: '#050a1c' }),
  mk('floresta', 'Floresta', { bg: '#0a1410', bg2: '#0e1c16', panel: '#14281f', panel2: '#1b352a', line: '#2a4d3d', text: '#eefaf3', muted: '#9bbfad', accent: '#3DDC84', onacc: '#04140b' }),
  mk('por-do-sol', 'Pôr do sol', { bg: '#160b14', bg2: '#1e0f1b', panel: '#2a1424', panel2: '#381b30', line: '#5a2d4c', text: '#fff1ee', muted: '#d1a3a8', accent: '#FF8A4C', onacc: '#1a0900' }),
  mk('neon', 'Neon', { bg: '#05040f', bg2: '#0a0820', panel: '#120f2c', panel2: '#1b1642', line: '#3a2f7a', text: '#f6f3ff', muted: '#a79fd6', accent: '#22E4FF', onacc: '#021018' }),
  mk('cinema', 'Cinema', { bg: '#000000', bg2: '#0a0a0a', panel: '#141414', panel2: '#1f1f1f', line: '#2d2d2d', text: '#ffffff', muted: '#b3b3b3', accent: '#F5C518', onacc: '#141000' }),
];

// ---------- guardar ----------
const CHAVE = 'temas';
let lista: TemaSalvo[] | null = null;
export async function carregarTemas(): Promise<TemaSalvo[]> {
  if (!lista) lista = (await kvGet<TemaSalvo[]>(CHAVE)) || [];
  return lista;
}
export const todosOsTemas = async (): Promise<TemaSalvo[]> => [...TEMAS_EMBUTIDOS, ...(await carregarTemas())];
export async function guardarTema(t: TemaSalvo): Promise<void> {
  const l = (await carregarTemas()).filter(x => x.id !== t.id);
  if (TEMAS_EMBUTIDOS.some(x => x.id === t.id)) t = { ...t, id: t.id + '-2' };
  if (l.length >= MAX_TEMAS) throw new Error(`Você já tem ${MAX_TEMAS} temas importados: remova algum antes.`);
  lista = [...l, t];
  await kvSet(CHAVE, lista);
}
export async function removerTema(id: string): Promise<void> { lista = (await carregarTemas()).filter(x => x.id !== id); await kvSet(CHAVE, lista); }
export async function acharTema(id?: string): Promise<TemaSalvo | null> { return id ? (await todosOsTemas()).find(t => t.id === id) || null : null; }
export async function sincronizarTema(id?: string): Promise<void> { aplicarTema(await acharTema(id)); }

export const MODELO_TEMA = {
  formato: 1, id: 'meu-tema', nome: 'Meu tema', autor: 'Eu', base: 'escuro',
  cores: { primaria: '#FF5A5F', primariaTexto: '#1A0507', fundo: '#0D0D12', superficie: '#17171F', superficieAlta: '#22222E', texto: '#F4F4F8', textoSecundario: '#A5A5B8', borda: '#FFFFFF1F' },
  tipografia: { fontes: { texto: 'embutida:inter' } },
  fundos: { padrao: { imagem: 'https://exemplo.com/fundo.jpg', escurecer: 0.55, desfoque: 0 } },
  cantos: 14,
};
