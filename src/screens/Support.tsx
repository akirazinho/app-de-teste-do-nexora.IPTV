import { useEffect, useState } from 'react';
import { Copy, Download, Heart, MessageCircle } from 'lucide-react';
import { MSG_SUPORTE, openWhats } from '../whatsapp';
import { toast } from '../ui';
import { openApps, showApps } from '../apps';

type Cfg = { nome?: string; pix?: string; qr?: string; mensagem?: string };

/** Tela "Apoie": preenchida pelo dono do site no arquivo public/apoie.json (nome, pix, qr, mensagem). */
export function useSupportConfig(): Cfg | null {
  const [c, setC] = useState<Cfg | null>(null);
  useEffect(() => { fetch('./apoie.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(j => setC(j && (j.pix || j.qr) ? j : null)).catch(() => setC(null)); }, []);
  return c;
}

export default function Support({ cfg }: { cfg: Cfg }) {
  return (
    <div className="page narrow">
      <div className="support">
        <Heart size={34} />
        <h1>Ajude a manter o site no ar</h1>
        <p>{cfg.mensagem || 'O site é 100% gratuito. Se for da sua vontade, ajude a manter o site ativo.'}</p>
        <div className="perks"><span>Zero anúncios</span><span>Atualizações constantes</span><span>Sem mensalidade</span></div>
        {cfg.qr && <img className="qr" src={cfg.qr} alt="QR code do Pix" />}
        {cfg.pix && <p className="muted">Chave Pix{cfg.nome ? <> de <b>{cfg.nome}</b></> : ''}</p>}
        {cfg.pix && <><code className="pix">{cfg.pix}</code><button className="btn primary" onClick={() => { void navigator.clipboard?.writeText(cfg.pix!).then(() => toast('Chave Pix copiada.')).catch(() => toast('Não foi possível copiar.')); }}><Copy size={16} /> Copiar chave Pix</button></>}
        {showApps() && <div className="support-zap"><p className="muted">Prefere um aplicativo? Windows, Linux e Android (APK).</p><button className="btn" onClick={openApps}><Download size={16} /> Baixar aplicativos</button></div>}
        <div className="support-zap"><p className="muted">Canal com erro ou quer pedir um filme ou série?</p><button className="btn" onClick={() => openWhats(MSG_SUPORTE)}><MessageCircle size={16} /> Falar no WhatsApp</button></div>
      </div>
    </div>
  );
}
