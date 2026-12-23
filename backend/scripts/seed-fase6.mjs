import fs from 'fs';
import path from 'path';
import { config } from '../src/config.js';
import { initDb, get, run } from '../src/db.js';
import { calcularBdo } from '../src/calculo.js';
import { verificarBdo } from '../src/verificacao.js';
import { contextoVerificacao } from '../src/contexto-verificacao.js';
import { isoBrt } from '../src/tempo.js';

if (config.nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
  console.error('seed fase 6 recusado com NODE_ENV=production.');
  process.exit(1);
}

const FOTO = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const DIA = '2026-12-22';

function campo(motorista, rastreio = motorista, origem = 'motorista') {
  return { rastreio, motorista, origem, registrado_em: `${DIA}T16:00:00` };
}

function inspOk() {
  return {
    lanternas: true, auxiliares: true, setas: true, stop: true, agua: true, oleo: true,
    extintor: true, triangulo: true, radio: true, chorume: true, velocimetro: true,
    cabine_limpa: true, cabine_danificada: false, pneu_careca: false, pneu_avariado: false,
    abastecido: true, lavado: true, defeitos: {},
  };
}

function viagem({ rota, ticket, setorChegada, setorSaida, aterroChegada, aterroSaida, pesos }) {
  return {
    rota_mapa: rota,
    destino: 'base',
    setor: {
      chegada_hora: campo(`${DIA}T${setorChegada}:00`),
      chegada_km: campo(83244),
      saida_hora: campo(`${DIA}T${setorSaida}:00`),
      saida_km: campo(83287),
    },
    aterro: {
      chegada_hora: campo(`${DIA}T${aterroChegada}:00`),
      chegada_km: campo(83299),
      saida_hora: campo(`${DIA}T${aterroSaida}:00`),
      saida_km: campo(83304),
    },
    ticket: {
      numero: ticket,
      placa: 'SDK8H37',
      motorista: 'MOTORISTA TESTE',
      produto: 'RSD',
      rota: '02D16',
      peso_entrada: pesos[0],
      peso_saida: pesos[1],
      peso_liquido: pesos[2],
      entrada_em: `${DIA}T${aterroChegada}:00`,
      saida_em: `${DIA}T${aterroSaida}:00`,
      foto: '',
    },
  };
}

async function gravarFoto(id, nome) {
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const arquivo = `${id}-${nome}.jpg`;
  fs.writeFileSync(path.join(config.uploadsDir, arquivo), FOTO);
  return `/uploads/${arquivo}`;
}

async function gravarBdoTeste({ id, placa, roteiro, turno, payload }) {
  const fotoTicket = await gravarFoto(id, 'ticket-1');
  const fotoAss = await gravarFoto(id, 'assinatura-motorista');
  if (payload.viagens?.[0]?.ticket) payload.viagens[0].ticket.foto = fotoTicket;
  if (payload.viagens?.[1]?.ticket) payload.viagens[1].ticket.foto = await gravarFoto(id, 'ticket-2');
  payload.assinatura_motorista = fotoAss;
  payload.motorista_nome = 'MOTORISTA TESTE';
  payload.motorista_matricula = '999001';
  const mot = await get('SELECT id FROM colaboradores WHERE matricula = ?', ['999001']);
  const verificacao = verificarBdo(payload, await contextoVerificacao(placa, id));
  payload.verificacao = verificacao;
  const calculos = calcularBdo(payload);
  calculos.cor = verificacao.cor;
  const agora = isoBrt();
  await run('DELETE FROM tickets WHERE bdo_id = ?', [id]);
  await run('DELETE FROM correcoes WHERE bdo_id = ?', [id]);
  await run('DELETE FROM bdos WHERE id = ?', [id]);
  await run(
    `INSERT INTO bdos (id, motorista_id, motorista_matricula, ativo, placa, roteiro, data, turno, status, payload, calculos, alertas, criado_em, atualizado_em, enviado_em)
     VALUES (?, ?, '999001', 'CCL-017', ?, ?, ?, ?, 'enviado', ?, ?, '[]', ?, ?, ?)`,
    [id, mot?.id || null, placa, roteiro, DIA, turno, JSON.stringify(payload), JSON.stringify(calculos), agora, agora, agora],
  );
  for (const [i, v] of (payload.viagens || []).entries()) {
    if (v.ticket?.numero) {
      await run('INSERT OR REPLACE INTO tickets (numero, bdo_id, viagem) VALUES (?, ?, ?)', [String(v.ticket.numero), id, i + 1]);
    }
  }
  return { id, cor: verificacao.cor, viagens: calculos.viagens };
}

await initDb();

const ok1 = await gravarBdoTeste({
  id: 'a1111111-1111-4111-8111-111111111101',
  placa: 'SDK8H37',
  roteiro: '02D16',
  turno: 'manha',
  payload: {
    ativo: 'CCL-017', placa: 'SDK8H37', roteiro: '02D16', rota_mapa: '33BD', data: DIA, turno: 'manha',
    coletores: [], inspecao_saida: inspOk(), inspecao_chegada: inspOk(),
    saida: { hora: campo(`${DIA}T07:07:00`), km: campo(83232, null), horimetro: campo(10154, null) },
    viagens: [viagem({
      rota: '33BD', ticket: '417158', setorChegada: '08:57', setorSaida: '13:43',
      aterroChegada: '14:08', aterroSaida: '14:41', pesos: [19290, 11050, 8240],
    })],
    almoco: { inicio: campo(`${DIA}T12:00:00`, null), termino: campo(`${DIA}T13:00:00`, null) },
    chegada: { hora: campo(`${DIA}T15:43:00`), km: campo(83323), horimetro: campo(10161, null) },
    mecanico: {}, concluido: true, justificativa: '',
  },
});

const saidaDiv = campo(`${DIA}T07:10:00`, `${DIA}T07:40:00`);
const div = await gravarBdoTeste({
  id: 'a1111111-1111-4111-8111-111111111102',
  placa: 'SCN3G79',
  roteiro: '38BD',
  turno: 'tarde',
  payload: {
    ativo: 'CCL-017', placa: 'SCN3G79', roteiro: '38BD', rota_mapa: '38BD', data: DIA, turno: 'tarde',
    coletores: [],
    inspecao_saida: { ...inspOk(), lanternas: false, defeitos: { lanternas: { obs: 'farol queimado' } } },
    inspecao_chegada: inspOk(),
    saida: { hora: saidaDiv, km: campo(50100, null), horimetro: campo(8000, null) },
    viagens: [viagem({
      rota: '38BD', ticket: '500001', setorChegada: '13:10', setorSaida: '16:00',
      aterroChegada: '16:20', aterroSaida: '16:45', pesos: [18000, 11000, 7000],
    })],
    almoco: { inicio: campo('', null), termino: campo('', null) },
    chegada: { hora: campo(`${DIA}T17:30:00`), km: campo(50180), horimetro: campo(8006, null) },
    mecanico: {}, concluido: true, justificativa: '',
  },
});

const duas = await gravarBdoTeste({
  id: 'a1111111-1111-4111-8111-111111111103',
  placa: 'RBM8I85',
  roteiro: '12AD',
  turno: 'noite',
  payload: {
    ativo: 'CCL-017', placa: 'RBM8I85', roteiro: '12AD', rota_mapa: '12AD', data: DIA, turno: 'noite',
    coletores: [], inspecao_saida: inspOk(), inspecao_chegada: inspOk(),
    saida: { hora: campo(`${DIA}T19:05:00`), km: campo(22000, null), horimetro: campo(3000, null) },
    viagens: [
      viagem({
        rota: '12AD', ticket: '600001', setorChegada: '19:40', setorSaida: '21:10',
        aterroChegada: '21:30', aterroSaida: '21:55', pesos: [17000, 10800, 6200],
      }),
      viagem({
        rota: '13AD', ticket: '600002', setorChegada: '22:20', setorSaida: '23:40',
        aterroChegada: '23:55', aterroSaida: '00:20', pesos: [16800, 10750, 6050],
      }),
    ],
    almoco: { inicio: campo('', null), termino: campo('', null) },
    chegada: { hora: campo('2026-12-23T01:10:00'), km: campo(22110), horimetro: campo(3006, null) },
    mecanico: {}, concluido: true, justificativa: '',
  },
});

console.log(JSON.stringify({ ok: true, bdos: [ok1, div, duas] }));
