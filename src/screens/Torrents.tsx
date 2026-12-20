import { useRef, useState } from 'react';
import { Magnet, Play, Plus, Trash2, Upload } from 'lucide-react';
import { useNav } from '../nav';
import { getState, setTorrents, useStore } from '../store';
import { Empty, Modal, toast } from '../ui';
import { titleKey } from '../util';
import { p2pLabel, releaseTorrent, torrentFromFile } from '../torrentEngine';
import { baseName, episodesFrom, fmtSize, loadFiles, parseTorrentLink, torrentOn, videoFiles, VIDEO_EXT, type TFile } from '../torrent';
import type { MyTorrent, Title } from '../types';

/** Meus torrents: lista salva só neste navegador. Tocam pelo motor próprio do usuário (Ajustes → Torrent). */
export default function Torrents() {
  const s = useStore();
  const nav = useNav();
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [pick, setPick] = useState<{ t: MyTorrent; files: TFile[] } | null>(null);
  const [prog, setProg] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);
  const closePick = () => { setPick(null); if (getState().prefs.torrentMode === 'browser') releaseTorrent(); };

  const add = () => {
    const p = parseTorrentLink(link);
    if (!p) { toast('Cole um magnet (magnet:?xt=urn:btih:…) ou o infohash do torrent.'); return; }
    if (s.torrents.some(t => t.hash === p.hash)) { toast('Esse torrent já está na lista.'); return; }
    const title = (name.trim() || p.name || `Torrent ${p.hash.slice(0, 8)}`).slice(0, 120);
    setTorrents([{ id: p.hash, hash: p.hash, magnet: p.magnet, title, addedAt: Date.now() }, ...s.torrents]);
    setLink(''); setName('');
  };

  const playFile = (t: MyTorrent, files: TFile[], id: number) => {
    const { episodes, series } = episodesFrom(t.hash, t.magnet, files);
    const ep = episodes.find(e => e.sources[0].torrent?.index === id) || episodes[0];
    if (!ep) { toast('Esse torrent não tem arquivo de vídeo.'); return; }
    const kind = series ? 's' : 'f';
    const title = series || episodes.length === 1 ? t.title : (ep.title || t.title);
    const stub: Title = { id: `torrent|${t.hash}`, kind, title, letter: '#', genres: [], origin: 'list' };
    const prog = s.p.progress[titleKey(kind, title)];
    const resume = prog && (!series || (prog.season === ep.season && prog.episode === ep.episode)) ? prog.position || 0 : 0;
    setPick(null);
    if (series) nav.play({ type: 'vod', title: stub, sources: ep.sources, episode: ep, episodes, resume });
    else nav.play({ type: 'vod', title: stub, sources: ep.sources, resume });
  };

  const open = async (t: MyTorrent) => {
    if (!torrentOn()) { toast('Ligue o motor de torrent em Ajustes → Torrent.'); return; }
    setBusy(t.id); setProg('');
    toast('Conectando ao torrent…');
    try {
      const files = await loadFiles(t.magnet, t.hash, t.title, st => setProg(p2pLabel(st)));
      const vf = videoFiles(files);
      if (!vf.length) toast('Esse torrent não tem arquivo de vídeo.');
      else if (vf.length === 1) playFile(t, files, vf[0].id);
      else setPick({ t, files });
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(''); setProg(''); }
  };

  const addFile = async (f?: File) => {
    if (!f) return;
    try {
      const r = await torrentFromFile(f);
      if (s.torrents.some(t => t.hash === r.hash)) { toast('Esse torrent já está na lista.'); return; }
      setTorrents([{ id: r.hash, hash: r.hash, magnet: r.magnet, title: (name.trim() || r.name || `Torrent ${r.hash.slice(0, 8)}`).slice(0, 120), addedAt: Date.now() }, ...s.torrents]);
      setName('');
    } catch (e) { toast((e as Error).message); }
  };

  return (
    <div className="page narrow">
      <h1 className="page-title">Torrents</h1>
      <p className="muted">Sua lista pessoal: fica salva só neste navegador (não vai para o site nem para o repositório) e toca pelo seu motor de torrent. Use apenas conteúdo que você tem direito de assistir.</p>

      {!torrentOn() && <div className="notice err"><p>O motor de torrent está desligado. Ligue em <button className="btn ghost sm" onClick={() => nav.go('settings')}>Ajustes → Torrent</button></p></div>}

      <label className="field"><span>Magnet ou infohash</span><input value={link} onChange={e => setLink(e.target.value)} placeholder="magnet:?xt=urn:btih:…" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
      <label className="field"><span>Nome (opcional)</span><input value={name} onChange={e => setName(e.target.value)} placeholder="Como quer ver na lista" onKeyDown={e => { if (e.key === 'Enter') add(); }} /></label>
      <div className="btns">
        <button className="btn primary" disabled={!link.trim()} onClick={add}><Plus size={16} /> Adicionar à lista</button>
        <button className="btn ghost" onClick={() => fileIn.current?.click()}><Upload size={16} /> Arquivo .torrent</button>
        <input ref={fileIn} type="file" accept=".torrent,application/x-bittorrent" hidden onChange={e => { void addFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {prog && <p className="muted small" role="status">{prog}</p>}

      {s.torrents.length === 0
        ? <Empty icon={<Magnet size={36} />} title="Nenhum torrent ainda">Cole um magnet acima. Fontes torrent dos seus addons também aparecem direto nos filmes e séries.</Empty>
        : s.torrents.map(t => (
          <div key={t.id} className="list-item" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="grow"><b>{t.title}</b><br /><small className="muted">{t.hash.slice(0, 12)}…</small></div>
            <div className="btns" style={{ marginTop: 6 }}>
              <button className="btn primary sm" disabled={busy === t.id} onClick={() => void open(t)}><Play size={14} /> {busy === t.id ? 'Conectando…' : 'Assistir'}</button>
              <button className="btn danger sm" aria-label="Remover" onClick={() => { if (confirm(`Remover "${t.title}" da lista?`)) setTorrents(s.torrents.filter(x => x.id !== t.id)); }}><Trash2 size={14} /></button>
            </div>
          </div>
        ))}

      {pick && (
        <Modal title="Escolha o arquivo" onClose={closePick} wide>
          <p className="muted small">{pick.t.title}</p>
          {videoFiles(pick.files).map(f => (
            <button key={f.id} className="list-item" style={{ display: 'block', width: '100%', textAlign: 'left' }} onClick={() => playFile(pick.t, pick.files, f.id)}>
              <b>{baseName(f.path).replace(VIDEO_EXT, '')}</b><br /><small className="muted">{fmtSize(f.length)}</small>
            </button>
          ))}
        </Modal>
      )}
    </div>
  );
}
