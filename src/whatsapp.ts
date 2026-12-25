import { toast } from './ui';
// Suporte pelo WhatsApp: canal com erro, pedido de filme ou série.
export const WHATS_NUMBER = '5512996954753'; // +55 12 99695-4753
export const whatsLink = (texto: string): string => `https://wa.me/${WHATS_NUMBER}?text=${encodeURIComponent(texto)}`;
export function openWhats(texto: string): void {
  const url = whatsLink(texto);
  try {
    // âncora de verdade: funciona em navegador, PWA instalado e no app (o Android entrega ao WhatsApp)
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
  } catch { location.href = url; }
  toast('Abrindo o WhatsApp… Se não abrir, chame +55 12 99695-4753.');
}
export const MSG_SUPORTE = 'Olá! Preciso de ajuda com o Nexora.IPTV.';
export const msgPedido = (nome: string) => `Olá! Gostaria de pedir para adicionar no Nexora.IPTV: ${nome}`;
export function msgErro(o: { tipo: 'canal' | 'radio' | 'filme' | 'serie'; nome: string; detalhe?: string; servidor?: string; codigo?: number }): string {
  const que = o.tipo === 'canal' ? 'O canal' : o.tipo === 'radio' ? 'A rádio' : o.tipo === 'serie' ? 'A série' : 'O filme';
  return `Olá! ${que} "${o.nome}"${o.detalhe ? ` (${o.detalhe})` : ''} está com erro no Nexora.IPTV${o.servidor ? ` (servidor ${o.servidor}${o.codigo ? `, código ${o.codigo}` : ''})` : ''}. Podem verificar?`;
}
