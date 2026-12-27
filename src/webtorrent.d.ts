// "webtorrent-browser" é um apelido definido em vite.config.ts para dist/webtorrent.min.js (build pronto para navegador, sem polyfills).
declare module 'webtorrent-browser' {
  const WebTorrent: unknown;
  export default WebTorrent;
}
