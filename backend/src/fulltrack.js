import { config } from './config.js';
import { fmtPlaca, normPlaca } from './geo.js';

async function pedir(method, url, { headers, body, timeout = 90000 } = {}) {
  const res = await fetch(url, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 400 && text.includes('No data were found!')) return { vazio: true, data: [] };
    throw new Error(`Fulltrack ${res.status}: ${text.slice(0, 180)}`);
  }
  return text ? JSON.parse(text) : {};
}

export function fulltrackParaBrt(ts) {
  const bruto = String(ts || '').trim().replace('T', ' ').replace(/Z/gi, '').replace('+00:00', '').trim();
  let m = bruto.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m) {
    const br = bruto.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/);
    if (br) m = [br[0], br[3], br[2], br[1], br[4], br[5], br[6]];
  }
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const brt = new Date(utc - 3 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${brt.getUTCFullYear()}-${p(brt.getUTCMonth() + 1)}-${p(brt.getUTCDate())}T${p(brt.getUTCHours())}:${p(brt.getUTCMinutes())}:${p(brt.getUTCSeconds())}`;
}

function unixBrt(iso) {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) throw new Error('Horário inválido');
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 3, +m[5], +m[6]) / 1000);
}

function numeroOuNulo(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function kmDeEvento(ev) {
  for (const chave of ['ras_eve_hodometro', 'ras_eve_odometro', 'hodometro', 'odometro', 'km']) {
    const n = numeroOuNulo(ev?.[chave]);
    if (n !== null && n > 0) return n;
  }
  return null;
}

export function horimetroDeEvento(ev) {
  for (const chave of ['ras_eve_horimetro', 'horimetro', 'hourmeter']) {
    const n = numeroOuNulo(ev?.[chave]);
    if (n !== null && n > 0) return n;
  }
  return null;
}

export async function loginFulltrack() {
  if (!config.fulltrackUsername || !config.fulltrackPassword) {
    throw new Error('Credenciais do rastreio ausentes em env/.env');
  }
  const corpo = await pedir('POST', `${config.fulltrackBaseUrl}/auth/login`, {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      username: config.fulltrackUsername,
      password: config.fulltrackPassword,
      client_id: config.fulltrackClientId,
      api_key: config.fulltrackApiKey,
      secret_key: config.fulltrackSecretKey,
    }),
    timeout: 30000,
  });
  if (!corpo.access_token) throw new Error('Fulltrack login sem access_token');
  return corpo.access_token;
}

export async function listarEventosAtuais(token) {
  const corpo = await pedir('GET', `${config.fulltrackBaseUrl}/events/all`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  const data = Array.isArray(corpo?.data) ? corpo.data : [];
  return data.filter((item) => item && typeof item === 'object');
}

export async function listarVeiculos(token) {
  const corpo = await pedir('GET', `${config.fulltrackBaseUrl}/vehicles/all`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  const data = Array.isArray(corpo?.data) ? corpo.data : [];
  return data.filter((item) => item && typeof item === 'object');
}

export async function historicoVeiculo(token, vehicleId, inicioIso, fimIso, timeout = 180000) {
  const path = `/events/interval/id/${vehicleId}/begin/${unixBrt(inicioIso)}/end/${unixBrt(fimIso)}`;
  const corpo = await pedir('GET', config.fulltrackBaseUrl + path, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    timeout,
  });
  if (corpo.vazio) return [];
  const data = Array.isArray(corpo?.data) ? corpo.data : [];
  const pontos = [];
  const vistos = new Set();
  for (const ev of data) {
    const lat = Number(ev.ras_eve_latitude);
    const lon = Number(ev.ras_eve_longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) < 0.5 || Math.abs(lon) < 0.5) continue;
    const em = fulltrackParaBrt(ev.ras_eve_data_gps || ev.ras_eve_data_enviado);
    if (!em) continue;
    const chave = `${em}|${lat.toFixed(6)}|${lon.toFixed(6)}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const vel = Number(ev.ras_eve_velocidade);
    const ign = Number(ev.ras_eve_ignicao);
    pontos.push({
      em,
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      vel: Number.isFinite(vel) ? vel : null,
      ign: Number.isFinite(ign) ? (ign ? 1 : 0) : null,
      km: kmDeEvento(ev),
      horimetro: horimetroDeEvento(ev),
    });
  }
  pontos.sort((a, b) => (a.em < b.em ? -1 : 1));
  return pontos;
}

export function pulsoDeEvento(ev) {
  const lat = Number(ev?.ras_eve_latitude ?? ev?.latitude);
  const lon = Number(ev?.ras_eve_longitude ?? ev?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) < 0.5 || Math.abs(lon) < 0.5) return null;
  const em = fulltrackParaBrt(ev.ras_eve_data_gps || ev.ras_eve_data_enviado || ev.data_gps);
  if (!em) return null;
  const vel = Number(ev.ras_eve_velocidade);
  const ign = Number(ev.ras_eve_ignicao);
  return {
    fulltrackId: String(ev.ras_vei_id || ev.vehicle_id || ''),
    placa: fmtPlaca(ev.ras_vei_placa || ev.placa || ''),
    em,
    lat: Math.round(lat * 1e6) / 1e6,
    lon: Math.round(lon * 1e6) / 1e6,
    vel: Number.isFinite(vel) ? vel : null,
    ign: Number.isFinite(ign) ? (ign ? 1 : 0) : null,
    km: kmDeEvento(ev),
    horimetro: horimetroDeEvento(ev),
  };
}

export function acharVeiculo(veiculos, placa) {
  const alvo = normPlaca(placa);
  return veiculos.find((item) => normPlaca(item.ras_vei_placa) === alvo) || null;
}

let tokenCache = { valor: '', em: 0 };

export async function tokenFulltrack() {
  if (tokenCache.valor && Date.now() - tokenCache.em < 20 * 60 * 1000) return tokenCache.valor;
  const valor = await loginFulltrack();
  tokenCache = { valor, em: Date.now() };
  return valor;
}
