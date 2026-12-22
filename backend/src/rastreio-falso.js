import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { normPlaca } from './geo.js';

export function caminhoRelogioFalso() {
  return path.join(config.rootDir, 'data', 'relogio-falso.json');
}

export function lerRelogioFalso() {
  if (config.nodeEnv === 'production') return null;
  const arq = caminhoRelogioFalso();
  if (!fs.existsSync(arq)) return null;
  try {
    const dados = JSON.parse(fs.readFileSync(arq, 'utf8'));
    return dados?.ativo ? dados : null;
  } catch {
    return null;
  }
}

export function pulsosFalsos(placa, inicioIso, fimIso) {
  const relogio = lerRelogioFalso();
  if (!relogio) return null;
  if (relogio.offline) {
    const err = new Error('sem dado');
    err.apiFora = true;
    throw err;
  }
  const alvo = normPlaca(placa);
  if (relogio.placa && normPlaca(relogio.placa) !== alvo) return [];
  let pulsos = [];
  if (Array.isArray(relogio.pulsos) && relogio.pulsos.length) {
    pulsos = relogio.pulsos;
  } else if (relogio.arquivo) {
    const arq = path.join(config.rootDir, 'data', relogio.arquivo);
    if (fs.existsSync(arq)) pulsos = JSON.parse(fs.readFileSync(arq, 'utf8'));
  } else if (relogio.dia) {
    const arq = path.join(config.rootDir, 'data', `replay-${alvo}-${relogio.dia}.json`);
    if (fs.existsSync(arq)) pulsos = JSON.parse(fs.readFileSync(arq, 'utf8'));
  }
  const ate = relogio.ate || fimIso;
  return (pulsos || []).filter((p) => {
    if (inicioIso && p.em < inicioIso) return false;
    if (fimIso && p.em > fimIso) return false;
    if (ate && p.em > ate) return false;
    return true;
  });
}
