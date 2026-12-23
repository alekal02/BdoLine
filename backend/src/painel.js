import fs from 'fs';
import path from 'path';
import { all, get, run } from './db.js';
import { calcularBdo, numMilhar } from './calculo.js';
import { verificarBdo } from './verificacao.js';
import { contextoVerificacao } from './contexto-verificacao.js';
import { isoBrt, hojeBrt } from './tempo.js';
import { config } from './config.js';
import { criarPdf } from './pdf.js';
import { criarXlsx } from './xlsx.js';
import { normPlaca } from './frota.js';

const ORDEM_COR = { vermelho: 0, amarelo: 1, verde: 2 };

export function valorCampo(c) {
  if (c && typeof c === 'object') {
    if (c.trafego != null && c.trafego !== '') return c.trafego;
    if ('motorista' in c) return c.motorista ?? '';
  }
  return c ?? '';
}

export function originalMotorista(c) {
  if (c && typeof c === 'object' && 'motorista' in c) return c.motorista ?? '';
  return c ?? '';
}

export function valorRastreio(c) {
  if (c && typeof c === 'object') return c.rastreio ?? '';
  return '';
}

function horaBr(iso) {
  const m = String(iso || '').match(/T(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : (iso ? String(iso) : '');
}

function dataBr(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function texto(v) {
  if (v === null || v === undefined || v === '') return '';
  return String(v);
}

function parseJson(s, fallback) {
  try { return JSON.parse(s || ''); } catch { return fallback; }
}

export function etapaAtual(payload = {}, status = '') {
  if (status === 'enviado') return 'Enviado';
  if (payload.etapa_vista || payload.etapa_manual) return payload.etapa_vista || payload.etapa_manual;
  if (valorCampo(payload.chegada?.hora)) return 'Na base';
  const viagens = payload.viagens || [];
  const v = viagens[viagens.length - 1] || {};
  if (valorCampo(v.aterro?.chegada_hora) && !valorCampo(v.aterro?.saida_hora)) return 'No aterro';
  if (valorCampo(v.aterro?.saida_hora) && !v.destino) return 'Escolher destino';
  if (valorCampo(v.setor?.chegada_hora) && !valorCampo(v.setor?.saida_hora)) return 'Na rota';
  if (valorCampo(v.setor?.saida_hora) && !valorCampo(v.aterro?.chegada_hora)) return 'Indo para o aterro';
  if (valorCampo(payload.saida?.hora)) return 'Indo para a rota';
  return 'Na garagem';
}

function motivoCruz(c) {
  if (!c || c.estado !== 'divergente') return '';
  if (c.tipo === 'km') {
    return `Km do motorista (${texto(c.motorista) || 'sem dado'}) e do rastreador (${texto(c.rastreio) || 'sem dado'}) diferem em mais de 3 km.`;
  }
  return `Horário do motorista (${horaBr(c.motorista) || texto(c.motorista) || 'sem dado'}) e do rastreador (${horaBr(c.rastreio) || texto(c.rastreio) || 'sem dado'}) diferem em mais de 15 min.`;
}

function lerCaminho(payload, campo) {
  const mViagem = String(campo || '').match(/^viagem(\d+)\.(.+)$/);
  if (mViagem) {
    const viagem = payload.viagens?.[Number(mViagem[1]) - 1];
    if (!viagem) return undefined;
    return mViagem[2].split('.').reduce((o, k) => (o == null ? o : o[k]), viagem);
  }
  return String(campo || '').split('.').reduce((o, k) => (o == null ? o : o[k]), payload);
}

function gravarCaminho(payload, campo, valor) {
  const mViagem = String(campo || '').match(/^viagem(\d+)\.(.+)$/);
  const partes = mViagem ? mViagem[2].split('.') : String(campo || '').split('.');
  let alvo = payload;
  if (mViagem) {
    const i = Number(mViagem[1]) - 1;
    payload.viagens = Array.isArray(payload.viagens) ? payload.viagens : [];
    if (!payload.viagens[i]) payload.viagens[i] = {};
    alvo = payload.viagens[i];
  }
  for (let i = 0; i < partes.length - 1; i += 1) {
    if (!alvo[partes[i]] || typeof alvo[partes[i]] !== 'object') alvo[partes[i]] = {};
    alvo = alvo[partes[i]];
  }
  alvo[partes[partes.length - 1]] = valor;
}

const CORRIGIVEIS = [
  /^(saida|chegada)\.(hora|km|horimetro)$/,
  /^almoco\.(inicio|termino)$/,
  /^viagem[1-9]\.(setor|aterro)\.(chegada|saida)_(hora|km)$/,
  /^viagem[1-9]\.ticket\.(numero|peso_entrada|peso_saida)$/,
];

function recusar(msg, status = 400) {
  const err = new Error(msg);
  err.status = status;
  throw err;
}

/** Hora digitada vira data e hora. Na virada da noite, usa o dia mais perto do horário já registrado. */
function normalizarValor(campo, valor, atual, dataBdo) {
  const txt = String(valor).trim();
  if (/(hora|inicio|termino)$/.test(campo)) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(txt)) return txt.length === 16 ? `${txt}:00` : txt;
    const m = txt.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!m) recusar('Informe a hora assim: 07:40.');
    const hora = `${m[1].padStart(2, '0')}:${m[2]}:00`;
    const ref = String(atual?.rastreio || atual?.motorista || `${dataBdo}T12:00:00`);
    const base = Date.parse(`${ref.slice(0, 19)}Z`);
    let melhor = '';
    let dif = Infinity;
    for (const d of [-1, 0, 1]) {
      const dia = new Date(Date.parse(`${ref.slice(0, 10)}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
      const x = Math.abs(Date.parse(`${dia}T${hora}Z`) - base);
      if (x < dif) {
        dif = x;
        melhor = `${dia}T${hora}`;
      }
    }
    return melhor;
  }
  if (/numero$/.test(campo)) {
    if (!/^\d{1,12}$/.test(txt)) recusar('O número do ticket deve ter só números.');
    return txt;
  }
  if (!/^\d{1,3}(\.\d{3})+$|^\d+([.,]\d+)?$/.test(txt)) recusar('Informe só números.');
  return /horimetro$/.test(campo) ? txt.replace(',', '.') : txt.replace(/\./g, '');
}

function valorAntigoDe(atual) {
  if (atual && typeof atual === 'object') {
    if (atual.trafego != null && atual.trafego !== '') return atual.trafego;
    if ('motorista' in atual) return atual.motorista;
    if ('valor_motorista' in atual) return atual.valor_motorista;
  }
  return atual ?? '';
}

async function nomeMotorista(row, payload) {
  if (payload?.motorista_nome) return payload.motorista_nome;
  if (row.motorista_id) {
    const c = await get('SELECT nome FROM colaboradores WHERE id = ?', [row.motorista_id]);
    if (c?.nome) return c.nome;
  }
  if (row.motorista_matricula) {
    const c = await get('SELECT nome FROM colaboradores WHERE matricula = ?', [row.motorista_matricula]);
    if (c?.nome) return c.nome;
  }
  return row.motorista_matricula || '';
}

function publicoLista(row, payload, calculos, nome) {
  const cor = calculos.cor || payload.verificacao?.cor || 'amarelo';
  const rota = payload.rota_mapa || row.roteiro || payload.roteiro || '';
  return {
    id: row.id,
    data: row.data,
    turno: row.turno,
    placa: row.placa,
    roteiro: row.roteiro,
    rota,
    status: row.status,
    motorista: nome,
    motorista_matricula: row.motorista_matricula,
    etapa: etapaAtual(payload, row.status),
    viagens: calculos.viagens ?? (payload.viagens || []).length,
    toneladas: calculos.toneladas ?? null,
    km: calculos.km_total ?? null,
    cor,
    avaliacao: payload.avaliacao_trafego?.resultado || '',
    alertas: parseJson(row.alertas, []),
  };
}

export async function listarBdosTrafego(filtros = {}) {
  const data = String(filtros.data || '').slice(0, 10);
  const de = String(filtros.de || data || hojeBrt()).slice(0, 10);
  const ate = String(filtros.ate || data || de).slice(0, 10);
  const turno = String(filtros.turno || '').trim();
  const placa = normPlaca(filtros.placa || '');
  const rota = String(filtros.rota || '').trim().toUpperCase();
  const rows = await all('SELECT * FROM bdos WHERE data >= ? AND data <= ? ORDER BY data DESC, atualizado_em DESC', [de, ate]);
  const lista = [];
  for (const row of rows) {
    const payload = parseJson(row.payload, {});
    const calculos = parseJson(row.calculos, calcularBdo(payload));
    if (turno && String(row.turno || '') !== turno) continue;
    if (placa && normPlaca(row.placa) !== placa) continue;
    const rotaBdo = String(payload.rota_mapa || row.roteiro || payload.roteiro || '').toUpperCase();
    const rotasViagem = (payload.viagens || []).map((v) => String(v.rota_mapa || '').toUpperCase());
    if (rota && rotaBdo !== rota && !rotasViagem.includes(rota) && String(row.roteiro || '').toUpperCase() !== rota) continue;
    const nome = await nomeMotorista(row, payload);
    lista.push(publicoLista(row, payload, calculos, nome));
  }
  lista.sort((a, b) => {
    const ca = ORDEM_COR[a.cor] ?? 9;
    const cb = ORDEM_COR[b.cor] ?? 9;
    if (ca !== cb) return ca - cb;
    return String(a.placa).localeCompare(String(b.placa));
  });
  return { de, ate, itens: lista };
}

function linhaCruz(c) {
  return {
    ...c,
    rotulo: rotuloCampo(c.campo),
    motivo: motivoCruz(c),
    motorista_br: c.tipo === 'hora' ? horaBr(c.motorista) : texto(c.motorista),
    rastreio_br: c.tipo === 'hora' ? horaBr(c.rastreio) : texto(c.rastreio),
  };
}

export async function detalheBdoTrafego(id) {
  const row = await get('SELECT * FROM bdos WHERE id = ?', [id]);
  if (!row) return null;
  const payload = parseJson(row.payload, {});
  const calculos = parseJson(row.calculos, calcularBdo(payload));
  const correcoes = await all('SELECT * FROM correcoes WHERE bdo_id = ? ORDER BY id', [id]);
  const cruzamentos = (payload.verificacao?.cruzamentos || []).map(linhaCruz);
  return {
    id: row.id,
    data: row.data,
    turno: row.turno,
    placa: row.placa,
    ativo: row.ativo,
    roteiro: row.roteiro,
    status: row.status,
    motorista: await nomeMotorista(row, payload),
    motorista_matricula: row.motorista_matricula,
    etapa: etapaAtual(payload, row.status),
    payload,
    calculos,
    alertas: parseJson(row.alertas, []),
    correcoes: correcoes.map((c) => ({ ...c, rotulo: rotuloCampo(c.campo), antigo_txt: textoGravado(c.valor_antigo), novo_txt: textoGravado(c.valor_novo) })),
    cruzamentos,
    divergencias: cruzamentos.filter((c) => c.estado === 'divergente'),
    cor: calculos.cor || payload.verificacao?.cor || '',
    avaliacao: payload.avaliacao_trafego || null,
  };
}

async function recalcular(row, payload) {
  const placa = normPlaca(row.placa || payload.placa);
  payload.verificacao = verificarBdo(payload, await contextoVerificacao(placa, row.id));
  const calculos = calcularBdo(payload);
  calculos.cor = payload.verificacao.cor;
  await run(
    'UPDATE bdos SET payload = ?, calculos = ?, atualizado_em = ? WHERE id = ?',
    [JSON.stringify(payload), JSON.stringify(calculos), isoBrt(), row.id],
  );
  return { payload, calculos };
}

export async function corrigirCampo(row, { campo, valor, motivo, autor }) {
  const campoNome = String(campo || '').trim();
  const motivoTxt = String(motivo || '').trim();
  if (!CORRIGIVEIS.some((r) => r.test(campoNome))) recusar('Este campo não pode ser corrigido.');
  if (!motivoTxt) recusar('Informe o motivo da correção.');
  if (valor === undefined || valor === null || String(valor).trim() === '') recusar('Informe o valor novo.');
  const payload = parseJson(row.payload, {});
  const viagem = campoNome.match(/^viagem(\d)/);
  if (viagem && !payload.viagens?.[Number(viagem[1]) - 1]) recusar('Esta viagem não existe no BDO.');
  const atual = lerCaminho(payload, campoNome);
  const novo = normalizarValor(campoNome, valor, atual, row.data);
  const antigo = valorAntigoDe(atual);
  if (viagem && campoNome.includes('.ticket.')) {
    // Ticket é valor simples no BDO: o original do motorista fica guardado em ticket.originais.
    const t = payload.viagens[Number(viagem[1]) - 1].ticket;
    const chave = campoNome.split('.').pop();
    t.originais = { ...(t.originais || {}) };
    if (!(chave in t.originais)) t.originais[chave] = t[chave] ?? '';
    if (chave === 'numero') {
      const usado = await get('SELECT bdo_id FROM tickets WHERE numero = ? AND NOT (bdo_id = ? AND viagem = ?)', [novo, row.id, Number(viagem[1])]);
      if (usado) recusar('Este número de ticket já está em outro BDO.', 409);
      await run('DELETE FROM tickets WHERE bdo_id = ? AND viagem = ?', [row.id, Number(viagem[1])]);
      await run('INSERT INTO tickets (numero, bdo_id, viagem) VALUES (?, ?, ?)', [novo, row.id, Number(viagem[1])]);
    }
    t[chave] = novo;
    const entrada = numMilhar(t.peso_entrada);
    const saida = numMilhar(t.peso_saida);
    if (chave !== 'numero' && entrada != null && saida != null) {
      if (!('peso_liquido' in t.originais)) t.originais.peso_liquido = t.peso_liquido ?? '';
      t.peso_liquido = String(entrada - saida);
    }
  } else {
    gravarCaminho(payload, campoNome, {
      ...(atual && typeof atual === 'object' ? atual : { motorista: atual ?? '', rastreio: null, origem: 'motorista' }),
      trafego: novo,
    });
  }
  payload.resolucoes = Array.isArray(payload.resolucoes) ? payload.resolucoes : [];
  payload.resolucoes.push({ campo: campoNome, escolha: novo, motivo: motivoTxt, autor, em: isoBrt(), original: antigo });
  await run(
    'INSERT INTO correcoes (bdo_id, campo, valor_antigo, valor_novo, autor, motivo, em) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [row.id, campoNome, JSON.stringify(antigo), JSON.stringify(novo), autor, motivoTxt, isoBrt()],
  );
  return recalcular(row, payload);
}

export async function avaliarBdo(row, { resultado, observacao, autor }) {
  const res = String(resultado || '').trim();
  if (res !== 'aprovado' && res !== 'reprovado') {
    const err = new Error('Informe aprovado ou reprovado.');
    err.status = 400;
    throw err;
  }
  const payload = parseJson(row.payload, {});
  payload.avaliacao_trafego = {
    resultado: res,
    observacao: String(observacao || '').trim(),
    autor,
    em: isoBrt(),
    coleta: res,
    disposicao: res,
  };
  await run(
    'UPDATE bdos SET payload = ?, atualizado_em = ? WHERE id = ?',
    [JSON.stringify(payload), isoBrt(), row.id],
  );
  return payload.avaliacao_trafego;
}

function arquivoUpload(caminho) {
  const nome = String(caminho || '').split('/').pop();
  if (!nome) return null;
  const full = path.join(config.uploadsDir, nome);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full);
}

function rotuloTurno(t) {
  if (t === 'manha') return 'Manhã';
  if (t === 'tarde') return 'Tarde';
  if (t === 'noite') return 'Noite';
  return t || '';
}

function defeitosInsp(insp = {}, nome) {
  const linhas = [];
  const mapa = [
    ['lanternas', 'lanternas e faróis'], ['auxiliares', 'lanternas auxiliares'], ['setas', 'setas'],
    ['stop', 'lanternas stop'], ['agua', 'água'], ['oleo', 'óleo'], ['extintor', 'extintor'],
    ['triangulo', 'triângulo'], ['radio', 'rádio'], ['chorume', 'chorume'], ['velocimetro', 'velocímetro'],
  ];
  for (const [k, rot] of mapa) {
    if (insp[k] === false) linhas.push(`${nome}: ${rot} com defeito`);
  }
  if (insp.cabine_limpa === false) linhas.push(`${nome}: cabine suja`);
  if (insp.cabine_danificada === true) linhas.push(`${nome}: cabine danificada`);
  if (insp.pneu_careca === true) linhas.push(`${nome}: pneu careca ${insp.pneu_posicao || ''}`.trim());
  if (insp.pneu_avariado === true) linhas.push(`${nome}: pneu avariado ${insp.pneu_posicao || ''}`.trim());
  for (const [peca, reg] of Object.entries(insp.defeitos || {})) {
    if (reg) linhas.push(`${nome}: ${peca}${reg.obs ? ` (${reg.obs})` : ''}`);
  }
  return linhas;
}

function valorPapel(campo, tipo) {
  const x = valorCampo(campo);
  if (x === '' || x == null) return '';
  const corrigido = campo && typeof campo === 'object' && campo.trafego != null && campo.trafego !== '' ? ' *' : '';
  if (tipo === 'hora') return `${horaBr(x)}${corrigido}`;
  if (tipo === 'peso') return `${(numMilhar(x) ?? x).toLocaleString('pt-BR')} kg`;
  return `${String(x).replace('.', tipo === 'horimetro' ? ',' : '.')}${corrigido}`;
}

const ROTULO_CAMPO = {
  'saida.hora': 'Hora da saída', 'saida.km': 'Km da saída', 'saida.horimetro': 'Horímetro da saída',
  'chegada.hora': 'Hora da chegada', 'chegada.km': 'Km da chegada', 'chegada.horimetro': 'Horímetro da chegada',
  'almoco.inicio': 'Início do almoço', 'almoco.termino': 'Término do almoço',
};

export function rotuloCampo(campo) {
  if (ROTULO_CAMPO[campo]) return ROTULO_CAMPO[campo];
  const m = String(campo || '').match(/^viagem(\d)\.(\w+)\.(\w+)$/);
  if (!m) return String(campo || '');
  const onde = { setor: 'setor', aterro: 'aterro', ticket: 'ticket' }[m[2]] || m[2];
  const oque = {
    chegada_hora: 'hora da chegada no', saida_hora: 'hora da saída do', chegada_km: 'km da chegada no', saida_km: 'km da saída do',
    numero: 'número do', peso_entrada: 'peso de entrada do', peso_saida: 'peso de saída do',
  }[m[3]] || m[3];
  return `${m[1]}ª viagem, ${oque} ${onde}`;
}

function textoGravado(json) {
  const x = parseJson(json, json);
  return horaBr(x) || 'vazio';
}

export async function gerarPdfBdo(id) {
  const det = await detalheBdoTrafego(id);
  if (!det) return null;
  const p = det.payload || {};
  const vgs = p.viagens || [];
  const nomes = [];
  for (const c of [...(p.coletores || []), p.fiscal_id].filter(Boolean)) {
    const r = await get('SELECT nome FROM colaboradores WHERE id = ?', [c]);
    if (r?.nome) nomes.push(r.nome);
  }
  const pdf = criarPdf();
  const X = 36;
  const L = 523;
  let y = 36;
  const faixa = (t) => {
    pdf.caixa(X, y, L, 15, { fundo: 0.86 });
    pdf.texto(t, X, y + 11, { tam: 8.5, negrito: true, centro: L });
    y += 15;
  };
  const campos = (itens) => {
    const w = L / itens.length;
    itens.forEach(([rot, val, k = 1], i) => {
      pdf.caixa(X + w * i, y, w * k, 28);
      pdf.texto(rot, X + w * i + 4, y + 9, { tam: 6.5 });
      pdf.texto(val || '', X + w * i + 4, y + 23, { tam: 11, negrito: true, max: w * k - 8 });
    });
    y += 28;
  };
  const tabela = (linhas) => {
    const cols = Math.max(6, vgs.length);
    const w0 = 103;
    const w = (L - w0) / cols;
    pdf.caixa(X, y, w0, 14);
    pdf.texto('EXECUÇÃO', X + 4, y + 10, { tam: 7, negrito: true });
    for (let c = 0; c < cols; c += 1) {
      pdf.caixa(X + w0 + w * c, y, w, 14);
      pdf.texto(`${c + 1}ª VIAGEM`, X + w0 + w * c, y + 10, { tam: 7, negrito: true, centro: w });
    }
    y += 14;
    for (const [rot, pega] of linhas) {
      pdf.caixa(X, y, w0, 16);
      pdf.texto(rot, X + 4, y + 11, { tam: 7.5 });
      for (let c = 0; c < cols; c += 1) {
        pdf.caixa(X + w0 + w * c, y, w, 16);
        if (vgs[c]) pdf.texto(pega(vgs[c]), X + w0 + w * c, y + 12, { tam: 9.5, negrito: true, centro: w, max: w - 4 });
      }
      y += 16;
    }
  };
  const marcar = (x, yy, rot, sim) => {
    pdf.caixa(x, yy, 9, 9);
    if (sim) pdf.texto('X', x + 1.6, yy + 7.8, { tam: 9, negrito: true });
    pdf.texto(rot, x + 13, yy + 7.6, { tam: 8 });
  };

  pdf.texto('CONSÓRCIO APARECIDA LIMPA', X, y + 10, { tam: 10, negrito: true });
  pdf.texto('BOLETIM DIÁRIO DE OPERAÇÃO', X, y + 27, { tam: 15, negrito: true });
  pdf.texto(`Verificação: ${det.cor || 'sem dado'}`, X + 390, y + 10, { tam: 8 });
  pdf.texto(`Gerado em ${dataBr(isoBrt())} às ${horaBr(isoBrt())}`, X + 390, y + 22, { tam: 8 });
  y += 36;
  campos([['ATIVO', det.ativo || p.ativo], ['PLACA', det.placa], ['ROTA', p.rota_mapa || det.roteiro], ['DATA', dataBr(det.data)], ['TURNO', rotuloTurno(det.turno)]]);
  campos([['MOTORISTA', det.motorista], ['COLETORES', nomes.join(', ')]]);
  faixa('SAÍDA DA GARAGEM');
  campos([['HORÁRIO', valorPapel(p.saida?.hora, 'hora')], ['KM', valorPapel(p.saida?.km)], ['HORÍMETRO', valorPapel(p.saida?.horimetro, 'horimetro')]]);
  faixa('OPERAÇÃO NO SETOR / RODEIO');
  tabela([
    ['ROTA', (v) => v.rota_mapa || ''],
    ['HORA DA CHEGADA', (v) => valorPapel(v.setor?.chegada_hora, 'hora')], ['KM DA CHEGADA', (v) => valorPapel(v.setor?.chegada_km)],
    ['HORA DA SAÍDA', (v) => valorPapel(v.setor?.saida_hora, 'hora')], ['KM DA SAÍDA', (v) => valorPapel(v.setor?.saida_km)],
  ]);
  faixa('DESCARGA ATERRO');
  tabela([
    ['HORA DA CHEGADA', (v) => valorPapel(v.aterro?.chegada_hora, 'hora')], ['KM DA CHEGADA', (v) => valorPapel(v.aterro?.chegada_km)],
    ['HORA DA SAÍDA', (v) => valorPapel(v.aterro?.saida_hora, 'hora')], ['KM DA SAÍDA', (v) => valorPapel(v.aterro?.saida_km)],
    ['Nº DO TICKET', (v) => `${v.ticket?.numero || ''}${v.ticket?.originais?.numero != null ? ' *' : ''}`],
    ['PESO DE ENTRADA', (v) => `${valorPapel(v.ticket?.peso_entrada, 'peso')}${v.ticket?.originais?.peso_entrada != null ? ' *' : ''}`], ['PESO DE SAÍDA', (v) => `${valorPapel(v.ticket?.peso_saida, 'peso')}${v.ticket?.originais?.peso_saida != null ? ' *' : ''}`],
    ['PESO LÍQUIDO', (v) => `${valorPapel(v.ticket?.peso_liquido, 'peso')}${v.ticket?.originais?.peso_liquido != null ? ' *' : ''}`],
  ]);
  faixa('HORÁRIO DE ALMOÇO');
  campos([['INÍCIO', valorPapel(p.almoco?.inicio, 'hora')], ['TÉRMINO', valorPapel(p.almoco?.termino, 'hora')]]);
  faixa('CHEGADA NA GARAGEM');
  campos([['HORÁRIO', valorPapel(p.chegada?.hora, 'hora')], ['KM', valorPapel(p.chegada?.km)], ['HORÍMETRO', valorPapel(p.chegada?.horimetro, 'horimetro')]]);
  const hori = det.calculos?.horas_horimetro;
  campos([['KM TOTAL', String(det.calculos?.km_total ?? '')], ['HORAS DE HORÍMETRO', hori == null ? '' : String(Math.round(hori * 10) / 10).replace('.', ',')], ['TONELADAS', String(det.calculos?.toneladas ?? '').replace('.', ',')]]);
  faixa('OBSERVAÇÃO');
  const defs = [...defeitosInsp(p.inspecao_saida, 'Saída'), ...defeitosInsp(p.inspecao_chegada, 'Chegada')];
  pdf.caixa(X, y, L, 46);
  pdf.texto('O SERVIÇO FOI CONCLUÍDO?', X + 4, y + 12, { tam: 8 });
  marcar(X + 130, y + 5, 'SIM', p.concluido === true);
  marcar(X + 175, y + 5, 'NÃO', p.concluido === false);
  if (p.justificativa) pdf.texto(p.justificativa, X + 225, y + 12, { tam: 8, max: L - 230 });
  pdf.texto(`Checklist: ${defs.length ? defs.join('; ') : 'sem defeito informado'}`, X + 4, y + 26, { tam: 8, max: L - 8 });
  if (p.mecanico?.descricao) pdf.texto(`Mecânica: ${p.mecanico.descricao}`, X + 4, y + 39, { tam: 8, max: L - 8 });
  y += 46;
  faixa('AVALIAÇÃO DO TRÁFEGO');
  pdf.caixa(X, y, L, 20);
  marcar(X + 6, y + 6, 'APROVADO', det.avaliacao?.resultado === 'aprovado');
  marcar(X + 90, y + 6, 'REPROVADO', det.avaliacao?.resultado === 'reprovado');
  if (det.avaliacao?.observacao) pdf.texto(det.avaliacao.observacao, X + 185, y + 13, { tam: 8, max: L - 190 });
  y += 20;
  const ass = arquivoUpload(p.assinatura_motorista);
  if (ass) pdf.imagem(ass, X + 30, y + 4, 200, 42);
  pdf.risco(X + 20, y + 48, X + 250);
  pdf.texto('ASSINATURA DO MOTORISTA', X + 20, y + 57, { tam: 7, centro: 230 });
  if (det.avaliacao) pdf.texto(`${det.avaliacao.autor || ''}, ${dataBr(det.avaliacao.em)} às ${horaBr(det.avaliacao.em)}`, X + 280, y + 43, { tam: 8, centro: 220 });
  pdf.risco(X + 280, y + 48, X + 500);
  pdf.texto('TRÁFEGO', X + 280, y + 57, { tam: 7, centro: 220 });
  if ((det.correcoes || []).length) pdf.texto('* valor corrigido pelo Tráfego. O original está na página seguinte.', X, y + 72, { tam: 7.5 });

  const fotos = vgs.map((v, i) => ({ rot: `${i + 1}ª viagem, ticket ${v.ticket?.numero || 'sem número'}`, buf: arquivoUpload(v.ticket?.foto) })).filter((f) => f.buf);
  for (const [onde, insp] of [['saída', p.inspecao_saida], ['chegada', p.inspecao_chegada]]) {
    for (const [peca, reg] of Object.entries(insp?.defeitos || {})) {
      const buf = arquivoUpload(reg?.foto);
      if (buf) fotos.push({ rot: `Defeito na ${onde}: ${peca}`, buf });
    }
  }
  const linhas = [
    ...(det.divergencias || []).map((d) => `Divergência. ${rotuloCampo(d.campo)}: ${d.motivo}`),
    ...(det.correcoes || []).map((c) => `Correção. ${rotuloCampo(c.campo)}: de ${textoGravado(c.valor_antigo)} para ${textoGravado(c.valor_novo)}, por ${c.autor}, em ${dataBr(c.em)} às ${horaBr(c.em)}. Motivo: ${c.motivo}`),
  ];
  if (fotos.length || linhas.length) {
    pdf.pagina();
    y = 36;
    pdf.texto(`Anexos do BDO: ${det.placa}, ${dataBr(det.data)}`, X, y + 12, { tam: 12, negrito: true });
    y += 28;
    for (const l of linhas) {
      for (const parte of pdf.quebrar(l, 8.5, L)) {
        if (y > 800) { pdf.pagina(); y = 40; }
        pdf.texto(parte, X, y + 8, { tam: 8.5 });
        y += 12;
      }
      y += 3;
    }
    y += 6;
    let topo = y;
    fotos.forEach((f, i) => {
      const lado = i % 2;
      if (!lado && i) topo += 345;
      if (topo + 340 > 820) { pdf.pagina(); topo = 40; }
      pdf.texto(f.rot, X + lado * 266, topo + 9, { tam: 8.5, negrito: true, max: 255 });
      pdf.imagem(f.buf, X + lado * 266, topo + 14, 256, 315);
    });
  }
  return pdf.fechar();
}

export async function gerarExcelTrafego(filtros = {}) {
  const { de, ate, itens } = await listarBdosTrafego(filtros);
  const viagens = [];
  for (const b of itens) {
    const det = await detalheBdoTrafego(b.id);
    (det.payload.viagens || []).forEach((v, i) => {
      const t = v.ticket || {};
      viagens.push([
        { data: b.data }, b.placa, b.motorista, i + 1, v.rota_mapa || '',
        horaBr(valorCampo(v.setor?.chegada_hora)), horaBr(valorCampo(v.setor?.saida_hora)),
        horaBr(valorCampo(v.aterro?.chegada_hora)), horaBr(valorCampo(v.aterro?.saida_hora)),
        String(t.numero || ''), t.produto || '', numMilhar(t.peso_entrada), numMilhar(t.peso_saida), numMilhar(t.peso_liquido),
      ]);
    });
  }
  const buf = criarXlsx([
    {
      nome: 'BDOs',
      colunas: ['Data', 'Turno', 'Motorista', 'Placa', 'Rota', 'Etapa', 'Viagens', 'Toneladas', 'Km', 'Verificação', 'Avaliação'],
      linhas: itens.map((b) => [{ data: b.data }, rotuloTurno(b.turno), b.motorista, b.placa, b.rota, b.etapa, b.viagens, b.toneladas, b.km, b.cor, b.avaliacao || 'pendente']),
    },
    {
      nome: 'Viagens',
      colunas: ['Data', 'Placa', 'Motorista', 'Viagem', 'Rota', 'Chegada no setor', 'Saída do setor', 'Chegada no aterro', 'Saída do aterro', 'Ticket', 'Produto', 'Peso de entrada (kg)', 'Peso de saída (kg)', 'Peso líquido (kg)'],
      linhas: viagens,
    },
  ]);
  return { buf, de, ate, nome: `bdos-${de}-a-${ate}.xlsx` };
}

export { hojeBrt };
