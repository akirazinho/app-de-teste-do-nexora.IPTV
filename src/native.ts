// Detecta se o site está rodando dentro do aplicativo (Android via Capacitor ou PC via Electron).
// No aplicativo o navegador interno não aplica CORS nem bloqueia http, então o proxy da Vercel não é usado.
type Win = Window & { Capacitor?: { isNativePlatform?: () => boolean }; nexoraDesktop?: { setHeaders?: (h: { referer?: string; ua?: string } | null) => void } };
const w = (): Win => window as Win;
export const isDesktopApp = (): boolean => !!w().nexoraDesktop;
export const isAndroidApp = (): boolean => { try { return !!w().Capacitor?.isNativePlatform?.(); } catch { return false; } };
export const isNative = (): boolean => isDesktopApp() || isAndroidApp();

/** PC: o aplicativo coloca Referer/User-Agent do canal em todos os pedidos enquanto ele toca (nulo = limpa). */
export function setDesktopHeaders(h: { referer?: string; ua?: string } | null): void {
  try { w().nexoraDesktop?.setHeaders?.(h && (h.referer || h.ua) ? h : null); } catch { /* ignora */ }
}
