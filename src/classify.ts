/**
 * Classificação dos itens de uma lista M3U do usuário: canal ao vivo, filme ou episódio de série.
 * Porte das regras do Saimo (utils/classificarM3u.ts), para a Nexora separar as listas do mesmo jeito que o app:
 * arquivo de vídeo nunca é canal, "S01E02 / T01E02 / 1x02 / Temporada 1 Episódio 2 / Ep 12" marcam episódio,
 * grupos de acervo (Filmes, Séries, Animes, Novelas…) e o endereço (/movie/, /series/, /live/) decidem o resto.
 */

export interface MarcaEpisodio {
  temporada: number;
  episodio: number;
  inicio: number;
  forte: boolean;
}

export type TipoItemM3u =
  | { tipo: 'canal' }
  | { tipo: 'filme' }
  | { tipo: 'episodio'; marca: MarcaEpisodio };

const EXT_VIDEO = new Set([
  'mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', '3gp', 'divx', 'ogv', 'vob',
]);
const TIPO_CANAL = new Set(['live', 'channel', 'tv', 'radio']);
const TIPO_FILME = new Set(['movie', 'movies', 'vod', 'film', 'filme']);
const TIPO_SERIE = new Set(['series', 'serie', 'tvshow', 'show', 'episode']);
const SEG_FILME = new Set(['movie', 'movies', 'vod', 'filmes']);
const SEG_SERIE = new Set(['series', 'serie']);
const PALAVRAS_ACERVO = new Set([
  'filme', 'filmes', 'movie', 'movies', 'vod', 'serie', 'series', 'novela', 'novelas',
  'anime', 'animes', 'dorama', 'doramas', 'temporada', 'temporadas', 'lancamento',
  'lancamentos', 'coletanea', 'colecao', 'cinema',
]);
const TAGS_LEG = new Set(['l', 'leg', 'legendado', 'legendada', 'sub', 'subtitled']);
const TAGS_DUB = new Set(['d', 'dub', 'dublado', 'dublada', 'nac', 'nacional', 'dual']);
const SEPARADORES_FIM = /[\s\-:|._([\u2013\u2014]+$/;

/** Minúsculas sem acento, preservando comprimento 1:1 para índices de fatia. */
export function dobrar(texto: string): string {
  let out = '';
  for (const ch of texto) {
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    out += base.length === 1 ? base : (base[0] ?? ch.toLowerCase());
  }
  return out;
}

function ehAlnum(c: string | undefined): boolean {
  return !!c && ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'));
}

function ehDigito(c: string | undefined): boolean {
  return !!c && c >= '0' && c <= '9';
}

function inicioPalavra(n: string, i: number): boolean {
  return i === 0 || !ehAlnum(n[i - 1]);
}

function lerDigitos(n: string, j: number, max: number): [number, number] | null {
  let k = j;
  while (k < n.length && ehDigito(n[k]) && k - j < max) k++;
  if (k === j || (k < n.length && ehDigito(n[k]))) return null;
  const v = Number(n.slice(j, k));
  return Number.isFinite(v) ? [v, k] : null;
}

function pularChars(n: string, j: number, chars: string): number {
  let k = j;
  while (k < n.length && chars.includes(n[k])) k++;
  return k;
}

const PALAVRAS_EP = ['episodio', 'episode', 'capitulo', 'cap', 'ep'];

function palavraDeEpisodio(n: string, j: number): number | null {
  for (const p of PALAVRAS_EP) {
    if (!n.startsWith(p, j)) continue;
    let k = j + p.length;
    if (k < n.length && n[k] >= 'a' && n[k] <= 'z') continue;
    k = pularChars(n, k, '.');
    k = pularChars(n, k, ' ');
    const lido = lerDigitos(n, k, 4);
    if (lido) return lido[0];
  }
  return null;
}

/** Detecta S01E02, T01E02, Temporada 1 Episódio 2, 1x02 ou Ep 12. */
export function marcaEpisodio(nome: string): MarcaEpisodio | null {
  const n = dobrar(nome);
  for (let i = 0; i < n.length; i++) {
    const c = n[i];
    if ((c !== 's' && c !== 't') || !inicioPalavra(n, i)) continue;
    const tLido = lerDigitos(n, i + 1, 3);
    if (!tLido) continue;
    const [t, j0] = tLido;
    let j = pularChars(n, j0, ' ._-');
    if (j < n.length && (n[j] === 'e' || (c === 's' && n[j] === 'x'))) {
      j++;
      if (j < n.length && n[j] === 'p') j++;
      j = pularChars(n, j, ' .');
      const eLido = lerDigitos(n, j, 4);
      if (eLido) return { temporada: t, episodio: eLido[0], inicio: i, forte: true };
    }
  }

  for (let i = 0; i < n.length; i++) {
    if (!inicioPalavra(n, i)) continue;
    for (const p of ['temporada', 'season']) {
      if (!n.startsWith(p, i)) continue;
      const j0 = pularChars(n, i + p.length, ' ');
      const tLido = lerDigitos(n, j0, 3);
      if (!tLido) continue;
      const [t, j] = tLido;
      const lim = Math.min(j + 14, n.length);
      for (let k = j; k < lim; k++) {
        if (!inicioPalavra(n, k)) continue;
        const e = palavraDeEpisodio(n, k);
        if (e !== null) return { temporada: t, episodio: e, inicio: i, forte: true };
      }
    }
  }

  for (let i = 1; i < n.length; i++) {
    if (!ehDigito(n[i]) || !inicioPalavra(n, i)) continue;
    let k = i;
    while (k < n.length && ehDigito(n[k])) k++;
    if (k === i || k - i > 2 || k >= n.length || n[k] !== 'x') continue;
    const t = Number(n.slice(i, k));
    const eLido = lerDigitos(n, k + 1, 3);
    if (eLido && (eLido[1] === n.length || !ehAlnum(n[eLido[1]]))) {
      return { temporada: t, episodio: eLido[0], inicio: i, forte: true };
    }
  }

  for (let i = 0; i < n.length; i++) {
    if (!inicioPalavra(n, i)) continue;
    const e = palavraDeEpisodio(n, i);
    if (e !== null) return { temporada: 1, episodio: e, inicio: i, forte: false };
  }

  return null;
}

function segmentosCaminho(url: string): string[] {
  let u = url.split('#')[0].split('?')[0];
  const idx = u.indexOf('://');
  if (idx >= 0) {
    const resto = u.slice(idx + 3);
    const bar = resto.indexOf('/');
    u = bar >= 0 ? resto.slice(bar + 1) : '';
  }
  return u.toLowerCase().split('/').filter(Boolean);
}

function extensaoVideo(segUltimo: string | undefined): boolean {
  if (!segUltimo) return false;
  const p = segUltimo.lastIndexOf('.');
  return p >= 0 && EXT_VIDEO.has(segUltimo.slice(p + 1).toLowerCase());
}

function eh24HorasOuAoVivo(texto: string): boolean {
  const g = dobrar(texto);
  return /\b24\s*h|\b24\s*horas|24\/7|\bao\s*vivo\b/.test(g);
}

function grupoDeAcervo(grupo: string): boolean {
  if (!grupo || eh24HorasOuAoVivo(grupo)) return false;
  const g = dobrar(grupo);
  const palavras = g.split(/[^a-z0-9]+/).filter(Boolean);
  if (palavras.some((w) => w === 'canal' || w === 'canais' || w === 'live' || w === 'tv')) return false;
  return palavras.some((w) => PALAVRAS_ACERVO.has(w));
}

/** Grupo explicitamente subdividido de VOD, ex.: "Filmes | Comédia", "VOD: Ação", "Lançamentos". */
function grupoExplicitoDeFilme(grupo: string): boolean {
  if (!grupoDeAcervo(grupo)) return false;
  const g = dobrar(grupo).trim();
  // "Filmes e Séries" puro sem subgrupo costuma ser prateleira de canais pagos (HBO, Telecine)
  if (/^filmes?\s*(e|&|\/)\s*series?$/.test(g)) return false;
  if (/\b(vod|lancamentos?|coletanea|colecao|dublados?|legendados?)\b/.test(g)) return true;
  if (/^(filmes?|movies?|cinema)\s*[|:>/\-–]/.test(g)) return true;
  return false;
}

const NOMES_CANAIS_FILMES = /\b(telecine|hbo|megapix|cinemax|space|tnt|warner|sony|axn|amc|paramount\s*(network|channel)|studio\s*universal|universal\s*(tv|premiere|reality)|curta|prime\s*box|cinemonde|tcm|syfy|usa\s*network)\b/;

export function anoNoFim(nome: string): boolean {
  return /\((?:19|20)\d{2}\)\s*$/.test(nome.trim());
}

function anoDoFim(nome: string): string {
  const m = /\(((?:19|20)\d{2})\)\s*$/.exec(nome.trim());
  return m ? m[1] : '';
}

/** Classifica um item de lista M3U em canal ao vivo, filme ou episódio de série. */
export function classificarItem(
  url: string,
  nome: string,
  grupo = '',
  declarado = '',
): TipoItemM3u {
  const m = marcaEpisodio(nome);
  const segs = segmentosCaminho(url);
  const ultimo = segs[segs.length - 1];

  // 1. Arquivo de vídeo (.mp4, .mkv, .avi...) NUNCA é canal ao vivo.
  if (extensaoVideo(ultimo)) {
    return m ? { tipo: 'episodio', marca: m } : { tipo: 'filme' };
  }

  // 2. Tipo explícito declarado na tag #EXTINF (tvg-type / type / media-type)
  const d = declarado.trim().toLowerCase();
  if (TIPO_CANAL.has(d)) return { tipo: 'canal' };

  let acervo = TIPO_FILME.has(d) || TIPO_SERIE.has(d);
  if (!acervo) {
    for (let i = 0; i + 1 < segs.length; i++) {
      const s = segs[i];
      if (SEG_FILME.has(s) || SEG_SERIE.has(s)) { acervo = true; break; }
      if (s === 'live') return { tipo: 'canal' };
    }
    // Canal Xtream sem /live/: /usuario/senha/123(.ts|.m3u8)
    if (!acervo && segs.length === 3) {
      const [num, ext = ''] = segs[2].split('.', 2);
      if (/^\d+$/.test(num) && (ext === '' || ext === 'ts' || ext === 'm3u8')) {
        return { tipo: 'canal' };
      }
    }
  }

  if (acervo) {
    if (m) return { tipo: 'episodio', marca: m };
    if (TIPO_SERIE.has(d) || segs.some((s) => SEG_SERIE.has(s))) {
      return { tipo: 'episodio', marca: { temporada: 1, episodio: 1, inicio: nome.length, forte: false } };
    }
    return { tipo: 'filme' };
  }

  // 3. Marca forte de episódio (S01E02 / T01E02 / 1x02) fora de canais 24h
  if (m && m.forte && !eh24HorasOuAoVivo(`${grupo} ${nome}`)) {
    return { tipo: 'episodio', marca: m };
  }

  // 4. Grupo de acervo VOD (Filmes, Séries, Animes, Novelas...)
  if (grupoDeAcervo(grupo)) {
    if (m) return { tipo: 'episodio', marca: m };
    const limpo = limparTituloVod(nome).nome;
    if (anoNoFim(limpo)) return { tipo: 'filme' };
    if (grupoExplicitoDeFilme(grupo) && !NOMES_CANAIS_FILMES.test(dobrar(limpo))) {
      return { tipo: 'filme' };
    }
  }

  return { tipo: 'canal' };
}

// ───────────────────── limpeza de títulos e montagem do acervo ─────────────────────

function tagRuim(conteudo: string): boolean {
  const t = conteudo.toLowerCase();
  return (
    /\d{3,4}[pi]/i.test(t) ||
    t.includes('not 24/7') ||
    /geo-?blocked/.test(t) ||
    t.includes('backup') ||
    t.includes('vertical') ||
    /\b(sd|hd|fhd|uhd|4k|h264|h265|hevc)\b/.test(t)
  );
}

export function limparTituloVod(bruto: string): { nome: string; versao: string | null } {
  let versao: string | null = null;
  let nome = bruto.trim();

  // Remove extensão de vídeo no final do nome, se houver ("Matrix.mp4")
  const ponto = nome.lastIndexOf('.');
  if (ponto > 0 && EXT_VIDEO.has(nome.slice(ponto + 1).toLowerCase())) {
    nome = nome.slice(0, ponto).trim();
  }

  for (;;) {
    const t = nome.trimEnd();
    const m = /\s*([([])([^)\]]*)[)\]]$/.exec(t);
    if (m) {
      const c = dobrar(m[2].trim());
      if (TAGS_LEG.has(c)) { versao = versao ?? 'leg'; nome = t.slice(0, m.index); continue; }
      if (TAGS_DUB.has(c)) { versao = versao ?? 'dub'; nome = t.slice(0, m.index); continue; }
      if (tagRuim(m[2])) { nome = t.slice(0, m.index); continue; }
    }
    const sp = t.lastIndexOf(' ');
    if (sp > 0) {
      const ult = dobrar(t.slice(sp + 1));
      if (ult === 'leg' || ult === 'legendado' || ult === 'legendada') {
        versao = versao ?? 'leg';
        nome = t.slice(0, sp);
        continue;
      }
      if (ult === 'dub' || ult === 'dublado' || ult === 'dublada') {
        versao = versao ?? 'dub';
        nome = t.slice(0, sp);
        continue;
      }
    }
    nome = t;
    break;
  }

  // Tags de versão no meio, ex.: "Matrix [L] (1999)"
  nome = nome.replace(/\s*[([]([^)\]]+)[)\]]\s*/g, (trecho, miolo: string) => {
    const c = dobrar(miolo.trim());
    if (TAGS_LEG.has(c)) { versao = versao ?? 'leg'; return ' '; }
    if (TAGS_DUB.has(c)) { versao = versao ?? 'dub'; return ' '; }
    return trecho;
  });

  nome = nome.replace(/\s+/g, ' ').trim();
  // Remove ano duplicado "(2022) (2022)"
  while (anoNoFim(nome)) {
    const antes = nome.slice(0, -6).trim();
    if (anoNoFim(antes) && anoDoFim(antes) === anoDoFim(nome)) nome = antes;
    else break;
  }

  return { nome, versao };
}

function versaoDoGrupo(grupo: string): string {
  return dobrar(grupo).includes('legendad') ? 'leg' : 'dub';
}

export function tituloDoFilme(nome: string, grupo: string): { titulo: string; ano: string; versao: string } {
  const { nome: limpo, versao } = limparTituloVod(nome);
  const ano = anoNoFim(limpo) ? anoDoFim(limpo) : '';
  return { titulo: limpo, ano, versao: versao ?? versaoDoGrupo(grupo) };
}

export function tituloDaSerie(
  nome: string,
  inicioMarca: number,
  grupo: string,
): { titulo: string; ano: string; versao: string } {
  const antes = nome.slice(0, inicioMarca).replace(SEPARADORES_FIM, '').trim();
  const depois = nome.slice(inicioMarca);
  const { nome: t0, versao: v0 } = limparTituloVod(antes);
  let titulo = t0.replace(SEPARADORES_FIM, '').trim();
  const versao = v0 ?? limparTituloVod(depois).versao ?? versaoDoGrupo(grupo);
  let ano = '';
  if (anoNoFim(titulo)) {
    ano = anoDoFim(titulo);
    titulo = titulo.slice(0, -6).replace(SEPARADORES_FIM, '').trim();
  }
  if (!titulo) {
    titulo = limparRotuloGrupo(grupo) || 'Série';
  }
  return { titulo, ano, versao };
}

export function letraDoTitulo(titulo: string): string {
  const d = dobrar(titulo).trimStart();
  const c = d[0];
  return c && c >= 'a' && c <= 'z' ? c.toUpperCase() : '#';
}

/** Limpa prefixos decorativos comuns de grupos IPTV ("CANAIS | ESPORTES" -> "Esportes"). */
export function limparRotuloGrupo(grupo: string | null | undefined): string {
  if (!grupo) return '';
  let g = grupo
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/^[^A-Za-zÀ-ÿ0-9+]+/, '')
    .replace(/[^A-Za-zÀ-ÿ0-9+)]+$/, '')
    .trim();
  // Ex.: "CANAIS | ESPORTES", "FILMES | COMÉDIA", "SÉRIES: NETFLIX", "01 - ABERTOS"
  g = g.replace(/^\d{1,3}\s*[-–.|:]\s*/, '');
  const partes = g.split(/\s*[|›»/]\s*|\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (partes.length >= 2) {
    const p0 = dobrar(partes[0]);
    if (/^(canais?|tv|br|brasil|live|filmes?|movies?|vod|series?)$/.test(p0)) {
      g = partes.slice(1).join(' · ');
    }
  }
  if (!g) return '';
  // Se veio TODO EM MAIÚSCULAS (com mais de 4 letras), deixa com iniciais agradáveis preservando siglas
  if (g.length > 4 && g === g.toUpperCase() && /[A-ZÀ-Ý]/.test(g)) {
    const SIGLAS = new Set(['TV', 'HD', 'FHD', 'UHD', '4K', 'SD', 'PPV', 'UFC', 'NBA', 'NFL', 'BBB', 'SBT', 'HBO', 'TNT', 'AMC', 'AXN', 'CNN', 'BBC', 'EUA', 'PT', 'BR', 'RJ', 'SP', 'MG', 'RS', 'PR', 'SC', 'BA', 'PE', 'CE', 'DF', 'GO']);
    g = g
      .toLowerCase()
      .split(/\s+/)
      .map((p, idx) => {
        const up = p.toUpperCase();
        if (SIGLAS.has(up)) return up;
        if (idx > 0 && /^(de|da|do|das|dos|e|em|na|no|para|por|com)$/.test(p)) return p;
        return p.charAt(0).toUpperCase() + p.slice(1);
      })
      .join(' ');
  }
  return g;
}

export function categoriasEspeciaisDoGrupo(grupo: string): ('anime' | 'dorama' | 'novela' | 'kids')[] {
  const g = dobrar(grupo);
  const out: ('anime' | 'dorama' | 'novela' | 'kids')[] = [];
  if (/\banimes?\b/.test(g)) out.push('anime');
  if (/\b(doramas?|k-?dramas?|corean)\b/.test(g)) out.push('dorama');
  if (/\bnovelas?\b/.test(g)) out.push('novela');
  if (/\b(infanti[ls]?|kids?|desenhos?|animac(?:ao|oes))\b/.test(g)) out.push('kids');
  return out;
}

