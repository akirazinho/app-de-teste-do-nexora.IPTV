// Acesso à rede com saída para o proxy CORS quando o servidor de destino bloqueia o navegador.
import { getState } from './store';
import { isNative } from './native';

let proxyOk: boolean | undefined; // undefined = ainda não sabemos
const local = () => `${new URL('api/proxy', document.baseURI).href}?url=`;

/** Endereço do proxy configurado (Ajustes) ou o /api/proxy do próprio site (Vercel). */
function prefix(): string {
  const p = getState().prefs.proxy.trim();
  if (!p) return local();
  return /[?&]url=$/.test(p) ? p : p + (p.includes('?') ? '&url=' : '?url=');
}
export const hasCustomProxy = () => !!getState().prefs.proxy.trim();
export const canProxy = () => !isNative() && (hasCustomProxy() || proxyOk !== false);
export const proxied = (u: string, o?: { referer?: string; ua?: string }) =>
  prefix() + encodeURIComponent(u) + (o?.referer ? '&referer=' + encodeURIComponent(o.referer) : '') + (o?.ua ? '&ua=' + encodeURIComponent(o.ua) : '');
export const isCross = (u: string) => { try { return new URL(u, document.baseURI).origin !== location.origin; } catch { return false; } };

/** Descobre se o site tem /api/proxy (Vercel). No GitHub Pages não tem. */
export async function probeProxy(): Promise<boolean> {
  if (isNative()) return (proxyOk = false); // no aplicativo não precisa de proxy
  if (hasCustomProxy()) return (proxyOk = true);
  try {
    const r = await fetch(new URL('api/proxy?ping=1', document.baseURI).href, { cache: 'no-store' });
    proxyOk = r.ok && (await r.text()).trim() === 'ok';
  } catch { proxyOk = false; }
  return proxyOk;
}

/** fetch que, se o navegador bloquear (CORS / conteúdo misto), tenta de novo pelo proxy. */
export async function netFetch(url: string, init?: RequestInit): Promise<Response> {
  if (isNative()) return fetch(url, init); // sem CORS e com http liberado
  const mixed = location.protocol === 'https:' && url.startsWith('http:');
  if (!mixed) {
    try { return await fetch(url, init); }
    catch (e) { if (!isCross(url) || !canProxy()) throw e; }
  } else if (!canProxy()) throw new TypeError('Conteúdo misto bloqueado');
  return fetch(proxied(url), init);
}
