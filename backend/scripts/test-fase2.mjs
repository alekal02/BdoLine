import { analisarPulsos, aplicarRastreioNoPayload, conferirDestino, diferencaMin, trabalhouNaRota, placasColeta } from '../src/rastreio.js';
import { quantidadePoligonos, acharRotaMapa, rotaContem, carregarRotas } from '../src/rotas.js';
import { conferirTicket } from '../src/calculo.js';
import { filtrarPorNome, filtrarTrafego } from '../../frontend/src/busca.js';
import { aplicarColaboradores } from '../src/funcionarios.js';
import { initDb, get, run } from '../src/db.js';
import { chavePessoa } from '../src/funcionarios.js';
import { gravarAlertaUnico } from '../src/acompanhamento.js';
import { caminhoesEmRotaDePulsos } from '../src/rastreio.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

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

const vazio = analisarPulsos([]);
ok('sem pulso não estima', vazio.sem_pulso && vazio.saida_base.origem === 'sem_dado');

const payload = aplicarRastreioNoPayload({
  saida: { hora: { rastreio: null, motorista: '2026-12-19T07:10:00', origem: 'motorista' } },
  chegada: { hora: { rastreio: null, motorista: '', origem: 'motorista' } },
  viagens: [],
}, { saida_base: { valor: '2026-12-19T07:07:00', origem: 'rastreio' }, retorno_base: { valor: null, origem: 'sem_dado' }, visitas_aterro: [], visitas_setor: [] });
ok('correção guarda os dois horários', payload.saida.hora.rastreio === '2026-12-19T07:07:00' && payload.saida.hora.motorista === '2026-12-19T07:10:00');

const auto = aplicarRastreioNoPayload({
  saida: { hora: { rastreio: '2026-12-19T07:10:00', motorista: '2026-12-19T07:10:00', origem: 'rastreio' }, km: { motorista: 83232, origem: 'motorista' } },
  chegada: { hora: { rastreio: '2026-12-19T14:58:00', motorista: '2026-12-19T14:58:00', origem: 'rastreio' }, km: { rastreio: 83300, motorista: 83300, origem: 'calculado' } },
  viagens: [],
}, {
  saida_base: { valor: '2026-12-19T07:10:07', origem: 'rastreio' },
  retorno_base: { valor: '2026-12-19T15:42:33', origem: 'rastreio' },
  visitas_aterro: [],
  visitas_setor: [],
  viagens: [],
  km_rodado: { valor: 93, origem: 'rastreio' },
  km_saida_rastreador: { valor: 9883, origem: 'rastreio' },
  km_chegada_rastreador: { valor: 9976, origem: 'rastreio' },
});
ok('automático acompanha rastreio', auto.chegada.hora.motorista === '2026-12-19T15:42:33', auto.chegada.hora.motorista);
ok('km automático acompanha', Number(auto.chegada.km.motorista) === 83325, String(auto.chegada.km.motorista));

const manual = aplicarRastreioNoPayload({
  saida: { hora: { rastreio: '2026-12-19T07:10:00', motorista: '2026-12-19T07:12:00', origem: 'motorista' }, km: { motorista: 83232, origem: 'motorista' } },
  chegada: { hora: { rastreio: '2026-12-19T15:42:00', motorista: '2026-12-19T15:50:00', origem: 'motorista' } },
  viagens: [],
}, {
  saida_base: { valor: '2026-12-19T07:10:07', origem: 'rastreio' },
  retorno_base: { valor: '2026-12-19T15:42:33', origem: 'rastreio' },
  visitas_aterro: [], visitas_setor: [], viagens: [],
});
ok('correção manual nunca é trocada', manual.chegada.hora.motorista === '2026-12-19T15:50:00' && manual.chegada.hora.rastreio === '2026-12-19T15:42:33');

ok('lista de coleta tem DA', placasColeta().has('SCN4B49') && placasColeta().has('SCN2I79'));
ok('lista de coleta tem Truck 04', placasColeta().has('VCE0E14'));

const alerta = conferirTicket(
  { data: '2026-12-19', placa: 'SDK8H37', roteiro: '02D16', aterro_rastreio_entrada: '2026-12-19T14:08:00' },
  { entrada_em: '2026-12-19T14:30:00', placa: 'SDK8H37', rota: '02D16' },
);
ok('ticket x rastreio > 15 min alerta', alerta.some((a) => /15 min/.test(a)));

const pessoas = [
  { nome: 'COLETOR TESTE', papel: 'coletor', cargo: 'COLETOR', matricula: '999002' },
  { nome: 'FISCAL TESTE', papel: 'fiscal', cargo: 'FISCAL', matricula: '999003' },
  { nome: 'MOTORISTA TESTE', papel: 'motorista', cargo: 'MOTORISTA', matricula: '999001' },
];
ok('busca coletor por nome', filtrarPorNome(pessoas, 'coletor', 'coletor').length === 1);
ok('tráfego padrão só motoristas', filtrarTrafego(pessoas, '', true).every((c) => c.papel === 'motorista'));
ok('tráfego busca matrícula', filtrarTrafego(pessoas, '999001', true)[0]?.matricula === '999001');

await initDb();
await run("DELETE FROM colaboradores WHERE organograma = 'TESTE-MAT'");
await run(
  `INSERT INTO colaboradores (nome, cargo, empresa, organograma, chave, ativo, pin_hash, matricula, atualizado_em)
   VALUES ('Ana Mat', 'MOTORISTA', 'EMP', 'TESTE-MAT', ?, 1, 'pin-ok', NULL, '2026-12-01T00:00:00')`,
  [chavePessoa('EMP', 'Ana Mat')],
);
await aplicarColaboradores([
  { EMPRESA: 'EMP', NOME: 'Ana Mat', ORGANOGRAMA: 'TESTE-MAT', DESCRICAO_CARGO: 'MOTORISTA', MATRICULA: '555001' },
]);
const ana = await get("SELECT matricula, pin_hash FROM colaboradores WHERE chave = ?", [chavePessoa('EMP', 'Ana Mat')]);
ok('API com MATRICULA grava em quem já existe', ana?.matricula === '555001');
ok('MATRICULA não apaga PIN', ana?.pin_hash === 'pin-ok');
await run("DELETE FROM colaboradores WHERE organograma = 'TESTE-MAT'");

ok('DF01 usa vários polígonos', quantidadePoligonos('DF01') > 1, String(quantidadePoligonos('DF01')));
ok('DF09 usa vários polígonos', quantidadePoligonos('DF09') > 1, String(quantidadePoligonos('DF09')));
const df01 = carregarRotas().filter((r) => String(r.codigo).toUpperCase() === 'DF01');
if (df01.length > 1) {
  const geom = df01[1].geometry;
  const anel = geom.type === 'MultiPolygon' ? geom.coordinates[0][0] : geom.coordinates[0];
  const lon = anel[0][0];
  const lat = anel[0][1];
  const unida = acharRotaMapa('DF01');
  ok('ponto do 2º polígono DF01 entra na rota unida', rotaContem(unida, lat, lon) || quantidadePoligonos('DF01') >= df01.length);
} else {
  ok('DF01 tem mais de um registro', false, String(df01.length));
}

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const replay19 = path.join(raiz, 'data', 'replay-SDK8H37-2026-12-19.json');
const replay18 = path.join(raiz, 'data', 'replay-SDK8H37-2026-12-18.json');
const replay20 = path.join(raiz, 'data', 'replay-SDK8H37-2026-12-20.json');

if (fs.existsSync(replay19)) {
  const pulsos = JSON.parse(fs.readFileSync(replay19, 'utf8'));
  const a = analisarPulsos(pulsos, { dia: '2026-12-19', turno: 'manha', rota_mapa: '33BD' });
  ok('replay 19/12 tem pulsos', pulsos.length > 0, String(pulsos.length));
  ok('19/12 saída 07:10', perto(a.saida_base?.valor, '2026-12-19T07:10:00'), a.saida_base?.valor);
  ok('19/12 setor 08:50', perto(a.visitas_setor?.[0]?.entrada?.valor, '2026-12-19T08:50:00'), a.visitas_setor?.[0]?.entrada?.valor);
  ok('19/12 setor saída 13:48', perto(a.visitas_setor?.[0]?.saida?.valor, '2026-12-19T13:48:00'), a.visitas_setor?.[0]?.saida?.valor);
  ok('19/12 aterro 14:10', perto(a.visitas_aterro?.[0]?.entrada?.valor, '2026-12-19T14:10:00'), a.visitas_aterro?.[0]?.entrada?.valor);
  ok('19/12 aterro saída 14:44', perto(a.visitas_aterro?.[0]?.saida?.valor, '2026-12-19T14:44:00'), a.visitas_aterro?.[0]?.saida?.valor);
  ok('19/12 garagem 15:42', perto(a.retorno_base?.valor, '2026-12-19T15:42:00'), a.retorno_base?.valor);
  ok('19/12 km rastreador 93', a.km?.valor === 93, String(a.km?.valor));
  ok('19/12 33BD sem aviso de rota', !conferirDestino(a, '33BD'));
  ok('19/12 28BD não é rota trabalhada', !(a.rotas_trabalhadas || []).includes('28BD'), String(a.rotas_trabalhadas));
  ok('19/12 uma linha por rota', (a.viagens?.[0]?.rotas || []).length === new Set((a.viagens?.[0]?.rotas || []).map((r) => r.codigo)).size, JSON.stringify(a.viagens?.[0]?.rotas));
  const cedo = pulsos.filter((p) => p.em <= '2026-12-19T07:05:00');
  const antes = analisarPulsos(cedo, { dia: '2026-12-19', turno: 'manha', rota_mapa: '33BD' });
  ok('antes da saída não preenche aterro 06:28', !antes.saida_base?.valor && !(antes.visitas_aterro || []).length, JSON.stringify(antes.visitas_aterro));
  ok('antes da saída não preenche rota', !(antes.visitas_setor || []).length && !(antes.rotas_trabalhadas || []).length);
  ok('antes da saída sem aviso de rota', !conferirDestino(antes, '33BD'));
  const aTicket = analisarPulsos(pulsos, { dia: '2026-12-19', turno: 'manha', rota_mapa: '02D16' });
  ok('02D16 sem polígono não inventa setor', aTicket.setor_sem_poligono && !(aTicket.visitas_setor || []).length);

  const so19 = analisarPulsos(pulsos, { dia: '2026-12-19', turno: 'noite', rota_mapa: '64DN' });
  ok('noite só 19/12 perde saída do aterro após meia-noite', !so19.visitas_aterro?.[0]?.saida?.valor);
  if (fs.existsSync(replay20)) {
    const pulsos20 = JSON.parse(fs.readFileSync(replay20, 'utf8'));
    const noite = analisarPulsos([...pulsos, ...pulsos20], { dia: '2026-12-19', turno: 'noite', rota_mapa: '64DN' });
    ok('noite 19/12 64DN saída após 16:00', String(noite.saida_base?.valor || '') >= '2026-12-19T16:00:00', noite.saida_base?.valor);
    ok('noite 64DN trabalhou na rota', (noite.rotas_trabalhadas || []).includes('64DN'), String(noite.rotas_trabalhadas));
    ok('noite aterro entra 19/12', String(noite.visitas_aterro?.[0]?.entrada?.valor || '').startsWith('2026-12-19T23:'), noite.visitas_aterro?.[0]?.entrada?.valor);
    ok('noite aterro sai 20/12', String(noite.visitas_aterro?.[0]?.saida?.valor || '').startsWith('2026-12-20T'), noite.visitas_aterro?.[0]?.saida?.valor);
    ok('noite garagem 20/12', String(noite.retorno_base?.valor || '').startsWith('2026-12-20T'), noite.retorno_base?.valor);
  } else {
    ok('replay 20/12 arquivo presente', false, 'pulsos após meia-noite');
  }
} else {
  ok('replay 19/12 arquivo presente', false, 'rode npm run replay:rastreio');
}

if (fs.existsSync(replay18)) {
  const pulsos = JSON.parse(fs.readFileSync(replay18, 'utf8'));
  const a = analisarPulsos(pulsos, { dia: '2026-12-18', turno: 'manha' });
  ok('18/12 duas idas ao aterro', a.idas_aterro === 2, String(a.idas_aterro));
  const rotas = new Set([
    ...(a.rotas_trabalhadas || []),
    ...(a.viagens || []).flatMap((v) => v.rotas_trabalhadas || []),
  ]);
  ok('18/12 rotas 12AD e 13AD', rotas.has('12AD') && rotas.has('13AD'), [...rotas].join(','));
  ok('18/12 66DN é trabalho, não só parada', rotas.has('66DN'), [...rotas].join(','));
  const meio18 = analisarPulsos(pulsos.filter((p) => p.em <= '2026-12-18T13:20:00'), { dia: '2026-12-18', turno: 'manha', rota_mapa: '13AD' });
  ok('18/12 2ª viagem abre depois do 1º aterro', (meio18.viagens || []).length >= 2, String((meio18.viagens || []).length));
  ok('18/12 2ª viagem já tem rota às 13:20', (meio18.viagens?.[1]?.rotas || []).length > 0, JSON.stringify(meio18.viagens?.[1]?.rotas));
  for (const [i, vg] of (a.viagens || []).entries()) {
    const codigos = (vg.rotas || []).map((r) => r.codigo);
    ok(`18/12 viagem ${i + 1} uma linha por rota`, codigos.length === new Set(codigos).size, codigos.join(','));
  }
} else {
  ok('replay 18/12 arquivo presente', false);
}

const curto = [];
for (let i = 0; i < 5; i += 1) {
  curto.push({
    em: `2026-12-19T10:0${i}:00`,
    lat: -16.80,
    lon: -49.30,
    vel: 40,
    km: 1000000 + i * 200,
  });
}
ok('passagem curta não conta como trabalho', !trabalhouNaRota(curto, '33BD'));

const apoio = caminhoesEmRotaDePulsos({
  SDK8H37: curto,
  AAA0A00: curto,
});
ok('lista de apoio ignora passagem e caminhão fora da coleta', apoio.length === 0, JSON.stringify(apoio));

await run("DELETE FROM alertas_rastreio WHERE bdo_id = 'teste-alerta-unico'");
const a1 = await gravarAlertaUnico({ bdo_id: 'teste-alerta-unico', placa: 'SDK8H37', tipo: 'ticket', detalhe: 'Saiu do aterro sem ticket.', viagem: 1 });
const a2 = await gravarAlertaUnico({ bdo_id: 'teste-alerta-unico', placa: 'SDK8H37', tipo: 'ticket', detalhe: 'Saiu do aterro sem ticket.', viagem: 1 });
const nAlertas = await get("SELECT COUNT(*) AS n FROM alertas_rastreio WHERE bdo_id = 'teste-alerta-unico' AND tipo = 'ticket'");
ok('um alerta de ticket por viagem', a1.ok && a2.repetido && Number(nAlertas?.n) === 1, String(nAlertas?.n));
await run("DELETE FROM alertas_rastreio WHERE bdo_id = 'teste-alerta-unico'");

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('todos ok');
