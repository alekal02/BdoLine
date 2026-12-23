import { all, get, run, transaction } from './db.js';
import { isoBrt } from './tempo.js';
import {
  analisarPulsos,
  anexarOdometros,
  aplicarRastreioNoPayload,
  conferirDestino,
  gravarPulsosCache,
  pulsosEmCache,
  pulsosIntervalo,
  pulsosNovos,
} from './rastreio.js';
import { normPlaca } from './geo.js';
import { verificarBdo } from './verificacao.js';
import { contextoVerificacao } from './contexto-verificacao.js';
import { aplicarAvancoNoPayload } from './trajetoria.js';

let timer = null;
let rodando = false;

export async function gravarAlertaUnico({ bdo_id, placa, tipo, detalhe, viagem = 0 }) {
  const existente = await get(
    'SELECT id FROM alertas_rastreio WHERE bdo_id = ? AND tipo = ? AND viagem = ?',
    [bdo_id || '', tipo || 'aviso', Number(viagem) || 0],
  );
  if (existente) return { ok: true, repetido: true };
  try {
    await run(
      'INSERT INTO alertas_rastreio (bdo_id, placa, tipo, detalhe, viagem, em) VALUES (?, ?, ?, ?, ?, ?)',
      [bdo_id || '', placa || '', tipo || 'aviso', detalhe || '', Number(viagem) || 0, isoBrt()],
    );
  } catch {
    return { ok: true, repetido: true };
  }
  return { ok: true, repetido: false };
}

async function carregarPulsosDb(placa) {
  const rows = await all(
    'SELECT em, lat, lon, vel, ign, km, horimetro FROM pulsos_rastreio WHERE placa = ? ORDER BY em',
    [normPlaca(placa)],
  );
  if (rows.length) gravarPulsosCache(placa, rows);
  return pulsosEmCache(placa);
}

async function gravarPulsosDb(placa, pulsos) {
  const chave = normPlaca(placa);
  for (const p of pulsos || []) {
    await run(
      `INSERT OR REPLACE INTO pulsos_rastreio (placa, em, lat, lon, vel, ign, km, horimetro)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [chave, p.em, p.lat, p.lon, p.vel ?? null, p.ign ?? null, p.km ?? null, p.horimetro ?? null],
    );
  }
}

function rotasDasViagens(payload) {
  return (payload?.viagens || []).map((v) => v?.rota_mapa || '').filter(Boolean);
}

export async function acompanharBdo(row) {
  const payload = JSON.parse(row.payload || '{}');
  const placa = normPlaca(row.placa || payload.placa);
  const dia = String(row.data || payload.data || '').slice(0, 10);
  const turno = String(row.turno || payload.turno || '');
  if (!placa || !dia) return null;
  await carregarPulsosDb(placa);
  const antes = pulsosEmCache(placa).length;
  let pulsos = [];
  try {
    pulsos = await pulsosNovos(placa, dia, turno);
  } catch {
    pulsos = pulsosEmCache(placa);
  }
  if (pulsos.length > antes) await gravarPulsosDb(placa, pulsos.slice(antes));
  else if (pulsos.length) await gravarPulsosDb(placa, pulsos.slice(-5));
  const agora = isoBrt();
  let analise = null;
  let atualizado = null;
  await transaction(async () => {
    const atual = await get('SELECT * FROM bdos WHERE id = ?', [row.id]);
    if (!atual || atual.status === 'enviado') return;
    const fresco = JSON.parse(atual.payload || '{}');
    const rotaMapa = fresco.viagens?.[0]?.rota_mapa || fresco.rota_mapa || '';
    analise = anexarOdometros(
      analisarPulsos(pulsos, {
        dia,
        turno,
        rota_mapa: rotaMapa,
        rotas_viagem: rotasDasViagens(fresco),
      }),
      pulsos,
    );
    atualizado = aplicarRastreioNoPayload(fresco, analise);
    aplicarAvancoNoPayload(atualizado, pulsos);
    atualizado.verificacao = verificarBdo(atualizado, await contextoVerificacao(placa, row.id));
    await run(
      'UPDATE bdos SET payload = ?, atualizado_em = ? WHERE id = ? AND status != ?',
      [JSON.stringify(atualizado), agora, row.id, 'enviado'],
    );
    await run(
      `INSERT INTO acompanhamento_bdo (bdo_id, placa, ultimo_pulso, analise, atualizado_em)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(bdo_id) DO UPDATE SET placa = excluded.placa, ultimo_pulso = excluded.ultimo_pulso,
         analise = excluded.analise, atualizado_em = excluded.atualizado_em`,
      [row.id, placa, pulsos.at(-1)?.em || null, JSON.stringify(analise), agora],
    );
  });
  if (!analise || !atualizado) return null;
  const rotaMapa = atualizado.viagens?.[0]?.rota_mapa || atualizado.rota_mapa || '';
  const viagens = atualizado.viagens || [];
  for (let i = 0; i < viagens.length; i += 1) {
    const viagem = viagens[i];
    const rota = viagem.rota_mapa || (i === 0 ? rotaMapa : '');
    const viagemFechada = Boolean(viagem?.aterro?.chegada_hora?.rastreio || atualizado.chegada?.hora?.rastreio);
    const aviso = viagemFechada ? conferirDestino(analise, rota, i) : null;
    if (aviso) {
      await gravarAlertaUnico({ bdo_id: row.id, placa, tipo: 'rota', detalhe: aviso, viagem: i + 1 });
    }
    const foiAterro = Boolean(viagem?.aterro?.chegada_hora?.rastreio);
    const saiu = viagem?.aterro?.saida_hora?.rastreio;
    if (foiAterro && saiu && !viagem?.ticket?.numero) {
      await gravarAlertaUnico({
        bdo_id: row.id,
        placa,
        tipo: 'ticket',
        detalhe: 'Saiu do aterro sem ticket.',
        viagem: i + 1,
      });
    }
  }
  return { analise, payload: atualizado, pulsos: pulsos.length };
}

export async function cicloAcompanhamento() {
  if (rodando) return;
  rodando = true;
  try {
    const abertos = await all(`SELECT * FROM bdos WHERE status != 'enviado'`);
    for (const row of abertos) {
      try {
        await acompanharBdo(row);
      } catch (err) {
        console.error('[acompanhamento]', row.id, err.message || err);
      }
    }
  } finally {
    rodando = false;
  }
}

export function iniciarAcompanhamento() {
  if (timer) return;
  cicloAcompanhamento().catch((err) => console.error('[acompanhamento]', err.message || err));
  timer = setInterval(() => {
    cicloAcompanhamento().catch((err) => console.error('[acompanhamento]', err.message || err));
  }, 20000);
}

export async function estadoAcompanhamento(bdoId) {
  return get('SELECT * FROM acompanhamento_bdo WHERE bdo_id = ?', [bdoId]);
}

export { pulsosIntervalo };
