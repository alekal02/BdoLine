import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { initDb, get, run, all } from '../src/db.js';
import { acharRotaMapa, rotaContem } from '../src/rotas.js';
import { analisarPulsos } from '../src/rastreio.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const relogioArq = path.join(raiz, 'data', 'relogio-falso.json');
const API = 'http://localhost:3010/api';
const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}
function hhmm(iso) {
  return iso ? String(iso).slice(11, 16) : '';
}
function campo(motorista = '', origem = 'motorista') {
  return { rastreio: null, motorista, origem, registrado_em: '' };
}
function gravarRelogio(dados) {
  fs.writeFileSync(relogioArq, JSON.stringify(dados));
}
function limparRelogio() {
  if (fs.existsSync(relogioArq)) fs.unlinkSync(relogioArq);
}

async function api(caminho, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${caminho}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.erro || `HTTP ${res.status}`);
  return data;
}

function pontoNaRota(codigo) {
  const rota = acharRotaMapa(codigo);
  const polys = rota?.geometry?.coordinates || [];
  for (const poly of polys) {
    const anel = poly[0] || [];
    for (let i = 0; i < anel.length; i += 1) {
      const a = anel[i];
      const b = anel[(i + 1) % anel.length];
      const lat = (a[1] + b[1]) / 2;
      const lon = (a[0] + b[0]) / 2;
      if (rotaContem(rota, lat, lon)) return { lat, lon };
      if (rotaContem(rota, a[1], a[0])) return { lat: a[1], lon: a[0] };
    }
  }
  throw new Error(`sem ponto na rota ${codigo}`);
}

function pulso(em, lat, lon, km, vel = 20) {
  return { em, lat, lon, vel, ign: 1, km: Math.round(km * 1000), horimetro: null };
}

function isoMais(base, min) {
  const [h, m] = base.split(':').map(Number);
  const tot = h * 60 + m + min;
  const hh = String(Math.floor(tot / 60)).padStart(2, '0');
  const mm = String(tot % 60).padStart(2, '0');
  return `${hh}:${mm}:00`;
}

function faixa(dia, horaIni, minutos, lat, lon, km0, dkm = 0) {
  const out = [];
  for (let i = 0; i <= minutos * 6; i += 1) {
    const seg = i * 10;
    const tot = Number(horaIni.slice(0, 2)) * 3600 + Number(horaIni.slice(3, 5)) * 60 + seg;
    const hh = String(Math.floor(tot / 3600)).padStart(2, '0');
    const mm = String(Math.floor((tot % 3600) / 60)).padStart(2, '0');
    const ss = String(tot % 60).padStart(2, '0');
    const km = km0 + (dkm * i) / Math.max(1, minutos * 6);
    out.push(pulso(`${dia}T${hh}:${mm}:${ss}`, lat + (i % 3) * 0.00005, lon + (i % 2) * 0.00005, km, 18));
  }
  return out;
}

function pulsosDuasViagensMesmaRota() {
  const dia = '2026-12-17';
  const base = { lat: -16.7692, lon: -49.2399 };
  const aterro = { lat: -16.7902, lon: -49.1942 };
  const rota = pontoNaRota('33BD');
  const pulsos = [];
  let km = 1000;
  const add = (hora, min, p, dkm) => {
    pulsos.push(...faixa(dia, hora, min, p.lat, p.lon, km, dkm));
    km += dkm;
  };
  add('07:00', 8, base, 0);
  add('07:10', 8, { lat: (base.lat + rota.lat) / 2, lon: (base.lon + rota.lon) / 2 }, 4);
  add('07:20', 20, rota, 3);
  add('07:42', 8, { lat: (rota.lat + aterro.lat) / 2, lon: (rota.lon + aterro.lon) / 2 }, 4);
  add('07:52', 8, aterro, 0.2);
  add('08:02', 8, { lat: (aterro.lat + rota.lat) / 2, lon: (aterro.lon + rota.lon) / 2 }, 4);
  add('08:12', 20, rota, 3);
  add('08:34', 8, { lat: (rota.lat + aterro.lat) / 2, lon: (rota.lon + aterro.lon) / 2 }, 4);
  add('08:44', 8, aterro, 0.2);
  add('08:54', 10, { lat: (aterro.lat + base.lat) / 2, lon: (aterro.lon + base.lon) / 2 }, 5);
  add('09:06', 10, base, 0);
  return pulsos;
}

function payloadBase(dia, rota, coletorId) {
  return {
    ativo: 'CCL-017',
    placa: 'SDK8H37',
    roteiro: rota,
    rota_mapa: rota,
    data: dia,
    turno: 'manha',
    motorista_matricula: '999001',
    motorista_nome: 'MOTORISTA TESTE',
    coletores: coletorId ? [coletorId] : [],
    equipe_confirmada: true,
    saida: { hora: campo(''), km: campo('83232'), horimetro: campo('10154') },
    viagens: [{
      rota_mapa: rota,
      destino: '',
      setor: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
      aterro: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
      ticket: {
        numero: '', placa: 'SDK8H37', motorista: 'MOTORISTA TESTE', operador: '', produto: 'RSD',
        peso_entrada: '', peso_saida: '', peso_liquido: '', entrada_em: '', saida_em: '', foto: FOTO,
      },
      rotas: [],
    }],
    chegada: { hora: campo(''), km: campo(''), horimetro: campo('') },
    concluido: true,
    assinatura_motorista: FOTO,
  };
}

function aplicarTempos(payload, analise) {
  const marca = (c, sug) => {
    if (!c || !sug?.valor) return;
    c.rastreio = sug.valor;
    c.motorista = sug.valor;
    c.origem = sug.origem || 'rastreio';
  };
  marca(payload.saida.hora, analise.saida_base);
  marca(payload.chegada.hora, analise.retorno_base);
  const painel = 83232;
  if (analise.km_rodado?.valor != null) {
    payload.chegada.km = { rastreio: painel + Number(analise.km_rodado.valor), motorista: String(painel + Number(analise.km_rodado.valor)), origem: 'calculado' };
    payload.km_rodado_rastreio = analise.km_rodado.valor;
  }
  (analise.viagens || []).forEach((vg, i) => {
    if (!payload.viagens[i]) {
      payload.viagens[i] = payloadBase(payload.data, vg.rota_mapa || payload.rota_mapa).viagens[0];
    }
    const viagem = payload.viagens[i];
    viagem.rota_mapa = viagem.rota_mapa || vg.rota_mapa || payload.rota_mapa;
    if (vg.setor) {
      marca(viagem.setor.chegada_hora, vg.setor.entrada);
      marca(viagem.setor.saida_hora, vg.setor.saida);
    }
    if (vg.aterro) {
      marca(viagem.aterro.chegada_hora, vg.aterro.entrada);
      marca(viagem.aterro.saida_hora, vg.aterro.saida);
    }
    viagem.rotas = (vg.rotas || []).map((r) => ({
      codigo: r.codigo,
      chegada_hora: { rastreio: r.entrada?.valor || null, motorista: r.entrada?.valor || '', origem: 'rastreio' },
      saida_hora: { rastreio: r.saida?.valor || null, motorista: r.saida?.valor || '', origem: 'rastreio' },
    }));
    if (vg.aterro?.entrada?.valor) {
      viagem.ticket.numero = viagem.ticket.numero || String(900000 + i);
      viagem.ticket.peso_entrada = viagem.ticket.peso_entrada || '19290';
      viagem.ticket.peso_saida = viagem.ticket.peso_saida || '11050';
      viagem.ticket.peso_liquido = '8240';
      viagem.ticket.entrada_em = vg.aterro.entrada.valor;
      viagem.ticket.saida_em = vg.aterro.saida?.valor || '';
      viagem.ticket.foto = FOTO;
      viagem.ticket.operador = '';
      viagem.destino = i < analise.viagens.length - 1 ? 'mesma_rota' : 'base';
    }
  });
  payload.chegada.horimetro = campo('10162');
  return payload;
}

async function esperarEstado(token, id, pred, tentativas = 8) {
  let ultimo = null;
  for (let i = 0; i < tentativas; i += 1) {
    ultimo = await api(`/rastreio/estado/${id}`, { token });
    if (pred(ultimo)) return ultimo;
    await new Promise((r) => setTimeout(r, 250));
  }
  return ultimo;
}

await initDb();
const mot = await get('SELECT id, pin_hash FROM colaboradores WHERE matricula = ?', ['999001']);
const coletor = await get('SELECT id FROM colaboradores WHERE matricula = ?', ['999002']);
const pinAntigo = mot?.pin_hash || null;
const pinTeste = `T${Date.now().toString().slice(-7)}`;
await run('UPDATE colaboradores SET pin_hash = ?, primeiro_acesso_liberado = 1 WHERE id = ?', [bcrypt.hashSync(pinTeste, 8), mot.id]);

const ids = [];
try {
  const nomes = await api('/auth/motoristas?q=MOT');
  ok('login por nome lista motorista liberado', nomes.some((n) => n.nome === 'MOTORISTA TESTE'));
  const loginNome = await api('/auth/motorista', { method: 'POST', body: { colaborador_id: mot.id, pin: pinTeste } });
  ok('login por nome com PIN', Boolean(loginNome.token));
  const loginMat = await api('/auth/motorista', { method: 'POST', body: { matricula: '999001', pin: pinTeste } });
  ok('login por matrícula com PIN', Boolean(loginMat.token));
  let primeiroNome = '';
  try {
    await api('/auth/primeiro-acesso', { method: 'POST', body: { nome: 'MOTORISTA TESTE', pin: '1234' } });
  } catch (e) { primeiroNome = e.message; }
  ok('primeiro acesso por nome acha o motorista', /PIN já criado|ainda não liberado/i.test(primeiroNome), primeiroNome);
  const token = loginMat.token;

  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-19', ate: '2026-12-19T07:30:00' });
  const id19 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa19';
  ids.push(id19);
  const antigos = await all(
    `SELECT id FROM bdos WHERE motorista_matricula = '999001' AND placa = 'SDK8H37'`,
  );
  for (const row of antigos) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [row.id]);
    await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [row.id]);
    await run('DELETE FROM bdos WHERE id = ?', [row.id]);
  }
  await run('DELETE FROM bdos WHERE id = ?', [id19]);
  await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id19]);
  let payload = payloadBase('2026-12-19', '33BD', coletor?.id);
  await api(`/bdos/${id19}`, { method: 'PUT', token, body: { id: id19, payload } });
  ok('hora de saída vazia antes do rastreio', !payload.saida.hora.motorista);

  const passos = [
    '2026-12-19T07:30:00',
    '2026-12-19T09:00:00',
    '2026-12-19T12:20:00',
    '2026-12-19T12:30:00',
    '2026-12-19T13:50:00',
    '2026-12-19T14:20:00',
    '2026-12-19T14:50:00',
    '2026-12-19T15:10:00',
    '2026-12-19T16:00:00',
  ];
  let estado = null;
  for (const ate of passos) {
    if (ate === '2026-12-19T12:30:00') {
      gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-19', ate, offline: true });
      const off = await api(`/rastreio/estado/${id19}`, { token });
      ok('queda às 12:30 marca API fora', off.api_fora === true);
      ok('queda às 12:30 mantém análise anterior', Boolean(off.analise?.saida_base?.valor));
      continue;
    }
    gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-19', ate });
    estado = await esperarEstado(token, id19, (d) => !d.api_fora && d.analise && !d.analise.sem_pulso);
    if (ate === '2026-12-19T07:30:00') {
      ok('19/12 saída aparece aos poucos', hhmm(estado.analise?.saida_base?.valor) === '07:10', hhmm(estado.analise?.saida_base?.valor));
      ok('19/12 ainda sem aterro às 07:30', !estado.analise?.visitas_aterro?.[0]?.entrada?.valor);
    }
    if (ate === '2026-12-19T14:20:00') {
      ok('19/12 ticket abre com entrada no aterro', hhmm(estado.analise?.viagens?.[0]?.aterro?.entrada?.valor) === '14:10', hhmm(estado.analise?.viagens?.[0]?.aterro?.entrada?.valor));
      ok('19/12 saída do ticket ainda vazia no aterro', !estado.analise?.viagens?.[0]?.aterro?.saida?.valor);
    }
    if (ate === '2026-12-19T15:10:00') {
      ok('19/12 passagem 14:58 não é a chegada final', hhmm(estado.analise?.retorno_base?.valor) !== '15:42' || estado.analise?.na_base === false, `${hhmm(estado.analise?.retorno_base?.valor)} na_base=${estado.analise?.na_base}`);
    }
  }
  ok('19/12 saída 07:10', hhmm(estado.analise?.saida_base?.valor) === '07:10', hhmm(estado.analise?.saida_base?.valor));
  ok('19/12 setor 08:50', hhmm(estado.analise?.viagens?.[0]?.setor?.entrada?.valor) === '08:50', hhmm(estado.analise?.viagens?.[0]?.setor?.entrada?.valor));
  ok('19/12 setor saída 13:48', hhmm(estado.analise?.viagens?.[0]?.setor?.saida?.valor) === '13:48', hhmm(estado.analise?.viagens?.[0]?.setor?.saida?.valor));
  ok('19/12 aterro 14:10', hhmm(estado.analise?.viagens?.[0]?.aterro?.entrada?.valor) === '14:10', hhmm(estado.analise?.viagens?.[0]?.aterro?.entrada?.valor));
  ok('19/12 aterro saída 14:45', hhmm(estado.analise?.viagens?.[0]?.aterro?.saida?.valor) === '14:45', hhmm(estado.analise?.viagens?.[0]?.aterro?.saida?.valor));
  ok('19/12 garagem 15:42', hhmm(estado.analise?.retorno_base?.valor) === '15:42', hhmm(estado.analise?.retorno_base?.valor));
  payload = aplicarTempos(payload, estado.analise);
  payload.viagens[0].ticket.numero = `19${Date.now().toString().slice(-6)}`;
  await api(`/bdos/${id19}`, { method: 'PUT', token, body: { id: id19, payload } });
  const enviado = await api(`/bdos/${id19}/enviar`, { method: 'POST', token, body: { id: id19, payload } });
  const cor19 = enviado.calculos?.cor || enviado.payload?.verificacao?.cor;
  const cruz19 = (enviado.payload?.verificacao?.cruzamentos || []).filter((c) => c.estado === 'divergente' || c.estado === 'so_motorista' || c.aproximado).map((c) => `${c.campo}:${c.estado}`).join(',');
  ok('19/12 envio verde', cor19 === 'verde', `${cor19} ${cruz19} hod=${enviado.payload?.hodometro_marcado}`);
  ok('19/12 km 83325', Number(enviado.payload?.chegada?.km?.motorista || enviado.payload?.chegada?.km?.rastreio) === 83325, String(enviado.payload?.chegada?.km?.motorista));
  ok('19/12 sem 28BD', !(estado.analise?.rotas_trabalhadas || []).includes('28BD'), String(estado.analise?.rotas_trabalhadas));
  const rotas19 = (estado.analise?.viagens?.[0]?.rotas || []).map((r) => r.codigo);
  ok('19/12 uma linha por rota', rotas19.length === new Set(rotas19).size, rotas19.join(','));

  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-18', ate: '2026-12-18T12:30:00' });
  const id18 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa18';
  ids.push(id18);
  await run('DELETE FROM bdos WHERE id = ?', [id18]);
  await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id18]);
  let p18 = payloadBase('2026-12-18', '13AD', coletor?.id);
  await api(`/bdos/${id18}`, { method: 'PUT', token, body: { id: id18, payload: p18 } });
  let e18 = await esperarEstado(token, id18, (d) => (d.analise?.viagens?.[0]?.rotas || []).some((r) => r.codigo === '13AD'));
  const rotas1 = (e18.analise?.viagens?.[0]?.rotas || []).map((r) => r.codigo);
  ok('18/12 1ª viagem tem 13AD', rotas1.includes('13AD'), rotas1.join(','));
  ok('18/12 1ª viagem tem 12AD', rotas1.includes('12AD'), rotas1.join(','));
  ok('18/12 1ª viagem uma linha por rota', rotas1.length === new Set(rotas1).size, rotas1.join(','));
  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-18', ate: '2026-12-18T16:20:00' });
  e18 = await esperarEstado(token, id18, (d) => (d.analise?.viagens || []).length >= 2 && d.analise?.retorno_base?.valor);
  ok('18/12 duas idas ao aterro', (e18.analise?.visitas_aterro || []).length >= 2, String((e18.analise?.visitas_aterro || []).length));
  const rotas2 = (e18.analise?.viagens?.[1]?.rotas || []).map((r) => r.codigo);
  ok('18/12 2ª viagem tem 66DN', rotas2.includes('66DN') || (e18.analise?.rotas_trabalhadas || []).includes('66DN'), `${rotas2.join(',')} / ${e18.analise?.rotas_trabalhadas}`);
  ok('18/12 2ª viagem uma linha por rota', rotas2.length === new Set(rotas2).size, rotas2.join(','));
  p18 = aplicarTempos(p18, e18.analise);
  p18.viagens[0].ticket.numero = `18${Date.now().toString().slice(-6)}`;
  if (p18.viagens[1]) p18.viagens[1].ticket.numero = `28${Date.now().toString().slice(-6)}`;
  await api(`/bdos/${id18}`, { method: 'PUT', token, body: { id: id18, payload: p18 } });
  const env18 = await api(`/bdos/${id18}/enviar`, { method: 'POST', token, body: { id: id18, payload: p18 } });
  ok('18/12 enviado', env18.status === 'enviado');

  const sims = pulsosDuasViagensMesmaRota();
  const analiseSim = analisarPulsos(sims, { dia: '2026-12-17', turno: 'manha', rota_mapa: '33BD' });
  ok('simulado duas viagens', (analiseSim.viagens || []).length >= 2, String((analiseSim.viagens || []).length));
  ok('simulado duas idas ao aterro', (analiseSim.visitas_aterro || []).length >= 2, String((analiseSim.visitas_aterro || []).length));
  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-17', ate: '2026-12-17T09:20:00', pulsos: sims });
  const idSim = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa17';
  ids.push(idSim);
  await run('DELETE FROM bdos WHERE id = ?', [idSim]);
  await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [idSim]);
  let pSim = payloadBase('2026-12-17', '33BD', coletor?.id);
  pSim.saida.km = campo('1000');
  await api(`/bdos/${idSim}`, { method: 'PUT', token, body: { id: idSim, payload: pSim } });
  const eSim = await esperarEstado(token, idSim, (d) => (d.analise?.viagens || []).length >= 2);
  ok('fluxo duas viagens na mesma rota', (eSim.analise?.viagens || []).length >= 2, String((eSim.analise?.viagens || []).length));
  pSim = aplicarTempos(pSim, eSim.analise);
  pSim.saida.km = campo('1000');
  if (eSim.analise?.km_rodado?.valor != null) {
    pSim.chegada.km = campo(String(1000 + Number(eSim.analise.km_rodado.valor)), 'calculado');
  }
  pSim.viagens[0].ticket.numero = `17${Date.now().toString().slice(-6)}`;
  if (pSim.viagens[1]) pSim.viagens[1].ticket.numero = `27${Date.now().toString().slice(-6)}`;
  await api(`/bdos/${idSim}`, { method: 'PUT', token, body: { id: idSim, payload: pSim } });
  const envSim = await api(`/bdos/${idSim}/enviar`, { method: 'POST', token, body: { id: idSim, payload: pSim } });
  ok('simulado enviado', envSim.status === 'enviado');
} catch (err) {
  falhas += 1;
  console.log(`falhou  fluxo :: ${err.message}`);
} finally {
  limparRelogio();
  if (pinAntigo) await run('UPDATE colaboradores SET pin_hash = ? WHERE id = ?', [pinAntigo, mot.id]);
  for (const id of ids) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [id]);
    await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id]);
    await run('DELETE FROM bdos WHERE id = ?', [id]);
  }
}

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase3b fluxo ok');
