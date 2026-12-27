import { useMemo, useRef, useState, type ReactNode } from 'react';
import { BarChart3, Download, Eye, KeyRound, ListPlus, Lock, Magnet, Pencil, RefreshCw, Sparkles, Trash2, Unlock, Upload, Users } from 'lucide-react';
import { useData } from '../data';
import { useNav } from '../nav';
import { usarCatalogoDoSite } from '../catalogo';
import { checkAdultPin, clearProgress, exportBackup, importBackup, resetStats, setAdultOpen, setAdultPin, setEpCount, setPrefs, setTmdbKey, setUrls, useStore, type Prefs } from '../store';
import { clearMetaCache, testTmdbKey, tmdbKey } from '../meta';
import { installAddon, refreshAddons, removeAddon, toggleAddon } from '../addons';
import { engineCheck } from '../torrent';
import { engineSupported } from '../torrentEngine';
import { catalogDiag, LOCAL_DIR, detectLocal, resolveEpisodes } from '../catalog';
import { esquecerDetecoes, hexToBytes } from '../cofre';
import { PinField, toast } from '../ui';
import { fmtDuration, hhmm } from '../util';
import { Avatar } from './Profiles';
import { TemasSection } from '../components/Temas';
import { applyLocal, useTitleMap } from './shared';

const ACCENTS = ['#E5232E', '#4FE3D0', '#7AA2FF', '#FFB454', '#FF6B8A', '#A78BFA', '#6EE7A0', '#FF8A5B', '#F5D547'];

function Section({ id, title, icon, children, open }: { id: string; title: string; icon?: ReactNode; children: ReactNode; open?: boolean }) {
  const [initial] = useState(open); // só vale na primeira vez: depois, quem manda é o clique (senão a seção fecha sozinha ao adicionar a 1ª lista)
  return <details className="set" open={initial} id={id}><summary>{icon}<b>{title}</b></summary><div className="set-body">{children}</div></details>;
}
const Toggle = ({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="check"><input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} /><span><b>{label}</b>{hint && <small>{hint}</small>}</span></label>
);
function Pick<K extends keyof Prefs>({ label, k, value, opts }: { label: string; k: K; value: Prefs[K]; opts: [Prefs[K], string][] }) {
  return <label className="field"><span>{label}</span><select value={String(value)} onChange={e => { const o = opts.find(x => String(x[0]) === e.target.value); if (o) setPrefs({ [k]: o[0] } as Partial<Prefs>); }}>{opts.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select></label>;
}

/** Mostra o que foi lido de cada arquivo do catálogo e o que ficou de fora (e por quê): para achar por que algo não aparece. */
function CatalogDiag({ updatedAt }: { updatedAt: number; stamp: string }) {
  const g = catalogDiag;
  const rows = (title: string, list: typeof g.channels) => list.length > 0 && (
    <table>
      <thead><tr><th>{title}</th><th>Situação</th><th>Linhas</th><th>Aproveitadas</th></tr></thead>
      <tbody>{list.map(f => (
        <tr key={f.file}>
          <td><code>{f.file}</code>{f.notes.length > 0 && <ul>{f.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}</td>
          <td className={f.status === 'ok' ? 'good' : 'bad'}>{f.status}</td><td className="n">{f.lines.toLocaleString('pt-BR')}</td><td className="n">{f.used.toLocaleString('pt-BR')}</td>
        </tr>))}</tbody>
    </table>
  );
  if (!g.channels.length && !g.vod.length) return null;
  return (
    <details className="diag">
      <summary>Diagnóstico do catálogo{updatedAt ? ` · baixado às ${hhmm(updatedAt)}` : ''}</summary>
      <p className="muted">Se um canal, filme ou série não aparece, confira aqui: a linha do arquivo pode ter sido ignorada (campo errado, sem endereço, sem TAB) ou o arquivo pode não ter sido baixado.</p>
      {rows('Canais e rádios', g.channels)}
      {rows('Filmes e séries', g.vod)}
      {g.notes.length > 0 && <><b>Títulos unificados ou separados</b><ul>{g.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></>}
    </details>
  );
}

export default function Settings() {
  const s = useStore();
  const d = useData();
  const nav = useNav();
  const p = s.prefs;
  const map = useTitleMap();

  // endereços
  const [canais, setCanais] = useState(s.urls.canais);
  const [filmes, setFilmes] = useState(s.urls.filmes);
  const [cofreId, setCofreId] = useState(s.prefs.cofreId || '');
  const [cofreChave, setCofreChave] = useState(s.prefs.cofreChave || '');
  const saveCofre = () => {
    const id = cofreId.trim(), k = hexToBytes(cofreChave);
    if (!id && !cofreChave.trim()) { setPrefs({ cofreId: '', cofreChave: '' }); esquecerDetecoes(); void d.reload(true); return toast('Usando a chave do site.'); }
    if (id.length !== 4) return toast('O id tem 4 caracteres (ex.: NXR1).');
    if (!k || k.length !== 32) return toast('A chave tem 64 caracteres em hexadecimal (0-9 e a-f).');
    setPrefs({ cofreId: id, cofreChave: cofreChave.replace(/[\s:-]/g, '').toLowerCase() }); esquecerDetecoes();
    void d.reload(true); toast('Chave salva. Recarregando as listas…');
  };
  const [addonUrl, setAddonUrl] = useState('');
  const [tMsg, setTMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [tBusy, setTBusy] = useState(false);
  const [addonBusy, setAddonBusy] = useState(false);
  const addAddon = async (u: string) => {
    if (!u.trim()) return;
    setAddonBusy(true);
    try { const a = await installAddon(u); setAddonUrl(''); toast(`Addon "${a.name}" instalado.`); }
    catch (e) { toast((e as Error).message); }
    setAddonBusy(false);
  };
  const saveUrls = () => { setUrls({ canais: canais.trim(), filmes: filmes.trim() }); toast('Endereços salvos. Carregando…'); };

  // minhas listas
  const [ln, setLn] = useState(''), [ll, setLl] = useState(''), [lu, setLu] = useState(''), [lp, setLp] = useState('');
  const [adding, setAdding] = useState(false), [lerr, setLerr] = useState('');
  const [busyId, setBusyId] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileMsg, setFileMsg] = useState('');
  const zipRef = useRef<HTMLInputElement>(null);
  const [zipRes, setZipRes] = useState<string[]>([]);
  const addZip = async (f?: File) => {
    if (!f) return;
    setAdding(true); setLerr(''); setZipRes([]); setFileMsg(`Abrindo ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`);
    try {
      const r = await d.addListsZip(f, m => setFileMsg(m));
      setZipRes(r); toast('Listas do zip adicionadas.');
    } catch (e) { setLerr((e as Error).message); }
    finally { setAdding(false); setFileMsg(''); if (zipRef.current) zipRef.current.value = ''; }
  };
  const addFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setAdding(true); setLerr(''); let ok = 0;
    try {
      for (const f of Array.from(files)) {
        setFileMsg(`Lendo ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`);
        try { await d.addListFile({ name: files.length === 1 ? ln : '', fileName: f.name, text: await f.text() }); ok++; }
        catch (e) { setLerr(`${f.name}: ${(e as Error).message}`); break; }
      }
      if (ok) { setLn(''); toast(ok === 1 ? 'Lista adicionada.' : `${ok} listas adicionadas.`); }
    } finally { setAdding(false); setFileMsg(''); if (fileRef.current) fileRef.current.value = ''; }
  };
  const addList = async () => {
    setAdding(true); setLerr('');
    try { await d.addList({ name: ln, link: ll, user: lu, pass: lp }); setLn(''); setLl(''); setLu(''); setLp(''); toast('Lista adicionada.'); }
    catch (e) { setLerr((e as Error).message); } finally { setAdding(false); }
  };

  // TMDB
  const [key, setKey] = useState(s.tmdbKey);
  const [keyMsg, setKeyMsg] = useState('');
  const saveKey = async () => {
    const k = key.trim();
    if (!k) { setTmdbKey(''); clearMetaCache(); setKeyMsg('Chave removida.'); return; }
    setKeyMsg('Testando…');
    const e = await testTmdbKey(k);
    if (e) { setKeyMsg(e); return; }
    setTmdbKey(k); clearMetaCache(); setKeyMsg('Chave válida e salva. As informações dos filmes já usam o TMDB.');
  };

  // adulto
  const [pin, setPin] = useState(''), [pin2, setPin2] = useState('');
  const hasPin = !!s.adultPin;
  const unlockAdult = () => { if (checkAdultPin(pin)) { setAdultOpen(true); setPin(''); toast('Conteúdo adulto liberado nesta sessão.'); } else toast('Código incorreto.'); };
  const savePin = () => { if (pin2.length !== 4) return toast('O código tem 4 números.'); setAdultPin(pin2); setPin2(''); toast('Código salvo.'); };

  // estatísticas
  const stats = useMemo(() => {
    const per = new Map<string, number>();
    for (const k of s.p.doneEps) { const sk = k.split('|').slice(0, 2).join('|'); per.set(sk, (per.get(sk) || 0) + 1); }
    const top = [...per.entries()].sort((a, b) => b[1] - a[1])[0];
    return { top: top ? { title: map.get(top[0])?.title || top[0].split('|')[1], n: top[1] } : null };
  }, [s.p.doneEps, map]);
  const [news, setNews] = useState<{ title: string; n: number }[] | null>(null);
  const [checking, setChecking] = useState(false);
  const checkNews = async () => {
    setChecking(true);
    try {
      const out: { title: string; n: number }[] = [];
      for (const f of Object.values(s.p.favTitles).filter(f => f.kind === 's')) {
        const t = map.get(f.key);
        if (!t) continue;
        const eps = await resolveEpisodes(d.vod || { base: '', bases: [] }, t, p.versao).catch(() => []);
        const before = s.p.epCounts[f.key];
        if (before !== undefined && eps.length > before) out.push({ title: t.title, n: eps.length - before });
        if (eps.length) setEpCount(f.key, eps.length);
      }
      setNews(out);
    } finally { setChecking(false); }
  };

  const file = useRef<HTMLInputElement>(null);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportBackup()], { type: 'application/json' }));
    a.download = `nexora-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const restore = async (f?: File) => {
    if (!f) return;
    try { importBackup(await f.text()); toast('Backup restaurado.'); } catch (e) { toast((e as Error).message); }
  };

  return (
    <div className="page narrow">
      <h1 className="page-title">Ajustes</h1>

      <Section id="listas" title="Listas e fontes" open={!d.hasSource}>
        <p className="muted">Ou coloque os arquivos dentro de <code>public/catalogo/</code> no projeto e use o botão “Usar catálogo do projeto”. Senão, coloque o endereço da pasta onde ficam os arquivos da sua lista (a que tem <code>catalogo.txt</code>, <code>indice.txt</code>, <code>fichas.txt</code>…). Os dois endereços podem ser iguais.</p>
        <label className="field"><span>Canais e rádios</span><input value={canais} onChange={e => setCanais(e.target.value)} placeholder="https://seu-site/canais/" inputMode="url" /></label>
        <label className="field"><span>Filmes e séries</span><input value={filmes} onChange={e => setFilmes(e.target.value)} placeholder="https://seu-site/filmes/" inputMode="url" /></label>
        {d.vod?.stats && <p className="muted">Catálogo carregado: <b>{d.titles.length.toLocaleString('pt-BR')}</b> títulos únicos ({d.vod.stats.fichas.toLocaleString('pt-BR')} fichas + {d.vod.stats.letras.toLocaleString('pt-BR')} linhas dos arquivos por letra; {d.vod.stats.novos.toLocaleString('pt-BR')} só nas letras; {d.vod.stats.mesclados.toLocaleString('pt-BR')} repetidos unificados{d.vod.stats.separados ? `; ${d.vod.stats.separados.toLocaleString('pt-BR')} de mesmo nome mantidos separados` : ''}).</p>}
        <label className="field"><span>Proxy CORS (opcional)</span><input value={s.prefs.proxy} onChange={e => setPrefs({ proxy: e.target.value })} placeholder="Vazio = usa o /api/proxy do próprio site (Vercel)" inputMode="url" /></label>
        <p className="muted">Se o servidor de um catálogo ou canal bloquear o navegador (CORS), o site tenta sozinho pelo proxy. Na Vercel isso já funciona sem configurar. No GitHub Pages, informe aqui o endereço de um proxy seu (ex.: Cloudflare Worker).</p>
        <details className="muted">
          <summary>Lista cifrada (avançado)</summary>
          <p>Se o catálogo é publicado cifrado (a pasta tem o arquivo <code>c/k</code>), o <code>catalogo.txt</code> comum não existe e dá 404. Quem publica o catálogo gera para o Nexora um <b>id de 4 caracteres</b> e uma <b>chave de 64 caracteres</b>. Este site já vem com uma chave configurada: deixe vazio para usá-la, ou preencha para usar outra.</p>
          <label className="field"><span>Id</span><input value={cofreId} onChange={e => setCofreId(e.target.value)} maxLength={4} placeholder="NXR1" autoComplete="off" spellCheck={false} /></label>
          <label className="field"><span>Chave</span><input type="password" value={cofreChave} onChange={e => setCofreChave(e.target.value)} placeholder="64 caracteres (0-9, a-f)" autoComplete="off" spellCheck={false} /></label>
          <div className="btns"><button className="btn" onClick={saveCofre}>Salvar chave</button></div>
        </details>
        <div className="btns">
          <button className="btn primary" onClick={() => { void usarCatalogoDoSite().then(c => { setCanais(c.canais); setFilmes(c.filmes); }); }}><Sparkles size={15} /> Usar catálogo do site</button>
          <button className="btn" onClick={saveUrls}>Salvar e carregar</button>
          <button className="btn ghost" onClick={async () => { const r = await detectLocal(); if (!r.vod && !r.live) return toast('Nada encontrado em public/catalogo/ do projeto.'); applyLocal(r); setFilmes(r.vod ? LOCAL_DIR() : ''); setCanais(r.live ? LOCAL_DIR() : ''); toast('Carregando o catálogo do projeto…'); }}>Usar catálogo do projeto</button>
          <button className="btn ghost" onClick={() => { void d.reload(true); toast('Recarregando tudo…'); }}><RefreshCw size={15} /> Recarregar</button>
          {!d.demo && <button className="btn ghost" onClick={d.loadDemo}>Conteúdo de demonstração</button>}
        </div>
        {d.status.phase === 'loading' && <p className="muted">{d.status.msg || 'Carregando…'}</p>}
        {d.status.phase === 'error' && <div className="notice err">{d.status.error.split('\n').map((l, i) => <p key={i}>{l}</p>)}</div>}
        {d.status.phase === 'ready' && (d.channels.length > 0 || d.titles.length > 0) && <p className="ok">{d.channels.length.toLocaleString('pt-BR')} canais · {d.titles.length.toLocaleString('pt-BR')} filmes e séries · {d.radios.length} rádios · {d.novelinhas.length} novelinhas</p>}

        <CatalogDiag updatedAt={d.updatedAt} stamp={`${d.status.phase}|${d.channels.length}|${d.titles.length}`} />

        <h3><ListPlus size={16} /> Minhas listas</h3>
        <p className="muted">Até 10 listas M3U (por link ou por arquivo) ou contas Xtream (servidor, usuário e senha). Elas se juntam ao catálogo acima e ficam só neste aparelho.</p>
        {s.lists.map(l => (
          <div key={l.id} className="list-item">
            <label className="check"><input type="checkbox" checked={l.active} onChange={e => d.toggleList(l.id, e.target.checked)} /><span><b>{l.name}</b><small>{l.xtream ? 'Xtream' : l.file ? 'Arquivo' : 'M3U'} · {l.count.toLocaleString('pt-BR')} itens · atualizada em {new Date(l.updatedAt).toLocaleDateString('pt-BR')}</small></span></label>
            <div className="btns">
              {!l.file && <button className="btn ghost sm" disabled={busyId === l.id} onClick={async () => { setBusyId(l.id); try { await d.updateList(l.id); toast('Lista atualizada.'); } catch (e) { toast((e as Error).message); } finally { setBusyId(''); } }}><RefreshCw size={14} /> Atualizar</button>}
              <button className="btn ghost sm" onClick={() => { const n = prompt('Novo nome da lista:', l.name); if (n) d.renameList(l.id, n); }}><Pencil size={14} /> Renomear</button>
              <button className="btn danger sm" onClick={() => { if (confirm(`Remover "${l.name}"?`)) d.removeList(l.id); }}><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
        <div className="addlist">
          <label className="field"><span>Nome (opcional)</span><input value={ln} onChange={e => setLn(e.target.value)} /></label>
          <label className="field"><span>Link da lista ou servidor Xtream</span><input value={ll} onChange={e => setLl(e.target.value)} placeholder="https://…/lista.m3u  ou  servidor.com:8080" inputMode="url" /></label>
          <div className="two"><label className="field"><span>Usuário (Xtream)</span><input value={lu} onChange={e => setLu(e.target.value)} autoCapitalize="none" /></label><label className="field"><span>Senha</span><input type="password" value={lp} onChange={e => setLp(e.target.value)} /></label></div>
          {lerr && <p className="notice err">{lerr}</p>}
          <div className="btns">
            <button className="btn primary" disabled={adding || !ll.trim()} onClick={() => void addList()}>{adding && !fileMsg ? 'Baixando…' : 'Adicionar lista'}</button>
            <button className="btn" disabled={adding} onClick={() => fileRef.current?.click()}><Upload size={16} /> Adicionar lista por arquivo</button>
            <input ref={fileRef} type="file" hidden multiple accept=".m3u,.m3u8,.txt,.json,audio/x-mpegurl,application/vnd.apple.mpegurl,application/json,text/plain" onChange={e => void addFiles(e.target.files)} />
            <button className="btn" disabled={adding} onClick={() => zipRef.current?.click()}><Upload size={16} /> Carregar ZIP de listas</button>
            <input ref={zipRef} type="file" hidden accept=".zip,application/zip,application/x-zip-compressed" onChange={e => void addZip(e.target.files?.[0])} />
          </div>
          {fileMsg && <p className="muted">{fileMsg} Listas grandes podem levar alguns segundos.</p>}
          {zipRes.length > 0 && <div className="notice ok">{zipRes.map((x, i) => <p key={i}>{x}</p>)}</div>}
          <p className="muted">O ZIP é aberto aqui no seu aparelho e nada é enviado a lugar nenhum. Cada pasta vira uma lista: a pasta <b>Canais</b> fica só com canais ao vivo e a pasta <b>Filmes-Series</b> com filmes, séries e novelas.</p>
        </div>

        <h3><KeyRound size={16} /> Chave do TMDB</h3>
        <p className="muted">Com a chave (grátis em themoviedb.org → Configurações → API), a tela de cada título mostra sinopse, elenco, trailer e a filmografia dos atores. As capas já vêm da sua lista.{tmdbKey() && !s.tmdbKey ? ' Este site já tem uma chave embutida.' : ''}</p>
        <label className="field"><span>Chave (API Key v3 ou Token v4)</span><input value={key} onChange={e => setKey(e.target.value)} autoCapitalize="none" autoCorrect="off" /></label>
        <div className="btns"><button className="btn primary" onClick={() => void saveKey()}>Salvar e testar</button></div>
        {keyMsg && <p className={keyMsg.startsWith('Chave válida') || keyMsg === 'Chave removida.' ? 'ok' : 'notice err'}>{keyMsg}</p>}
      </Section>

      <Section id="addons" title={`Addons (${s.addons.length})`}>
        <p className="muted">Addons no formato Stremio (endereço terminado em <code>/manifest.json</code>). Eles acrescentam catálogos, busca e fontes extras de reprodução nos filmes e séries. Tocam fontes de vídeo diretas (HTTP/HLS). Fontes de torrent só aparecem se você ligar o motor de torrent logo abaixo; Debrid não é suportado.</p>
        <label className="field"><span>Endereço do addon</span><input value={addonUrl} onChange={e => setAddonUrl(e.target.value)} placeholder="https://exemplo.com/manifest.json" inputMode="url" /></label>
        <div className="btns">
          <button className="btn primary" disabled={addonBusy || !addonUrl.trim()} onClick={() => void addAddon(addonUrl)}>{addonBusy ? 'Instalando…' : 'Instalar addon'}</button>
          <button className="btn ghost" disabled={addonBusy} onClick={() => void addAddon('https://v3-cinemeta.strem.io/manifest.json')}>Adicionar Cinemeta (catálogos)</button>
          {s.addons.length > 0 && <button className="btn ghost" onClick={async () => { const n = await refreshAddons(); toast(`${n} addon(s) atualizado(s).`); }}><RefreshCw size={15} /> Atualizar</button>}
        </div>
        {s.addons.map(a => (
          <div key={a.id} className="list-item">
            <label className="check"><input type="checkbox" checked={a.enabled} onChange={() => toggleAddon(a.id)} /><span><b>{a.name}{a.version ? ` v${a.version}` : ''}</b><small>{[a.types.join(', '), a.resources.join(', ')].filter(Boolean).join(' · ')}</small>{a.description && <small>{a.description.slice(0, 140)}</small>}</span></label>
            <div className="btns"><button className="btn danger sm" onClick={() => { if (confirm(`Remover "${a.name}"?`)) removeAddon(a.id); }}><Trash2 size={14} /></button></div>
          </div>
        ))}
      </Section>

      <Section id="torrent" title="Torrent" icon={<Magnet size={16} />}>
        <p className="muted">Dois motores, à sua escolha. <b>No navegador</b> (WebTorrent): não instala nada, mas só enxerga peers WebRTC, então a maioria dos torrents comuns não funciona. <b>Servidor externo</b> (<a href="https://github.com/YouROK/TorrServer" target="_blank" rel="noreferrer">TorrServer</a>, no seu PC, num servidor ou no Docker): entra nos enxames de verdade. Nada disso fica no site: o endereço do servidor e a sua lista de torrents ficam só neste navegador, e a aba Torrents só aparece para quem ligar aqui. Use apenas conteúdo que você tem direito de assistir.</p>
        <Toggle label="Ativar torrents neste aparelho" hint="Mostra a aba Torrents e as fontes torrent dos seus addons." value={p.torrentOn} onChange={v => setPrefs({ torrentOn: v })} />
        <Pick label="Motor" k="torrentMode" value={p.torrentMode} opts={[['browser', 'No navegador (WebTorrent)'], ['server', 'Servidor externo (TorrServer)']]} />
        <p className={engineSupported().ok ? 'ok small' : 'muted small'}>{engineSupported().ok ? 'Motor do navegador disponível.' : 'Motor do navegador indisponível: ' + engineSupported().reason}</p>
        <label className="field"><span>Servidor externo (TorrServer){p.torrentMode === 'browser' ? ' — usado como alternativa' : ''}</span><input value={p.torrentUrl} onChange={e => { setPrefs({ torrentUrl: e.target.value }); setTMsg(null); }} placeholder="http://127.0.0.1:8090" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
        <div className="btns"><button className="btn primary" disabled={tBusy} onClick={async () => { setTBusy(true); setTMsg(await engineCheck(p.torrentUrl)); setTBusy(false); }}>{tBusy ? 'Testando…' : 'Testar servidor'}</button></div>
        {tMsg && <p className={tMsg.ok ? 'ok' : 'notice err'}>{tMsg.msg}</p>}
        <details className="muted">
          <summary>Como funciona e como instalar o servidor</summary>
          <p><b>Motor do navegador:</b> baixa os pedaços direto de outros navegadores/clientes que falam WebRTC, usando trackers WebSocket. Os arquivos ficam na memória e são apagados ao fechar o player. Se não achar peers, o player oferece o servidor externo.</p>
          <p><b>Servidor externo:</b> baixe o TorrServer da <a href="https://github.com/YouROK/TorrServer/releases" target="_blank" rel="noreferrer">última versão</a> (no Linux: <code>TorrServer-linux-amd64</code>), dê permissão com <code>chmod +x</code> e execute. Ele abre em <code>http://127.0.0.1:8090</code>. Também existe imagem Docker (veja o README do projeto).</p>
          <p>No mesmo aparelho, <code>127.0.0.1</code> funciona mesmo com o site em https. Para usar o servidor de <b>outro</b> aparelho (celular, TV) ele precisa de um endereço <code>https://</code>, porque o navegador bloqueia http misto. O Chrome pode pedir permissão para acessar a rede local: aceite. O Safari não permite site https falar com http local.</p>
          <p>O navegador só toca vídeo H.264/AAC (e VP9/AV1). Arquivos .mkv, HEVC/H.265, AC3 ou DTS podem abrir sem imagem ou sem som; o player avisa quando desconfia. Prefira versões em H.264.</p>
        </details>
      </Section>

      <Section id="reproducao" title="Reprodução">
        <Pick label="Abrir o app em" k="openIn" value={p.openIn} opts={[['home', 'Início'], ['channel', 'Último canal assistido']]} />
        <Pick label="Versão preferida" k="versao" value={p.versao} opts={[['dub', 'Dublado'], ['leg', 'Legendado']]} />
        <Toggle label="Próximo episódio automático" hint="Ao acabar um episódio, toca o seguinte." value={p.autoNext} onChange={v => setPrefs({ autoNext: v })} />
        <Toggle label="Pular abertura automaticamente" hint="Pula 85 segundos no começo de cada episódio." value={p.skipIntro} onChange={v => setPrefs({ skipIntro: v })} />
        <Pick label="Zero delay (canais ao vivo)" k="zeroDelay" value={p.zeroDelay} opts={[['off', 'Desligado'], ['balanced', 'Equilibrado'], ['aggressive', 'Agressivo (menos atraso, mais travadas)']]} />
        <Toggle label="Áudio inteligente" hint="Equilibra o volume entre canais e programas. Vale para a próxima reprodução." value={p.smartAudio} onChange={v => setPrefs({ smartAudio: v })} />
      </Section>

      <Section id="regionais" title="Canais regionais (Globo, SBT, Record, Band)">
        <p className="muted">Cada rede tem várias praças (SP, RJ, MG…). Agrupado, vira um canal só por rede e as praças aparecem como fontes.</p>
        <Pick label="Como mostrar" k="regionais" value={s.prefs.regionais} opts={[['agrupar', 'Agrupar por rede (recomendado)'], ['todos', 'Ver todas as praças'], ['escolher', 'Escolher quais ver']]} />
        {s.prefs.regionais === 'escolher' && (d.pracas.length ? (
          <div className="chips-row" style={{ flexWrap: 'wrap' }}>
            {d.pracas.map(n => { const on = s.prefs.regionaisEsc.includes(n); return <button key={n} className={`chip-btn ${on ? 'on' : ''}`} onClick={() => setPrefs({ regionaisEsc: on ? s.prefs.regionaisEsc.filter(x => x !== n) : [...s.prefs.regionaisEsc, n] })}>{n}</button>; })}
          </div>
        ) : <p className="muted">Nenhum canal regional encontrado na sua lista.</p>)}
      </Section>
      <Section id="legendas" title="Legendas">
        <Pick label="Fonte" k="subFont" value={p.subFont} opts={[['padrao', 'Padrão'], ['classica', 'Clássica'], ['mono', 'Monoespaçada']]} />
        <Pick label="Tamanho" k="subSize" value={p.subSize} opts={[[0, 'Pequeno'], [1, 'Médio'], [2, 'Grande'], [3, 'Extra grande']]} />
        <Pick label="Cor" k="subColor" value={p.subColor} opts={[['branco', 'Branco'], ['amarelo', 'Amarelo'], ['verde', 'Verde'], ['ciano', 'Ciano']]} />
        <Pick label="Fundo" k="subBg" value={p.subBg} opts={[['nenhum', 'Nenhum'], ['caixa', 'Caixa translúcida'], ['sombra', 'Só sombra']]} />
        <Pick label="Posição" k="subPos" value={p.subPos} opts={[['baixo', 'Embaixo'], ['meio', 'Meio'], ['alto', 'No alto']]} />
        <div className={`sub-preview sub-f-${p.subFont} sub-c-${p.subColor} sub-b-${p.subBg} sub-s-${p.subSize}`}><span>Assim ficam as legendas</span></div>
      </Section>

      <Section id="aparencia" title="Aparência e acessibilidade" icon={<Eye size={16} />}>
        <TemasSection />
        <div className="field"><span>Cor de destaque</span><div className="swatches">{ACCENTS.map(c => <button key={c} style={{ background: c }} className={p.accent === c ? 'on' : ''} onClick={() => setPrefs({ accent: c })} aria-label={c} />)}</div></div>
        <Pick label="Fundo" k="bg" value={p.bg} opts={[['escuro', 'Escuro'], ['grafite', 'Grafite'], ['preto', 'Preto total'], ['azul', 'Azul noite']]} />
        <Pick label="Animações" k="anim" value={p.anim} opts={[['suaves', 'Suaves'], ['reduzidas', 'Reduzidas']]} />
        <Pick label="Tamanho do texto" k="textSize" value={p.textSize} opts={[['normal', 'Normal'], ['grande', 'Grande'], ['maior', 'Maior']]} />
        <Toggle label="Animação de abertura" hint="Mostra o logo animado ao abrir o site." value={p.intro} onChange={v => setPrefs({ intro: v })} />
        <Toggle label="Texto em negrito" value={p.bold} onChange={v => setPrefs({ bold: v })} />
        <Toggle label="Alto contraste" value={p.contrast} onChange={v => setPrefs({ contrast: v })} />
        <Toggle label="Destaque reforçado nos botões" hint="Contorno forte no item selecionado pelo teclado ou controle." value={p.strongFocus} onChange={v => setPrefs({ strongFocus: v })} />
        <label className="field"><span>Brilho da tela: {p.brightness}%</span><input type="range" min="40" max="100" value={p.brightness} onChange={e => setPrefs({ brightness: Number(e.target.value) })} /></label>
      </Section>

      <Section id="perfis" title="Perfis" icon={<Users size={16} />}>
        <div className="prof-list">{s.profiles.map(x => <span key={x.id} className={x.id === s.active ? 'on' : ''}><Avatar name={x.avatar} size={36} />{x.name}{x.kids ? ' (Kids)' : ''}</span>)}</div>
        <Toggle label="Perguntar quem está assistindo ao abrir" value={p.askProfile} onChange={v => setPrefs({ askProfile: v })} />
        <div className="btns"><button className="btn ghost" onClick={nav.openProfiles}>Gerenciar perfis</button></div>
      </Section>

      <Section id="stats" title="Suas estatísticas" icon={<BarChart3 size={16} />}>
        <div className="stats">
          <div><b>{fmtDuration(Math.round(s.p.seconds))}</b><small>assistidos neste perfil</small></div>
          <div><b>{s.p.movies}</b><small>filmes concluídos</small></div>
          <div><b>{s.p.doneEps.length}</b><small>episódios concluídos</small></div>
          <div><b>{stats.top ? stats.top.title : '—'}</b><small>{stats.top ? `série mais vista (${stats.top.n} ep.)` : 'série mais vista'}</small></div>
        </div>
        <div className="btns">
          <button className="btn ghost" disabled={checking} onClick={() => void checkNews()}><RefreshCw size={15} /> {checking ? 'Verificando…' : 'Ver episódios novos das séries favoritas'}</button>
          <button className="btn danger" onClick={() => { if (confirm('Zerar as estatísticas deste perfil?')) resetStats(); }}>Zerar</button>
        </div>
        {news && (news.length ? <ul className="plain">{news.map(n => <li key={n.title}><b>{n.title}</b>: {n.n} episódio{n.n > 1 ? 's' : ''} novo{n.n > 1 ? 's' : ''}</li>)}</ul> : <p className="muted">Nenhum episódio novo nas suas séries favoritas.</p>)}
      </Section>

      <Section id="adulto" title="Conteúdo adulto" icon={<Lock size={16} />}>
        <p className="muted">Canais com conteúdo adulto ficam escondidos. Para vê-los, crie um código e libere por aqui. Perfis Kids nunca mostram esse conteúdo.</p>
        {!hasPin ? <><PinField label="Criar código de 4 números" value={pin2} onChange={setPin2} /><div className="btns"><button className="btn primary" onClick={savePin}>Salvar código</button></div></> : s.adultOpen ? (
          <div className="btns"><span className="ok">Liberado nesta sessão.</span><button className="btn ghost" onClick={() => setAdultOpen(false)}><Lock size={15} /> Esconder de novo</button></div>
        ) : (
          <><PinField label="Código" value={pin} onChange={setPin} /><div className="btns"><button className="btn primary" onClick={unlockAdult}><Unlock size={15} /> Liberar</button><button className="btn ghost" onClick={() => { if (checkAdultPin(pin)) { setAdultPin(''); setPin(''); toast('Código removido.'); } else toast('Digite o código atual para removê-lo.'); }}>Remover código</button></div></>
        )}
      </Section>

      <Section id="sistema" title="Sistema e backup">
        <div className="btns">
          <button className="btn ghost" onClick={download}><Download size={15} /> Baixar backup</button>
          <button className="btn ghost" onClick={() => file.current?.click()}><Upload size={15} /> Restaurar backup</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => { void restore(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <p className="muted">O backup guarda perfis, favoritos, onde você parou, listas e ajustes. Use para trocar de aparelho.</p>
        <div className="btns">
          <button className="btn ghost" onClick={() => { clearProgress(); toast('Histórico de “continuar assistindo” limpo.'); }}>Limpar continuar assistindo</button>
          <button className="btn ghost" onClick={() => { clearMetaCache(); toast('Cache de informações limpo.'); }}>Limpar cache de informações</button>
        </div>
        <p className="muted small">Nexora.IPTV 2.0 · Dica: no celular, use “Adicionar à tela inicial” do navegador para instalar como app.</p>
      </Section>
    </div>
  );
}
