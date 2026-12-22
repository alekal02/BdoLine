import { config } from '../src/config.js';
import { all, initDb, run } from '../src/db.js';

if (config.nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
  console.error('seed:limpar recusado com NODE_ENV=production.');
  process.exit(1);
}

await initDb();
const testes = await all(
  `SELECT id, matricula FROM colaboradores
   WHERE organograma = 'TESTE' AND matricula IN ('999001', '999002', '999003')`,
);
const ids = testes.map((c) => c.id);
const mats = testes.map((c) => c.matricula).filter(Boolean);

if (ids.length) {
  const bdos = await all(
    `SELECT id FROM bdos WHERE motorista_id IN (${ids.map(() => '?').join(',')})
     OR motorista_matricula IN (${mats.map(() => '?').join(',') || "''"})`,
    [...ids, ...mats],
  );
  for (const bdo of bdos) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [bdo.id]);
    await run('DELETE FROM correcoes WHERE bdo_id = ?', [bdo.id]);
    await run('DELETE FROM bdos WHERE id = ?', [bdo.id]);
  }
  await run(
    `DELETE FROM colaboradores WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids,
  );
}

console.log('seed:limpar ok');
