import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { geoContem } from './geo.js';

let cache = null;
let porCodigo = null;

function arquivoRotas() {
  const versionado = path.join(config.rootDir, 'geo', 'rotas-aparecida.json');
  if (fs.existsSync(versionado)) return versionado;
  return path.join(config.rootDir, 'data', 'rotas-aparecida.json');
}

export function carregarRotas() {
  if (cache) return cache;
  const arquivo = arquivoRotas();
  cache = fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, 'utf8')) : [];
  return cache;
}

function poligonosDe(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates || [];
  return [];
}

function indiceRotas() {
  if (porCodigo) return porCodigo;
  porCodigo = new Map();
  for (const rota of carregarRotas()) {
    const codigo = String(rota.codigo || '').trim().toUpperCase();
    if (!codigo) continue;
    const atual = porCodigo.get(codigo) || {
      codigo,
      nome: rota.nome || '',
      completo: rota.completo || '',
      geometry: { type: 'MultiPolygon', coordinates: [] },
    };
    atual.geometry.coordinates.push(...poligonosDe(rota.geometry));
    if (!atual.nome && rota.nome) atual.nome = rota.nome;
    porCodigo.set(codigo, atual);
  }
  return porCodigo;
}

export function acharRotaMapa(codigo) {
  const alvo = String(codigo || '').trim().toUpperCase();
  if (!alvo) return null;
  return indiceRotas().get(alvo) || null;
}

export function rotaContem(rota, lat, lon) {
  if (!rota?.geometry) return false;
  return geoContem(rota.geometry, lon, lat);
}

export function rotaDoPonto(lat, lon) {
  for (const rota of indiceRotas().values()) {
    if (rotaContem(rota, lat, lon)) return rota;
  }
  return null;
}

export function listarRotasPublicas() {
  return [...indiceRotas().values()].map((r) => ({ codigo: r.codigo, nome: r.nome, completo: r.completo }));
}

export function quantidadePoligonos(codigo) {
  return acharRotaMapa(codigo)?.geometry?.coordinates?.length || 0;
}
