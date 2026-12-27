// Copia o site já compilado (../dist) para dentro do app de PC.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(aqui, '../../dist'), alvo = path.join(aqui, 'site');
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('Não achei ../dist. Rode antes: npm run site (na pasta app).'); process.exit(1); }
fs.rmSync(alvo, { recursive: true, force: true });
fs.cpSync(dist, alvo, { recursive: true });
console.log('Site copiado para', alvo);
