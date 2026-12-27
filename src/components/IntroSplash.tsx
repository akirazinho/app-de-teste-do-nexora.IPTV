import { useEffect, useState } from 'react';
import { useStore } from '../store';

// Abertura animada (uma vez por sessão). Toque para pular.
export function IntroSplash() {
  const s = useStore();
  const skip = !s.prefs.intro || s.prefs.anim === 'reduzidas' || (() => { try { return sessionStorage.getItem('nx:intro') === '1'; } catch { return false; } })();
  const [on, setOn] = useState(!skip);
  useEffect(() => {
    if (!on) return;
    try { sessionStorage.setItem('nx:intro', '1'); } catch { /* ignore */ }
    const id = window.setTimeout(() => setOn(false), 2300);
    return () => window.clearTimeout(id);
  }, [on]);
  if (!on) return null;
  return (
    <div className="intro" role="presentation" onClick={() => setOn(false)}>
      <div className="intro-ray" />
      <span className="intro-n">N</span>
      <b>NEXORA<span>.IPTV</span></b>
    </div>
  );
}
