// Nexora IPTV para PC: abre o site dentro de uma janela do Electron.
// Aqui o navegador interno roda com webSecurity desligado: não há CORS e o http:// é liberado.
// (É só este app, que só abre o próprio site local; não é um navegador de uso geral.)
const { app, BrowserWindow, ipcMain, session, shell, Menu } = require('electron');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');

const SITE = path.join(__dirname, 'site');
const PORTA = 47321; // fixa de propósito: o localStorage (suas configurações) é guardado por endereço+porta
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function servidor() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.normalize(path.join(SITE, p));
    if (!f.startsWith(SITE)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, buf) => {
      if (e) { res.writeHead(404); return res.end('não encontrado'); }
      res.writeHead(200, { 'content-type': TIPOS[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(buf);
    });
  });
}
function ouvir(srv, porta) {
  return new Promise(ok => {
    srv.once('error', () => srv.listen(0, '127.0.0.1', () => ok(srv.address().port))); // porta ocupada: usa outra (as configurações não acompanham)
    srv.listen(porta, '127.0.0.1', () => ok(srv.address().port));
  });
}

let origem = '', hdr = null;
ipcMain.on('nx:headers', (_e, h) => { hdr = h && (h.referer || h.ua) ? h : null; });

if (!app.requestSingleInstanceLock()) app.quit();

app.whenReady().then(async () => {
  if (!fs.existsSync(path.join(SITE, 'index.html'))) { console.error('Pasta "site" não encontrada. Rode: npm run site && npm run desktop'); app.quit(); return; }
  const porta = await ouvir(servidor(), PORTA);
  origem = `http://127.0.0.1:${porta}`;

  // Referer/User-Agent exigidos por alguns canais: valem para tudo que não é o próprio site
  session.defaultSession.webRequest.onBeforeSendHeaders((d, cb) => {
    const h = d.requestHeaders;
    if (hdr && !d.url.startsWith(origem)) { if (hdr.referer) h['Referer'] = hdr.referer; if (hdr.ua) h['User-Agent'] = hdr.ua; }
    cb({ requestHeaders: h });
  });

  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 780, backgroundColor: '#0b0b10', title: 'Nexora IPTV', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, webSecurity: false, allowRunningInsecureContent: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url) && !url.startsWith(origem)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.key === 'F11') win.setFullScreen(!win.isFullScreen()); if (i.type === 'keyDown' && i.key === 'F5') win.reload(); });
  win.loadURL(origem + '/');
});
app.on('window-all-closed', () => app.quit());
