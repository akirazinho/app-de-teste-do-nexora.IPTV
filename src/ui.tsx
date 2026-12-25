import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

// ---------- aviso rápido (toast) ----------
type T = (m: string) => void;
let listener: T | null = null;
export const toast: T = m => listener?.(m);
export function ToastHost() {
  const [msg, setMsg] = useState('');
  const t = useRef<number | undefined>();
  useEffect(() => {
    listener = m => { setMsg(m); window.clearTimeout(t.current); t.current = window.setTimeout(() => setMsg(''), 3200); };
    return () => { listener = null; };
  }, []);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Fechar"><X /></button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

/** Campo de código numérico de 4 dígitos. */
export function PinField({ value, onChange, label, autoFocus }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean }) {
  return (
    <label className="field"><span>{label}</span>
      <input type="password" inputMode="numeric" autoComplete="off" maxLength={4} autoFocus={autoFocus} value={value} placeholder="••••" onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))} />
    </label>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return <div className="empty">{icon}<h3>{title}</h3>{children && <p>{children}</p>}</div>;
}

export function Spinner({ label }: { label?: string }) {
  return <div className="loading"><span className="ring" />{label && <span>{label}</span>}</div>;
}

/** Faixa horizontal de itens (carrossel com rolagem). */
export function Row({ title, children, action, cls }: { title: string; children: ReactNode; action?: ReactNode; cls?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const go = (dir: number) => { const el = ref.current; if (el) el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.85), behavior: 'smooth' }); };
  return (
    <section className={`row${cls ? ` ${cls}` : ''}`}>
      <div className="row-head"><h2>{title}</h2><span className="row-actions">{action}<button className="row-arrow" aria-label="Voltar" onClick={() => go(-1)}>‹</button><button className="row-arrow" aria-label="Avançar" onClick={() => go(1)}>›</button></span></div>
      <div className="row-scroll" ref={ref}>{children}</div>
    </section>
  );
}

export function useDebounced<T>(v: T, ms = 250): T {
  const [x, setX] = useState(v);
  useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
}

/** Pagina uma lista grande: mostra `step` itens e carrega mais quando o fim aparece. */
export function useInfinite(total: number, step = 60, reset: unknown = null) {
  const [n, setN] = useState(step);
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => { setN(step); }, [reset, step]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setN(x => (x < total ? x + step : x)); }, { rootMargin: '800px' });
    io.observe(el);
    return () => io.disconnect();
  }, [total, step, n]);
  return { count: Math.min(n, total), sentinel };
}
