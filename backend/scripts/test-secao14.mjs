import {
  analisarHodometro,
  classificarPulsos,
  corDoBdo,
  cruzarBdo,
  estadoCruzamento,
  intervalosSemSinal,
  perguntasMotorista,
  verificarBdo,
} from '../src/verificacao.js';
import { analisarPulsos, anexarOdometros, aplicarRastreioNoPayload } from '../src/rastreio.js';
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

const base = [
  { em: '2026-12-19T08:00:00', lat: -16.82, lon: -49.24, vel: 20, ign: 1, km: 1000000 },
  { em: '2026-12-19T08:00:10', lat: -16.8201, lon: -49.2401, vel: 20, ign: 1, km: 1000000 },
];

const repetido = classificarPulsos([...base, { ...base[1] }]);
ok('descarta pulso repetido', repetido.descartados.some((p) => p.marcas.includes('repetido')));
ok('repetido continua guardado', repetido.marcados.length === 3);

const fora = classificarPulsos([
  base[0],
  { em: '2026-12-19T07:59:00', lat: -16.82, lon: -49.24, vel: 10, ign: 1, km: 1000000 },
]);
ok('descarta pulso fora de ordem', fora.descartados.some((p) => p.marcas.includes('fora_de_ordem')));

const futuro = classificarPulsos([
  ...base,
  { em: '2026-12-19T09:00:00', lat: -16.82, lon: -49.24, vel: 10, ign: 1, km: 1000000 },
], '2026-12-19T08:30:00');
ok('descarta horário futuro', futuro.descartados.some((p) => p.marcas.includes('futuro')));

const zero = classificarPulsos([
  ...base,
  { em: '2026-12-19T08:00:20', lat: 0, lon: 0, vel: 10, ign: 1, km: 1000000 },
]);
ok('descarta coordenada zerada', zero.descartados.some((p) => p.marcas.includes('coordenada_zerada')));

const salto = classificarPulsos([
  base[0],
  { em: '2026-12-19T08:00:10', lat: -16.70, lon: -49.10, vel: 80, ign: 1, km: 1001000 },
]);
ok('descarta salto acima de 120 km/h', salto.descartados.some((p) => p.marcas.includes('salto_120')));

const gapsParado = intervalosSemSinal([
  { em: '2026-12-19T08:00:00', lat: -16.82, lon: -49.24, vel: 30, ign: 1 },
  { em: '2026-12-19T08:06:00', lat: -16.82, lon: -49.24, vel: 30, ign: 1 },
]);
ok('mais de 5 min parado no mesmo lugar não é sem sinal', gapsParado.length === 0);

const gapsMoveu = intervalosSemSinal([
  { em: '2026-12-19T08:00:00', lat: -16.82, lon: -49.24, vel: 30, ign: 1 },
  { em: '2026-12-19T08:06:00', lat: -16.823, lon: -49.24, vel: 30, ign: 1 },
]);
ok('mais de 5 min com deslocamento acima de 200 m é sem sinal', gapsMoveu.length === 1);

const odoCai = analisarHodometro([
  { em: '2026-12-19T08:00:00', lat: -16.82, lon: -49.24, km: 1005000 },
  { em: '2026-12-19T08:01:00', lat: -16.821, lon: -49.241, km: 1004000 },
]);
ok('hodômetro que diminui não entra no cálculo', odoCai.usar_hodometro === false && odoCai.diminuiu);

const odoSalta = analisarHodometro([
  { em: '2026-12-19T08:00:00', lat: -16.82, lon: -49.24, km: 1000000 },
  { em: '2026-12-19T08:00:10', lat: -16.82001, lon: -49.24001, km: 1020000 },
]);
ok('hodômetro que salta não entra no cálculo', odoSalta.usar_hodometro === false && odoSalta.saltou);

const odoGps = analisarHodometro([
  { em: '2026-12-19T08:00:00', lat: -16.82, lon: -49.24, km: 1000000 },
  { em: '2026-12-19T08:10:00', lat: -16.83, lon: -49.24, km: 1002000 },
]);
ok('diferença hodômetro x GPS acima de 10% marca', odoGps.marca_10pct === true, JSON.stringify(odoGps));

const aDesc = analisarPulsos([
  { em: '2026-12-19T08:00:00', lat: 0, lon: 0, vel: 0, ign: 0, km: 1 },
], { agora: '2026-12-19T12:00:00' });
ok('análise ignora pulso descartado e não inventa', aDesc.sem_pulso || aDesc.saida_base?.origem === 'sem_dado');

const perguntas = perguntasMotorista({
  saida: { hora: { motorista: '2026-12-19T07:10:00' }, km: { motorista: 83232 }, horimetro: { motorista: 10154 } },
  viagens: [{
    setor: {
      chegada_hora: { motorista: '2026-12-19T08:50:00' }, chegada_km: { motorista: 83200 },
      saida_hora: { motorista: '2026-12-19T08:40:00' }, saida_km: { motorista: 83290 },
    },
    aterro: { chegada_hora: { motorista: '' }, chegada_km: { motorista: '' }, saida_hora: { motorista: '' }, saida_km: { motorista: '' } },
    ticket: { numero: '417158', peso_entrada: 192, peso_saida: 11050, peso_liquido: 8000 },
  }],
  chegada: { hora: { motorista: '2026-12-19T15:42:00' }, km: { motorista: 83325 }, horimetro: { motorista: 10170 } },
}, { km_ultimo_bdo: 84000, tickets_outros: ['417158'], pesos_vazios_placa: [11000, 11010, 11020, 11030, 11040] });
ok('pergunta km menor que o anterior', perguntas.some((p) => p.codigo === 'km_menor'));
ok('pergunta horário menor que o anterior', perguntas.some((p) => p.codigo === 'hora_menor'));
ok('pergunta km painel menor que último BDO', perguntas.some((p) => p.codigo === 'km_painel_menor'));
ok('pergunta horímetro maior que o turno', perguntas.some((p) => p.codigo === 'horimetro_maior'));
ok('pergunta peso entrada-saída diferente do líquido', perguntas.some((p) => p.codigo === 'peso_conta'));
ok('pergunta peso com 3 dígitos ou menos', perguntas.some((p) => p.codigo === 'peso_curto'));
ok('pergunta ticket repetido', perguntas.some((p) => p.codigo === 'ticket_repetido'));

const semCinco = perguntasMotorista({
  saida: { hora: { motorista: '' }, km: { motorista: '' } },
  viagens: [{ ticket: { peso_saida: 8000 } }],
  chegada: { hora: { motorista: '' }, km: { motorista: '' } },
}, { pesos_vazios_placa: [11000, 11010, 11020, 11030] });
ok('peso vazio só compara com 5 tickets ou mais', !semCinco.some((p) => p.codigo === 'peso_vazio_diferente'));

const comCinco = perguntasMotorista({
  saida: { hora: { motorista: '' }, km: { motorista: '' } },
  viagens: [{ ticket: { peso_saida: 8000 } }],
  chegada: { hora: { motorista: '' }, km: { motorista: '' } },
}, { pesos_vazios_placa: [11000, 11010, 11020, 11030, 11040] });
ok('peso vazio diferente pergunta com 5 tickets', comCinco.some((p) => p.codigo === 'peso_vazio_diferente'));

ok('cruzamento confirmado até 15 min', estadoCruzamento({ motorista: '2026-12-19T07:10:00', rastreio: '2026-12-19T07:20:00', tipo: 'hora' }).estado === 'confirmado');
ok('cruzamento divergente acima de 15 min', estadoCruzamento({ motorista: '2026-12-19T07:10:00', rastreio: '2026-12-19T07:30:00', tipo: 'hora' }).estado === 'divergente');
ok('cruzamento km confirmado até 3 km', estadoCruzamento({ motorista: 83325, rastreio: 83327, tipo: 'km' }).estado === 'confirmado');
ok('cruzamento km divergente acima de 3 km', estadoCruzamento({ motorista: 83325, rastreio: 83330, tipo: 'km' }).estado === 'divergente');
ok('só rastreio', estadoCruzamento({ motorista: null, rastreio: '2026-12-19T07:10:00', tipo: 'hora' }).estado === 'so_rastreio');
ok('campo preenchido sozinho é só rastreio mesmo com valores iguais', estadoCruzamento({
  motorista: '2026-12-19T07:10:00', rastreio: '2026-12-19T07:10:00', tipo: 'hora', origem: 'rastreio',
}).estado === 'so_rastreio');
ok('só motorista', estadoCruzamento({ motorista: '2026-12-19T07:10:00', rastreio: null, tipo: 'hora' }).estado === 'so_motorista');
ok('sem dado', estadoCruzamento({ motorista: null, rastreio: null, tipo: 'hora' }).estado === 'sem_dado');
ok('ticket digitado que bate é confirmado', estadoCruzamento({
  motorista: '2026-12-19T14:14:00', rastreio: '2026-12-19T14:10:37', tipo: 'hora', fonte: 'ticket',
}).estado === 'confirmado');

const cruz = cruzarBdo({
  saida: { hora: { motorista: '2026-12-19T07:10:00', rastreio: '2026-12-19T07:10:07' }, km: { motorista: 83232, rastreio: null } },
  viagens: [],
  chegada: { hora: { motorista: '', rastreio: '2026-12-19T15:42:33' }, km: { motorista: 83325, rastreio: 83340 } },
});
ok('BDO vermelho se divergente', corDoBdo(cruz) === 'vermelho');
ok('BDO amarelo se só motorista', corDoBdo([{ estado: 'so_motorista' }]) === 'amarelo');
ok('BDO amarelo se aproximado', corDoBdo([{ estado: 'confirmado', aproximado: true }]) === 'amarelo');
ok('BDO verde se confirmado ou só rastreio', corDoBdo([{ estado: 'confirmado' }, { estado: 'so_rastreio' }]) === 'verde');
ok('km do painel na saída não deixa amarelo se >= último BDO', corDoBdo(
  [{ campo: 'saida.km', estado: 'so_motorista' }, { estado: 'so_rastreio' }],
  { km_painel_ok: true },
) === 'verde');
ok('km do painel menor que o último BDO pode deixar amarelo', corDoBdo(
  [{ campo: 'saida.km', estado: 'so_motorista' }],
  { km_painel_ok: false },
) === 'amarelo');
ok('sem sinal no BDO inteiro não pinta amarelo sozinho', corDoBdo(
  [{ estado: 'so_rastreio' }],
  { sem_sinal: true },
) === 'verde');
ok('só o horário aproximado deixa amarelo', corDoBdo([{ estado: 'so_rastreio', aproximado: true }]) === 'amarelo');

const resolvido = verificarBdo({
  saida: { hora: { motorista: '2026-12-19T07:10:00', rastreio: '2026-12-19T07:40:00', origem: 'motorista' }, km: { motorista: 83232, origem: 'motorista' } },
  viagens: [],
  chegada: { hora: {}, km: {} },
  resolucoes: [{ campo: 'saida.hora', escolha: 'rastreio', motivo: 'teste' }],
});
ok('depois de resolver vermelho a cor é recalculada', resolvido.cor !== 'vermelho', resolvido.cor);

const v = verificarBdo({
  saida: { hora: { motorista: '07:10', rastreio: '07:10' }, km: { motorista: 1 } },
  viagens: [],
  chegada: { hora: {}, km: {} },
});
ok('verificação nunca altera dado sozinha', v.nunca_alterar === true);

const replay19 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'replay-SDK8H37-2026-12-19.json');
if (fs.existsSync(replay19)) {
  const pulsos = JSON.parse(fs.readFileSync(replay19, 'utf8'));
  const analise = anexarOdometros(analisarPulsos(pulsos, { dia: '2026-12-19', turno: 'manha', rota_mapa: '33BD' }), pulsos);
  const payload19 = aplicarRastreioNoPayload({
    saida: {
      hora: { rastreio: null, motorista: '', origem: 'motorista' },
      km: { rastreio: null, motorista: 83232, origem: 'motorista' },
      horimetro: { motorista: 10154, origem: 'motorista' },
    },
    viagens: [{
      rota_mapa: '33BD',
      setor: { chegada_hora: { motorista: '' }, chegada_km: { motorista: '' }, saida_hora: { motorista: '' }, saida_km: { motorista: '' } },
      aterro: { chegada_hora: { motorista: '' }, chegada_km: { motorista: '' }, saida_hora: { motorista: '' }, saida_km: { motorista: '' } },
      ticket: { numero: '417158', entrada_em: '2026-12-19T14:14:00', saida_em: '2026-12-19T14:41:00', peso_entrada: 19290, peso_saida: 11050, peso_liquido: 8240 },
    }],
    chegada: { hora: { motorista: '' }, km: { motorista: '' }, horimetro: { motorista: 10161 } },
  }, analise);
  const v19 = verificarBdo(payload19, { km_ultimo_bdo: 83000 });
  ok('BDO 19/12 SDK8H37 33BD fica verde', v19.cor === 'verde', `${v19.cor} ${JSON.stringify(v19.cruzamentos.map((c) => [c.campo, c.estado, c.aproximado]))}`);
  ok('19/12 campos automáticos são só rastreio', v19.cruzamentos.filter((c) => c.campo !== 'saida.km' && c.campo !== 'viagem1.ticket.entrada').every((c) => c.estado === 'so_rastreio' || c.estado === 'sem_dado'));
  ok('19/12 ticket digitado fica confirmado', v19.cruzamentos.find((c) => c.campo === 'viagem1.ticket.entrada')?.estado === 'confirmado');
  ok('19/12 km do painel fica só motorista', v19.cruzamentos.find((c) => c.campo === 'saida.km')?.estado === 'so_motorista');
} else {
  ok('replay 19/12 arquivo presente', false, 'rode npm run replay:rastreio');
}

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('todos ok');
