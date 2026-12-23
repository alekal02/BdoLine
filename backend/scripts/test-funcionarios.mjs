import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb, get, run } from '../src/db.js';
import {
  agruparColaboradores,
  aplicarColaboradores,
  chavePessoa,
  competenciaAtual,
  filtrarOrganograma,
  normalizarTexto,
  validarResposta,
} from '../src/funcionarios.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const projeto = path.join(raiz, '..');

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

ok('competencia do mês', /^\d{4}-\d{2}-01$/.test(competenciaAtual()));
ok('normaliza nome', normalizarTexto('  Ana   Silva ') === 'ANA SILVA');
ok('chave empresa+nome', chavePessoa('Consorcio', 'Ana Silva') === chavePessoa('CONSORCIO', 'ana  silva'));

let erro = false;
try { validarResposta({ success: false, dados: [{ NOME: 'A' }], total_funcionarios: 1 }); } catch { erro = true; }
ok('erro da API é recusado', erro);
let vazia = false;
try { validarResposta({ success: true, total_funcionarios: 0, dados: [] }); } catch { vazia = true; }
ok('lista vazia é recusada', vazia);
let totalDiff = false;
try { validarResposta({ success: true, total_funcionarios: 2, dados: [{ NOME: 'A' }] }); } catch { totalDiff = true; }
ok('total diferente é recusado', totalDiff);
ok(
  'filtra organograma',
  filtrarOrganograma(
    [{ ORGANOGRAMA: 'APARECIDA' }, { ORGANOGRAMA: 'LONDRINA' }],
    'APARECIDA',
  ).length === 1,
);

const grupos = agruparColaboradores([
  { EMPRESA: 'EMP', NOME: 'Ana Silva', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'COLETOR' },
  { EMPRESA: 'EMP', NOME: 'Ana  Silva', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'MOTORISTA' },
  { EMPRESA: 'EMP', NOME: 'Bruno Souza', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'FISCAL DE TURMA' },
]);
ok('homonimo não junta', grupos.homonimos.length === 1 && grupos.unicos.length === 1);

const fonte = [
  fs.readFileSync(path.join(raiz, 'src', 'funcionarios.js'), 'utf8'),
  fs.readFileSync(path.join(raiz, 'src', 'config.js'), 'utf8'),
  fs.readFileSync(path.join(raiz, 'src', 'routes.js'), 'utf8'),
  fs.readFileSync(path.join(raiz, 'server.js'), 'utf8'),
  fs.readFileSync(path.join(projeto, 'frontend', 'src', 'app.js'), 'utf8'),
  fs.readFileSync(path.join(projeto, 'env', '.env.example'), 'utf8'),
].join('\n');
ok('código sem PontoMais', !/pontomais|PontoMais|PONTOMAIS/.test(fonte));
ok('botão Atualizar colaboradores', fs.readFileSync(path.join(projeto, 'frontend', 'src', 'trafego.js'), 'utf8').includes('Atualizar colaboradores'));
ok('sem arquivo pontomais.js', !fs.existsSync(path.join(raiz, 'src', 'pontomais.js')));

await initDb();
await run("DELETE FROM colaboradores WHERE organograma = 'TESTE-ORG'");
await run(
  `INSERT INTO colaboradores (matricula, nome, cargo, empresa, organograma, chave, ativo, pin_hash, primeiro_acesso_liberado, atualizado_em)
   VALUES ('888001', 'Carla Teste', 'MOTORISTA', 'EMP', 'TESTE-ORG', ?, 1, 'pin-guardado', 1, '2026-12-01T00:00:00')`,
  [chavePessoa('EMP', 'Carla Teste')],
);
await run(
  `INSERT INTO colaboradores (matricula, nome, cargo, empresa, organograma, chave, ativo, pin_hash, primeiro_acesso_liberado, atualizado_em)
   VALUES ('888002', ' some Some', 'COLETOR', 'EMP', 'TESTE-ORG', ?, 1, 'pin-outro', 1, '2026-12-01T00:00:00')`,
  [chavePessoa('EMP', ' some Some')],
);

let recusouVazia = false;
try { await aplicarColaboradores([]); } catch { recusouVazia = true; }
const aindaAtivos = await get("SELECT COUNT(*) AS n FROM colaboradores WHERE organograma = 'TESTE-ORG' AND ativo = 1");
ok('lista vazia não inativa', recusouVazia && Number(aindaAtivos?.n) === 2, String(aindaAtivos?.n));

await aplicarColaboradores([
  { EMPRESA: 'EMP', NOME: 'Carla Teste', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'MOTORISTA COLETA' },
]);
const carla = await get("SELECT matricula, pin_hash, primeiro_acesso_liberado, cargo, ativo FROM colaboradores WHERE matricula = '888001'");
ok('sync preserva matrícula', carla?.matricula === '888001');
ok('sync preserva PIN', carla?.pin_hash === 'pin-guardado' && Number(carla?.primeiro_acesso_liberado) === 1);
ok('sync atualiza cargo', carla?.cargo === 'MOTORISTA COLETA' && Number(carla?.ativo) === 1);
const sumiu = await get("SELECT ativo, matricula, pin_hash FROM colaboradores WHERE matricula = '888002'");
ok('quem sumiu fica inativo', Number(sumiu?.ativo) === 0);
ok('inativar não apaga matrícula nem PIN', sumiu?.matricula === '888002' && sumiu?.pin_hash === 'pin-outro');

await aplicarColaboradores([
  { EMPRESA: 'EMP', NOME: 'Carla Teste', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'MOTORISTA' },
  { EMPRESA: 'EMP', NOME: 'Diego Um', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'COLETOR' },
  { EMPRESA: 'EMP', NOME: 'Diego Um', ORGANOGRAMA: 'TESTE-ORG', DESCRICAO_CARGO: 'COLETOR' },
]);
const diegos = await get("SELECT COUNT(*) AS n FROM colaboradores WHERE organograma = 'TESTE-ORG' AND nome = 'Diego Um'");
ok('homonimos não viram um só cadastro', Number(diegos?.n) === 0, String(diegos?.n));

await run("DELETE FROM colaboradores WHERE organograma = 'TESTE-ORG'");

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('todos ok');
