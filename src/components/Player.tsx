import { canProxy, isCross, netFetch, proxied } from '../net';
import { isAndroidApp, setDesktopHeaders } from '../native';
import { msgErro, openWhats } from '../whatsapp';
import { openTorrent, refFromUrl } from '../torrent';
import { p2pLabel, releaseTorrent, type P2PStats } from '../torrentEngine';
import { addonStreams, addonSubtitles, srtToVtt, type ExtSub } from '../addons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { AlertCircle, ChevronRight, Heart, ListVideo, Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, ArrowLeft, Settings2, SkipForward, Tv, Volume2, VolumeX, X, FastForward, Rewind, CalendarClock, Check, MessageCircle } from 'lucide-react';
import type { Channel, Episode, PlayItem, Radio, Source, Title, TorrentRef, Variant } from '../types';
import { activeProfile, addRecentRadio, addWatchTime, saveProgress, setChVariant, setLastChannel, toggleFavChannel, useStore } from '../store';
import { nowNext, resolveRelay } from '../catalog';
import { tmdbIdOf } from '../meta';
import { buscarPulos, inicioDosCreditos, rotuloTrecho, trechoEm, type Trecho } from '../skips';
import { isDashUrl, isMpegTsUrl, playDash, playTs, type Engine } from '../engines';
import { useData } from '../data';
import { useBackClose } from '../backClose';
import { tkey, fmtTime, hhmm, normalize, youtubeId } from '../util';
import { toast } from '../ui';

const HAS_EXT = /\.(mp4|m4v|webm|mkv|mov|avi|mp3|aac|ogg|m4a|ts)($|\?)/i;
const TAG_NAME: Record<string, string> = { dub: 'Dublado', leg: 'Legendado', addon: 'Addons', '': 'Padrão' };
const tagName = (t: string) => TAG_NAME[t] || t.toUpperCase();
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Muitos painéis (Xtream) entregam .ts; o mesmo canal costuma existir em .m3u8. */
function prepare(url: string, live: boolean): string {
  if (live && /\/live\/[^/]+\/[^/]+\/\d+\.ts($|\?)/i.test(url)) return url.replace(/\.ts($|\?)/i, '.m3u8$1');
  return url;
}
const wantsHls = (url: string, live: boolean) => /\.m3u8($|\?)/i.test(url) || (live && !HAS_EXT.test(url));

/** Traduz o código HTTP/erro do hls.js para o motivo mais provável (o que a pessoa pode fazer). */
function httpWhy(status?: number, details?: string): string {
  if (status === 403 || status === 401) return `O servidor do canal recusou o acesso (HTTP ${status}). Costuma ser canal bloqueado fora de uma região, exigência de login/cabeçalho ou token vencido na lista — não é defeito do app.`;
  if (status === 404 || status === 410) return `O endereço deste canal não existe mais na origem (HTTP ${status}). O provedor tirou ou trocou o canal; só a lista pode ser corrigida.`;
  if (status && status >= 500) return `O servidor do canal está com problema (HTTP ${status}). Tente mais tarde.`;
  if (details === 'manifestLoadTimeOut' || details === 'levelLoadTimeOut' || details === 'fragLoadTimeOut') return 'O servidor demorou demais para responder (tempo esgotado). Costuma ser canal sobrecarregado ou desligado.';
  if (details === 'manifestParsingError' || details === 'levelParsingError') return 'O endereço respondeu, mas não é uma transmissão de vídeo (talvez uma página de erro).';
  if (status === 0 || details === 'manifestLoadError') return 'Sem resposta do servidor do canal (desligado, sem internet ou bloqueio de rede).';
  return '';
}

function explain(url: string, code?: number, viaProxy = false): string {
  const https = typeof location !== 'undefined' && location.protocol === 'https:';
  if (/\/stream\/.*[?&]link=[0-9a-f]{40}/i.test(url)) {
    if (https && /^http:\/\//i.test(url) && !/^http:\/\/(localhost|127\.|\[::1\])/i.test(url)) return 'Este site usa https:// e o motor de torrent usa http://. O navegador bloqueia essa mistura (só libera localhost/127.0.0.1). Coloque o motor atrás de um endereço https://.';
    return 'O motor de torrent não entregou o vídeo. Confira se o TorrServer está aberto (Ajustes → Torrent) e se o torrent tem peers. O navegador só toca vídeo H.264/AAC (ou VP9/AV1); arquivos em HEVC/H.265, AC3 ou DTS ficam sem imagem ou sem som.';
  }
  if (https && /^http:\/\//i.test(url)) return viaProxy
    ? 'Este site usa https:// e o vídeo usa http://, então ele passou pelo proxy do site e o servidor da lista recusou (muitos painéis bloqueiam servidores de nuvem como o da Vercel). No aplicativo de Android ou de computador o vídeo vai direto ao servidor e costuma tocar.'
    : 'Este site usa https:// e o vídeo usa http://. O navegador bloqueia essa mistura. Abra o app por um endereço http (ex.: http://localhost), use o aplicativo ou use fontes https://.';
  if (/\.mpd($|\?)/i.test(url)) return 'Este canal usa DASH. Se a lista traz a chave (chave: KID:CHAVE) e o navegador tem suporte a DRM, ele toca; senão tente outra fonte.';
  if (/\.ts($|\?)/i.test(url)) return 'O formato .ts não é suportado pelo navegador.';
  if (/\.mkv($|\?)/i.test(url)) return 'Arquivos .mkv só tocam em alguns navegadores (o Chrome costuma tocar, o Safari não).';
  if (code === 4) return 'O navegador não suporta o formato deste endereço, ou o servidor recusou o acesso (muitos servidores exigem cabeçalhos que só apps de TV conseguem enviar).';
  if (code === 2) return 'Falha de rede ao abrir o vídeo. Ele pode estar fora do ar ou bloquear acesso pelo navegador (CORS).';
  return 'O vídeo pode estar fora do ar ou o servidor pode bloquear a reprodução pelo navegador.';
}

type Panel = null | 'channels' | 'episodes' | 'options' | 'guide';
type Track = { id: number; label: string };

export function Player({ item, onClose }: { item: PlayItem; onClose: () => void }) {
  useBackClose(onClose);
  const s = useStore();
  const { guide, tick } = useData();
  const prof = activeProfile(s);
  const isLive = item.type === 'channel', isRadio = item.type === 'radio', isVod = item.type === 'vod';

  // ----- o que está tocando -----
  const [channel, setChannel] = useState<Channel | null>(item.type === 'channel' ? item.channel : null);
  const [radio, setRadio] = useState<Radio | null>(item.type === 'radio' ? item.radio : null);
  const [ep, setEp] = useState<Episode | undefined>(item.type === 'vod' ? item.episode : undefined);
  const [vIdx, setVIdx] = useState(0);            // fonte atual (canal: variante; vod: fonte)
  const attempts = useRef(0);
  // ao vivo: se a transmissão cai ou o servidor a fecha, reconecta sozinho (até 6 vezes em 2 minutos) em vez de parar
  const reconRef = useRef<number[]>([]);
  const pausedAt = useRef(0);
  const reconnectLive = () => {
    const agora = Date.now();
    reconRef.current = reconRef.current.filter(t => agora - t < 120000);
    if (reconRef.current.length >= 6) return false;
    reconRef.current.push(agora);
    setBuffering(true);
    window.setTimeout(() => setRetry(r => r + 1), 600);
    return true;
  };
  const startAt = useRef(item.type === 'vod' ? item.resume : 0);
  const title: Title | null = item.type === 'vod' ? item.title : null;

  const [extra, setExtra] = useState<{ k: string; list: Source[] }>({ k: '', list: [] });
  const extraKey = item.type === 'vod' ? `${item.title.id}|${ep ? ep.season + 'x' + ep.episode : ''}|${s.addons.filter(a => a.enabled).length}` : '';
  useEffect(() => {
    if (item.type !== 'vod' || !s.addons.some(a => a.enabled)) return;
    let live = true;
    void addonStreams(item.title, ep ? { season: ep.season, episode: ep.episode, id: ep.id } : undefined).then(list => { if (live) setExtra({ k: extraKey, list }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraKey]);
  useEffect(() => {
    setExtSubs([]); setExtSel('');
    if (item.type !== 'vod' || !s.addons.some(a => a.enabled && a.resources.includes('subtitles'))) return;
    let live = true;
    void addonSubtitles(item.title, ep ? { season: ep.season, episode: ep.episode, id: ep.id } : undefined).then(l => { if (live) setExtSubs(l); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraKey]);
  const clearExt = () => { const v = video.current; v?.querySelectorAll('track[data-ext]').forEach(n => n.remove()); if (extUrl.current) { URL.revokeObjectURL(extUrl.current); extUrl.current = ''; } };
  const pickExt = async (x: ExtSub | null) => {
    clearExt(); setExtSel(x ? x.id : '');
    const v = video.current; if (!v) return;
    if (hls.current) hls.current.subtitleTrack = -1;
    for (let k = 0; k < v.textTracks.length; k++) v.textTracks[k].mode = 'disabled';
    if (!x) return;
    try {
      const r = await netFetch(x.url); const vtt = srtToVtt(await r.text());
      extUrl.current = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = x.label; tr.src = extUrl.current; tr.default = true; tr.setAttribute('data-ext', '1');
      v.appendChild(tr); tr.track.mode = 'showing';
    } catch { toast('Não consegui carregar essa legenda.'); setExtSel(''); }
  };
  const vodSources: Source[] = useMemo(() => {
    if (item.type !== 'vod') return [];
    const base = ep ? ep.sources : item.sources;
    const more = extra.k === extraKey ? extra.list.filter(x => !base.some(b => b.url === x.url)) : [];
    return more.length ? [...base, ...more] : base;
  }, [item, ep, extra, extraKey]);
  const variants: Variant[] = channel?.variants || [];

  // começa na última fonte que funcionou para este canal
  useEffect(() => {
    if (channel) { setVIdx(Math.min(s.p.chVariant[channel.name] || 0, channel.variants.length - 1)); attempts.current = 0; setLastChannel(channel.name); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id]);
  useEffect(() => { setIntroDone(false); }, [ep]);
  useEffect(() => {
    if (isVod) {
      const pref = vodSources.findIndex(x => x.tag === s.prefs.versao);
      setVIdx(pref >= 0 ? pref : 0); attempts.current = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ep, isVod]);
  useEffect(() => { if (radio) { addRecentRadio(radio.id); attempts.current = 0; } }, [radio?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const forceServer = useRef('');   // srcKey que deve usar o servidor externo (torrent)
  const current: { url: string; relay?: boolean; torrent?: TorrentRef; clearKey?: string; referer?: string; ua?: string } | null =
    isLive ? (variants[vIdx] ? { url: variants[vIdx].url, clearKey: variants[vIdx].clearKey, referer: variants[vIdx].referer, ua: variants[vIdx].userAgent } : null)
    : isRadio ? (radio ? { url: radio.url } : null)
    : vodSources[vIdx] ? { url: vodSources[vIdx].url, relay: vodSources[vIdx].relay, torrent: vodSources[vIdx].torrent || refFromUrl(vodSources[vIdx].url) } : null;
  const ytId = current ? youtubeId(current.url) : '';
  // PC (app): Referer/User-Agent do canal em tudo que o player pedir enquanto ele toca
  useEffect(() => { setDesktopHeaders(current?.referer || current?.ua ? { referer: current.referer, ua: current.ua } : null); return () => setDesktopHeaders(null); }, [current?.url, current?.referer, current?.ua]); // eslint-disable-line react-hooks/exhaustive-deps
  const srcKey = current ? `${current.url}|${vIdx}|${channel?.id || radio?.id || ep?.season + 'x' + ep?.episode}` : '';
  const canServer = !!current?.torrent && s.prefs.torrentMode === 'browser' && forceServer.current !== srcKey;

  // ----- elemento de vídeo -----
  const video = useRef<HTMLVideoElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const hls = useRef<Hls | null>(null);
  const engine = useRef<Engine | null>(null);   // Shaka (DASH) ou mpegts.js (.ts ao vivo)
  const graph = useRef<{ ctx: AudioContext } | null>(null);
  const [vkey, setVkey] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const reasonRef = useRef('');
  const [errCode, setErrCode] = useState<number | undefined>();
  const [shownUrl, setShownUrl] = useState('');
  useEffect(() => {
    const v = video.current; const tt = v?.textTracks; if (!tt) return;
    const f = () => setTxtTick(x => x + 1);
    tt.addEventListener('addtrack', f); tt.addEventListener('removetrack', f);
    return () => { tt.removeEventListener('addtrack', f); tt.removeEventListener('removetrack', f); };
  }, [vkey, shownUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const [panel, setPanel] = useState<Panel>(null);
  const [ui, setUi] = useState(true);
  const [full, setFull] = useState(false);
  const [audioTracks, setAudioTracks] = useState<Track[]>([]);
  const [audioSel, setAudioSel] = useState(0);
  const [subTracks, setSubTracks] = useState<Track[]>([]);
  const [subSel, setSubSel] = useState(-1);
  const [extSubs, setExtSubs] = useState<ExtSub[]>([]);
  const [extSel, setExtSel] = useState('');
  const [txtTick, setTxtTick] = useState(0);
  const extUrl = useRef('');
  const [levels, setLevels] = useState<Track[]>([]);
  const [levelSel, setLevelSel] = useState(-1);
  const [retry, setRetry] = useState(0);
  const [errProxy, setErrProxy] = useState(false);
  const [p2p, setP2p] = useState<P2PStats | null>(null);   // telemetria do torrent no navegador
  const [p2pNote, setP2pNote] = useState('');              // avisos de codec / sem peers
  const hideT = useRef<number | undefined>();
  const first = useRef(true);
  const [introDone, setIntroDone] = useState(false); // o botão "Pular abertura" (sem marcação) some depois de usado
  const [marks, setMarks] = useState<Trecho[] | null>(null); // trechos do TheIntroDB (null = ainda buscando)
  const autoSkip = useRef('');
  const [flash, setFlash] = useState<{ side: 'left' | 'right'; n: number; key: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 });
  useEffect(() => { if (!flash) return; const t = window.setTimeout(() => setFlash(null), 650); return () => window.clearTimeout(t); }, [flash]);

  // ----- celular: tela cheia + gira para a horizontal ao abrir o player -----
  const touch = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
  const hasFs = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen; // iPhone não tem
  const [portrait, setPortrait] = useState(() => typeof window !== 'undefined' && window.innerHeight > window.innerWidth);
  useEffect(() => {
    const f = () => setPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', f); window.addEventListener('orientationchange', f);
    return () => { window.removeEventListener('resize', f); window.removeEventListener('orientationchange', f); };
  }, []);
  const rot = touch && !hasFs && portrait; // iPhone em pé: gira a interface 90° para preencher a tela
  const orient = (typeof screen !== 'undefined' ? (screen as unknown as { orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void } }).orientation : undefined);
  const userExitedFs = useRef(false);
  useEffect(() => {
    if (!touch) return;
    const enter = () => { const el = wrap.current; if (!el || document.fullscreenElement || userExitedFs.current || !el.requestFullscreen) return; void el.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined); };
    enter();                                                 // vale quando o toque que abriu o player ainda está "fresco"
    orient?.lock?.('landscape').catch(() => undefined);      // app instalado (PWA): gira sem precisar de tela cheia
    const el = wrap.current;
    const onTap = () => { enter(); if (document.fullscreenElement) el?.removeEventListener('pointerup', onTap); };
    el?.addEventListener('pointerup', onTap);                // se o navegador recusou, o primeiro toque na tela entra em tela cheia
    return () => { el?.removeEventListener('pointerup', onTap); orient?.unlock?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const wasFull = useRef(false);
  useEffect(() => {
    if (full) { wasFull.current = true; if (touch) orient?.lock?.('landscape').catch(() => undefined); }
    else if (wasFull.current) { wasFull.current = false; userExitedFs.current = true; if (touch) orient?.unlock?.(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  const refs = useRef({ ep, vodSources, vIdx, panel });
  refs.current = { ep, vodSources, vIdx, panel };

  // marcações de abertura/recap/créditos do episódio (TheIntroDB, pelo id do TMDB)
  useEffect(() => {
    setMarks(null);
    if (item.type !== 'vod' || item.title.origin === 'novelinha') return;
    const t = item.title, series = t.kind === 's';
    let off = false;
    void (async () => {
      const id = t.tmdbId || await tmdbIdOf(t).catch(() => undefined);
      const m = id ? await buscarPulos(id, series ? ep?.season || 1 : 0, series ? ep?.episode || 1 : 0) : [];
      if (!off) setMarks(m);
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.type === 'vod' ? item.title.id : '', ep?.season, ep?.episode]);
  const episodes = item.type === 'vod' ? item.episodes : undefined;
  const epIndex = ep && episodes ? episodes.findIndex(e => e.season === ep.season && e.episode === ep.episode) : -1;
  const nextEp = epIndex >= 0 && episodes && epIndex < episodes.length - 1 ? episodes[epIndex + 1] : undefined;
  const goNext = useCallback(() => { if (nextEp) { startAt.current = 0; first.current = true; setEp(nextEp); setPanel(null); } else toast('Este é o último episódio.'); }, [nextEp]);
  const goNextRef = useRef(goNext); goNextRef.current = goNext;

  const px = useRef('');                      // srcKey que já está passando pelo proxy
  const fail = useCallback((msg: string, code?: number) => {
    if (!current) return;
    if (!isRadio && !current.torrent && px.current !== srcKey && canProxy() && isCross(current.url)) { px.current = srcKey; toast('Tentando pelo proxy…'); setRetry(r => r + 1); return; }
    attempts.current++;
    const total = isLive ? variants.length : isVod ? vodSources.length : 1;
    if (attempts.current < total) {
      toast(isLive || isVod ? 'Essa fonte falhou, tentando outra…' : 'Falhou…');
      setVIdx(i => (i + 1) % total);
      return;
    }
    setErrCode(code); setErrProxy(px.current === srcKey); setReason(reasonRef.current); reasonRef.current = '';
    setError(isLive ? 'Este canal está fora do ar agora. Tente de novo mais tarde ou escolha outra fonte.' : msg);
    setShownUrl(current.url);
  }, [current, isLive, isVod, variants.length, vodSources.length]);
  const failRef = useRef(fail); failRef.current = fail;

  // ----- eventos do <video> (um conjunto por elemento) -----
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const on = (ev: string, fn: () => void) => { v.addEventListener(ev, fn); return () => v.removeEventListener(ev, fn); };
    const offs = [
      on('error', () => { const c = v.error?.code; if (c === 1) return; failRef.current('Não foi possível reproduzir.', c); }),
      on('play', () => setPlaying(true)),
      on('pause', () => { setPlaying(false); pausedAt.current = Date.now(); }),
      on('waiting', () => setBuffering(true)),
      on('playing', () => {
        setBuffering(false); setPlaying(true); setError('');
        if (isLive && channel) setChVariant(channel.name, refs.current.vIdx);
        first.current = false;
      }),
      on('canplay', () => setBuffering(false)),
      on('timeupdate', () => { setPos(v.currentTime); setDur(Number.isFinite(v.duration) ? v.duration : 0); }),
      on('ratechange', () => setRate(v.playbackRate)),
      on('volumechange', () => { setMuted(v.muted); setVolume(v.volume); }),
      on('ended', () => {
        if (isLive) { if (!reconnectLive()) failRef.current('A transmissão terminou.', 2); return; }
        if (item.type !== 'vod') return;
        saveProg(true);
        if (s.prefs.autoNext && refs.current.ep) goNextRef.current();
      }),
      on('enterpictureinpicture', () => undefined),
    ];
    const t = (v as unknown as { audioTracks?: unknown }).audioTracks as unknown as { length: number; [i: number]: { label?: string; language?: string; enabled: boolean }; addEventListener?: (n: string, f: () => void) => void } | undefined;
    if (t && t.length > 1) setAudioTracks(Array.from({ length: t.length }, (_, i) => ({ id: i, label: t[i].label || t[i].language || `Faixa ${i + 1}` })));
    return () => offs.forEach(f => f());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vkey]);

  // ----- carrega a fonte -----
  useEffect(() => {
    const v = video.current;
    if (!v || !current) return;
    let off = false;
    hls.current?.destroy(); hls.current = null;
    engine.current?.destroy(); engine.current = null;
    v.removeAttribute('src'); v.load();
    if (ytId) { setError(''); setReason(''); setBuffering(false); setPlaying(true); setShownUrl(current.url); return; }
    setError(''); setReason(''); setBuffering(true); setPos(0); setDur(0); setAudioTracks([]); setSubTracks([]); setSubSel(-1); setLevels([]); setLevelSel(-1); setErrCode(undefined); setP2p(null); setP2pNote('');
    setShownUrl(current.url);
    (async () => {
      let url = current.url;
      try { if (current.relay) url = await resolveRelay(url); } catch { if (!off) failRef.current('Não consegui abrir essa fonte.'); return; }
      if (current.torrent) {
        try {
          const r = await openTorrent(current.torrent, { onStats: st => { if (!off) setP2p(st); }, forceServer: forceServer.current === srcKey });
          if (off) return;
          url = r.url;
          if (r.warnings.length) setP2pNote(r.warnings.join(' '));
        } catch (e) { if (!off) failRef.current((e as Error).message); return; }
      }
      if (off) return;
      url = prepare(url, isLive);
      setShownUrl(url);
      const viaPx = px.current === srcKey;
      const rewrite = viaPx ? (u: string) => (isCross(u) ? proxied(u, { referer: current.referer, ua: current.ua }) : u) : undefined;
      const startEngine = async (kind: 'dash' | 'ts'): Promise<boolean> => {
        try {
          const onFatal = (m: string, code?: number) => {
            if (off) return;
            if (kind === 'ts' && isLive && /Network/i.test(m) && reconnectLive()) return; // queda de rede no ao vivo: tenta reconectar antes de dar o canal como fora do ar
            failRef.current(kind === 'dash' ? `Falha no DASH (${m}).` : `Falha no MPEG-TS (${m}).`, code ?? 2);
          };
          const onEnd = () => { if (!off && !reconnectLive()) failRef.current('A transmissão terminou.', 2); };
          const e = kind === 'dash' ? await playDash(v, url, { clearKey: current.clearKey, rewrite, onFatal }) : await playTs(v, rewrite ? rewrite(url) : url, { onFatal, onEnd });
          if (off) { e.destroy(); return true; }
          engine.current = e;
          v.playbackRate = rate;
          v.play().catch(() => undefined);
        } catch (err) { if (!off) failRef.current(`Não consegui abrir este canal: ${(err as Error).message}`); }
        return true;
      };
      // DASH (.mpd), com ClearKey quando o catálogo traz "chave:"; e MPEG-TS cru ao vivo (.ts)
      if (isDashUrl(url) || current.clearKey) { await startEngine('dash'); return; }
      if (isLive && isMpegTsUrl(url)) { await startEngine('ts'); return; }
      const hlsMode = wantsHls(url, isLive);
      if (hlsMode && !v.canPlayType('application/vnd.apple.mpegurl') && Hls.isSupported()) {
        const z = s.prefs.zeroDelay;
        const tune = z === 'off' ? {} : z === 'balanced'
          ? { lowLatencyMode: true, liveSyncDurationCount: 3, maxBufferLength: 20 }
          : { lowLatencyMode: true, liveSyncDurationCount: 2, maxBufferLength: 10, maxLiveSyncPlaybackRate: 1.4 };
        // Android (app): o pedido nativo aceita Referer/User-Agent do canal
        const appHdr = isAndroidApp() && (current.referer || current.ua)
          ? { xhrSetup: (x: XMLHttpRequest) => { try { if (current.referer) x.setRequestHeader('Referer', current.referer); if (current.ua) x.setRequestHeader('User-Agent', current.ua); } catch { /* ignora */ } } } : {};
        const h = new Hls(viaPx ? { xhrSetup: (x: XMLHttpRequest, u: string) => { x.open('GET', isCross(u) ? proxied(u, { referer: current.referer, ua: current.ua }) : u, true); } } : { ...tune, ...appHdr });
        hls.current = h;
        h.loadSource(url);
        h.attachMedia(v);
        h.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
          setLevels(d.levels.map((l, i) => ({ id: i, label: l.height ? `${l.height}p` : `${Math.round(l.bitrate / 1000)} kbps` })));
          if (startAt.current > 30) v.currentTime = startAt.current;
        });
        h.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { setAudioTracks(h.audioTracks.map((t, i) => ({ id: i, label: t.name || t.lang || `Faixa ${i + 1}` }))); setAudioSel(h.audioTrack); });
        h.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => { setSubTracks(h.subtitleTracks.map((t, i) => ({ id: i, label: t.name || t.lang || `Legenda ${i + 1}` }))); setSubSel(h.subtitleTrack); });
        h.on(Hls.Events.ERROR, (_e, d) => {
          if (!d.fatal) return;
          if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { h.recoverMediaError(); return; }
          reasonRef.current = httpWhy(d.response?.code, String(d.details || ''));
          failRef.current('Falha de rede, CORS ou formato incompatível. O servidor pode bloquear reprodução externa.', 2);
        });
        // Áudio inteligente: compressor de volume (só quando o vídeo vem pelo hls.js, que é do mesmo domínio da página)
        if (s.prefs.smartAudio && !graph.current) {
          try {
            const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const ctx = new AC();
            const src = ctx.createMediaElementSource(v);
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -28; comp.knee.value = 24; comp.ratio.value = 5; comp.attack.value = 0.01; comp.release.value = 0.25;
            const gain = ctx.createGain(); gain.gain.value = 1.35;
            src.connect(comp); comp.connect(gain); gain.connect(ctx.destination);
            graph.current = { ctx };
          } catch { /* sem Web Audio */ }
        }
        graph.current?.ctx.resume().catch(() => undefined);
      } else {
        if (graph.current) { graph.current.ctx.close().catch(() => undefined); graph.current = null; setVkey(k => k + 1); return; } // novo <video> sem filtro de áudio
        v.src = viaPx && isCross(url) ? proxied(url, { referer: current.referer, ua: current.ua }) : url;
        if (startAt.current > 30) v.addEventListener('loadedmetadata', () => { v.currentTime = startAt.current; }, { once: true });
      }
      v.playbackRate = rate;
      v.play().catch(() => { /* autoplay bloqueado: o usuário toca em play */ });
    })();
    return () => { off = true; hls.current?.destroy(); hls.current = null; engine.current?.destroy(); engine.current = null; if (current.torrent) releaseTorrent(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey, vkey, retry]);

  // ----- torrent: avisa se o navegador não decodifica o vídeo/áudio (HEVC, AC3, DTS…) -----
  useEffect(() => {
    if (!current?.torrent || !playing) return;
    const v = video.current;
    if (!v) return;
    const t = window.setTimeout(() => {
      const m = v as HTMLVideoElement & { webkitAudioDecodedByteCount?: number; webkitVideoDecodedByteCount?: number };
      if (v.paused || v.currentTime < 3) return;
      if (m.webkitVideoDecodedByteCount === 0 || v.videoWidth === 0) setP2pNote('O navegador não conseguiu decodificar a imagem deste arquivo (provável HEVC/H.265).');
      else if (m.webkitAudioDecodedByteCount === 0 && !v.muted) setP2pNote('O navegador não está decodificando o áudio deste arquivo (provável AC3/DTS).');
    }, 6000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey, playing]);

  // ----- progresso salvo a cada 5 s -----
  const saveProg = useCallback((done = false) => {
    const v = video.current;
    if (item.type !== 'vod' || !v) return;
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    if (d < 60) return;
    const t = item.title;
    saveProgress({ key: tkey(t), kind: t.kind, title: t.title, year: t.year, poster: t.poster, season: ep?.season, episode: ep?.episode, epTitle: ep?.title, position: done ? d : v.currentTime, duration: d });
  }, [item, ep]);
  useEffect(() => {
    const id = setInterval(() => {
      const v = video.current;
      if (!v || v.paused || v.ended) return;
      addWatchTime(5);
      if (isVod) saveProg();
    }, 5000);
    return () => { clearInterval(id); if (isVod) saveProg(); };
  }, [isVod, saveProg]);

  // ----- interface -----
  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideT.current);
    hideT.current = window.setTimeout(() => { if (!refs.current.panel) setUi(false); }, 3500);
  }, []);
  useEffect(() => { poke(); return () => window.clearTimeout(hideT.current); }, [poke]);
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  useEffect(() => () => { graph.current?.ctx.close().catch(() => undefined); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }, []);

  const toggle = () => {
    const v = video.current; if (!v) return;
    if (!v.paused) { v.pause(); return; }
    // ao vivo parado por mais de 15 s: voltar a play reabre o canal no ao vivo, em vez de recomeçar do que já passou
    if (isLive && pausedAt.current && Date.now() - pausedAt.current > 15000) { pausedAt.current = 0; setBuffering(true); setRetry(r => r + 1); return; }
    void v.play().catch(() => undefined);
  };
  const seek = (d: number) => { const v = video.current; if (v && Number.isFinite(v.duration)) v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + d)); };
  const fullscreen = () => {
    const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    if (wrap.current?.requestFullscreen) void wrap.current.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.());
    else v?.webkitEnterFullscreen?.();
  };

  const list = item.type === 'channel' ? item.list : [];
  const rlist = item.type === 'radio' ? item.list : [];
  const step = useCallback((d: number) => {
    if (isLive && channel) { const i = list.findIndex(c => c.id === channel.id); const n = list[(i + d + list.length) % list.length]; if (n) setChannel(n); }
    if (isRadio && radio) { const i = rlist.findIndex(r => r.id === radio.id); const n = rlist[(i + d + rlist.length) % rlist.length]; if (n) setRadio(n); }
  }, [isLive, isRadio, channel, radio, list, rlist]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text') return;
      poke();
      switch (e.key) {
        case 'Escape': if (refs.current.panel) setPanel(null); else if (!document.fullscreenElement) onClose(); break;
        case ' ': case 'k': e.preventDefault(); toggle(); break;
        case 'ArrowLeft': if (isVod) seek(-10); break;
        case 'ArrowRight': if (isVod) seek(10); break;
        case 'ArrowUp': e.preventDefault(); if (isVod) { const v = video.current; if (v) v.volume = Math.min(1, v.volume + 0.1); } else step(-1); break;
        case 'ArrowDown': e.preventDefault(); if (isVod) { const v = video.current; if (v) v.volume = Math.max(0, v.volume - 0.1); } else step(1); break;
        case 'f': fullscreen(); break;
        case 'm': { const v = video.current; if (v) v.muted = !v.muted; break; }
        case 'n': if (nextEp) goNext(); break;
        case 'c': if (isLive || isRadio) setPanel(p => (p === 'channels' ? null : 'channels')); else if (epIndex >= 0) setPanel(p => (p === 'episodes' ? null : 'episodes')); break;
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, poke, isVod, isLive, isRadio, step, nextEp, goNext, epIndex]);

  // ----- trilhas -----
  const pickAudio = (i: number) => {
    setAudioSel(i);
    if (hls.current) hls.current.audioTrack = i;
    else { const t = (video.current as unknown as { audioTracks?: unknown } | null)?.audioTracks as unknown as { length: number; [i: number]: { enabled: boolean } } | undefined; if (t) for (let k = 0; k < t.length; k++) t[k].enabled = k === i; }
  };
  const pickSub = (i: number) => {
    clearExt(); setExtSel('');
    setSubSel(i);
    if (hls.current) hls.current.subtitleTrack = i;
  };
  void txtTick;
  const nativeText = video.current?.textTracks;
  const extLabel = extSubs.find(x => x.id === extSel)?.label;
  const nativeSubs: Track[] = nativeText ? Array.from({ length: nativeText.length }, (_, i) => ({ id: i, label: nativeText[i].label || nativeText[i].language || `Legenda ${i + 1}` })).filter(x => x.label !== extLabel) : [];
  const pickNativeSub = (i: number) => { clearExt(); setExtSel(''); const t = video.current?.textTracks; if (!t) return; for (let k = 0; k < t.length; k++) t[k].mode = k === i ? 'showing' : 'disabled'; setSubSel(i); };
  const pickLevel = (i: number) => { if (hls.current) hls.current.currentLevel = i; setLevelSel(i); };

  const tags = [...new Set(vodSources.map(x => x.tag).filter(Boolean))];
  const curTag = vodSources[vIdx]?.tag || '';
  const pickTag = (tag: string) => { const i = vodSources.findIndex(x => x.tag === tag); if (i >= 0 && i !== vIdx) { startAt.current = video.current?.currentTime || startAt.current; attempts.current = 0; setVIdx(i); } };
  const pickSource = (i: number) => { startAt.current = isVod ? video.current?.currentTime || 0 : 0; attempts.current = 0; setVIdx(i); setError(''); };

  // ----- textos -----
  const prog = channel ? nowNext(guide, channel.name) : null;
  void tick;
  const headTitle = isLive ? channel?.name : isRadio ? radio?.name : title?.title;
  const headSub = isLive ? (prog?.current ? `Agora: ${prog.current.title}` : channel?.category)
    : isRadio ? radio?.genre
    : ep ? `${ep.season ? `T${ep.season} · ` : ''}Episódio ${ep.episode}${ep.title ? ` · ${ep.title}` : ''}` : title?.year;
  const label = isRadio ? 'RÁDIO AO VIVO' : isLive ? 'AO VIVO' : 'REPRODUZINDO';
  const fav = channel ? s.p.favChannels.includes(channel.name) : false;
  const showSubs = hls.current ? subTracks : nativeSubs;
  const hasOptions = isVod || audioTracks.length > 1 || showSubs.length > 0 || extSubs.length > 0 || levels.length > 1 || (isLive && variants.length > 1);

  // Botão de pular: com marcação do TheIntroDB aparece só dentro do trecho (e "Pular créditos" vai ao próximo episódio);
  // sem nenhuma marcação para o episódio, mantém o atalho antigo de +85 s nos primeiros minutos da série.
  const seg = marks?.length ? trechoEm(marks, pos) : null;
  const creditsAt = marks?.length ? inicioDosCreditos(marks, dur) : null;
  const skipBtn: { label: string; go: () => void } | null = !isVod ? null
    : seg && seg.fim != null ? { label: rotuloTrecho[seg.tipo], go: () => { if (video.current) video.current.currentTime = seg.fim as number; } }
    : creditsAt != null && pos >= creditsAt && nextEp ? { label: rotuloTrecho.creditos, go: () => goNext() }
    : marks !== null && !marks.length && title?.kind === 's' && !introDone && pos > 3 && pos < 240 ? { label: 'Pular abertura', go: () => { setIntroDone(true); seek(85); } }
    : null;
  // "pular abertura sozinho" (Ajustes): uma vez por episódio, e só quando a abertura está marcada
  useEffect(() => {
    if (!isVod || !s.prefs.skipIntro) return;
    const k = `${title?.id}|${ep?.season}|${ep?.episode}`;
    if (marks === null || autoSkip.current === k) return;
    if (seg && seg.tipo === 'abertura' && seg.fim != null) { autoSkip.current = k; if (video.current) video.current.currentTime = seg.fim; }
    else if (!marks.length && title?.kind === 's' && pos < 5 && pos > 0 && startAt.current < 5) { autoSkip.current = k; if (video.current) video.current.currentTime = 85; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, seg?.inicio, pos > 0]);

  const subClass = `sub-f-${s.prefs.subFont} sub-c-${s.prefs.subColor} sub-b-${s.prefs.subBg} sub-p-${s.prefs.subPos} sub-s-${s.prefs.subSize}`;

  return (
    <div className={`player-overlay ${rot ? 'rot' : ''}`} role="dialog" aria-modal="true" aria-label={headTitle || 'Player'}>
      <div ref={wrap} className={`pl ${ytId ? 'yt' : ''} ${ui || panel || !playing || error ? 'ui' : ''} ${error ? 'err' : ''} ${subClass} ${isRadio ? 'radio' : ''}`} onMouseMove={poke} onTouchStart={poke}>
        <video key={vkey} ref={video} playsInline onClick={e => {
          // toque simples: só mostra os controles. Toque duplo: centro = pausar/tocar; cantos = -5 s / +5 s (só filmes e séries)
          poke();
          const now = Date.now(), x = e.clientX, y = e.clientY, rect = e.currentTarget.getBoundingClientRect();
          const isDouble = now - lastTap.current.t < 350 && Math.hypot(x - lastTap.current.x, y - lastTap.current.y) < 80;
          if (!isDouble) { lastTap.current = { t: now, x, y }; return; }
          lastTap.current = { t: 0, x: 0, y: 0 };
          const rel = rot ? y / window.innerHeight : (x - rect.left) / rect.width; // girado 90°: o "lado esquerdo" do vídeo é o topo da tela
          if (rel < 0.3) { if (isVod) { seek(-5); setFlash({ side: 'left', n: -5, key: now }); } }
          else if (rel > 0.7) { if (isVod) { seek(5); setFlash({ side: 'right', n: 5, key: now }); } }
          else toggle();
        }} />
        {isRadio && radio && <div className="radio-art">{radio.logo ? <img src={radio.logo} alt="" referrerPolicy="no-referrer" /> : <Volume2 size={72} />}<b>{radio.name}</b><span>{radio.genre}</span></div>}
        {buffering && !error && <div className="buffering"><span className="ring" /></div>}
        {buffering && !error && p2p && <div className="p2p-status" role="status">{p2pLabel(p2p)}</div>}
        {buffering && !error && p2p && p2p.numPeers === 0 && p2p.elapsed > 25000 && p2p.phase === 'metadata' && canServer && (
          <div className="p2p-note">Ainda sem peers. O navegador só conecta a peers WebRTC; torrents comuns precisam do servidor externo.
            <button className="btn sm" onClick={() => { forceServer.current = srcKey; setRetry(x => x + 1); }}>Usar servidor externo</button></div>
        )}
        {p2pNote && !error && ui && <div className="p2p-note">{p2pNote}
          {canServer && <button className="btn sm" onClick={() => { forceServer.current = srcKey; setP2pNote(''); setRetry(x => x + 1); }}>Usar servidor externo</button>}
          <button className="btn ghost sm" onClick={() => setP2pNote('')}>Ok</button></div>}

        {ytId && (
          <>
            <iframe className="yt-frame" title="YouTube" src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0&playsinline=1&modestbranding=1${typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? `&origin=${encodeURIComponent(location.origin)}` : ''}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
            <a className="yt-open" href={`https://www.youtube.com/watch?v=${ytId}`} target="_blank" rel="noreferrer">Não abriu? Ver no YouTube</a>
          </>
        )}
        <div className="pl-top">
          <button className="icon" onClick={onClose} aria-label="Fechar"><X /></button>
          <div className="pl-title"><small>{label}{isLive && channel ? ` · ${channel.number}` : ''}</small><b>{headTitle}</b>{headSub && <span>{headSub}</span>}</div>
          {isLive && channel && <button className="icon" onClick={() => toast(toggleFavChannel(channel.name) ? 'Canal favoritado.' : 'Removido dos favoritos.')} aria-label="Favoritar"><Heart fill={fav ? 'var(--accent)' : 'none'} color={fav ? 'var(--accent)' : 'currentColor'} /></button>}
        </div>

        {error && (
          <div className="video-error">
            <AlertCircle size={30} /><b>{isLive ? 'Canal fora do ar' : 'Não foi possível reproduzir'}</b>
            <p>{error.startsWith('Este canal') || error.startsWith('Torrent:') ? error : explain(shownUrl, errCode, errProxy)}</p>
            {reason && <p className="reason">{reason}</p>}
            <small>Servidor: {(() => { try { return new URL(shownUrl).host; } catch { return '—'; } })()}{errCode ? ` · código ${errCode}` : ''}</small>
            <div className="btns">
              <button className="btn primary" onClick={onClose} aria-label="Voltar"><ArrowLeft size={16} /> Voltar</button>
              <button className="btn" onClick={() => { attempts.current = 0; setError(''); setRetry(x => x + 1); }}><RotateCcw size={16} /> Tentar de novo</button>
              {canServer && <button className="btn" onClick={() => { forceServer.current = srcKey; attempts.current = 0; setError(''); setRetry(x => x + 1); }}>Tentar pelo servidor externo</button>}
              {(isLive ? variants.length > 1 : vodSources.length > 1) && <button className="btn ghost" onClick={() => setPanel('options')}>Trocar fonte</button>}
              {!activeProfile().kids && headTitle && <button className="btn ghost" onClick={() => openWhats(msgErro({ tipo: isLive ? 'canal' : isRadio ? 'radio' : title?.kind === 's' ? 'serie' : 'filme', nome: headTitle, detalhe: ep ? `T${ep.season} E${ep.episode}` : undefined, servidor: (() => { try { return new URL(shownUrl).host; } catch { return undefined; } })(), codigo: errCode || undefined }))}><MessageCircle size={16} /> Avisar no WhatsApp</button>}
              <button className="btn ghost" onClick={() => { void navigator.clipboard?.writeText(shownUrl).then(() => toast('Endereço copiado.')).catch(() => toast('Não foi possível copiar.')); }}>Copiar endereço</button>
            </div>
          </div>
        )}

        {skipBtn && !error && ui && (
          <button className="skip" onClick={skipBtn.go}><FastForward size={16} /> {skipBtn.label}</button>
        )}
        {flash && <div key={flash.key} className={`seek-flash ${flash.side}`}>{flash.side === 'left' ? <Rewind size={34} /> : <FastForward size={34} />}<b>{flash.n > 0 ? '+' : ''}{flash.n} s</b></div>}

        <div className="pl-bottom">
          {isVod && (
            <div className="seekbar">
              <small>{fmtTime(pos)}</small>
              <input type="range" min="0" max={dur || 100} step="any" value={Math.min(pos, dur || 100)} aria-label="Progresso" onChange={e => { if (video.current) video.current.currentTime = Number(e.target.value); }} />
              <small>{fmtTime(dur)}</small>
            </div>
          )}
          <div className="pl-ctrls">
            {(isLive || isRadio) && <button className="icon" onClick={() => step(-1)} aria-label="Canal anterior"><ChevronRight style={{ transform: 'rotate(180deg)' }} /></button>}
            {isVod && <button className="icon" onClick={() => seek(-10)} aria-label="Voltar 10 segundos"><Rewind /></button>}
            <button className="icon big" onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproduzir'}>{playing ? <Pause /> : <Play fill="currentColor" />}</button>
            {isVod && <button className="icon" onClick={() => seek(10)} aria-label="Avançar 10 segundos"><FastForward /></button>}
            {(isLive || isRadio) && <button className="icon" onClick={() => step(1)} aria-label="Próximo canal"><ChevronRight /></button>}
            {nextEp && <button className="icon" onClick={goNext} aria-label="Próximo episódio"><SkipForward /></button>}
            <button className="icon mute" onClick={() => { const v = video.current; if (v) v.muted = !v.muted; }} aria-label="Som">{muted || volume === 0 ? <VolumeX /> : <Volume2 />}</button>
            <input className="volume" type="range" min="0" max="1" step=".05" value={muted ? 0 : volume} aria-label="Volume" onChange={e => { const v = video.current; if (v) { v.volume = Number(e.target.value); v.muted = false; } }} />
            <span className="grow" />
            {(isLive || isRadio) && <button className="icon" onClick={() => setPanel(panel === 'channels' ? null : 'channels')} aria-label={isRadio ? 'Rádios' : 'Canais'}><Tv /></button>}
            {isLive && <button className="icon" onClick={() => setPanel(panel === 'guide' ? null : 'guide')} aria-label="Guia de programação"><CalendarClock /></button>}
            {epIndex >= 0 && <button className="icon" onClick={() => setPanel(panel === 'episodes' ? null : 'episodes')} aria-label="Episódios"><ListVideo /></button>}
            {hasOptions && <button className="icon" onClick={() => setPanel(panel === 'options' ? null : 'options')} aria-label="Opções"><Settings2 /></button>}
            {typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && !isRadio && <button className="icon pip" onClick={() => { video.current?.requestPictureInPicture?.().catch(() => toast('Picture-in-Picture indisponível.')); }} aria-label="Picture-in-Picture"><PictureInPicture2 /></button>}
            <button className="icon" onClick={fullscreen} aria-label="Tela cheia">{full ? <Minimize /> : <Maximize />}</button>
          </div>
        </div>

        {panel && (
          <aside className="pl-panel" onClick={e => e.stopPropagation()}>
            <div className="pl-panel-head"><b>{panel === 'channels' ? (isRadio ? 'Rádios' : 'Canais') : panel === 'episodes' ? 'Episódios' : panel === 'guide' ? 'Programação' : 'Opções'}</b><button className="icon" onClick={() => setPanel(null)} aria-label="Fechar painel"><X /></button></div>
            <div className="pl-panel-body">
              {panel === 'channels' && isLive && <ChannelList list={list} cur={channel?.id} guide={guide} onPick={c => { setChannel(c); setPanel(null); }} />}
              {panel === 'channels' && isRadio && rlist.map(r => (
                <button key={r.id} className={`li ${r.id === radio?.id ? 'on' : ''}`} onClick={() => { setRadio(r); setPanel(null); }}>
                  {r.logo ? <img src={r.logo} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <span className="ph"><Volume2 size={16} /></span>}<span className="grow"><b>{r.name}</b><small>{r.genre}</small></span>
                </button>
              ))}
              {panel === 'episodes' && episodes && <EpisodeList episodes={episodes} cur={ep} title={title!} onPick={e => { startAt.current = 0; first.current = true; setEp(e); setPanel(null); }} />}
              {panel === 'guide' && channel && (
                <div className="guide-list">
                  {prog?.list.length ? prog.list.map((p, i) => {
                    const now = Date.now(), cur = now >= p.start && now < p.stop;
                    return <div key={i} className={`li static ${cur ? 'on' : ''}`}><span className="time">{hhmm(p.start)}</span><span className="grow"><b>{p.title}</b>{cur && <i className="bar"><i style={{ width: `${Math.min(100, ((now - p.start) / (p.stop - p.start)) * 100)}%` }} /></i>}<small>{Math.round((p.stop - p.start) / 60000)} min{cur ? ' · no ar' : ''}{p.desc ? ` · ${p.desc}` : ''}</small></span></div>;
                  }) : <p className="muted pad">Sem programação disponível para este canal.</p>}
                </div>
              )}
              {panel === 'options' && (
                <div className="opts">
                  {isLive && variants.length > 1 && <Group title="Fonte">{variants.map((v, i) => <Opt key={i} on={i === vIdx} onClick={() => pickSource(i)}>{v.label || `Fonte ${i + 1}`}{v.quality ? ` · ${v.quality}` : ''}</Opt>)}</Group>}
                  {isVod && tags.length > 1 && <Group title="Versão">{tags.map(t => <Opt key={t} on={t === curTag} onClick={() => pickTag(t)}>{tagName(t)}</Opt>)}</Group>}
                  {isVod && vodSources.length > 1 && <Group title="Fonte">{vodSources.map((x, i) => <Opt key={i} on={i === vIdx} onClick={() => pickSource(i)}>{x.label || `Fonte ${i + 1}${x.tag ? ` · ${tagName(x.tag)}` : ''}${x.quality ? ` · ${x.quality === 'fhd' ? 'FHD' : x.quality.toUpperCase()}` : ''}`}</Opt>)}</Group>}
                  {audioTracks.length > 1 && <Group title="Áudio">{audioTracks.map(t => <Opt key={t.id} on={audioSel === t.id} onClick={() => pickAudio(t.id)}>{t.label}</Opt>)}</Group>}
                  {(showSubs.length > 0 || extSubs.length > 0) && <Group title="Legenda"><Opt on={subSel < 0 && !extSel} onClick={() => { if (extSel) void pickExt(null); (hls.current ? pickSub(-1) : pickNativeSub(-1)); }}>Sem legenda</Opt>{showSubs.map(t => <Opt key={t.id} on={!extSel && subSel === t.id} onClick={() => (hls.current ? pickSub(t.id) : pickNativeSub(t.id))}>{t.label}</Opt>)}{extSubs.map(x => <Opt key={x.id} on={extSel === x.id} onClick={() => void pickExt(x)}>{x.label}</Opt>)}</Group>}
                  {levels.length > 1 && <Group title="Qualidade"><Opt on={levelSel < 0} onClick={() => pickLevel(-1)}>Automática</Opt>{levels.map(t => <Opt key={t.id} on={levelSel === t.id} onClick={() => pickLevel(t.id)}>{t.label}</Opt>)}</Group>}
                  {isVod && <Group title="Velocidade">{SPEEDS.map(r => <Opt key={r} on={rate === r} onClick={() => { if (video.current) video.current.playbackRate = r; }}>{r === 1 ? 'Normal' : `${r}x`}</Opt>)}</Group>}
                  {isVod && title?.kind === 's' && <Group title="Abertura"><Opt on={false} onClick={() => { seek(85); setPanel(null); }}>Pular 85 segundos</Opt></Group>}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="opt-group"><h4>{title}</h4><div className="opt-list">{children}</div></div>;
const Opt = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => <button className={`opt ${on ? 'on' : ''}`} onClick={onClick}>{on && <Check size={14} />}{children}</button>;

function ChannelList({ list, cur, guide, onPick }: { list: Channel[]; cur?: string; guide: Map<string, import('../types').Program[]>; onPick: (c: Channel) => void }) {
  const [q, setQ] = useState('');
  const on = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { on.current?.scrollIntoView({ block: 'center' }); }, []);
  const n = normalize(q);
  const shown = n ? list.filter(c => normalize(c.name).includes(n)) : list;
  return (
    <>
      <div className="pad"><input type="text" className="search-in" placeholder="Buscar canal" value={q} onChange={e => setQ(e.target.value)} /></div>
      {shown.map(c => {
        const np = nowNext(guide, c.name).current;
        return (
          <button key={c.id} ref={c.id === cur ? on : undefined} className={`li ${c.id === cur ? 'on' : ''}`} onClick={() => onPick(c)}>
            <span className="num">{c.number}</span>
            {c.logo ? <img src={c.logo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} /> : <span className="ph"><Tv size={16} /></span>}
            <span className="grow"><b>{c.name}</b><small>{np ? np.title : c.category}</small></span>
          </button>
        );
      })}
    </>
  );
}

function EpisodeList({ episodes, cur, title, onPick }: { episodes: Episode[]; cur?: Episode; title: Title; onPick: (e: Episode) => void }) {
  const s = useStore();
  const seasons = [...new Set(episodes.map(e => e.season))];
  const [season, setSeason] = useState(cur?.season ?? seasons[0]);
  const key = tkey(title);
  const on = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { on.current?.scrollIntoView({ block: 'center' }); }, [season]);
  return (
    <>
      {seasons.length > 1 && <div className="pad"><select value={season} onChange={e => setSeason(Number(e.target.value))}>{seasons.map(x => <option key={x} value={x}>Temporada {x}</option>)}</select></div>}
      {episodes.filter(e => e.season === season).map(e => {
        const done = s.p.doneEps.includes(`${key}|${e.season}|${e.episode}`), isCur = cur?.season === e.season && cur?.episode === e.episode;
        return <button key={`${e.season}-${e.episode}`} ref={isCur ? on : undefined} className={`li ${isCur ? 'on' : ''}`} onClick={() => onPick(e)}><span className="num">{e.episode}</span><span className="grow"><b>Episódio {e.episode}{e.title ? ` · ${e.title}` : ''}</b>{done && <small>Assistido</small>}</span></button>;
      })}
    </>
  );
}
