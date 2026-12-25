import { useEffect } from 'react';
import { Modal } from '../ui';
import { NOVIDADES, VERSAO, marcarVisto } from '../novidades';

const ROTULO = { novo: 'Novo', melhorado: 'Melhorado', corrigido: 'Corrigido' } as const;

export function Novidades({ onClose }: { onClose: () => void }) {
  useEffect(() => { marcarVisto(); }, []);
  return (
    <Modal title={`O que há de novo? · v${VERSAO}`} onClose={onClose} wide>
      <div className="news">
        {NOVIDADES.map(v => (
          <section key={v.versao}>
            <h3>Versão {v.versao}<small>{v.data}</small></h3>
            <ul>{v.itens.map((i, k) => <li key={k}><span className={`tag ${i.tipo}`}>{ROTULO[i.tipo]}</span>{i.texto}</li>)}</ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
