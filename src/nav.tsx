import { createContext, useContext } from 'react';
import type { Channel, PlayItem, Progress, Radio, Title } from './types';

export type Tab = 'home' | 'live' | 'vod' | 'events' | 'radios' | 'search' | 'favs' | 'torrents' | 'settings' | 'support';
export type Nav = {
  tab: Tab;
  go: (t: Tab) => void;
  openTitle: (t: Title) => void;
  play: (i: PlayItem) => void;
  playChannel: (c: Channel, list: Channel[]) => void;
  playRadio: (r: Radio, list: Radio[]) => void;
  playTitle: (t: Title, o?: { episodes?: import('./types').Episode[]; episode?: import('./types').Episode }) => Promise<void>;
  resume: (p: Progress) => void;
  openProfiles: () => void;
  requestPin: (why: string, onOk: () => void) => void;
};
export const NavCtx = createContext<Nav | null>(null);
export const useNav = () => { const n = useContext(NavCtx); if (!n) throw new Error('Nav ausente'); return n; };
