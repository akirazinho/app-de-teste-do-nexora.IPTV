// Proxy CORS do Nexora.IPTV (Vercel Edge Function). Só atende o próprio site.
// Uso: /api/proxy?url=<endereço>[&referer=<...>][&ua=<...>]   |   /api/proxy?ping=1
export const config = { runtime: 'edge' };

const PRIVADO = /^(localhost|.*\.local|.*\.internal|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export default async function handler(req) {
  const u = new URL(req.url);
  if (u.searchParams.get('ping')) return new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });

  let mesmoSite = req.headers.get('sec-fetch-site') === 'same-origin';
  const ref = req.headers.get('origin') || req.headers.get('referer') || '';
  try { if (ref && new URL(ref).host === u.host) mesmoSite = true; } catch { /* sem referer */ }
  if (!mesmoSite) return new Response('Proxy disponível só para o próprio site.', { status: 403 });

  let alvo;
  try { alvo = new URL(u.searchParams.get('url') || ''); } catch { return new Response('url inválida', { status: 400 }); }
  if (!/^https?:$/.test(alvo.protocol) || PRIVADO.test(alvo.hostname) || alvo.host === u.host) return new Response('destino não permitido', { status: 400 });

  const h = new Headers();
  for (const k of ['range', 'if-range', 'if-none-match', 'accept']) { const v = req.headers.get(k); if (v) h.set(k, v); }
  h.set('user-agent', u.searchParams.get('ua') || UA);
  const r0 = u.searchParams.get('referer'); if (r0) h.set('referer', r0);

  let r;
  try { r = await fetch(alvo, { headers: h, redirect: 'follow', method: req.method === 'HEAD' ? 'HEAD' : 'GET' }); }
  catch { return new Response('Não consegui acessar o destino.', { status: 502 }); }

  // Playlist HLS: os endereços dentro dela (segmentos, chaves, outras playlists) costumam ser relativos ou de outro domínio.
  // Sem reescrever, o navegador busca os pedaços direto no servidor original (erro 404/CORS). Aqui todos passam por este proxy.
  const tipo = r.headers.get('content-type') || '';
  if (req.method !== 'HEAD' && r.ok && (/mpegurl/i.test(tipo) || /\.m3u8?$/i.test(alvo.pathname))) {
    const texto = await r.text();
    if (/^\s*#EXTM3U/.test(texto)) {
      const lista = reescreverHls(texto, r.url || alvo.href, u.searchParams.get('referer') || '', u.searchParams.get('ua') || '');
      return new Response(lista, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-store' } });
    }
    return new Response(texto, { status: r.status, headers: { 'content-type': tipo || 'text/plain', 'cache-control': 'no-store' } });
  }

  const out = new Headers();
  for (const k of ['content-type', 'content-range', 'accept-ranges', 'etag', 'last-modified']) { const v = r.headers.get(k); if (v) out.set(k, v); }
  if (!r.headers.get('content-encoding')) { const l = r.headers.get('content-length'); if (l) out.set('content-length', l); }
  out.set('cache-control', /\.(ts|m4s|mp4|aac)(\?|$)/i.test(alvo.pathname) ? 'public, max-age=300' : 'no-store');
  return new Response(r.body, { status: r.status, headers: out });
}

/** Troca cada endereço da playlist por /api/proxy?url=<endereço absoluto>, mantendo referer e user-agent. */
function reescreverHls(texto, base, referer, ua) {
  const extra = (referer ? '&referer=' + encodeURIComponent(referer) : '') + (ua ? '&ua=' + encodeURIComponent(ua) : '');
  const via = (ref) => {
    const r = ref.trim();
    if (!r || /^(data|blob):/i.test(r)) return ref;
    let abs;
    try { abs = new URL(r, base).href; } catch { return ref; }
    return '/api/proxy?url=' + encodeURIComponent(abs) + extra;
  };
  return texto.split(/\r?\n/).map((linha) => {
    const t = linha.trim();
    if (!t) return linha;
    if (t.startsWith('#')) return linha.replace(/URI="([^"]*)"/g, (_m, v) => 'URI="' + via(v) + '"');
    return via(t);
  }).join('\n');
}
