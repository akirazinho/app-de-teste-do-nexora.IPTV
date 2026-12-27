import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// WebTorrent (motor de torrent no navegador). O pacote é opcional: se não estiver instalado, o build continua
// normal e o app avisa que o motor do navegador não está disponível.
const root = path.dirname(fileURLToPath(import.meta.url));
const wtDist = path.join(root, 'node_modules', 'webtorrent', 'dist');
const wtLib = path.join(wtDist, 'webtorrent.min.js'); // build pronto para navegador: não precisa de polyfills do Node
const wtSw = path.join(wtDist, 'sw.min.js');          // Service Worker que serve o vídeo em /webtorrent/…

const webtorrentSw = (): Plugin => ({
  name: 'nexora-webtorrent-sw',
  // build: publica o worker como webtorrent-sw.js (o public/sw.js do site o embute com importScripts)
  generateBundle() {
    if (fs.existsSync(wtSw)) this.emitFile({ type: 'asset', fileName: 'webtorrent-sw.js', source: fs.readFileSync(wtSw) });
    else this.warn('webtorrent não instalado: torrent no navegador ficará indisponível (npm install webtorrent).');
  },
  // dev: o mesmo arquivo, para quem registrar o worker manualmente
  configureServer(server) {
    server.middlewares.use('/webtorrent-sw.js', (_req, res) => {
      if (!fs.existsSync(wtSw)) { res.statusCode = 404; res.end(); return; }
      res.setHeader('content-type', 'text/javascript'); res.end(fs.readFileSync(wtSw));
    });
  },
});

// DASH com ClearKey (shaka-player) e MPEG-TS (mpegts.js): também opcionais, carregados só quando um canal precisa deles.
const shakaLib = path.join(root, 'node_modules', 'shaka-player', 'dist', 'shaka-player.compiled.js');
const mpegtsLib = path.join(root, 'node_modules', 'mpegts.js', 'dist', 'mpegts.js');

export default defineConfig({
  base: './',
  plugins: [react(), webtorrentSw()],
  resolve: {
    alias: {
      'webtorrent-browser': fs.existsSync(wtLib) ? wtLib : path.join(root, 'src/stubs/webtorrent-missing.ts'),
      'shaka-browser': fs.existsSync(shakaLib) ? shakaLib : path.join(root, 'src/stubs/shaka-missing.ts'),
      'mpegts-browser': fs.existsSync(mpegtsLib) ? mpegtsLib : path.join(root, 'src/stubs/mpegts-missing.ts'),
    },
  },
});
