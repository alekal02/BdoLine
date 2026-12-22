import {
  etapaPorRastreio, inicioDaEtapa, pesoLiquido, preencherTicketAutomatico, formatarDataBr, proximaEtapaManual,
} from '../../frontend/src/agora.js';

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

ok('data em dia/mês/ano', formatarDataBr('2026-12-19') === '19/12/2026');
ok('líquido 19290-11050', pesoLiquido('19290', '11050') === '8240');
ok('sem rastreio avança etapa', proximaEtapaManual('Na garagem') === 'Indo para a rota');

const payload = { rota_mapa: '33BD', viagens: [{ rota_mapa: '33BD', destino: '' }] };
ok('sem pulso fica na garagem', etapaPorRastreio({ sem_pulso: true }, payload) === 'Na garagem');
ok('saiu da base indo para a rota', etapaPorRastreio({
  sem_pulso: false, saida_base: { valor: '2026-12-19T07:10:00' }, na_base: false, no_aterro: false, viagens: [{}],
}, payload) === 'Indo para a rota');
ok('no aterro', etapaPorRastreio({
  sem_pulso: false, saida_base: { valor: 'x' }, no_aterro: true, viagens: [{ aterro: { entrada: { valor: '2026-12-19T14:10:00' } } }],
}, payload) === 'No aterro');
ok('saiu do aterro pede destino', etapaPorRastreio({
  sem_pulso: false, saida_base: { valor: 'x' }, no_aterro: false,
  viagens: [{ aterro: { entrada: { valor: 'a' }, saida: { valor: '2026-12-19T14:44:00' } } }],
}, payload) === 'Escolher destino');
ok('2ª viagem fica indo para a rota até a entrada', etapaPorRastreio({
  sem_pulso: false, saida_base: { valor: '2026-12-18T07:10:00' }, na_base: false, no_aterro: false,
  rota_detectada: { codigo: '13AD' },
  viagens: [
    { setor: { entrada: { valor: 'a' }, saida: { valor: 'b' } }, aterro: { entrada: { valor: 'c' }, saida: { valor: 'd' } }, rotas: [{ codigo: '13AD', entrada: { valor: 'a' }, saida: { valor: 'b' } }] },
    { rotas: [] },
  ],
}, { viagens: [{ destino: 'mesma_rota', rota_mapa: '13AD' }, { destino: '', rota_mapa: '66DN' }] }) === 'Indo para a rota');
ok('2ª viagem indo para a rota conta da saída do aterro', inicioDaEtapa('Indo para a rota', {
  saida_base: { valor: '2026-12-18T07:10:00' },
  viagens: [
    { aterro: { saida: { valor: '2026-12-18T12:40:10' } } },
    {},
  ],
}, { viagens: [{ destino: 'outra_rota' }, { destino: '', rota_mapa: '66DN' }] }) === '2026-12-18T12:40:10');
ok('1ª viagem indo para a rota conta da saída da base', inicioDaEtapa('Indo para a rota', {
  saida_base: { valor: '2026-12-19T07:10:00' },
  viagens: [{}],
}, payload) === '2026-12-19T07:10:00');
ok('2ª viagem na rota depois da entrada', etapaPorRastreio({
  sem_pulso: false, saida_base: { valor: 'x' }, na_base: false, no_aterro: false,
  viagens: [
    { aterro: { entrada: { valor: 'c' }, saida: { valor: 'd' } } },
    { setor: { entrada: { valor: '2026-12-18T14:13:00' } }, rotas: [{ codigo: '66DN', entrada: { valor: '2026-12-18T14:13:00' } }] },
  ],
}, { viagens: [{ destino: 'outra_rota' }, { destino: '', rota_mapa: '66DN' }] }) === 'Na rota');
ok('passagem na base não prende se já saiu', etapaPorRastreio({
  sem_pulso: false, saida_base: { valor: 'x' }, na_base: false, retorno_base: { valor: '2026-12-19T14:58:00' },
  viagens: [{ aterro: { entrada: { valor: 'a' }, saida: { valor: 'b' } } }],
}, { viagens: [{ destino: 'base' }] }) === 'Voltando para a base');

const ticket = preencherTicketAutomatico({}, { placa: 'SDK8H37', motorista_nome: 'MOTORISTA TESTE', roteiro: '02D16' }, {
  produto: 'RSD', fornecedor: 'F', cliente: 'C', tipo_carga: 'SECO', operador: 'OP',
});
ok('ticket repete placa e produto', ticket.placa === 'SDK8H37' && ticket.produto === 'RSD' && ticket.fornecedor === 'F');
ok('ticket não repete operador', !ticket.operador);
ok('líquido vazio sem os dois pesos', pesoLiquido('19290', '') === '' && pesoLiquido('', '11050') === '');

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase3b ok');
