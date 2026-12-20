import { useEffect, useRef } from 'react';

type St = { nxBack?: number } | null;
const stateOf = () => history.state as St;
/** Entradas do histórico cujas telas já fecharam enquanto outra, aberta depois, ainda estava por cima. */
const orphans = new Set<number>();
/** Telas que fecharam e ainda não desfizeram a sua entrada: se outra abrir no mesmo instante (ficha → player), reaproveita. */
let pendingBack = 0;
let flushTimer: number | undefined;
let globalOn = false;
function ensureGlobal() {
  if (globalOn || typeof window === 'undefined') return;
  globalOn = true;
  // ao voltar para uma entrada "órfã", pula direto para a anterior
  window.addEventListener('popstate', () => {
    const n = stateOf()?.nxBack;
    if (n !== undefined && orphans.delete(n)) { try { history.back(); } catch { /* sem histórico */ } }
  });
}

/**
 * O botão/gesto "voltar" do celular (e do navegador) fecha a tela aberta em vez de sair do site.
 * Ao abrir, guarda uma entrada no histórico; ao voltar, fecha; ao fechar pelo botão, desfaz a entrada.
 */
export function useBackClose(onClose: () => void) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    ensureGlobal();
    const mine = Date.now() + Math.random();
    try {
      if (pendingBack > 0) { pendingBack--; history.replaceState({ nxBack: mine }, ''); }
      else history.pushState({ nxBack: mine }, '');
    } catch { return; }
    let popped = false;
    const pop = () => { if (stateOf()?.nxBack !== mine) { popped = true; cb.current(); } };
    window.addEventListener('popstate', pop);
    return () => {
      window.removeEventListener('popstate', pop);
      if (popped) return;
      try {
        if (stateOf()?.nxBack === mine) {
          pendingBack++;
          window.clearTimeout(flushTimer);
          flushTimer = window.setTimeout(() => { const n = pendingBack; pendingBack = 0; if (n) history.go(-n); }, 0);
        } else orphans.add(mine);
      } catch { /* sem histórico */ }
    };
  }, []);
}
