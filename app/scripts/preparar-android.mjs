// Prepara o projeto Android (Capacitor): cria a pasta android/ na primeira vez, copia o site e libera http:// (cleartext).
import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = c => execSync(c, { cwd: app, stdio: 'inherit' });

if (!fs.existsSync(path.join(app, '../dist/index.html'))) { console.error('Não achei ../dist. Rode antes: npm run site'); process.exit(1); }
if (!fs.existsSync(path.join(app, 'node_modules/@capacitor/cli'))) run('npm install');
if (!fs.existsSync(path.join(app, 'android'))) run('npx cap add android');
run('npx cap sync android');

// libera http:// no Android (os canais e filmes sem https)
const man = path.join(app, 'android/app/src/main/AndroidManifest.xml');
let x = fs.readFileSync(man, 'utf8');
if (!/usesCleartextTraffic/.test(x)) { x = x.replace('<application', '<application\n        android:usesCleartextTraffic="true"'); fs.writeFileSync(man, x); console.log('AndroidManifest: usesCleartextTraffic liberado'); }
// aceita rotação do aparelho (o player gira sozinho)
if (!/screenOrientation/.test(x)) { x = x.replace('<activity', '<activity\n            android:screenOrientation="fullSensor"'); fs.writeFileSync(man, x); console.log('AndroidManifest: rotação liberada'); }
console.log('\nPronto. Agora: npm run android:apk  (gera android/app/build/outputs/apk/debug/app-debug.apk)\n      ou: npm run android:abrir  (abre no Android Studio)');
