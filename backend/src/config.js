import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');
const projetoDir = path.join(rootDir, '..');

dotenv.config({ path: path.join(projetoDir, 'env', '.env') });
dotenv.config({ path: path.join(rootDir, '.env') });

function lista(raw) {
  const itens = String(raw || '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return itens.length ? itens : ['http://localhost:5174'];
}

const nodeEnv = process.env.NODE_ENV || 'development';

export const config = {
  port: parseInt(process.env.PORT || '3010', 10),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv,
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  sqlitePath: path.join(rootDir, 'data', 'bdoline.db'),
  uploadsDir: path.join(rootDir, 'uploads'),
  rootDir,
  projetoDir,
  envPath: path.join(projetoDir, 'env', '.env'),
  corsOrigins: lista(process.env.CORS_ORIGIN),
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5174').replace(/\/$/, ''),
  jwtSecret: process.env.JWT_SECRET || 'bdoline-dev-local',
  jwtExpiresIn: 12 * 60 * 60,
  trafegoUser: process.env.TRAFEGO_USER || 'trafego',
  trafegoPassword: process.env.TRAFEGO_PASSWORD || '',
  funcionariosApiToken: (process.env.FUNCIONARIOS_API_TOKEN || '').trim(),
  funcionariosApiUrl: (process.env.FUNCIONARIOS_API_URL || 'https://bi.sistemma.com.br/api/funcionarios').replace(/\/$/, ''),
  funcionariosOrganograma: (process.env.FUNCIONARIOS_ORGANOGRAMA || 'APARECIDA').trim(),
  fulltrackBaseUrl: (process.env.FULLTRACK_BASE_URL || 'https://web-service2.ftdata.com.br').replace(/\/$/, ''),
  fulltrackUsername: process.env.FULLTRACK_USERNAME || '',
  fulltrackPassword: process.env.FULLTRACK_PASSWORD || '',
  fulltrackClientId: process.env.FULLTRACK_CLIENT_ID || '',
  fulltrackApiKey: process.env.FULLTRACK_API_KEY || '',
  fulltrackSecretKey: process.env.FULLTRACK_SECRET_KEY || '',
  orsUrl: (process.env.ORS_URL || 'https://api.heigit.org/openrouteservice').replace(/\/$/, ''),
  orsApiKey: (process.env.ORS_API_KEY || '').trim(),
};

function valorEnv(texto, chave) {
  const m = String(texto || '').match(new RegExp(`^${chave}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

export function recarregarFuncionarios() {
  if (!fs.existsSync(config.envPath)) return;
  const texto = fs.readFileSync(config.envPath, 'utf8');
  config.funcionariosApiToken = valorEnv(texto, 'FUNCIONARIOS_API_TOKEN');
  const url = valorEnv(texto, 'FUNCIONARIOS_API_URL');
  if (url) config.funcionariosApiUrl = url.replace(/\/$/, '');
  const org = valorEnv(texto, 'FUNCIONARIOS_ORGANOGRAMA');
  if (org) config.funcionariosOrganograma = org;
}
