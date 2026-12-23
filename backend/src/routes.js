import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { all, get, run, transaction } from './db.js';
import {
  autenticarMotorista,
  autenticarTrafego,
  buscarColaboradorMotorista,
  assinar,
  exigirAuth,
  exigirMotorista,
  exigirTrafego,
} from './auth.js';
import { ativosColeta, acharAtivo, acharPorPlaca, normPlaca } from './frota.js';
import { calcularBdo, conferirTicket, validarCrescente } from './calculo.js';
import { verificarBdo } from './verificacao.js';
import { contextoVerificacao } from './contexto-verificacao.js';
import { planejarTickets } from './tickets.js';
import { normalizarVirada } from './virada.js';
import { isoBrt } from './tempo.js';
import { sincronizarFuncionarios, ultimaSync } from './funcionarios.js';
import { config, recarregarFuncionarios } from './config.js';
import {
  analisarPulsos,
  anexarOdometros,
  aplicarRastreioNoPayload,
  caminhoesEmRota,
  conferirDestino,
  pulsoAtual,
  pulsosDoTurno,
} from './rastreio.js';
import { listarRotasPublicas } from './rotas.js';
import { acompanharBdo, estadoAcompanhamento, gravarAlertaUnico } from './acompanhamento.js';
import { caminhoAteDestino } from './caminho.js';
import { aplicarAvancoNoPayload, carregarTrajetoria, listarPartes } from './trajetoria.js';
import {
  avaliarBdo,
  corrigirCampo,
  detalheBdoTrafego,
  gerarExcelTrafego,
  gerarPdfBdo,
  listarBdosTrafego,
} from './painel.js';

const router = Router();

function publicoColab(row) {
  if (!row) return null;
  return {
    id: row.id,
    matricula: row.matricula,
    nome: row.nome,
    cargo: row.cargo,
    empresa: row.empresa,
    organograma: row.organograma,
    homonimo: !!row.homonimo,
    ativo: !!row.ativo,
    primeiro_acesso_liberado: !!row.primeiro_acesso_liberado,
    tem_pin: !!row.pin_hash,
  };
}

function papelCargo(cargo) {
  const c = String(cargo || '').toLowerCase();
  if (/motorista/.test(c)) return 'motorista';
  if (/coletor|gari|ajudante/.test(c)) return 'coletor';
  if (/fiscal/.test(c)) return 'fiscal';
  return 'outro';
}

router.post('/auth/trafego', async (req, res) => {
  const usuario = await autenticarTrafego(req.body?.login, req.body?.senha);
  if (!usuario) return res.status(401).json({ erro: 'Login ou senha inválidos.' });
  res.json({ token: assinar(usuario), usuario });
});

router.get('/auth/motoristas', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.json([]);
  const { normalizarTexto } = await import('./funcionarios.js');
  const alvo = normalizarTexto(q);
  const rows = await all(
    `SELECT id, nome, cargo, matricula, pin_hash, ativo, primeiro_acesso_liberado
     FROM colaboradores WHERE ativo = 1 AND primeiro_acesso_liberado = 1`,
  );
  const lista = rows
    .filter((row) => /motorista/i.test(row.cargo || ''))
    .filter((row) => normalizarTexto(row.nome).includes(alvo))
    .slice(0, 8)
    .map((row) => ({ id: row.id, nome: row.nome }));
  res.json(lista);
});

router.post('/auth/motorista', async (req, res) => {
  const resultado = await autenticarMotorista(req.body?.matricula, req.body?.pin, req.body?.colaborador_id);
  if (resultado.erro) return res.status(401).json({ erro: resultado.erro });
  if (resultado.precisaPin) {
    return res.json({
      precisa_pin: true,
      matricula: resultado.colaborador.matricula,
      nome: resultado.colaborador.nome,
    });
  }
  res.json({ token: assinar(resultado.usuario), usuario: resultado.usuario });
});

router.post('/auth/primeiro-acesso', async (req, res) => {
  const matricula = String(req.body?.matricula || req.body?.nome || '').trim();
  const pin = String(req.body?.pin || '').trim();
  if (!/^\d{4,8}$/.test(pin)) return res.status(400).json({ erro: 'PIN deve ter 4 a 8 dígitos.' });
  const achado = await buscarColaboradorMotorista({
    matricula,
    nome: req.body?.nome,
    colaboradorId: req.body?.colaborador_id,
  });
  if (achado?.erro) return res.status(400).json({ erro: achado.erro });
  const colab = achado;
  if (!colab || !colab.ativo) return res.status(404).json({ erro: 'Motorista não encontrado.' });
  if (!colab.primeiro_acesso_liberado) return res.status(403).json({ erro: 'Primeiro acesso ainda não liberado.' });
  if (colab.pin_hash) return res.status(409).json({ erro: 'PIN já criado. Use o login.' });
  await run('UPDATE colaboradores SET pin_hash = ? WHERE id = ?', [bcrypt.hashSync(pin, 10), colab.id]);
  const usuario = {
    id: colab.id,
    login: colab.matricula,
    papel: 'motorista',
    colaborador_id: colab.id,
    matricula: colab.matricula,
    nome: colab.nome,
  };
  res.json({ token: assinar(usuario), usuario });
});

router.get('/auth/me', exigirAuth, (req, res) => {
  res.json({ usuario: req.usuario });
});

router.use(exigirAuth);

router.get('/ativos', (_req, res) => {
  res.json(ativosColeta());
});

router.get('/rotas-mapa', (_req, res) => {
  res.json(listarRotasPublicas());
});

router.get('/trajetoria/:codigo', (req, res) => {
  const codigo = String(req.params.codigo || '').trim().toUpperCase();
  const partes = listarPartes(codigo);
  if (!partes.length) return res.json({ codigo, disponivel: false, partes: [] });
  res.json({ codigo, disponivel: true, partes });
});

router.get('/trajetoria/:codigo/:parte', (req, res) => {
  const codigo = String(req.params.codigo || '').trim().toUpperCase();
  const parte = Number(req.params.parte) || 1;
  const dados = carregarTrajetoria(codigo, parte);
  if (!dados) return res.status(404).json({ erro: 'trajetória ainda não disponível', disponivel: false });
  res.json(dados);
});

router.get('/caminho', async (req, res) => {
  try {
    const placa = String(req.query.placa || '');
    const etapa = String(req.query.etapa || '');
    const rota = String(req.query.rota || '');
    const parte = Number(req.query.parte) || 1;
    let origem = null;
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) origem = { lat, lon };
    if (!origem && placa) {
      try {
        const pulso = await pulsoAtual(placa);
        if (pulso?.lat != null) origem = { lat: pulso.lat, lon: pulso.lon };
      } catch { /* sem pulso agora */ }
    }
    const resultado = await caminhoAteDestino({
      placa,
      etapa,
      rota,
      parte,
      origem,
      agora: isoBrt(),
    });
    res.json(resultado);
  } catch {
    res.json({
      linha: null,
      waze: '',
      sem_caminho: true,
      sem_chave: !config.orsApiKey,
    });
  }
});

router.get('/rastreio/pulso', async (req, res) => {
  try {
    const pulso = await pulsoAtual(req.query.placa);
    if (!pulso) return res.json({ sem_dado: true, motivo: 'sem pulso' });
    res.json({ sem_dado: false, pulso });
  } catch (err) {
    res.json({ sem_dado: true, motivo: err.message || 'sem dado' });
  }
});

function pulsosReplayLocal(placa, dia, ate) {
  if (config.nodeEnv === 'production') return null;
  const arquivo = path.join(config.rootDir, 'data', `replay-${normPlaca(placa)}-${dia}.json`);
  if (!fs.existsSync(arquivo)) return [];
  const pulsos = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  return ate ? pulsos.filter((p) => String(p.em) <= ate) : pulsos;
}

router.get('/rastreio/jornada', async (req, res) => {
  try {
    const placa = String(req.query.placa || '');
    const dia = String(req.query.data || '').slice(0, 10);
    const ate = String(req.query.ate || '');
    if (!placa || !dia) return res.status(400).json({ erro: 'Informe placa e data.' });
    const turno = String(req.query.turno || '');
    const { lerRelogioFalso } = await import('./rastreio-falso.js');
    if (lerRelogioFalso()?.offline) {
      return res.json({ sem_dado: true, api_fora: true, motivo: 'sem dado', analise: analisarPulsos([]) });
    }
    const replay = String(req.query.replay || '') === '1' ? pulsosReplayLocal(placa, dia, ate) : null;
    const pulsos = replay || await pulsosDoTurno(placa, dia, turno, ate || undefined);
    if (!pulsos.length) return res.json({ sem_dado: true, motivo: 'sem pulso', analise: analisarPulsos([]) });
    const analise = anexarOdometros(
      analisarPulsos(pulsos, { dia, rota_mapa: req.query.rota_mapa, turno }),
      pulsos,
    );
    const aviso = conferirDestino(analise, req.query.rota_mapa);
    const payloadAvanco = aplicarAvancoNoPayload({
      rota_mapa: req.query.rota_mapa,
      viagens: [{ rota_mapa: req.query.rota_mapa }],
      trajetoria: {},
    }, pulsos);
    res.json({ sem_dado: false, pulsos: pulsos.length, analise, aviso_rota: aviso, trajetoria: payloadAvanco.trajetoria });
  } catch (err) {
    res.json({ sem_dado: true, api_fora: true, motivo: err.message || 'sem dado', analise: analisarPulsos([]) });
  }
});

router.post('/rastreio/aplicar', async (req, res) => {
  try {
    const placa = String(req.body?.placa || '');
    const dia = String(req.body?.data || '').slice(0, 10);
    const pulsos = await pulsosDoTurno(placa, dia, req.body?.turno, req.body?.ate);
    const analise = anexarOdometros(
      analisarPulsos(pulsos, { dia, rota_mapa: req.body?.rota_mapa, turno: req.body?.turno }),
      pulsos,
    );
    const payload = aplicarRastreioNoPayload(req.body?.payload || {}, analise);
    res.json({ sem_dado: !pulsos.length, analise, payload, aviso_rota: conferirDestino(analise, req.body?.rota_mapa) });
  } catch (err) {
    res.json({
      sem_dado: true,
      motivo: err.message || 'sem dado',
      analise: analisarPulsos([]),
      payload: req.body?.payload || {},
    });
  }
});

router.get('/rastreio/em-rota', async (_req, res) => {
  try {
    res.json(await caminhoesEmRota());
  } catch {
    res.json([]);
  }
});

router.post('/rastreio/alerta', exigirAuth, async (req, res) => {
  const resultado = await gravarAlertaUnico({
    bdo_id: req.body?.bdo_id || '',
    placa: req.body?.placa || '',
    tipo: req.body?.tipo || 'aviso',
    detalhe: req.body?.detalhe || '',
    viagem: req.body?.viagem || 0,
  });
  res.json(resultado);
});

router.get('/rastreio/estado/:id', async (req, res) => {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ erro: 'BDO não encontrado.' });
  if (req.usuario.papel === 'motorista' && row.motorista_matricula !== req.usuario.matricula) {
    return res.status(403).json({ erro: 'Este BDO é de outro motorista.' });
  }
  const { lerRelogioFalso } = await import('./rastreio-falso.js');
  if (lerRelogioFalso()?.offline) {
    const estadoOff = await estadoAcompanhamento(row.id);
    const atualOff = await get('SELECT payload FROM bdos WHERE id = ?', [row.id]);
    return res.json({
      api_fora: true,
      sem_dado: true,
      analise: estadoOff?.analise ? JSON.parse(estadoOff.analise) : analisarPulsos([]),
      payload: JSON.parse(atualOff?.payload || row.payload || '{}'),
      atualizado_em: estadoOff?.atualizado_em || null,
    });
  }
  let estado = await estadoAcompanhamento(row.id);
  if (row.status !== 'enviado') {
    try { await acompanharBdo(row); } catch { /* sem rastreio agora */ }
    estado = await estadoAcompanhamento(row.id);
  }
  const atual = await get('SELECT payload FROM bdos WHERE id = ?', [row.id]);
  const payloadAtual = JSON.parse(atual?.payload || row.payload || '{}');
  const analise = estado?.analise ? JSON.parse(estado.analise) : analisarPulsos([]);
  const rota = payloadAtual.viagens?.[payloadAtual.viagens.length - 1]?.rota_mapa
    || payloadAtual.viagens?.[0]?.rota_mapa
    || payloadAtual.rota_mapa
    || '';
  res.json({
    analise,
    payload: payloadAtual,
    aviso_rota: conferirDestino(analise, rota, 0),
    atualizado_em: estado?.atualizado_em || null,
    trajetoria: payloadAtual.trajetoria || null,
  });
});

router.post('/trafego/resolver/:id', exigirTrafego, async (req, res) => {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ erro: 'BDO não encontrado.' });
  const campo = String(req.body?.campo || '').trim();
  const escolha = String(req.body?.escolha || '').trim();
  const motivo = String(req.body?.motivo || '').trim();
  if (!campo || !escolha || !motivo) {
    return res.status(400).json({ erro: 'Informe campo, escolha e motivo.' });
  }
  const payload = JSON.parse(row.payload || '{}');
  payload.resolucoes = Array.isArray(payload.resolucoes) ? payload.resolucoes : [];
  payload.resolucoes.push({
    campo,
    escolha,
    motivo,
    autor: req.usuario.login || req.usuario.nome || 'trafego',
    em: isoBrt(),
    original: payload.verificacao?.cruzamentos?.find((c) => c.campo === campo) || null,
  });
  await run(
    'INSERT INTO correcoes (bdo_id, campo, valor_antigo, valor_novo, autor, motivo, em) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [row.id, campo, JSON.stringify(payload.resolucoes.at(-1).original), escolha, req.usuario.login || 'trafego', motivo, isoBrt()],
  );
  const placa = normPlaca(row.placa || payload.placa);
  payload.verificacao = verificarBdo(payload, await contextoVerificacao(placa, row.id));
  let calculos = {};
  try { calculos = JSON.parse(row.calculos || '{}'); } catch { calculos = {}; }
  calculos.cor = payload.verificacao.cor;
  await run(
    'UPDATE bdos SET payload = ?, calculos = ?, atualizado_em = ? WHERE id = ?',
    [JSON.stringify(payload), JSON.stringify(calculos), isoBrt(), row.id],
  );
  res.json({ ok: true, payload, cor: payload.verificacao.cor });
});

router.get('/rastreio/alertas', exigirTrafego, async (_req, res) => {
  res.json(await all('SELECT * FROM alertas_rastreio ORDER BY id DESC LIMIT 50'));
});

router.get('/ativos/:codigo', (req, res) => {
  const ativo = acharPorPlaca(req.params.codigo) || acharAtivo(req.params.codigo);
  if (!ativo) return res.status(404).json({ erro: 'Ativo não encontrado.' });
  res.json(ativo);
});

router.get('/colaboradores', async (req, res) => {
  const rows = await all(
    `SELECT id, matricula, nome, cargo, empresa, organograma, homonimo, ativo, primeiro_acesso_liberado, pin_hash
     FROM colaboradores WHERE ativo = 1 ORDER BY nome`,
  );
  const papel = String(req.query.papel || '');
  const lista = rows.map((row) => ({ ...publicoColab(row), papel: papelCargo(row.cargo) }));
  res.json(papel ? lista.filter((c) => c.papel === papel) : lista);
});

router.get('/colaboradores/status', async (_req, res) => {
  recarregarFuncionarios();
  const sync = await ultimaSync();
  const total = await get(
    `SELECT COUNT(*) AS n FROM colaboradores
     WHERE ativo = 1 AND (organograma IS NULL OR organograma != 'TESTE')`,
  );
  const homonimos = await get('SELECT COUNT(*) AS n FROM colaboradores WHERE homonimo = 1');
  res.json({
    token_configurado: Boolean(config.funcionariosApiToken),
    organograma: config.funcionariosOrganograma || null,
    ultima: sync || null,
    colaboradores_ativos: total?.n || 0,
    homonimos: homonimos?.n || 0,
  });
});

router.post('/colaboradores/atualizar', exigirTrafego, async (_req, res) => {
  const resultado = await sincronizarFuncionarios();
  if (!resultado.ok) return res.status(502).json(resultado);
  res.json(resultado);
});

router.get('/trafego/bdos', exigirTrafego, async (req, res) => {
  res.json(await listarBdosTrafego(req.query || {}));
});

router.get('/trafego/bdos/:id', exigirTrafego, async (req, res) => {
  const det = await detalheBdoTrafego(req.params.id);
  if (!det) return res.status(404).json({ erro: 'BDO não encontrado.' });
  res.json(det);
});

router.post('/trafego/corrigir/:id', exigirTrafego, async (req, res) => {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ erro: 'BDO não encontrado.' });
  try {
    const resultado = await corrigirCampo(row, {
      campo: req.body?.campo,
      valor: req.body?.valor,
      motivo: req.body?.motivo,
      autor: req.usuario.login || req.usuario.nome || 'trafego',
    });
    res.json({ ok: true, ...resultado, detalhe: await detalheBdoTrafego(row.id) });
  } catch (err) {
    res.status(err.status || 500).json({ erro: err.message });
  }
});

router.post('/trafego/avaliar/:id', exigirTrafego, async (req, res) => {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ erro: 'BDO não encontrado.' });
  try {
    const avaliacao = await avaliarBdo(row, {
      resultado: req.body?.resultado,
      observacao: req.body?.observacao,
      autor: req.usuario.login || req.usuario.nome || 'trafego',
    });
    res.json({ ok: true, avaliacao });
  } catch (err) {
    res.status(err.status || 500).json({ erro: err.message });
  }
});

router.get('/trafego/pdf/:id', exigirTrafego, async (req, res) => {
  const pdf = await gerarPdfBdo(req.params.id);
  if (!pdf) return res.status(404).json({ erro: 'BDO não encontrado.' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="bdo-${req.params.id}.pdf"`);
  res.send(pdf);
});

router.get('/trafego/excel', exigirTrafego, async (req, res) => {
  const excel = await gerarExcelTrafego(req.query || {});
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${excel.nome}"`);
  res.send(excel.buf);
});

router.get('/trafego/colaboradores', exigirTrafego, async (_req, res) => {
  const rows = await all(
    `SELECT id, matricula, nome, cargo, empresa, organograma, homonimo, ativo, primeiro_acesso_liberado, pin_hash
     FROM colaboradores ORDER BY ativo DESC, nome`,
  );
  res.json(rows.map((row) => ({ ...publicoColab(row), papel: papelCargo(row.cargo) })));
});

router.post('/trafego/liberar/:id', exigirTrafego, async (req, res) => {
  const colab = await get('SELECT id, matricula FROM colaboradores WHERE id = ?', [Number(req.params.id)]);
  if (!colab) return res.status(404).json({ erro: 'Colaborador não encontrado.' });
  const matricula = String(req.body?.matricula || colab.matricula || '').trim();
  if (!matricula) return res.status(400).json({ erro: 'Informe a matrícula para liberar o primeiro acesso.' });
  const outro = await get('SELECT id FROM colaboradores WHERE matricula = ? AND id != ?', [matricula, colab.id]);
  if (outro) return res.status(409).json({ erro: 'Matrícula já usada por outra pessoa.' });
  await run(
    'UPDATE colaboradores SET matricula = ?, primeiro_acesso_liberado = 1 WHERE id = ?',
    [matricula, colab.id],
  );
  res.json({ ok: true, matricula });
});

router.post('/trafego/redefinir-pin/:id', exigirTrafego, async (req, res) => {
  const colab = await get('SELECT id FROM colaboradores WHERE id = ?', [Number(req.params.id)]);
  if (!colab) return res.status(404).json({ erro: 'Colaborador não encontrado.' });
  await run('UPDATE colaboradores SET pin_hash = NULL, primeiro_acesso_liberado = 1 WHERE id = ?', [colab.id]);
  res.json({ ok: true });
});

function salvarFoto(bdoId, nome, dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!m) return null;
  const ext = m[1].includes('png') ? 'png' : 'jpg';
  const arquivo = `${bdoId}-${nome}.${ext}`.replace(/[^a-zA-Z0-9._-]/g, '_');
  fs.writeFileSync(path.join(config.uploadsDir, arquivo), Buffer.from(m[2], 'base64'));
  return `/uploads/${arquivo}`;
}

function gravarFotoCampo(bdoId, nome, valor) {
  if (!valor) return '';
  if (String(valor).startsWith('data:')) return salvarFoto(bdoId, nome, valor) || '';
  return String(valor);
}

function extrairFotosInspecao(bdoId, insp, prefixo) {
  if (!insp) return;
  const defeitos = insp.defeitos && typeof insp.defeitos === 'object' ? insp.defeitos : {};
  const vivos = [];
  for (const [peca, reg] of Object.entries(defeitos)) {
    if (!reg || typeof reg !== 'object') continue;
    if (reg.foto) {
      reg.foto = gravarFotoCampo(bdoId, `${prefixo}-${peca}`, reg.foto);
      if (reg.foto) vivos.push(reg.foto);
    }
  }
  if (insp.foto_data) {
    insp.foto = gravarFotoCampo(bdoId, prefixo, insp.foto_data) || vivos[0] || '';
    delete insp.foto_data;
  } else if (vivos[0]) {
    insp.foto = vivos[0];
  } else {
    insp.foto = '';
  }
  const manter = new Set(vivos.concat(insp.foto ? [insp.foto] : []));
  try {
    for (const nome of fs.readdirSync(config.uploadsDir)) {
      if (!nome.startsWith(`${bdoId}-${prefixo}`)) continue;
      const caminho = `/uploads/${nome}`;
      if (![...manter].some((f) => String(f).endsWith(nome) || f === caminho)) {
        fs.unlinkSync(path.join(config.uploadsDir, nome));
      }
    }
  } catch { /* pasta ainda vazia */ }
}

function extrairFotos(bdoId, payload) {
  const copia = structuredClone(payload || {});
  extrairFotosInspecao(bdoId, copia.inspecao_saida, 'insp-saida');
  extrairFotosInspecao(bdoId, copia.inspecao_chegada, 'insp-chegada');
  for (const [i, viagem] of (copia.viagens || []).entries()) {
    if (viagem?.ticket?.foto_data) {
      viagem.ticket.foto = salvarFoto(bdoId, `ticket-${i + 1}`, viagem.ticket.foto_data);
      delete viagem.ticket.foto_data;
    }
  }
  if (copia.assinatura_motorista?.startsWith?.('data:')) {
    copia.assinatura_motorista = salvarFoto(bdoId, 'assinatura-motorista', copia.assinatura_motorista);
  }
  return copia;
}

export async function gravarBdo(req, { enviar }) {
  const id = String(req.body?.id || '').trim();
  if (!/^[0-9a-f-]{16,}$/i.test(id)) {
    const err = new Error('Id do BDO inválido.');
    err.status = 400;
    throw err;
  }
  const existente = await get('SELECT * FROM bdos WHERE id = ?', [id]);
  if (existente && existente.status === 'enviado' && req.usuario.papel === 'motorista') {
    const err = new Error('BDO enviado não pode ser editado pelo motorista.');
    err.status = 409;
    throw err;
  }
  if (existente && req.usuario.papel === 'motorista'
    && existente.motorista_matricula !== req.usuario.matricula) {
    const err = new Error('Este BDO é de outro motorista.');
    err.status = 403;
    throw err;
  }
  const agora = isoBrt();
  const payloadBruto = req.body?.payload || {};
  const payload = normalizarVirada(extrairFotos(id, payloadBruto));
  const ativo = acharPorPlaca(payload.placa) || acharAtivo(payload.ativo || payload.prefixo || req.body?.ativo, payload.placa);
  const placa = normPlaca(payload.placa || ativo?.placa || '');
  const cabecalho = {
    ativo: ativo?.prefixo || payload.ativo || '',
    placa,
    roteiro: String(payload.roteiro || '').trim(),
    data: String(payload.data || '').slice(0, 10),
    turno: String(payload.turno || '').trim(),
  };
  const alertas = [...validarCrescente(payload), ...alertasInspecao(payload)];
  const numeros = new Set();
  for (const [i, viagem] of (payload.viagens || []).entries()) {
    const ticket = viagem?.ticket;
    if (!ticket?.numero) continue;
    alertas.push(...conferirTicket({
      ...cabecalho,
      saida: payload.saida,
      aterro: viagem.aterro,
      aterro_rastreio_entrada: viagem.aterro?.chegada_hora?.rastreio,
    }, ticket).map((a) => `Viagem ${i + 1}: ${a}`));
    if (numeros.has(ticket.numero)) alertas.push(`Ticket ${ticket.numero} repetido neste BDO.`);
    numeros.add(ticket.numero);
    const outro = await get('SELECT bdo_id FROM tickets WHERE numero = ?', [String(ticket.numero)]);
    if (outro && outro.bdo_id !== id) alertas.push(`Ticket ${ticket.numero} já usado em outro BDO.`);
    if (enviar && !ticket.foto && !ticket.foto_data) alertas.push(`Viagem ${i + 1}: foto do ticket obrigatória.`);
  }
  if (enviar) {
    if (!cabecalho.ativo || !cabecalho.placa || !cabecalho.roteiro || !cabecalho.data || !cabecalho.turno) {
      const err = new Error('Preencha ativo, placa, roteiro, data e turno.');
      err.status = 400;
      throw err;
    }
    if (payload.concluido === false && !String(payload.justificativa || '').trim()) {
      const err = new Error('Justificativa obrigatória quando o serviço não foi concluído.');
      err.status = 400;
      throw err;
    }
    if (!payload.assinatura_motorista) {
      const err = new Error('Assinatura do motorista obrigatória.');
      err.status = 400;
      throw err;
    }
    const fotosFaltando = (payload.viagens || []).some((v) => v?.ticket?.numero && !v.ticket.foto);
    if (fotosFaltando) {
      const err = new Error('Foto do ticket obrigatória.');
      err.status = 400;
      throw err;
    }
  }
  const calculos = calcularBdo(payload);
  const verificacao = verificarBdo(payload, await contextoVerificacao(placa, id));
  payload.verificacao = verificacao;
  calculos.cor = verificacao.cor;
  const status = enviar ? 'enviado' : (existente?.status === 'enviado' ? 'enviado' : 'rascunho');
  const motoristaId = req.usuario.papel === 'motorista' ? req.usuario.colaborador_id : (existente?.motorista_id || null);
  const motoristaMat = req.usuario.papel === 'motorista' ? req.usuario.matricula : (existente?.motorista_matricula || payload.motorista_matricula || '');
  const plano = planejarTickets(payload.viagens || []);
  await transaction(async () => {
    if (existente) {
      await run(
        `UPDATE bdos SET ativo = ?, placa = ?, roteiro = ?, data = ?, turno = ?, status = ?, payload = ?, calculos = ?, alertas = ?, atualizado_em = ?, enviado_em = COALESCE(enviado_em, ?)
         WHERE id = ?`,
        [
          cabecalho.ativo, cabecalho.placa, cabecalho.roteiro, cabecalho.data, cabecalho.turno,
          status, JSON.stringify(payload), JSON.stringify(calculos), JSON.stringify(alertas),
          agora, enviar ? agora : null, id,
        ],
      );
    } else {
      await run(
        `INSERT INTO bdos (id, motorista_id, motorista_matricula, ativo, placa, roteiro, data, turno, status, payload, calculos, alertas, criado_em, atualizado_em, enviado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, motoristaId, motoristaMat, cabecalho.ativo, cabecalho.placa, cabecalho.roteiro, cabecalho.data, cabecalho.turno,
          status, JSON.stringify(payload), JSON.stringify(calculos), JSON.stringify(alertas),
          agora, agora, enviar ? agora : null,
        ],
      );
    }
    await run('DELETE FROM tickets WHERE bdo_id = ?', [id]);
    for (const item of plano.gravar) {
      const outro = await get('SELECT bdo_id FROM tickets WHERE numero = ?', [item.numero]);
      if (outro && outro.bdo_id !== id) continue;
      await run(
        'INSERT INTO tickets (numero, bdo_id, viagem) VALUES (?, ?, ?)',
        [item.numero, id, item.viagem],
      );
    }
  });
  return get('SELECT * FROM bdos WHERE id = ?', [id]);
}

function temDefeito(insp = {}) {
  const ruins = [];
  if (insp.cabine_danificada === true) ruins.push('cabine danificada');
  if (insp.cabine_limpa === false) ruins.push('cabine suja');
  for (const [chave, rotulo] of [
    ['lanternas', 'lanternas'], ['auxiliares', 'auxiliares'], ['setas', 'setas'], ['stop', 'stop'],
    ['agua', 'água'], ['oleo', 'óleo'], ['extintor', 'extintor'], ['triangulo', 'triângulo'],
    ['radio', 'rádio'], ['chorume', 'chorume'], ['velocimetro', 'velocímetro'],
  ]) {
    if (insp[chave] === false) ruins.push(rotulo);
  }
  if (insp.pneu_careca === true) ruins.push('pneu careca');
  if (insp.pneu_avariado === true) ruins.push('pneu avariado');
  return ruins;
}

function alertasInspecao(payload = {}) {
  const alertas = [];
  for (const [chave, nome] of [['inspecao_saida', 'saída'], ['inspecao_chegada', 'chegada']]) {
    const insp = payload[chave] || {};
    const ruins = temDefeito(insp);
    if (!ruins.length) continue;
    alertas.push(`Inspeção de ${nome}: ${ruins.join(', ')}.`);
    const fotosDef = Object.values(insp.defeitos || {}).some((d) => d?.foto);
    const obsDef = Object.values(insp.defeitos || {}).some((d) => String(d?.obs || '').trim());
    if (!insp.foto && !insp.foto_data && !fotosDef && !obsDef && !String(insp.obs_defeito || '').trim()) {
      alertas.push(`Inspeção de ${nome}: defeito sem foto nem observação.`);
    }
  }
  const mec = payload.mecanico || {};
  if (mec.direcao || mec.freios || mec.hidraulico || mec.outro) {
    alertas.push('Problema mecânico informado.');
  }
  return alertas;
}

function bdoPublico(row) {
  if (!row) return null;
  return {
    ...row,
    payload: JSON.parse(row.payload || '{}'),
    calculos: JSON.parse(row.calculos || '{}'),
    alertas: JSON.parse(row.alertas || '[]'),
  };
}

router.get('/bdos', async (req, res) => {
  const rows = req.usuario.papel === 'motorista'
    ? await all('SELECT * FROM bdos WHERE motorista_matricula = ? ORDER BY data DESC, atualizado_em DESC', [req.usuario.matricula])
    : await all('SELECT * FROM bdos ORDER BY data DESC, atualizado_em DESC');
  res.json(rows.map(bdoPublico));
});

router.get('/bdos/:id', async (req, res) => {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ erro: 'BDO não encontrado.' });
  if (req.usuario.papel === 'motorista' && row.motorista_matricula !== req.usuario.matricula) {
    return res.status(403).json({ erro: 'Este BDO é de outro motorista.' });
  }
  res.json(bdoPublico(row));
});

router.put('/bdos/:id', exigirMotorista, async (req, res) => {
  try {
    req.body = { ...(req.body || {}), id: req.params.id };
    const row = await gravarBdo(req, { enviar: false });
    res.json(bdoPublico(row));
  } catch (err) {
    res.status(err.status || 500).json({ erro: err.message });
  }
});

router.post('/bdos/:id/enviar', exigirMotorista, async (req, res) => {
  try {
    req.body = { ...(req.body || {}), id: req.params.id };
    const row = await gravarBdo(req, { enviar: true });
    res.json(bdoPublico(row));
  } catch (err) {
    res.status(err.status || 500).json({ erro: err.message });
  }
});

router.post('/bdos/sincronizar', exigirMotorista, async (req, res) => {
  const itens = Array.isArray(req.body?.itens) ? req.body.itens : [];
  const saida = [];
  for (const item of itens) {
    try {
      req.body = item;
      const row = await gravarBdo(req, { enviar: item.status === 'enviado' || item.enviar === true });
      saida.push({ id: item.id, ok: true, bdo: bdoPublico(row) });
    } catch (err) {
      saida.push({ id: item.id, ok: false, erro: err.message });
    }
  }
  res.json({ itens: saida });
});

router.get('/resumo/:id', async (req, res) => {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ erro: 'BDO não encontrado.' });
  if (req.usuario.papel === 'motorista' && row.motorista_matricula !== req.usuario.matricula) {
    return res.status(403).json({ erro: 'Este BDO é de outro motorista.' });
  }
  res.json(bdoPublico(row));
});

export default router;
