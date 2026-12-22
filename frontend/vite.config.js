import { defineConfig } from 'vite';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

function arquivosDist(dist) {
  const arquivos = [];
  const walk = (dir, base = '') => {
    for (const nome of fs.readdirSync(dir)) {
      const full = path.join(dir, nome);
      const rel = `${base}/${nome}`.replace(/\\/g, '/');
      if (fs.statSync(full).isDirectory()) walk(full, rel);
      else arquivos.push(rel.startsWith('/') ? rel : rel);
    }
  };
  walk(dist);
  return arquivos;
}

function precachePlugin() {
  return {
    name: 'bdoline-precache',
    closeBundle() {
      const dist = path.resolve('dist');
      if (!fs.existsSync(dist)) return;
      const arquivos = arquivosDist(dist).filter((a) => a !== '/precache.json' && a !== '/sw.js');
      const hash = crypto.createHash('sha1');
      for (const rel of arquivos.sort()) {
        hash.update(rel);
        hash.update(fs.readFileSync(path.join(dist, rel.replace(/^\//, ''))));
      }
      const versao = `bdoline-${hash.digest('hex').slice(0, 12)}`;
      const swPath = path.join(dist, 'sw.js');
      if (fs.existsSync(swPath)) {
        fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replaceAll('__CACHE_VERSION__', versao));
      }
      const lista = ['/', ...arquivosDist(dist).filter((a) => a !== '/' && a !== '/precache.json')];
      fs.writeFileSync(path.join(dist, 'precache.json'), JSON.stringify(lista, null, 2));
    },
  };
}

export default defineConfig({
  plugins: [precachePlugin()],
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3010', changeOrigin: true },
      '/uploads': { target: 'http://localhost:3010', changeOrigin: true },
    },
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3010', changeOrigin: true },
      '/uploads': { target: 'http://localhost:3010', changeOrigin: true },
    },
  },
});
