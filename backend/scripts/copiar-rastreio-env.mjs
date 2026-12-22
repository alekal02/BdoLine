import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const projeto = path.join(aqui, '..', '..');
const origemPath = path.join(projeto, '..', 'soltura', 'backend', '.env');
const destinoPath = path.join(projeto, 'env', '.env');

const origem = fs.readFileSync(origemPath, 'utf8');
let destino = fs.readFileSync(destinoPath, 'utf8').replace(/\r\n/g, '\n');
const chaves = [
  'FULLTRACK_BASE_URL',
  'FULLTRACK_USERNAME',
  'FULLTRACK_PASSWORD',
  'FULLTRACK_CLIENT_ID',
  'FULLTRACK_API_KEY',
  'FULLTRACK_SECRET_KEY',
];
function valor(texto, chave) {
  const m = texto.match(new RegExp(`^${chave}=(.*)$`, 'm'));
  return m ? m[1] : '';
}
const bloco = [
  '',
  '# ===== RASTREIO FULLTRACK (copiado do Soltura, só backend) =====',
  ...chaves.map((k) => `${k}=${valor(origem, k)}`),
  '',
].join('\n');
for (const k of chaves) {
  destino = destino.replace(new RegExp(`^${k}=.*\\n?`, 'm'), '');
}
destino = destino.replace(/\n# ===== RASTREIO FULLTRACK[\s\S]*?(?=\n# ===== |\n*$)/, '\n');
if (!destino.endsWith('\n')) destino += '\n';
destino += bloco;
fs.writeFileSync(destinoPath, destino);
const check = fs.readFileSync(destinoPath, 'utf8');
for (const k of chaves) {
  const v = valor(check, k);
  console.log(`${k}_present=${Boolean(String(v).trim())} len=${String(v).trim().length}`);
}
