import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { haversine } from './geo.js';
import { acharRotaMapa } from './rotas.js';
import { pontoInicioTrajetoria } from './trajetoria.js';

const cacheCaminho = new Map();
const ultimoCalculo = new Map();

function lerCercas() {
  const arq = path.join(config.rootDir, 'geo', 'cercas.json');
  return fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : [];
}

function lerInicios() {
  const arq = path.join(config.rootDir, 'geo', 'inicio-rotas.json');
  if (!fs.existsSync(arq)) return {};
  try {
    return JSON.parse(fs.readFileSync(arq, 'utf8')) || {};
  } catch {
    return {};
  }
}

function centroAnel(anel) {
  if (!anel?.length) return null;
  let lat = 0;
  let lon = 0;
  let n = 0;
  for (const p of anel) {
    if (!p) continue;
    lon += Number(p[0]);
    lat += Number(p[1]);
    n += 1;
  }
  return n ? { lat: lat / n, lon: lon / n } : null;
}

function centroGeom(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return centroAnel(geom.coordinates?.[0]);
  if (geom.type === 'MultiPolygon') return centroAnel(geom.coordinates?.[0]?.[0]);
  return null;
}

function centroCerca(cerca) {
  if (!cerca) return null;
  if (cerca.modo === 'circulo') {
    return { lat: Number(cerca.centro_lat), lon: Number(cerca.centro_lon) };
  }
  const geom = typeof cerca.poligono === 'string' ? JSON.parse(cerca.poligono) : cerca.poligono;
  return centroGeom(geom);
}

function pontoDentroRota(codigo) {
  const rota = acharRotaMapa(codigo);
  const geom = rota?.geometry;
  const poly = geom?.coordinates?.[0];
  const anel = poly?.[0] || [];
  if (anel.length) {
    const c = centroAnel(anel);
    if (c) return c;
  }
  return null;
}

export function destinoDoCaminho({ etapa, rota, parte, origem }) {
  const codigo = String(rota || '').trim().toUpperCase();
  if (etapa === 'Indo para o aterro') {
    const aterro = lerCercas().find((c) => c.tipo === 'aterro');
    const dest = centroCerca(aterro);
    return dest ? { ...dest, tipo: 'aterro', aproximado: false, rotulo: 'Aterro' } : null;
  }
  if (etapa === 'Voltando para a base') {
    const bases = lerCercas().filter((c) => c.tipo === 'base');
    let melhor = null;
    let dist = Infinity;
    for (const cerca of bases) {
      const c = centroCerca(cerca);
      if (!c) continue;
      const d = origem ? haversine(origem.lat, origem.lon, c.lat, c.lon) : 0;
      if (d < dist) {
        dist = d;
        melhor = c;
      }
    }
    return melhor ? { ...melhor, tipo: 'base', aproximado: false, rotulo: 'Base' } : null;
  }
  const inicios = lerInicios();
  const chaveParte = `${codigo}-${Number(parte) || 1}`;
  const fixo = inicios[chaveParte] || inicios[codigo];
  if (fixo?.lat != null && fixo?.lon != null) {
    return { lat: Number(fixo.lat), lon: Number(fixo.lon), tipo: 'rota', aproximado: false, rotulo: codigo };
  }
  const traj = pontoInicioTrajetoria(codigo, parte || 1);
  if (traj) return { ...traj, tipo: 'rota', aproximado: false, rotulo: codigo };
  const aprox = pontoDentroRota(codigo);
  return aprox ? { ...aprox, tipo: 'rota', aproximado: true, rotulo: codigo } : null;
}

export function origemDoCaminho({ etapa, origem }) {
  if (etapa === 'Na garagem') {
    const bases = lerCercas().filter((c) => c.tipo === 'base');
    const compact = bases.find((c) => /compact/i.test(c.nome || '')) || bases[0];
    const c = centroCerca(compact);
    if (c) return c;
  }
  if (origem?.lat != null && origem?.lon != null) {
    return { lat: Number(origem.lat), lon: Number(origem.lon) };
  }
  return null;
}

function wazeUrl(dest) {
  if (!dest) return '';
  return `https://waze.com/ul?ll=${dest.lat}%2C${dest.lon}&navigate=yes`;
}

function distLinha(lat, lon, linha) {
  if (!linha?.length) return Infinity;
  let menor = Infinity;
  for (let i = 0; i < linha.length; i += 1) {
    const p = linha[i];
    menor = Math.min(menor, haversine(lat, lon, p[1], p[0]));
    if (i) {
      const a = linha[i - 1];
      const cos = Math.cos((lat * Math.PI) / 180);
      const x1 = (a[0] - lon) * 111320 * cos;
      const y1 = (a[1] - lat) * 110540;
      const x2 = (p[0] - lon) * 111320 * cos;
      const y2 = (p[1] - lat) * 110540;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? ((-x1) * dx + (-y1) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      menor = Math.min(menor, Math.hypot(x1 + t * dx, y1 + t * dy));
    }
  }
  return menor;
}

async function calcularOrs(origem, destino) {
  const chave = config.orsApiKey;
  if (!chave) return { sem_chave: true };
  const url = `${config.orsUrl}/v2/directions/driving-hgv/geojson`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: chave,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      coordinates: [
        [origem.lon, origem.lat],
        [destino.lon, destino.lat],
      ],
    }),
  });
  if (!res.ok) throw new Error('ors');
  const data = await res.json();
  const feat = data?.features?.[0];
  const coords = feat?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) throw new Error('ors');
  const props = feat.properties?.summary || {};
  return {
    linha: coords,
    distancia_m: Math.round(Number(props.distance) || 0),
    duracao_s: Math.round(Number(props.duration) || 0),
  };
}

export async function caminhoAteDestino({ placa, etapa, rota, parte, origem, agora }) {
  const dest = destinoDoCaminho({ etapa, rota, parte, origem });
  const orig = origemDoCaminho({ etapa, origem });
  const waze = wazeUrl(dest);
  const chave = String(placa || '').toUpperCase();
  const guardado = cacheCaminho.get(chave) || null;
  const base = {
    destino: dest,
    origem: orig,
    waze,
    aproximado: Boolean(dest?.aproximado),
    aviso: dest?.aproximado ? 'ponto aproximado' : '',
    linha: null,
    distancia_m: null,
    duracao_s: null,
    chegada_prevista: null,
    guardado_em: guardado?.em || null,
    sem_chave: !config.orsApiKey,
    sem_caminho: true,
  };
  if (!dest) return base;
  if (!config.orsApiKey) {
    if (guardado?.linha) {
      return {
        ...base,
        linha: guardado.linha,
        distancia_m: guardado.distancia_m,
        duracao_s: guardado.duracao_s,
        chegada_prevista: guardado.chegada_prevista,
        guardado_em: guardado.em,
        sem_caminho: false,
      };
    }
    return base;
  }
  if (!orig) {
    if (guardado?.linha) {
      return { ...base, ...guardado, destino: dest, waze, sem_caminho: false, origem: orig };
    }
    return base;
  }

  const agoraMs = Date.now();
  const ultimo = ultimoCalculo.get(chave) || 0;
  const saiu = orig && guardado?.linha ? distLinha(orig.lat, orig.lon, guardado.linha) > 150 : true;
  const podeRecalc = saiu && agoraMs - ultimo >= 60000;
  if (guardado?.linha && !podeRecalc) {
    return {
      ...base,
      linha: guardado.linha,
      distancia_m: guardado.distancia_m,
      duracao_s: guardado.duracao_s,
      chegada_prevista: guardado.chegada_prevista,
      guardado_em: guardado.em,
      sem_caminho: false,
    };
  }

  try {
    ultimoCalculo.set(chave, agoraMs);
    const calc = await calcularOrs(orig, dest);
    if (calc.sem_chave) return base;
    const em = agora || new Date().toISOString();
    let chegada = null;
    if (calc.duracao_s) {
      const d = new Date(Date.now() + calc.duracao_s * 1000);
      const brt = new Date(d.getTime() - 3 * 60 * 60 * 1000);
      chegada = `${String(brt.getUTCHours()).padStart(2, '0')}:${String(brt.getUTCMinutes()).padStart(2, '0')}`;
    }
    const item = {
      linha: calc.linha,
      distancia_m: calc.distancia_m,
      duracao_s: calc.duracao_s,
      chegada_prevista: chegada,
      em,
    };
    cacheCaminho.set(chave, item);
    return { ...base, ...item, guardado_em: em, sem_caminho: false, sem_chave: false };
  } catch {
    if (guardado?.linha) {
      return {
        ...base,
        linha: guardado.linha,
        distancia_m: guardado.distancia_m,
        duracao_s: guardado.duracao_s,
        chegada_prevista: guardado.chegada_prevista,
        guardado_em: guardado.em,
        sem_caminho: false,
      };
    }
    return base;
  }
}

export function limparCacheCaminho() {
  cacheCaminho.clear();
  ultimoCalculo.clear();
}
