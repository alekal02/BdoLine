import { config } from '../src/config.js';
import { initDb, get, run } from '../src/db.js';
import { chavePessoa } from '../src/funcionarios.js';
import { isoBrt } from '../src/tempo.js';

if (config.nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
  console.error('seed:teste recusado com NODE_ENV=production.');
  process.exit(1);
}

const TESTES = [
  { nome: 'MOTORISTA TESTE', matricula: '999001', cargo: 'MOTORISTA', liberado: 1 },
  { nome: 'COLETOR TESTE', matricula: '999002', cargo: 'COLETOR', liberado: 0 },
  { nome: 'FISCAL TESTE', matricula: '999003', cargo: 'FISCAL', liberado: 0 },
];

await initDb();
const agora = isoBrt();

for (const item of TESTES) {
  const existenteMat = await get('SELECT id, nome, organograma FROM colaboradores WHERE matricula = ?', [item.matricula]);
  if (existenteMat && existenteMat.organograma !== 'TESTE') {
    console.error(`Matrícula ${item.matricula} já está em funcionário real. Seed recusado.`);
    process.exit(1);
  }
  const chave = chavePessoa('TESTE LOCAL', item.nome);
  const existente = existenteMat || await get(
    'SELECT id FROM colaboradores WHERE organograma = ? AND nome = ?',
    ['TESTE', item.nome],
  );
  if (!existente) {
    await run(
      `INSERT INTO colaboradores (matricula, nome, cargo, empresa, organograma, chave, homonimo, ativo, pin_hash, primeiro_acesso_liberado, atualizado_em)
       VALUES (?, ?, ?, 'TESTE LOCAL', 'TESTE', ?, 0, 1, NULL, ?, ?)`,
      [item.matricula, item.nome, item.cargo, chave, item.liberado, agora],
    );
  } else {
    await run(
      `UPDATE colaboradores SET matricula = ?, nome = ?, cargo = ?, empresa = 'TESTE LOCAL', organograma = 'TESTE',
         chave = ?, homonimo = 0, ativo = 1, pin_hash = NULL, primeiro_acesso_liberado = ?, atualizado_em = ?
       WHERE id = ?`,
      [item.matricula, item.nome, item.cargo, chave, item.liberado, agora, existente.id],
    );
  }
}

const reaisComMatTeste = await get(
  `SELECT COUNT(*) AS n FROM colaboradores
   WHERE matricula IN ('999001', '999002', '999003') AND (organograma IS NULL OR organograma != 'TESTE')`,
);
if (Number(reaisComMatTeste?.n)) {
  console.error('Há funcionário real com matrícula de teste.');
  process.exit(1);
}

console.log('seed:teste ok');
