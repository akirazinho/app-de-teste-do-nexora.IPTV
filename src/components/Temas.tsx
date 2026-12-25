import { useEffect, useRef, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import { setPrefs, useStore } from '../store';
import { MODELO_TEMA, carregarTemas, guardarTema, importarTema, removerTema, TEMAS_EMBUTIDOS, type TemaSalvo } from '../temas';
import { toast } from '../ui';

function Cartao({ t, on, onPick, onDel }: { t: TemaSalvo; on: boolean; onPick: () => void; onDel?: () => void }) {
  const v = t.vars;
  const img = t.fundo?.imagem;
  return (
    <div className={`tema-card ${on ? 'on' : ''}`}>
      <button className="tema-pick" onClick={onPick} aria-pressed={on} aria-label={`Usar o tema ${t.nome}`}>
        <span className="tema-prev" style={{ background: img ? `linear-gradient(#0006,#0006),url("${img}") center/cover` : v['--bg'] || '#111' }}>
          <i style={{ background: v['--panel'] || '#222' }} /><i style={{ background: v['--panel2'] || '#333' }} />
          <b style={{ background: v['--accent'] || 'var(--accent)' }} />
        </span>
        <span className="tema-nome"><b>{t.nome}</b>{t.autor && <small>{t.autor}</small>}</span>
      </button>
      {onDel && <button className="tema-del" aria-label={`Remover o tema ${t.nome}`} onClick={onDel}><Trash2 size={14} /></button>}
    </div>
  );
}

export function TemasSection() {
  const s = useStore();
  const ativo = s.prefs.tema || '';
  const [meus, setMeus] = useState<TemaSalvo[]>([]);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const arq = useRef<HTMLInputElement>(null);
  useEffect(() => { void carregarTemas().then(l => setMeus([...l])); }, []);

  const importar = async (f?: File) => {
    if (!f) return;
    try {
      const t = await importarTema(new Uint8Array(await f.arrayBuffer()), f.name);
      await guardarTema(t);
      setMeus([...(await carregarTemas())]);
      setPrefs({ tema: t.id });
      setAviso({ ok: true, texto: `Tema "${t.nome}" instalado e ativado.${t.ignorados.length ? ` Não usado pelo Nexora: ${t.ignorados.join('; ')}.` : ''}` });
    } catch (e) { setAviso({ ok: false, texto: (e as Error).message }); }
  };
  const baixarModelo = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(MODELO_TEMA, null, 2)], { type: 'application/json' }));
    a.download = 'modelo-de-tema.json';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const apagar = async (t: TemaSalvo) => {
    if (!confirm(`Remover o tema "${t.nome}"?`)) return;
    await removerTema(t.id);
    setMeus([...(await carregarTemas())]);
    if (ativo === t.id) setPrefs({ tema: '' });
    toast('Tema removido.');
  };

  return (
    <div className="field">
      <span>Tema</span>
      <div className="temas">
        <div className={`tema-card ${!ativo ? 'on' : ''}`}>
          <button className="tema-pick" onClick={() => setPrefs({ tema: '' })} aria-pressed={!ativo}>
            <span className="tema-prev" style={{ background: 'var(--bg)' }}><i style={{ background: 'var(--panel)' }} /><i style={{ background: 'var(--panel2)' }} /><b style={{ background: 'var(--accent)' }} /></span>
            <span className="tema-nome"><b>Padrão</b><small>Nexora</small></span>
          </button>
        </div>
        {TEMAS_EMBUTIDOS.map(t => <Cartao key={t.id} t={t} on={ativo === t.id} onPick={() => setPrefs({ tema: t.id })} />)}
        {meus.map(t => <Cartao key={t.id} t={t} on={ativo === t.id} onPick={() => setPrefs({ tema: t.id })} onDel={() => void apagar(t)} />)}
      </div>
      <div className="btns">
        <button className="btn" onClick={() => arq.current?.click()}><Upload size={15} /> Importar tema</button>
        <button className="btn ghost" onClick={baixarModelo}><Download size={15} /> Modelo de tema (.json)</button>
        <input ref={arq} type="file" accept=".json,.saimo,.zip,application/json,application/zip" hidden onChange={e => { void importar(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <p className="muted small">Aceita o tema em JSON do Nexora e os pacotes <code>.saimo</code> do Saimo TV. O Nexora usa as cores, a fonte, a imagem de fundo e os cantos; o resto do pacote (painéis, sons, efeitos) é ignorado. Com um tema ativo, a cor de destaque vem do tema.</p>
      {aviso && <div className={`notice ${aviso.ok ? '' : 'err'}`}><p>{aviso.texto}</p></div>}
    </div>
  );
}
