import { config, recarregarFuncionarios } from './config.js';
import { all, get, run } from './db.js';
import { isoBrt } from './tempo.js';

function erroSync(mensagem, status = 502) {
  const err = new Error(mensagem);
  err.status = status;
  return err;
}

export function competenciaAtual(data = new Date()) {
  return `${isoBrt(data).slice(0, 7)}-01`;
}

export function normalizarTexto(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function chavePessoa(empresa, nome) {
  return `${normalizarTexto(empresa)}|${normalizarTexto(nome)}`;
}

export function matriculaDe(raw) {
  return String(raw?.MATRICULA ?? raw?.matricula ?? '').trim();
}

export function validarResposta(json) {
  if (!json || typeof json !== 'object') {
    throw erroSync('API de Funcionários respondeu com erro. Ninguém foi alterado.');
  }
  if (json.success !== true) {
    throw erroSync('API de Funcionários respondeu com erro. Ninguém foi alterado.');
  }
  if (!Array.isArray(json.dados)) {
    throw erroSync('API de Funcionários respondeu sem a lista. Ninguém foi alterado.');
  }
  if (!json.dados.length) {
    throw erroSync('API de Funcionários devolveu lista vazia. Ninguém foi inativado.');
  }
  const total = Number(json.total_funcionarios);
  if (!Number.isFinite(total) || total !== json.dados.length) {
    throw erroSync('API de Funcionários devolveu total diferente do número de itens. Ninguém foi alterado.');
  }
  return json.dados;
}

export function filtrarOrganograma(dados, organograma) {
  const alvo = normalizarTexto(organograma);
  return (dados || []).filter((c) => normalizarTexto(c.ORGANOGRAMA) === alvo);
}

export function agruparColaboradores(dados) {
  const grupos = new Map();
  for (const raw of dados || []) {
    const nome = String(raw.NOME || '').trim();
    const empresa = String(raw.EMPRESA || '').trim();
    if (!nome || !empresa) continue;
    const matricula = matriculaDe(raw);
    const chave = matricula ? `MAT|${matricula}` : chavePessoa(empresa, nome);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push({
      nome,
      empresa,
      cargo: String(raw.DESCRICAO_CARGO || '').trim(),
      organograma: String(raw.ORGANOGRAMA || '').trim(),
      matriculaApi: matricula,
      chave: chavePessoa(empresa, nome),
    });
  }
  const unicos = [];
  const homonimos = [];
  for (const itens of grupos.values()) {
    if (itens.length === 1) unicos.push(itens[0]);
    else homonimos.push(itens);
  }
  return { unicos, homonimos };
}

async function buscarExistente(pessoa) {
  if (pessoa.matriculaApi) {
    const porMat = await get('SELECT * FROM colaboradores WHERE matricula = ?', [pessoa.matriculaApi]);
    if (porMat) return porMat;
  }
  return get(
    'SELECT * FROM colaboradores WHERE chave = ? AND (homonimo IS NULL OR homonimo = 0)',
    [pessoa.chave],
  );
}

export async function aplicarColaboradores(dadosFilial, agora = isoBrt()) {
  if (!Array.isArray(dadosFilial) || !dadosFilial.length) {
    throw erroSync('Lista da filial vazia. Ninguém foi inativado.');
  }
  const { unicos, homonimos } = agruparColaboradores(dadosFilial);
  const vistos = new Set();
  const chavesHomonimo = new Set(homonimos.flat().map((p) => p.chave));

  for (const pessoa of unicos) {
    const existe = await buscarExistente(pessoa);
    if (existe && (existe.organograma === 'TESTE' || ['999001', '999002', '999003'].includes(String(existe.matricula || '')))) {
      continue;
    }
    if (!existe) {
      const ins = await run(
        `INSERT INTO colaboradores (matricula, nome, cargo, empresa, organograma, chave, homonimo, ativo, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`,
        [pessoa.matriculaApi || null, pessoa.nome, pessoa.cargo, pessoa.empresa, pessoa.organograma, pessoa.chave, agora],
      );
      const novoId = ins.id || (await get('SELECT id FROM colaboradores WHERE chave = ? ORDER BY id DESC LIMIT 1', [pessoa.chave]))?.id;
      if (novoId) vistos.add(novoId);
    } else {
      await run(
        `UPDATE colaboradores SET nome = ?, cargo = ?, empresa = ?, organograma = ?, chave = ?, homonimo = 0, ativo = 1, atualizado_em = ?
         WHERE id = ?`,
        [pessoa.nome, pessoa.cargo, pessoa.empresa, pessoa.organograma, pessoa.chave, agora, existe.id],
      );
      if (pessoa.matriculaApi && !String(existe.matricula || '').trim()) {
        const ocupada = await get('SELECT id FROM colaboradores WHERE matricula = ? AND id != ?', [pessoa.matriculaApi, existe.id]);
        if (!ocupada) {
          await run('UPDATE colaboradores SET matricula = ? WHERE id = ?', [pessoa.matriculaApi, existe.id]);
        }
      }
      vistos.add(existe.id);
    }
  }

  if (chavesHomonimo.size) {
    const atuais = await all('SELECT id, chave FROM colaboradores');
    for (const row of atuais) {
      if (chavesHomonimo.has(row.chave)) {
        await run('UPDATE colaboradores SET homonimo = 1, atualizado_em = ? WHERE id = ?', [agora, row.id]);
        vistos.add(row.id);
      }
    }
  }

  const organograma = dadosFilial[0]?.ORGANOGRAMA || config.funcionariosOrganograma;
  const atuais = await all(
    `SELECT id FROM colaboradores
     WHERE organograma = ?
       AND organograma != 'TESTE'
       AND (matricula IS NULL OR matricula NOT IN ('999001', '999002', '999003'))`,
    [organograma],
  );
  for (const row of atuais) {
    if (!vistos.has(row.id)) {
      await run('UPDATE colaboradores SET ativo = 0, atualizado_em = ? WHERE id = ?', [agora, row.id]);
    }
  }

  const porCargo = {};
  const lista = await all(
    'SELECT cargo FROM colaboradores WHERE ativo = 1 AND organograma = ?',
    [organograma],
  );
  for (const row of lista) {
    const cargo = row.cargo || 'sem cargo';
    porCargo[cargo] = (porCargo[cargo] || 0) + 1;
  }
  return {
    total: lista.length,
    por_cargo: porCargo,
    homonimos: homonimos.length,
    aviso_homonimos: homonimos.length
      ? `${homonimos.length} nome(s) repetido(s) na mesma empresa. Não foram juntados.`
      : '',
  };
}

async function getJson() {
  recarregarFuncionarios();
  if (!config.funcionariosApiToken) {
    throw erroSync('FUNCIONARIOS_API_TOKEN vazio em env/.env.', 0);
  }
  const url = `${config.funcionariosApiUrl}?competencia=${competenciaAtual()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${config.funcionariosApiToken}` },
  });
  const texto = await res.text();
  let json = {};
  try { json = texto ? JSON.parse(texto) : {}; } catch { json = {}; }
  if (!res.ok) {
    throw erroSync(json.erro || json.error || `API de Funcionários HTTP ${res.status}`, res.status);
  }
  return json;
}

export async function sincronizarFuncionarios() {
  const agora = isoBrt();
  try {
    const json = await getJson();
    const dados = validarResposta(json);
    const filial = filtrarOrganograma(dados, config.funcionariosOrganograma);
    if (!filial.length) {
      throw erroSync('Nenhum colaborador no organograma da filial. Ninguém foi inativado.');
    }
    const resultado = await aplicarColaboradores(filial, agora);
    await run(
      'INSERT INTO sincronizacoes (fonte, ok, detalhe, em) VALUES (?, 1, ?, ?)',
      ['funcionarios', JSON.stringify({
        organograma: config.funcionariosOrganograma,
        total: resultado.total,
        homonimos: resultado.homonimos,
      }), agora],
    );
    await run(
      `INSERT INTO configuracoes (chave, valor) VALUES ('funcionarios_sync', ?)
       ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`,
      [agora],
    );
    return {
      ok: true,
      organograma: config.funcionariosOrganograma,
      ...resultado,
    };
  } catch (err) {
    await run(
      'INSERT INTO sincronizacoes (fonte, ok, detalhe, em) VALUES (?, 0, ?, ?)',
      ['funcionarios', String(err.message || err), agora],
    );
    return { ok: false, erro: String(err.message || err), status: err.status || 0 };
  }
}

export async function ultimaSync() {
  return get('SELECT ok, detalhe, em FROM sincronizacoes WHERE fonte = ? ORDER BY id DESC LIMIT 1', ['funcionarios']);
}

export function funcionariosPronto() {
  return Boolean(config.funcionariosApiToken);
}
