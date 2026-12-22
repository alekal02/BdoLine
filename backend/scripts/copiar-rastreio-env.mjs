import fs from 'fs';

const origem = fs.readFileSync('C:/Projetos/Soltura/backend/.env', 'utf8');
const destinoPath = 'c:/Projetos/BDOLine/env/.env';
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
