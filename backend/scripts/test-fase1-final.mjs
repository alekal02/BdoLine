import { conferirTicket } from '../src/calculo.js';
import { initDb, get, run } from '../src/db.js';
import { gravarBdo } from '../src/routes.js';
import { planejarTickets } from '../src/tickets.js';
import { normalizarVirada } from '../src/virada.js';
import { filtrarDoMotorista, pertenceAoMotorista } from '../../frontend/src/isolamento.js';
import { falhaDeRede, statusAposFalhaEnvio } from '../../frontend/src/envio.js';

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

const motA = { matricula: '111', colaborador_id: 11 };
const motB = { matricula: '222', colaborador_id: 22 };
const bdoA = { id: 'a', motorista_matricula: '111', payload: { motorista_matricula: '111', roteiro: 'A' } };
const bdoB = { id: 'b', motorista_matricula: '222', payload: { motorista_matricula: '222', roteiro: 'B' } };
const fila = [{ id: 'a', bdo: bdoA }, { id: 'b', bdo: bdoB }];

ok('1 A vê o próprio BDO', pertenceAoMotorista(bdoA, motA));
ok('1 A não vê BDO de B', !pertenceAoMotorista(bdoB, motA));
ok('1 lista de A só tem o dele', filtrarDoMotorista([bdoA, bdoB], motA).map((x) => x.id).join() === 'a');
ok('1 fila de B só envia o dele', filtrarDoMotorista(fila, motB).map((x) => x.id).join() === 'b');
ok('1 B não envia pendente de A', !filtrarDoMotorista(fila, motB).some((x) => x.id === 'a'));

const rede = new Error('sem internet');
rede.offline = true;
const recusa = new Error('Preencha ativo, placa, roteiro, data e turno.');
recusa.status = 400;
ok('2 falha de rede é rede', falhaDeRede(rede));
ok('2 recusa do servidor não é rede', !falhaDeRede(recusa));
ok('2 rede fica aguardando', statusAposFalhaEnvio(rede) === 'aguardando');
ok('2 recusa volta rascunho', statusAposFalhaEnvio(recusa) === 'rascunho');

const noite = normalizarVirada({
  data: '2026-12-19',
  saida: { hora: { motorista: '2026-12-19T19:10:00' } },
  viagens: [{ ticket: { entrada_em: '2026-12-19T01:15:00', numero: 'N1' } }],
  chegada: { hora: { motorista: '2026-12-19T03:30:00' } },
});
ok('3 ticket 01:15 vai para 20/12', noite.viagens[0].ticket.entrada_em === '2026-12-20T01:15:00', noite.viagens[0].ticket.entrada_em);
const alertasNoite = conferirTicket(
  { data: '2026-12-19', saida: noite.saida, placa: 'SDK8H37', roteiro: '02D16' },
  { ...noite.viagens[0].ticket, placa: 'SDK8H37', rota: '02D16' },
);
ok('3 sem alerta falso de data', !alertasNoite.includes('Data do ticket diferente da data do BDO.'), alertasNoite.join('|'));
const alertasDiaErrado = conferirTicket(
  { data: '2026-12-19', saida: { hora: { motorista: '2026-12-19T19:10:00' } } },
  { entrada_em: '2026-12-21T01:15:00' },
);
ok('3 dia errado continua alertando', alertasDiaErrado.includes('Data do ticket diferente da data do BDO.'));

const plano = planejarTickets([
  { ticket: { numero: 'DUP-1' } },
  { ticket: { numero: 'DUP-1' } },
]);
ok('4 planeja um único ticket', plano.gravar.length === 1 && plano.gravar[0].numero === 'DUP-1');
ok('4 alerta de repetido no mesmo BDO', plano.alertas.some((a) => /repetido neste BDO/.test(a)));

await initDb();
const id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4';
await run('DELETE FROM tickets WHERE bdo_id = ? OR numero = ?', [id, 'DUP-FINAL-4']);
await run('DELETE FROM bdos WHERE id = ?', [id]);
let gravou = false;
let erro = '';
try {
  await gravarBdo({
    usuario: { papel: 'motorista', matricula: 'TESTE-FINAL', colaborador_id: 900004 },
    body: {
      id,
      payload: {
        ativo: 'CCL-017',
        placa: 'SDK8H37',
        roteiro: '02D16',
        data: '2026-12-19',
        turno: 'noite',
        saida: { hora: { motorista: '2026-12-19T19:10:00' } },
        viagens: [
          { ticket: { numero: 'DUP-FINAL-4', placa: 'SDK8H37', rota: '02D16', entrada_em: '2026-12-19T21:00:00' } },
          { ticket: { numero: 'DUP-FINAL-4', placa: 'SDK8H37', rota: '02D16', entrada_em: '2026-12-19T23:00:00' } },
        ],
      },
    },
  }, { enviar: false });
  gravou = true;
} catch (e) {
  erro = e.message;
}
const row = await get('SELECT id, alertas FROM bdos WHERE id = ?', [id]);
const tickets = await get('SELECT COUNT(*) AS n FROM tickets WHERE numero = ?', ['DUP-FINAL-4']);
ok('4 gravou BDO com ticket repetido', gravou && row?.id === id, erro);
ok('4 só um registro do ticket', Number(tickets?.n) === 1, String(tickets?.n));
ok('4 alerta gravado no BDO', String(row?.alertas || '').includes('repetido neste BDO'), row?.alertas);
await run('DELETE FROM tickets WHERE bdo_id = ? OR numero = ?', [id, 'DUP-FINAL-4']);
await run('DELETE FROM bdos WHERE id = ?', [id]);

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('todos ok');
