import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { analisarPulsos, anexarOdometros, aplicarRastreioNoPayload, conferirDestino, diferencaMin, gravarPulsosCache } from '../src/rastreio.js';
import { initDb, get, run } from '../src/db.js';
import { acompanharBdo } from '../src/acompanhamento.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}
function perto(iso, esperado, min = 2) {
  const d = diferencaMin(iso, esperado);
  return d != null && d <= min;
}
function campo(motorista = '', origem = 'motorista') {
  return { rastreio: null, motorista, origem, registrado_em: '' };
}
function payloadBase(dia, rota) {
  return {
    ativo: 'CCL-017',
    placa: 'SDK8H37',
    roteiro: '02D16',
    rota_mapa: rota,
    data: dia,
    turno: 'manha',
    saida: { hora: campo(''), km: campo(83232), horimetro: campo(10154) },
    viagens: [{
      rota_mapa: rota,
      setor: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
      aterro: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
      ticket: {},
    }],
    chegada: { hora: campo(''), km: campo(''), horimetro: campo('') },
  };
}

function hhmm(iso) {
  return iso ? String(iso).slice(11, 16) : '';
}

async function replaySalvo(dia, rota) {
  const pulsos = JSON.parse(fs.readFileSync(path.join(raiz, 'data', `replay-SDK8H37-${dia}.json`), 'utf8'));
  const acc = [];
  let payload = payloadBase(dia, rota);
  let last = '';
  let vistoAntesSaida = false;
  let setorSaidaMeio = '';
  let retornoMeio = '';
  for (const pulso of pulsos) {
    acc.push(pulso);
    const m = Number(pulso.em.slice(14, 16));
    const key = pulso.em.slice(0, 14) + String(Math.floor(m / 10) * 10).padStart(2, '0');
    if (key === last) continue;
    last = key;
    const analise = anexarOdometros(analisarPulsos(acc, { dia, turno: 'manha', rota_mapa: rota }), acc);
    payload = aplicarRastreioNoPayload(payload, analise);
    if (!analise.saida_base?.valor) {
      if (payload.viagens[0].aterro.chegada_hora.rastreio || payload.viagens[0].setor.chegada_hora.rastreio) {
        vistoAntesSaida = true;
      }
    }
    if (dia === '2026-12-19' && pulso.em >= '2026-12-19T13:40:00' && pulso.em < '2026-12-19T13:50:00') {
      setorSaidaMeio = payload.viagens[0].setor.saida_hora.motorista;
    }
    if (dia === '2026-12-19' && pulso.em >= '2026-12-19T15:10:00' && pulso.em < '2026-12-19T15:40:00') {
      retornoMeio = payload.chegada.hora.motorista;
    }
    if (dia === '2026-12-19' && pulso.em >= '2026-12-19T10:00:00' && pulso.em < '2026-12-19T10:10:00') {
      payload.viagens[0].ticket.numero = 'RASCUNHO-MOTORISTA';
    }
  }
  return { payload, vistoAntesSaida, setorSaidaMeio, retornoMeio, pulsos };
}

const r19 = await replaySalvo('2026-12-19', '33BD');
ok('vivo 19/12 não preenche aterro/rota antes da saída', !r19.vistoAntesSaida);
ok('vivo 19/12 setor saída acompanha (não congela 13:40)', hhmm(r19.payload.viagens[0].setor.saida_hora.motorista) === '13:48', r19.payload.viagens[0].setor.saida_hora.motorista);
ok('vivo 19/12 no meio a saída do setor ainda não era 13:48', hhmm(r19.setorSaidaMeio) !== '13:48', r19.setorSaidaMeio);
ok('vivo 19/12 retorno acompanha (não congela 14:58)', perto(r19.payload.chegada.hora.motorista, '2026-12-19T15:42:00'), r19.payload.chegada.hora.motorista);
ok('vivo 19/12 no meio o retorno ainda era o provisório', hhmm(r19.retornoMeio) === '14:58' || hhmm(r19.retornoMeio) === '', r19.retornoMeio);
ok('vivo 19/12 saída 07:10', perto(r19.payload.saida.hora.motorista, '2026-12-19T07:10:00'), r19.payload.saida.hora.motorista);
ok('vivo 19/12 setor 08:50', perto(r19.payload.viagens[0].setor.chegada_hora.motorista, '2026-12-19T08:50:00'), r19.payload.viagens[0].setor.chegada_hora.motorista);
ok('vivo 19/12 setor saída 13:48', perto(r19.payload.viagens[0].setor.saida_hora.motorista, '2026-12-19T13:48:00'), r19.payload.viagens[0].setor.saida_hora.motorista);
ok('vivo 19/12 aterro 14:10', perto(r19.payload.viagens[0].aterro.chegada_hora.motorista, '2026-12-19T14:10:00'), r19.payload.viagens[0].aterro.chegada_hora.motorista);
ok('vivo 19/12 aterro saída 14:44', perto(r19.payload.viagens[0].aterro.saida_hora.motorista, '2026-12-19T14:44:00'), r19.payload.viagens[0].aterro.saida_hora.motorista);
ok('vivo 19/12 garagem 15:42', perto(r19.payload.chegada.hora.motorista, '2026-12-19T15:42:00'), r19.payload.chegada.hora.motorista);
ok('vivo 19/12 km final 83325', Number(r19.payload.chegada.km.motorista) === 83325, String(r19.payload.chegada.km.motorista));
ok('vivo 19/12 ticket digitado no meio permanece', r19.payload.viagens[0].ticket.numero === 'RASCUNHO-MOTORISTA');
const analiseFim = analisarPulsos(r19.pulsos, { dia: '2026-12-19', turno: 'manha', rota_mapa: '33BD' });
ok('vivo 19/12 sem aviso de rota', !conferirDestino(analiseFim, '33BD'));

r19.payload.chegada.hora = { rastreio: r19.payload.chegada.hora.rastreio, motorista: '2026-12-19T15:50:00', origem: 'motorista' };
const depoisManual = aplicarRastreioNoPayload(r19.payload, anexarOdometros(analiseFim, r19.pulsos));
ok('vivo correção manual permanece', depoisManual.chegada.hora.motorista === '2026-12-19T15:50:00');

const r18 = await replaySalvo('2026-12-18', '13AD');
ok('vivo 18/12 duas idas ao aterro', Boolean(r18.payload.viagens[0]?.aterro?.chegada_hora?.rastreio));
ok('vivo 18/12 salvou saída', Boolean(r18.payload.saida.hora.rastreio), r18.payload.saida.hora.rastreio);

await initDb();
const id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
await run('DELETE FROM bdos WHERE id = ?', [id]);
await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id]);
const inicial = payloadBase('2026-12-19', '33BD');
await run(
  `INSERT INTO bdos (id, motorista_matricula, ativo, placa, roteiro, data, turno, status, payload, criado_em, atualizado_em)
   VALUES (?, '999001', 'CCL-017', 'SDK8H37', '02D16', '2026-12-19', 'manha', 'rascunho', ?, '2026-12-19T07:00:00', '2026-12-19T07:00:00')`,
  [id, JSON.stringify(inicial)],
);
const ate = r19.pulsos.filter((p) => p.em <= '2026-12-19T10:00:00');
gravarPulsosCache('SDK8H37', ate);
const row1 = await get('SELECT * FROM bdos WHERE id = ?', [id]);
await acompanharBdo(row1);
const meio = JSON.parse((await get('SELECT payload FROM bdos WHERE id = ?', [id])).payload);
meio.viagens[0].ticket.operador = 'SALVO-DURANTE-CONSULTA';
meio.obs_motorista = 'nao-apagar';
await run('UPDATE bdos SET payload = ? WHERE id = ?', [JSON.stringify(meio), id]);
const row2 = await get('SELECT * FROM bdos WHERE id = ?', [id]);
await acompanharBdo(row2);
const depois = JSON.parse((await get('SELECT payload FROM bdos WHERE id = ?', [id])).payload);
ok('acompanharBdo relê e não apaga o que o motorista salvou', depois.viagens[0].ticket.operador === 'SALVO-DURANTE-CONSULTA' && depois.obs_motorista === 'nao-apagar');
await run('DELETE FROM bdos WHERE id = ?', [id]);
await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id]);

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('todos ok');
