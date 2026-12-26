/**
 * Motores extras de reprodução, carregados só quando um canal precisa deles:
 *  - Shaka Player: DASH (.mpd), inclusive protegido por ClearKey (a chave vem no catálogo: "chave: KID:CHAVE").
 *  - mpegts.js: fluxo MPEG-TS cru (.ts ao vivo), que nenhum navegador abre sozinho.
 * Os dois pacotes são opcionais (optionalDependencies): sem eles o build continua e o app explica o que faltou.
 */
export type Engine = { destroy: () => void };

/* eslint-disable @typescript-eslint/no-explicit-any */
let shakaP: Promise<any> | undefined;
let mpegtsP: Promise<any> | undefined;

const loadShaka = (): Promise<any> => (shakaP ||= import('shaka-browser').then(m => {
  const shaka = (m as any).default ?? m;
  if (!shaka || !(shaka as any).Player) throw new Error('o reprodutor DASH (shaka-player) não está instalado neste build. Rode npm install e publique de novo.');
  shaka.polyfill?.installAll?.();
  return shaka;
}).catch(e => { shakaP = undefined; throw e; }));

const loadMpegts = (): Promise<any> => (mpegtsP ||= import('mpegts-browser').then(m => {
  const mpegts = (m as any).default ?? m;
  if (!mpegts || !(mpegts as any).createPlayer) throw new Error('o reprodutor MPEG-TS (mpegts.js) não está instalado neste build. Rode npm install e publique de novo.');
  return mpegts;
}).catch(e => { mpegtsP = undefined; throw e; }));

/** "KID:CHAVE" (32 hexadecimais cada) → { KID: CHAVE }; devolve undefined se o par não estiver completo. */
export function parseClearKey(raw?: string): Record<string, string> | undefined {
  const p = (raw || '').trim().split(':').map(x => x.trim());
  return p.length === 2 && p[0] && p[1] ? { [p[0].toLowerCase()]: p[1].toLowerCase() } : undefined;
}

export const isDashUrl = (url: string) => /\.mpd($|[?#])/i.test(url);
/** .ts "cru" ao vivo (as listas Xtream /live/u/p/ID.ts viram .m3u8 antes, em prepare()). */
export const isMpegTsUrl = (url: string) => /\.ts($|[?#])/i.test(url);

export async function playDash(video: HTMLVideoElement, url: string, o: { clearKey?: string; rewrite?: (u: string) => string; onFatal: (msg: string, code?: number) => void }): Promise<Engine> {
  const shaka = await loadShaka();
  if (!shaka.Player.isBrowserSupported()) throw new Error('este navegador não tem os recursos para DASH com proteção (MSE/EME).');
  const player = new shaka.Player();
  await player.attach(video);
  const keys = parseClearKey(o.clearKey);
  // chave local: o ClearKey do W3C dispensa servidor de licença
  if (keys) player.configure({ drm: { clearKeys: keys } });
  if (o.rewrite) {
    const rewrite = o.rewrite;
    // todo pedido (manifesto e segmentos) passa pelo proxy; os caminhos relativos já foram resolvidos contra o endereço original
    player.getNetworkingEngine()?.registerRequestFilter((_type: unknown, req: { uris: string[] }) => { req.uris = req.uris.map(rewrite); });
  }
  let dead = false;
  player.addEventListener('error', (ev: any) => { if (!dead) o.onFatal(`Erro DASH ${ev?.detail?.code ?? ''}`.trim(), ev?.detail?.code); });
  await player.load(url);
  return { destroy: () => { dead = true; void Promise.resolve(player.destroy()).catch(() => undefined); } };
}

export async function playTs(video: HTMLVideoElement, url: string, o: { onFatal: (msg: string, code?: number) => void; onEnd?: () => void }): Promise<Engine> {
  const mpegts = await loadMpegts();
  if (mpegts.isSupported && !mpegts.isSupported()) throw new Error('este navegador não toca MPEG-TS (sem Media Source).');
  const player = mpegts.createPlayer(
    { type: 'mpegts', isLive: true, url, cors: true },
    { enableWorker: true, liveBufferLatencyChasing: true, liveBufferLatencyMaxLatency: 6, liveBufferLatencyMinRemain: 1, autoCleanupSourceBuffer: true },
  );
  let dead = false;
  player.on(mpegts.Events.ERROR, (type: string, details: string) => { if (!dead) o.onFatal(`MPEG-TS: ${type} ${details}`.trim()); });
  // o servidor fechou a transmissão ao vivo (muitos painéis e o proxy cortam depois de alguns minutos)
  if (mpegts.Events.LOADING_COMPLETE) player.on(mpegts.Events.LOADING_COMPLETE, () => { if (!dead) o.onEnd?.(); });
  player.attachMediaElement(video);
  player.load();
  return { destroy: () => { dead = true; try { player.pause(); player.unload(); player.detachMediaElement(); player.destroy(); } catch { /* já destruído */ } } };
}
