import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { config } from './src/config.js';
import { initDb } from './src/db.js';
import { exigirAuth } from './src/auth.js';
import api from './src/routes.js';
import { isoBrt } from './src/tempo.js';
import { sincronizarFuncionarios, ultimaSync } from './src/funcionarios.js';
import { iniciarAcompanhamento } from './src/acompanhamento.js';

async function talvezSincronizar() {
  const ultima = await ultimaSync();
  if (ultima?.ok && ultima.em && ultima.em.slice(0, 10) === isoBrt().slice(0, 10)) return;
  const resultado = await sincronizarFuncionarios();
  if (!resultado.ok) console.log('[funcionarios]', resultado.erro);
  else console.log(`[funcionarios] ${resultado.total} colaboradores em ${resultado.organograma}`);
}

async function main() {
  await initDb();
  const app = express();
  app.use(cors({
    origin(origin, cb) {
      if (!origin || config.nodeEnv !== 'production') return cb(null, true);
      const normal = origin.replace(/\/$/, '');
      if (config.corsOrigins.includes(normal)) return cb(null, true);
      return cb(null, false);
    },
  }));
  app.use(express.json({ limit: '12mb' }));
  app.use('/uploads', exigirAuth, express.static(config.uploadsDir));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      servico: 'bdoline',
      servidor: new Date().toISOString(),
      brasilia: isoBrt(),
    });
  });

  app.use('/api', api);

  const dist = path.join(config.projetoDir, 'frontend', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    console.error(err.message || err);
    res.status(500).json({ erro: err.message || 'Erro interno' });
  });

  let tentativa = 0;
  const abrir = () => {
    const server = app.listen(config.port, config.host, () => {
      console.log(`BDOLine API em http://localhost:${config.port}/api`);
      console.log(`[relogio] servidor ${new Date().toISOString()} | Brasília ${isoBrt()}`);
    });
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && tentativa < 20) {
        tentativa += 1;
        setTimeout(abrir, 300);
        return;
      }
      console.error(err);
      process.exit(1);
    });
  };
  abrir();
  talvezSincronizar().catch((err) => console.error('[funcionarios]', err.message));
  iniciarAcompanhamento();
  setInterval(() => {
    sincronizarFuncionarios().catch((err) => console.error('[funcionarios]', err.message));
  }, 24 * 60 * 60 * 1000);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
