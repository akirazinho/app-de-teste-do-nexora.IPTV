import { ExternalLink, Search } from 'lucide-react';
import { Modal } from '../ui';
import { tmdbKey } from '../meta';

export const trailerId = (u?: string): string => (/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/.exec(u || '') || [])[1] || (/^[\w-]{11}$/.test(u || '') ? (u as string) : '');

// Trailer dentro do site (YouTube sem cookies). Sem trailer conhecido, oferece a busca no YouTube.
export function TrailerDialog({ title, year, url, onClose }: { title: string; year?: number | string; url?: string; onClose: () => void }) {
  const id = trailerId(url);
  const busca = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} ${year || ''} trailer oficial dublado`)}`;
  return (
    <Modal title={`Trailer de ${title}`} onClose={onClose} wide>
      {id ? (
        <>
          <div className="trw"><iframe src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" title={`Trailer de ${title}`} /></div>
          <p className="trw-act"><a className="btn ghost" href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir no YouTube</a></p>
        </>
      ) : (
        <div className="trw-none">
          <p className="muted">{tmdbKey() ? 'O TMDB não tem trailer cadastrado para este título.' : 'Ainda não tenho o trailer deste título. Ele aparece sozinho quando há uma chave do TMDB em Ajustes → Listas e fontes.'}</p>
          <a className="btn primary" href={busca} target="_blank" rel="noreferrer"><Search size={16} /> Procurar o trailer no YouTube</a>
        </div>
      )}
    </Modal>
  );
}
