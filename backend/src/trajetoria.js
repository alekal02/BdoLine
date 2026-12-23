import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { haversine } from './geo.js';

const pasta = path.join(config.rootDir, 'geo', 'trajetorias');
const cache = new Map();

function distSegmento(lat, lon, lat1, lon1, lat2, lon2) {
  const cos = Math.cos((lat * Math.PI) / 180);
  const x1 = (lon1 - lon) * 111320 * cos;
  const y1 = (lat1 - lat) * 110540;
  const x2 = (lon2 - lon) * 111320 * cos;
  const y2 = (lat2 - lat) * 110540;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (!(len2 > 0)) return Math.hypot(x1, y1);
  let t = ((-x1) * dx + (-y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x1 + t * dx, y1 + t * dy);
}

export function distPasso(lat, lon, passo) {
  const pts = passo?.p || [];
  if (!pts.length) return Infinity;
  if (pts.length === 1) return haversine(lat, lon, pts[0][0], pts[0][1]);
  let menor = Infinity;
  for (let i = 1; i < pts.length; i += 1) {
    menor = Math.min(menor, distSegmento(lat, lon, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  }
  return menor;
}

function arquivosDoCodigo(codigo) {
  const alvo = String(codigo || '').trim().toUpperCase();
  if (!alvo || !fs.existsSync(pasta)) return [];
  return fs.readdirSync(pasta)
    .filter((n) => n.toUpperCase().startsWith(`${alvo}-`) && n.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export function listarPartes(codigo) {
  return arquivosDoCodigo(codigo).map((nome) => {
    const m = nome.match(/-(\d+)\.json$/i);
    const dados = carregarTrajetoria(codigo, Number(m?.[1] || 1));
    return {
      parte: Number(m?.[1] || 1),
      nome: dados?.nome || '',
      codigo: dados?.cod || String(codigo).toUpperCase(),
    };
  }).filter((p) => p.nome || p.parte);
}

export function carregarTrajetoria(codigo, parte = 1) {
  const alvo = String(codigo || '').trim().toUpperCase();
  const n = Number(parte) || 1;
  const chave = `${alvo}-${n}`;
  if (cache.has(chave)) return cache.get(chave);
  const arquivo = path.join(pasta, `${alvo}-${n}.json`);
  if (!fs.existsSync(arquivo)) {
    cache.set(chave, null);
    return null;
  }
  const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  cache.set(chave, dados);
  return dados;
}

export function pontoInicioTrajetoria(codigo, parte = 1) {
  const dados = carregarTrajetoria(codigo, parte);
  const p = dados?.passos?.[0]?.p?.[0];
  if (!p) return null;
  return { lat: p[0], lon: p[1] };
}

function metrosColeta(passos, feitos) {
  let total = 0;
  let falta = 0;
  let feito = 0;
  passos.forEach((passo, i) => {
    if (passo.c !== 1) return;
    const m = Number(passo.m) || 0;
    total += m;
    if (feitos.has(i)) feito += m;
    else falta += m;
  });
  if (!total) {
    passos.forEach((passo, i) => {
      const m = Number(passo.m) || 0;
      total += m;
      if (feitos.has(i)) feito += m;
      else falta += m;
    });
  }
  return { total, falta, feito };
}

export function resumoAvanco(traj, feitosLista, passo = null) {
  const passos = traj?.passos || [];
  const feitos = new Set(feitosLista || []);
  const { total, falta, feito } = metrosColeta(passos, feitos);
  let i = passo;
  if (i == null) {
    i = 0;
    while (i < passos.length && feitos.has(i)) i += 1;
  }
  const atual = passos[i] || null;
  let j = i;
  while (j + 1 < passos.length && passos[j + 1]?.n === atual?.n) j += 1;
  return {
    feitos: [...feitos].sort((a, b) => a - b),
    passo: i,
    percentual: total ? Math.floor((feito / total) * 100) : 0,
    km_faltam: Math.round((falta / 1000) * 10) / 10,
    km_feitos: Math.round((feito / 1000) * 10) / 10,
    rua_atual: atual?.n || '',
    proxima_rua: passos[j + 1]?.n || atual?.n || '',
    coleta_atual: atual ? atual.c === 1 : false,
  };
}

const PERTO_M = 25;
const AMOSTRA_M = 20;
const RUMO_MAX = 40;
const COBERTO = 0.6;
const GRADE = 60;

function plano(lat, lon) {
  return [lon * 111320 * 0.9571, lat * 110540];
}

function rumo(a, b) {
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}

function difRumo(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/** Pontos a cada 20 m de cada passo, numa grade, para comparar com o rastro sem varrer a rota toda. */
function indiceDe(traj) {
  if (traj._indice) return traj._indice;
  const grade = new Map();
  const totais = [];
  (traj.passos || []).forEach((passo, i) => {
    const pts = (passo.p || []).map((p) => plano(p[0], p[1]));
    let n = 0;
    for (let k = 1; k < pts.length; k += 1) {
      const a = pts[k - 1];
      const b = pts[k];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(len > 0)) continue;
      const r = rumo(a, b);
      const partes = Math.max(1, Math.round(len / AMOSTRA_M));
      for (let q = 0; q < partes; q += 1) {
        const f = (q + 0.5) / partes;
        const x = a[0] + (b[0] - a[0]) * f;
        const y = a[1] + (b[1] - a[1]) * f;
        const chave = `${Math.floor(x / GRADE)}:${Math.floor(y / GRADE)}`;
        if (!grade.has(chave)) grade.set(chave, []);
        grade.get(chave).push({ i, id: `${i}:${n}`, x, y, r });
        n += 1;
      }
    }
    totais[i] = n;
  });
  Object.defineProperty(traj, '_indice', { value: { grade, totais }, enumerable: false });
  return traj._indice;
}

function vizinhos(grade, x, y) {
  const cx = Math.floor(x / GRADE);
  const cy = Math.floor(y / GRADE);
  const saida = [];
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) saida.push(...(grade.get(`${cx + dx}:${cy + dy}`) || []));
  }
  return saida;
}

/** Rastro do caminhão com rumo. Liga pulsos vizinhos; buraco de sinal não vira rua feita. */
function rastroDe(pulsos) {
  const rastro = [];
  let ant = null;
  for (const pulso of pulsos || []) {
    const lat = Number(pulso.lat);
    const lon = Number(pulso.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const pt = plano(lat, lon);
    const em = Date.parse(pulso.em) || 0;
    if (ant) {
      const len = Math.hypot(pt[0] - ant.pt[0], pt[1] - ant.pt[1]);
      if (len < 6) continue;
      if (len <= 300 && em - ant.em <= 60000) {
        const r = rumo(ant.pt, pt);
        const partes = Math.max(1, Math.ceil(len / 10));
        for (let q = 1; q <= partes; q += 1) {
          const f = q / partes;
          rastro.push({ x: ant.pt[0] + (pt[0] - ant.pt[0]) * f, y: ant.pt[1] + (pt[1] - ant.pt[1]) * f, r });
        }
      }
    }
    ant = { pt, em };
  }
  return rastro;
}

/** Passo feito: o caminhão percorreu pelo menos 60% da rua, no rumo dela. Cruzar a esquina não conta. */
export function avancarTrajetoria(traj, pulsos, feitosAnteriores = []) {
  const { grade, totais } = indiceDe(traj);
  const feitos = new Set((feitosAnteriores || []).map(Number).filter((n) => n >= 0));
  const vistos = new Set();
  const conta = new Map();
  for (const t of rastroDe(pulsos)) {
    for (const a of vizinhos(grade, t.x, t.y)) {
      if (vistos.has(a.id) || Math.hypot(a.x - t.x, a.y - t.y) > PERTO_M) continue;
      const d = difRumo(a.r, t.r);
      if (Math.min(d, 180 - d) > RUMO_MAX) continue;
      vistos.add(a.id);
      conta.set(a.i, (conta.get(a.i) || 0) + 1);
    }
  }
  for (const [i, n] of conta) if (n >= totais[i] * COBERTO) feitos.add(i);
  return [...feitos].sort((a, b) => a - b);
}

/** Em que passo o caminhão está: rua pendente no rumo dele; senão, a próxima pendente depois da última feita. */
export function passoAtual(traj, pulsos, feitosLista) {
  const passos = traj?.passos || [];
  const feitos = new Set(feitosLista || []);
  const { grade } = indiceDe(traj);
  const fim = rastroDe((pulsos || []).slice(-30)).at(-1);
  let base = -1;
  if (fim) {
    let melhor = Infinity;
    for (const a of vizinhos(grade, fim.x, fim.y)) {
      const m = Math.hypot(a.x - fim.x, a.y - fim.y);
      if (m > PERTO_M || difRumo(a.r, fim.r) > RUMO_MAX) continue;
      const nota = m + (feitos.has(a.i) ? 100 : 0);
      if (nota < melhor) {
        melhor = nota;
        base = a.i;
      }
    }
  }
  if (base >= 0 && !feitos.has(base)) return base;
  const pendente = (de, ate) => {
    for (let i = de; i < ate; i += 1) if (passos[i].c === 1 && !feitos.has(i)) return i;
    return -1;
  };
  let alvo = pendente(base + 1, passos.length);
  if (alvo < 0) alvo = pendente(0, Math.max(0, base + 1));
  if (alvo < 0) return passos.length;
  while (alvo - 1 > base && passos[alvo - 1].c !== 1) alvo -= 1;
  return alvo;
}

export function aplicarAvancoNoPayload(payload, pulsos) {
  const p = payload || {};
  const viagem = (p.viagens || [])[Math.max(0, (p.viagens || []).length - 1)] || {};
  const codigo = String(viagem.rota_mapa || p.rota_mapa || '').trim().toUpperCase();
  if (!codigo) return p;
  const partes = listarPartes(codigo);
  if (!partes.length) {
    p.trajetoria = { ...(p.trajetoria || {}), codigo, disponivel: false };
    return p;
  }
  const parte = Number(p.trajetoria?.parte || viagem.trajetoria_parte || 1) || 1;
  const traj = carregarTrajetoria(codigo, parte) || carregarTrajetoria(codigo, partes[0].parte);
  if (!traj) {
    p.trajetoria = { ...(p.trajetoria || {}), codigo, disponivel: false };
    return p;
  }
  const anteriores = p.trajetoria?.codigo === codigo && Number(p.trajetoria?.parte) === Number(parte)
    ? (p.trajetoria.feitos || [])
    : [];
  const feitos = avancarTrajetoria(traj, pulsos, anteriores);
  const resumo = resumoAvanco(traj, feitos, passoAtual(traj, pulsos, feitos));
  p.trajetoria = {
    codigo,
    parte: Number(parte) || partes[0].parte,
    nome: traj.nome || '',
    disponivel: true,
    parte_escolhida: Boolean(p.trajetoria?.parte_escolhida),
    feitos: resumo.feitos,
    passo: resumo.passo,
    percentual: resumo.percentual,
    km_faltam: resumo.km_faltam,
    proxima_rua: resumo.proxima_rua,
    rua_atual: resumo.rua_atual,
    atualizado_em: pulsos?.at(-1)?.em || p.trajetoria?.atualizado_em || '',
  };
  return p;
}
