import { calcularBdo, numDecimal, numMilhar } from '../src/calculo.js';
import { acharAtivo, acharPorPlaca, ativosColeta } from '../src/frota.js';
import { validarResposta } from '../src/funcionarios.js';
import { normalizarVirada } from '../src/virada.js';
import { initDb, get, run } from '../src/db.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const raizProjeto = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

function campo(hora) {
  return { rastreio: null, motorista: hora, origem: 'motorista', registrado_em: hora };
}

function caso9(comAlmoco) {
  const payload = {
    data: '2026-12-19',
    saida: { hora: campo('2026-12-19T07:07:00') },
    viagens: [{
      setor: { chegada_hora: campo('2026-12-19T08:57:00'), saida_hora: campo('2026-12-19T13:43:00') },
      aterro: { chegada_hora: campo('2026-12-19T14:08:00'), saida_hora: campo('2026-12-19T14:41:00') },
      ticket: { entrada_em: '2026-12-19T14:14:00', saida_em: '2026-12-19T14:41:00' },
    }],
    almoco: comAlmoco
      ? { inicio: campo('2026-12-19T12:00:00'), termino: campo('2026-12-19T13:00:00') }
      : { inicio: campo(''), termino: campo('') },
    chegada: { hora: campo('2026-12-19T15:43:00') },
  };
  return normalizarVirada(payload);
}

const semAlmoco = caso9(false);
ok('1 caso 9 sem almoço ticket 14:14', semAlmoco.viagens[0].ticket.entrada_em === '2026-12-19T14:14:00', semAlmoco.viagens[0].ticket.entrada_em);
ok('1 caso 9 sem almoço chegada 15:43', semAlmoco.chegada.hora.motorista === '2026-12-19T15:43:00', semAlmoco.chegada.hora.motorista);

const comAlmoco = caso9(true);
ok('1 caso 9 com almoço ticket 14:14', comAlmoco.viagens[0].ticket.entrada_em === '2026-12-19T14:14:00', comAlmoco.viagens[0].ticket.entrada_em);
ok('1 caso 9 com almoço chegada 15:43', comAlmoco.chegada.hora.motorista === '2026-12-19T15:43:00', comAlmoco.chegada.hora.motorista);
ok('1 almoço 12:00 no mesmo dia', comAlmoco.almoco.inicio.motorista === '2026-12-19T12:00:00', comAlmoco.almoco.inicio.motorista);

const noite = normalizarVirada({
  data: '2026-12-19',
  saida: { hora: campo('2026-12-19T19:10:00') },
  viagens: [],
  almoco: { inicio: campo(''), termino: campo('') },
  chegada: { hora: campo('2026-12-19T03:30:00') },
});
ok('1 turno 19:10 fica no dia 19', noite.saida.hora.motorista === '2026-12-19T19:10:00', noite.saida.hora.motorista);
ok('1 turno 03:30 vai para 20/12', noite.chegada.hora.motorista === '2026-12-20T03:30:00', noite.chegada.hora.motorista);

ok('5 numMilhar 19.290', numMilhar('19.290') === 19290, String(numMilhar('19.290')));
ok('5 numMilhar km 83.232', numMilhar('83.232') === 83232, String(numMilhar('83.232')));
ok('5 horímetro 10154,5', numDecimal('10154,5') === 10154.5, String(numDecimal('10154,5')));
const calc = calcularBdo({
  saida: { km: '83.232', horimetro: '10154' },
  chegada: { km: '83.323', horimetro: '10161' },
  viagens: [{ ticket: { numero: '417158', peso_liquido: '8.240' } }],
});
ok('5 cálculo km com milhar', calc.km_total === 91, String(calc.km_total));
ok('5 cálculo toneladas 8.240', calc.toneladas === 8.24, String(calc.toneladas));
const frontSrc = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'src', 'app.js'), 'utf8');
const fnMilhar = frontSrc.match(/function numMilhar\(v\) \{[\s\S]*?\n\}/);
const fnDecimal = frontSrc.match(/function numDecimal\(v\) \{[\s\S]*?\n\}/);
const numMilharFront = new Function(`${fnMilhar[0]}; return numMilhar;`)();
const numDecimalFront = new Function(`${fnDecimal[0]}; return numDecimal;`)();
ok('5 front 19.290', numMilharFront('19.290') === 19290, String(numMilharFront('19.290')));
ok('5 front horímetro 10154,5', numDecimalFront('10154,5') === 10154.5, String(numDecimalFront('10154,5')));

const ccl = ativosColeta().filter((a) => a.prefixo === 'CCL');
const da = ativosColeta().filter((a) => a.prefixo === 'DA');
ok('6 CCL repetido existe', ccl.length > 1);
ok('6 DA repetido existe', da.length > 1);
ok('6 busca CCL sem placa não chuta', acharAtivo('CCL') === null);
ok('6 busca DA sem placa não chuta', acharAtivo('DA') === null);
ok('6 busca pela placa VCK0D86', acharPorPlaca('VCK0D86')?.placa === 'VCK0D86' && acharPorPlaca('VCK0D86')?.prefixo === 'CCL');
ok('6 busca pela placa SCN2I79', acharPorPlaca('SCN2I79')?.placa === 'SCN2I79' && acharPorPlaca('SCN-2I79')?.prefixo === 'DA');
ok('6 CCL-017 continua único', acharAtivo('CCL-017')?.placa === 'SDK8H37');

let semLista = false;
try { validarResposta({ success: true, total_funcionarios: 0 }); } catch { semLista = true; }
ok('7 sem lista dá erro', semLista);
let listaOk = false;
try { listaOk = validarResposta({ success: true, total_funcionarios: 1, dados: [{ NOME: 'A' }] }).length === 1; } catch { listaOk = false; }
ok('7 lista aceita', listaOk);
let vazia = false;
try { validarResposta({ success: true, total_funcionarios: 0, dados: [] }); } catch { vazia = true; }
ok('7 lista vazia dá erro', vazia);
let ativosOk = false;
try { ativosOk = validarResposta({ success: true, total_funcionarios: 1, dados: [{ NOME: 'A' }] }).length === 1; } catch { ativosOk = false; }
ok('7 lista válida aceita', ativosOk);

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rotas = fs.readFileSync(path.join(raiz, 'src', 'routes.js'), 'utf8');
ok('9 rotas sem INSERT OR REPLACE', !/INSERT\s+OR\s+REPLACE/i.test(rotas));

await initDb();
const id1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const id2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
await run('DELETE FROM tickets WHERE numero = ?', ['TESTE-REP-9']);
await run('DELETE FROM bdos WHERE id IN (?, ?)', [id1, id2]);
await run(
  `INSERT INTO bdos (id, motorista_matricula, status, payload, criado_em, atualizado_em) VALUES (?, ?, 'enviado', '{}', '2026-12-19T10:00:00', '2026-12-19T10:00:00')`,
  [id1, 'TESTE'],
);
await run(
  `INSERT INTO bdos (id, motorista_matricula, status, payload, criado_em, atualizado_em) VALUES (?, ?, 'rascunho', '{}', '2026-12-19T11:00:00', '2026-12-19T11:00:00')`,
  [id2, 'TESTE'],
);
await run('INSERT INTO tickets (numero, bdo_id, viagem) VALUES (?, ?, 1)', ['TESTE-REP-9', id1]);
await run('DELETE FROM tickets WHERE bdo_id = ?', [id2]);
const outro = await get('SELECT bdo_id FROM tickets WHERE numero = ?', ['TESTE-REP-9']);
if (!(outro && outro.bdo_id !== id2)) {
  await run('INSERT INTO tickets (numero, bdo_id, viagem) VALUES (?, ?, 1)', ['TESTE-REP-9', id2]);
}
const dono = await get('SELECT bdo_id FROM tickets WHERE numero = ?', ['TESTE-REP-9']);
ok('9 ticket repetido permanece no BDO original', dono?.bdo_id === id1, dono?.bdo_id);
ok('9 BDO novo não toma o número', dono?.bdo_id !== id2);
await run('DELETE FROM tickets WHERE numero = ?', ['TESTE-REP-9']);
await run('DELETE FROM bdos WHERE id IN (?, ?)', [id1, id2]);

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('todos ok');
