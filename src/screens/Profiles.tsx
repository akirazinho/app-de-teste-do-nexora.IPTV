import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { Profile } from '../types';
import { deleteProfile, hashCode, saveProfile, switchProfile, useStore } from '../store';
import { Modal, PinField, toast } from '../ui';

export const AVATARS = ['gato', 'cachorro', 'raposa', 'leao', 'tigre', 'urso', 'panda', 'coala', 'coelho', 'pinguim', 'coruja', 'pintinho', 'abelha', 'sapo', 'polvo', 'dino', 'astronauta', 'alien', 'robo', 'monstro', 'fantasma'];
export const Avatar = ({ name, size = 64 }: { name: string; size?: number }) => <img className="avatar" src={`./avatares/${name}.png`} alt="" width={size} height={size} />;

export function ProfilePicker({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [manage, setManage] = useState(false);
  const [edit, setEdit] = useState<Profile | null>(null);
  return (
    <div className="picker">
      <h1>Quem está assistindo?</h1>
      <div className="picker-grid">
        {s.profiles.map(p => (
          <button key={p.id} className={`pick ${p.id === s.active ? 'on' : ''}`} onClick={() => { if (manage) setEdit(p); else { switchProfile(p.id); onClose(); } }}>
            <span className="pick-av"><Avatar name={p.avatar} size={96} />{manage && <span className="pick-edit"><Pencil size={22} /></span>}</span>
            <b>{p.name}</b>{p.kids && <small>Kids</small>}
          </button>
        ))}
        {s.profiles.length < 6 && <button className="pick add" onClick={() => setEdit({ id: 'p' + Date.now().toString(36), name: '', avatar: AVATARS[s.profiles.length % AVATARS.length] })}><span className="pick-av"><Plus size={38} /></span><b>Novo perfil</b></button>}
      </div>
      <div className="btns">
        <button className="btn ghost" onClick={() => setManage(m => !m)}>{manage ? 'Concluir' : 'Gerenciar perfis'}</button>
        <button className="btn ghost" onClick={onClose}>Fechar</button>
      </div>
      {edit && <ProfileEditor p={edit} isNew={!s.profiles.some(x => x.id === edit.id)} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ProfileEditor({ p, isNew, onClose }: { p: Profile; isNew: boolean; onClose: () => void }) {
  const s = useStore();
  const [name, setName] = useState(p.name);
  const [avatar, setAvatar] = useState(p.avatar);
  const [kids, setKids] = useState(!!p.kids);
  const [code, setCode] = useState('');
  const [old, setOld] = useState('');
  const hadCode = !!p.code && !!p.kids;

  const save = () => {
    const n = name.trim();
    if (!n) return toast('Dê um nome ao perfil.');
    if (s.profiles.some(x => x.id !== p.id && x.name.toLowerCase() === n.toLowerCase())) return toast('Já existe um perfil com esse nome.');
    let pin = p.code;
    if (hadCode && (kids !== !!p.kids || code)) { if (hashCode(p.id, old) !== p.code) return toast('Código atual incorreto.'); }
    if (kids) { if (code) { if (code.length !== 4) return toast('O código tem 4 números.'); pin = hashCode(p.id, code); } else if (!pin) return toast('Crie um código de 4 números para o perfil Kids.'); }
    else pin = undefined;
    saveProfile({ id: p.id, name: n, avatar, kids: kids || undefined, code: pin });
    onClose();
  };
  const remove = () => {
    if (hadCode && hashCode(p.id, old) !== p.code) return toast('Digite o código atual para excluir.');
    deleteProfile(p.id); onClose();
  };
  return (
    <Modal title={isNew ? 'Novo perfil' : 'Editar perfil'} onClose={onClose}>
      <label className="field"><span>Nome</span><input value={name} maxLength={16} onChange={e => setName(e.target.value)} autoFocus /></label>
      <div className="field"><span>Avatar</span><div className="avatars">{AVATARS.map(a => <button key={a} className={a === avatar ? 'on' : ''} onClick={() => setAvatar(a)} aria-label={a}><Avatar name={a} size={44} /></button>)}</div></div>
      <label className="check"><input type="checkbox" checked={kids} onChange={e => setKids(e.target.checked)} /><span><b>Perfil Kids</b><small>Só títulos até 12 anos e canais infantis. Os Ajustes ficam trancados por um código.</small></span></label>
      {kids && <>
        {hadCode && <PinField label="Código atual" value={old} onChange={setOld} />}
        <PinField label={hadCode ? 'Novo código (deixe em branco para manter)' : 'Código de 4 números'} value={code} onChange={setCode} />
      </>}
      {!kids && hadCode && <PinField label="Código atual (para tirar o modo Kids)" value={old} onChange={setOld} />}
      <div className="btns">
        <button className="btn primary" onClick={save}>Salvar</button>
        {!isNew && s.profiles.length > 1 && <button className="btn danger" onClick={remove}><Trash2 size={15} /> Excluir</button>}
      </div>
    </Modal>
  );
}
