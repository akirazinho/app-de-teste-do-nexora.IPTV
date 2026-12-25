export type Variant = { label?: string; url: string; quality?: string; referer?: string; userAgent?: string; clearKey?: string };

export type Channel = {
  id: string;
  number: number;
  name: string;
  category: string;
  logo: string;
  variants: Variant[];
  /** true quando o canal veio de uma lista do usuário (M3U/Xtream) */
  mine?: boolean;
  /** quando apareceu pela primeira vez no catálogo (ms); só para itens novos */
  added?: number;
  /** veio do restritos.txt: só aparece com o controle parental destravado */
  restricted?: boolean;
};

export type Radio = { id: string; name: string; url: string; logo: string; genre: string; uf?: string };

/** Uma fonte de vídeo (endereço já montado). `relay` = precisa de uma consulta extra antes de tocar. */
/** Torrent tocado pelo motor próprio do usuário (TorrServer). `index` = id do arquivo no motor; `fileIdx` = posição (0, 1, 2…) vinda de um addon. */
export type TorrentRef = { hash: string; magnet: string; name?: string; index?: number; fileIdx?: number };
export type Source = { url: string; tag: string; relay?: boolean; label?: string; detail?: string; torrent?: TorrentRef; /** marca de qualidade do marcas.txt: 4k, fhd, hd, sd */ quality?: string };
/** Torrent salvo só neste navegador (nunca vai para o site nem para o repositório). */
export type MyTorrent = { id: string; hash: string; magnet: string; title: string; addedAt: number };

export type Episode = { season: number; episode: number; title?: string; sources: Source[]; id?: string };

/** Onde achar os episódios de uma série do catálogo Saimo. */
export type SeriesRef = { letter: string; title: string };

export type Novelinha = {
  id: string; title: string; folder: string; episodes: number; dubbed: boolean; poster: string; genres: string[]; overview: string; added?: number;
};

export type Title = {
  id: string;
  kind: 'f' | 's';
  title: string;
  /** nome como está nos arquivos do catálogo, quando difere de `title` (ex.: "A Confissão [41488]") */
  raw?: string;
  letter: string;
  year?: string;
  poster?: string;
  backdrop?: string;
  tmdbId?: number;
  genres: string[];
  cats?: string[];
  rating?: number;
  age?: number;
  country?: string;
  pop?: number;
  overview?: string;
  trailer?: string;
  /** de onde vem o título */
  origin: 'saimo' | 'list' | 'novelinha';
  /** filme de uma lista M3U */
  direct?: Source[];
  /** série de uma lista M3U (episódios já conhecidos) */
  eps?: Episode[];
  novelinha?: Novelinha;
  /** título vindo de um addon */
  addon?: { addonId: string; type: string; id: string };
  imdb?: string;
  /** outros nomes do mesmo título (outro idioma etc.) que apontam para as mesmas fontes */
  alts?: { title: string; letter: string }[];
  /** quando apareceu pela primeira vez no catálogo (ms); só para itens novos */
  added?: number;
  /** ids das coleções do colecoes.txt (marvel, pixar, natal…) */
  collections?: string[];
  /** série que vive em redeflix/links-animes.txt ou links-doramas.txt (episódios no mesmo arquivo) */
  redeflix?: 'animes' | 'doramas';
};

export type Rail = { title: string; items: Title[] };

export type Meta = {
  poster?: string;
  backdrop?: string;
  overview?: string;
  rating?: number;
  year?: string;
  genres?: string[];
  runtime?: number;
  tagline?: string;
  cast?: { id?: number; name: string; character?: string }[];
  director?: string;
  creators?: string;
  seasons?: number;
  status?: string;
  certification?: string;
  country?: string;
  trailer?: string;
  tmdbId?: number;
  source?: 'tmdb' | 'itunes' | 'tvmaze';
  none?: boolean;
};

export type Program = { title: string; start: number; stop: number; /** sinopse (epg.json) ou gênero */ desc?: string };
export type SportEvent = { id: string; home: string; away: string; homeLogo: string; awayLogo: string; league: string; start: number; end: number; live: boolean; channel?: string };

export type Profile = { id: string; name: string; avatar: string; kids?: boolean; code?: string };

export type Progress = {
  key: string; kind: 'f' | 's'; title: string; year?: string; poster?: string;
  season?: number; episode?: number; epTitle?: string;
  position: number; duration: number; percent: number; updatedAt: number;
};

export type FavTitle = { key: string; kind: 'f' | 's'; title: string; year?: string; poster?: string; at: number };

/** Pedido para tocar algo no player. */
export type PlayItem =
  | { type: 'channel'; channel: Channel; list: Channel[] }
  | { type: 'radio'; radio: Radio; list: Radio[] }
  | { type: 'vod'; title: Title; sources: Source[]; episode?: Episode; episodes?: Episode[]; resume: number; subtitle?: string };

export type AddonCatalog = { type: string; id: string; name: string; search?: boolean; needsExtra?: boolean };
export type Addon = {
  id: string; url: string; name: string; version?: string; description?: string; logo?: string;
  types: string[]; resources: string[]; idPrefixes?: string[]; catalogs: AddonCatalog[]; enabled: boolean;
};
