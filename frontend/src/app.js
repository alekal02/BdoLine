import {
  kvGet, kvSet, salvarBdoLocal, listarBdosLocais, lerBdoLocal, listarFila, tirarDaFila, novoId, online,
} from './offline.js';
import { normalizarVirada } from './virada.js';
import { marcarDono, pertenceAoMotorista } from './isolamento.js';
import { falhaDeRede } from './envio.js';
import { filtrarPorNome, filtrarTrafego } from './busca.js';
import { perguntasMotorista, mesmoHorario } from './verificacao.js';
import { htmlChecklist, montarChecklist, inspecaoTemDefeitoCampos, defeitosPendentes, textoLiberacao, tipoDaPlaca } from './checklist.js';
import {
  etapaPorRastreio, inicioDaEtapa, formatarDataBr, formatarHoraBr, proximaEtapaManual,
  ultimoBdoDaPlaca, ultimoTicketDaPlaca, preencherTicketAutomatico, pesoLiquido, formatarKg,
  minutosDecorridos, iconeEtapa, filtrarPessoa,
} from './agora.js';
import { icone, fotoCaminhao } from './icones.js';
import {
  proximaManobra, geojsonTrajetoria, guardarTrajetoria, lerTrajetoriaLocal,
  mesclarFeitos,
} from './trajetoria.js';
import { destruirMapa, mapaAmpliado, montarMapa, setMapaAmpliado } from './mapa.js';

const app = document.querySelector('#app');
let token = localStorage.getItem('bdoline_token') || '';
let usuario = JSON.parse(localStorage.getItem('bdoline_usuario') || 'null');
let tela = 'login';
let bdo = null;
let passo = 0;
let cache = { ativos: [], colaboradores: [], bdos: [], rotas: [] };
let bdoNaTela = false;
let fluxoTimer = null;
let ultimaAnalise = null;
let buscaEquipe = { coletor: '', fiscal: '' };
let buscaTrafego = '';
let soMotoristasTrafego = true;
let fotosPendentes = Promise.resolve();
let retryEnvio = null;
let checklistCtl = null;
let corrigindo = false;
let telaSimples = 'cabecalho';
let buscaEquipeSimples = '';
let ticketPasso = 'foto';
let ultimaEtapaBoa = 'Na garagem';
let ultimaAtualizacao = '';
let semSinalDesde = 0;
let buscaLoginNome = '';
let loginPorNome = [];
let mapaCache = { codigo: '', parte: 1, traj: null, partes: [], caminho: null, geo: null, perto: true };

function raizApi() {
  let base = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(base) && /\/api$/i.test(base)) base = base.slice(0, -4);
  return base;
}
const API_ROOT = raizApi();

function campo(motorista, rastreio = null) {
  return {
    rastreio: rastreio ?? null,
    motorista: motorista ?? '',
    origem: 'motorista',
    registrado_em: agoraLocal(),
  };
}

function agoraLocal() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

function hojeBrt() {
  return agoraLocal().slice(0, 10);
}

function turnoAgora() {
  const h = Number(agoraLocal().slice(11, 13));
  if (h >= 4 && h < 12) return 'manha';
  if (h >= 12 && h < 18) return 'tarde';
  return 'noite';
}

function esc(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function numMilhar(v) {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function numDecimal(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function guardarSessao() {
  localStorage.setItem('bdoline_token', token);
  localStorage.setItem('bdoline_usuario', JSON.stringify(usuario));
}

function rotuloStatus(status) {
  if (status === 'enviado') return 'enviado';
  if (status === 'aguardando') return 'aguardando envio';
  return 'rascunho';
}

function v(c) {
  if (c && typeof c === 'object' && 'motorista' in c) return c.motorista ?? '';
  return c ?? '';
}

async function api(caminho, opcoes = {}) {
  let res;
  try {
    res = await fetch(`${API_ROOT}${caminho}`, {
      ...opcoes,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opcoes.headers || {}),
      },
      body: opcoes.body ? JSON.stringify(opcoes.body) : undefined,
    });
  } catch {
    const err = new Error('sem internet');
    err.offline = true;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    if (token && !String(caminho).startsWith('/api/auth/')) sair(true);
    const err = new Error(data.erro || 'Faça login.');
    err.status = 401;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(data.erro || 'Falha na API.');
    err.status = res.status;
    throw err;
  }
  return data;
}

async function urlFoto(caminho) {
  if (!caminho) return '';
  if (String(caminho).startsWith('data:')) return caminho;
  try {
    const res = await fetch(`${API_ROOT}${caminho}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return '';
    return URL.createObjectURL(await res.blob());
  } catch {
    return '';
  }
}

async function hidratarFotos() {
  for (const img of app.querySelectorAll('img[data-foto]')) {
    const src = await urlFoto(img.dataset.foto);
    if (src) img.src = src;
  }
}

function html(s) {
  app.innerHTML = s;
}

function barra(titulo) {
  const off = online() ? '' : '<div class="offline">Sem internet — salvando no aparelho</div>';
  const p = bdoNaTela && bdo?.payload?.placa ? bdo.payload : null;
  const sub = p ? `<small>${esc(p.placa)}${p.rota_mapa ? `, rota ${esc(p.viagens?.[p.viagens.length - 1]?.rota_mapa || p.rota_mapa)}` : ''}</small>` : '';
  return `${off}<header><div class="tit"><strong>${titulo}</strong>${sub}</div><div class="dir"><button type="button" id="sair">Sair</button></div></header>`;
}

function dataCurta(iso) {
  return formatarDataBr(iso).slice(0, 5);
}

function duracao(min) {
  const n = Math.round(Number(min));
  if (!Number.isFinite(n) || n <= 0) return '';
  return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, '0')} min`;
}

function ligarSair() {
  app.querySelector('#sair')?.addEventListener('click', () => sair(true));
}

function sair(irLogin = true) {
  token = '';
  usuario = null;
  localStorage.removeItem('bdoline_token');
  localStorage.removeItem('bdoline_usuario');
  if (irLogin) desenharLogin();
}

function agendarRetry() {
  if (retryEnvio) return;
  retryEnvio = setTimeout(async () => {
    retryEnvio = null;
    await sincronizarFila();
  }, 15000);
}

async function sincronizarFila() {
  if (!online() || !token || usuario?.papel !== 'motorista') return;
  const fila = await listarFila(usuario);
  if (!fila.length) return;
  try {
    const resp = await api('/api/bdos/sincronizar', {
      method: 'POST',
      body: { itens: fila.map((f) => ({ id: f.bdo.id, payload: f.bdo.payload, status: f.bdo.status, enviar: f.bdo.status === 'aguardando' || f.bdo.enviar === true })) },
    });
    let aindaAguardando = false;
    for (const item of resp.itens || []) {
      const local = fila.find((f) => f.id === item.id)?.bdo;
      if (item.ok) {
        if (local) {
          if (bdoNaTela && bdo?.id === item.id) {
            bdo.status = item.bdo?.status || bdo.status;
            bdo.erro_envio = '';
            bdo.enviar = false;
            await salvarBdoLocal(bdo, usuario);
          } else {
            local.status = item.bdo?.status || local.status;
            local.erro_envio = '';
            local.enviar = false;
            await salvarBdoLocal(local, usuario);
          }
        }
        await tirarDaFila(item.id);
      } else if (local) {
        if (bdoNaTela && bdo?.id === item.id) {
          bdo.status = 'rascunho';
          bdo.enviar = false;
          bdo.erro_envio = item.erro || 'Envio recusado.';
          await salvarBdoLocal(bdo, usuario);
        } else {
          local.status = 'rascunho';
          local.enviar = false;
          local.erro_envio = item.erro || 'Envio recusado.';
          await salvarBdoLocal(local, usuario);
        }
        await tirarDaFila(item.id);
      }
    }
    const resto = await listarFila(usuario);
    aindaAguardando = resto.some((f) => f.bdo?.status === 'aguardando' || f.bdo?.enviar);
    if (aindaAguardando) agendarRetry();
  } catch (e) {
    if (falhaDeRede(e)) agendarRetry();
  }
}

async function carregarBase() {
  try {
    cache.ativos = await api('/api/ativos');
    await kvSet('ativos', cache.ativos);
  } catch {
    cache.ativos = (await kvGet('ativos')) || [];
  }
  try {
    cache.colaboradores = await api('/api/colaboradores');
    await kvSet('colaboradores', cache.colaboradores);
  } catch {
    cache.colaboradores = (await kvGet('colaboradores')) || [];
  }
  try {
    cache.rotas = await api('/api/rotas-mapa');
    await kvSet('rotas', cache.rotas);
  } catch {
    cache.rotas = (await kvGet('rotas')) || [];
  }
}

function desenharLogin() {
  tela = 'login';
  document.body.classList.remove('motorista');
  html(`
    <div class="login"><div class="login-topo"><strong class="marca">BDOLine</strong><p>Boletim diário de operação</p><img src="${fotoCaminhao('toco', 'direito')}" alt=""></div><div class="card">
      <div class="sn abas">
        <button type="button" id="aba-mot" class="marcado">Motorista</button>
        <button type="button" id="aba-tra">Tráfego</button>
      </div>
      <div id="form-mot">
        <label>Nome ou matrícula<input id="matricula" autocomplete="username"></label>
        <div id="lista-nomes" class="lista"></div>
        <input type="hidden" id="colab-id" value="">
        <label>PIN<input id="pin" type="password" inputmode="numeric" autocomplete="current-password"></label>
        <button type="button" id="entrar-mot">Entrar</button>
        <button type="button" id="primeiro" class="secundario">Primeiro acesso</button>
      </div>
      <div id="form-tra" hidden>
        <label>Usuário<input id="login" autocomplete="username"></label>
        <label>Senha<input id="senha" type="password" autocomplete="current-password"></label>
        <button type="button" id="entrar-tra">Entrar</button>
      </div>
      <p class="erro" id="erro"></p>
    </div></div>
  `);
  const erro = app.querySelector('#erro');
  app.querySelector('#aba-mot').onclick = () => {
    app.querySelector('#form-mot').hidden = false;
    app.querySelector('#form-tra').hidden = true;
    app.querySelector('#aba-mot').classList.add('marcado');
    app.querySelector('#aba-tra').classList.remove('marcado');
  };
  app.querySelector('#aba-tra').onclick = () => {
    app.querySelector('#form-mot').hidden = true;
    app.querySelector('#form-tra').hidden = false;
    app.querySelector('#aba-tra').classList.add('marcado');
    app.querySelector('#aba-mot').classList.remove('marcado');
  };
  app.querySelector('#matricula').addEventListener('input', async () => {
    const termo = String(app.querySelector('#matricula').value || '').trim();
    const lista = app.querySelector('#lista-nomes');
    app.querySelector('#colab-id').value = '';
    if (/^\d+$/.test(termo) || termo.length < 3) { lista.innerHTML = ''; return; }
    try {
      loginPorNome = await api(`/api/auth/motoristas?q=${encodeURIComponent(termo)}`);
    } catch { loginPorNome = []; }
    lista.innerHTML = (loginPorNome || []).map((m) => `<button type="button" class="item" data-login-id="${m.id}">${esc(m.nome)}</button>`).join('');
    lista.querySelectorAll('[data-login-id]').forEach((btn) => {
      btn.onclick = () => {
        const item = loginPorNome.find((x) => String(x.id) === String(btn.dataset.loginId));
        app.querySelector('#colab-id').value = item?.id || '';
        app.querySelector('#matricula').value = item?.nome || '';
        lista.innerHTML = '';
      };
    });
  });
  app.querySelector('#entrar-mot').onclick = async () => {
    erro.textContent = '';
    try {
      const data = await api('/api/auth/motorista', {
        method: 'POST',
        body: {
          matricula: app.querySelector('#matricula').value,
          colaborador_id: app.querySelector('#colab-id').value || undefined,
          pin: app.querySelector('#pin').value,
        },
      });
      if (data.precisa_pin) {
        desenharPrimeiroAcesso(data.matricula, data.nome);
        return;
      }
      token = data.token;
      usuario = data.usuario;
      guardarSessao();
      await iniciarSessao();
    } catch (e) {
      erro.textContent = e.message;
    }
  };
  app.querySelector('#primeiro').onclick = () => desenharPrimeiroAcesso(
    app.querySelector('#matricula').value,
    '',
    app.querySelector('#colab-id').value,
  );
  app.querySelector('#entrar-tra').onclick = async () => {
    erro.textContent = '';
    try {
      const data = await api('/api/auth/trafego', {
        method: 'POST',
        body: { login: app.querySelector('#login').value, senha: app.querySelector('#senha').value },
      });
      token = data.token;
      usuario = data.usuario;
      guardarSessao();
      await iniciarSessao();
    } catch (e) {
      erro.textContent = e.message;
    }
  };
}

function desenharPrimeiroAcesso(matricula = '', nome = '', colaboradorId = '') {
  html(`
    <div class="login"><div class="login-topo"><strong class="marca">BDOLine</strong><p>Boletim diário de operação</p><img src="${fotoCaminhao('toco', 'direito')}" alt=""></div><div class="card">
      <h1>Criar PIN</h1>
      <p class="aviso">${nome ? `${esc(nome)}. ` : ''}O Tráfego precisa ter liberado o primeiro acesso.</p>
      <label>Nome ou matrícula<input id="matricula" value="${esc(nome || matricula)}"></label>
      <div id="lista-nomes" class="lista"></div>
      <input type="hidden" id="colab-id" value="${esc(colaboradorId)}">
      <label>Novo PIN<input id="pin" type="password" inputmode="numeric"></label>
      <button type="button" id="salvar">Salvar PIN</button>
      <button type="button" id="voltar" class="secundario">Voltar</button>
      <p class="erro" id="erro"></p>
    </div></div>
  `);
  app.querySelector('#voltar').onclick = desenharLogin;
  app.querySelector('#matricula').addEventListener('input', async () => {
    const termo = String(app.querySelector('#matricula').value || '').trim();
    const lista = app.querySelector('#lista-nomes');
    app.querySelector('#colab-id').value = '';
    if (/^\d+$/.test(termo) || termo.length < 3) { lista.innerHTML = ''; return; }
    try {
      loginPorNome = await api(`/api/auth/motoristas?q=${encodeURIComponent(termo)}`);
    } catch { loginPorNome = []; }
    lista.innerHTML = (loginPorNome || []).map((m) => `<button type="button" class="item" data-login-id="${m.id}">${esc(m.nome)}</button>`).join('');
    lista.querySelectorAll('[data-login-id]').forEach((btn) => {
      btn.onclick = () => {
        const item = loginPorNome.find((x) => String(x.id) === String(btn.dataset.loginId));
        app.querySelector('#colab-id').value = item?.id || '';
        app.querySelector('#matricula').value = item?.nome || '';
        lista.innerHTML = '';
      };
    });
  });
  app.querySelector('#salvar').onclick = async () => {
    try {
      const data = await api('/api/auth/primeiro-acesso', {
        method: 'POST',
        body: {
          matricula: app.querySelector('#matricula').value,
          nome: app.querySelector('#matricula').value,
          colaborador_id: app.querySelector('#colab-id').value || undefined,
          pin: app.querySelector('#pin').value,
        },
      });
      token = data.token;
      usuario = data.usuario;
      guardarSessao();
      await iniciarSessao();
    } catch (e) {
      app.querySelector('#erro').textContent = e.message;
    }
  };
}

async function iniciarSessao() {
  await carregarBase();
  await sincronizarFila();
  if (usuario?.papel === 'trafego') desenharTrafego();
  else desenharLista();
}

async function desenharLista() {
  tela = 'lista';
  bdoNaTela = false;
  document.body.classList.toggle('motorista', usuario?.papel === 'motorista');
  pararFluxo();
  let remotos = [];
  try { remotos = await api('/api/bdos'); } catch { remotos = []; }
  const locais = await listarBdosLocais(usuario);
  const mapa = new Map();
  for (const item of remotos) {
    if (pertenceAoMotorista(item, usuario) || usuario?.papel === 'trafego') mapa.set(item.id, item);
  }
  for (const item of locais) {
    if (bdoNaTela && bdo?.id === item.id) continue;
    mapa.set(item.id, { ...mapa.get(item.id), ...item });
  }
  cache.bdos = [...mapa.values()];
  html(`
    ${barra('Meus BDOs')}
    <main>
      <div class="ola"><h1>${esc(usuario?.nome || '')}</h1><p class="aviso">Matrícula ${esc(usuario?.matricula || 'não informada')}</p></div>
      <button type="button" id="novo">Novo BDO</button>
      <div class="lista bdos">
        ${cache.bdos.map((item) => `
          <button type="button" class="item" data-id="${item.id}">
            <span class="placa-rota">${esc(item.payload?.rota_mapa || item.payload?.roteiro || item.roteiro || '?')}</span>
            <span class="bdo-info"><strong>${esc(dataCurta(item.payload?.data || item.data) || 'Sem data')}</strong><small>${esc(item.payload?.placa || item.placa || 'Sem placa')}</small></span>
            <span class="estado ${esc(item.status || 'rascunho')}">${rotuloStatus(item.status)}</span>
          </button>
        `).join('') || '<p class="vazio">Nenhum BDO ainda. Toque em Novo BDO para começar o dia.</p>'}
      </div>
    </main>
  `);
  ligarSair();
  app.querySelector('#novo').onclick = () => abrirBdo(null);
  app.querySelectorAll('[data-id]').forEach((btn) => {
    btn.onclick = () => abrirBdo(btn.dataset.id);
  });
}

function bdoVazio() {
  return {
    id: novoId(),
    status: 'rascunho',
    motorista_matricula: usuario?.matricula || '',
    motorista_id: usuario?.colaborador_id || null,
    payload: {
      ativo: '',
      placa: '',
      roteiro: '',
      rota_mapa: '',
      data: hojeBrt(),
      turno: turnoAgora(),
      motorista_id: usuario?.colaborador_id,
      motorista_matricula: usuario?.matricula || '',
      motorista_nome: usuario?.nome,
      coletores: [],
      fiscal_id: '',
      troca_equipe: { quem_entrou: '', no_lugar_de: '', horario: '', km: '' },
      inspecao_saida: inspecaoVazia(),
      saida: { hora: campo(''), km: campo(''), horimetro: campo('') },
      viagens: [viagemVazia()],
      almoco: { inicio: campo(''), termino: campo('') },
      chegada: { hora: campo(''), km: campo(''), horimetro: campo('') },
      inspecao_chegada: inspecaoVazia(),
      mecanico: { direcao: null, freios: null, hidraulico: null, outro: null, descricao: '' },
      concluido: null,
      justificativa: '',
      assinatura_motorista: '',
    },
  };
}

function inspecaoVazia() {
  return {
    vassouras: '', pas: '', enxadas: '', garfos: '',
    cabine_limpa: null, cabine_danificada: null, cabine_obs: '',
    lanternas: null, auxiliares: null, setas: null, stop: null,
    agua: null, oleo: null, extintor: null, triangulo: null, radio: null, chorume: null,
    velocimetro: null,
    pneu_careca: null, pneu_avariado: null, pneu_posicao: '',
    abastecido: null, lavado: null,
    foto_data: '', obs_defeito: '',
    pecas: {}, pneus: {}, pneu_lado: {}, defeitos: {}, paradas: {},
  };
}

function viagemVazia(rotaMapa = '') {
  return {
    rota_mapa: rotaMapa || '',
    apoio_placa: '',
    destino: '',
    setor: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
    aterro: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
    ticket: {
      numero: '', placa: '', motorista: '', operador: '', produto: '', rota: '',
      fornecedor: '', cliente: '', tipo_carga: '', peso_entrada: '', peso_saida: '', peso_liquido: '',
      entrada_em: '', saida_em: '', foto_data: '', foto: '',
    },
    rotas: [],
  };
}

async function abrirBdo(id) {
  try { cache.bdos = await api('/api/bdos'); } catch { cache.bdos = cache.bdos || []; }
  if (!id) bdo = bdoVazio();
  else {
    const local = await lerBdoLocal(id, usuario);
    let remoto = null;
    try { remoto = await api(`/api/bdos/${id}`); } catch { remoto = null; }
    if (remoto && !pertenceAoMotorista(remoto, usuario) && usuario?.papel !== 'trafego') remoto = null;
    if (bdoNaTela && bdo?.id === id) {
      /* BDO aberto: a sincronização não sobrescreve o que está na tela. */
    } else {
      bdo = local || remoto;
    }
    if (!bdo) return desenharLista();
    if (!pertenceAoMotorista(bdo, usuario) && usuario?.papel !== 'trafego') return desenharLista();
    if (!bdo.payload) bdo.payload = remoto?.payload || {};
    marcarDono(bdo, usuario);
  }
  passo = 0;
  corrigindo = false;
  telaSimples = 'cabecalho';
  ticketPasso = 'foto';
  buscaEquipeSimples = '';
  const replay = new URLSearchParams(location.search).get('replay');
  if (!id && replay) {
    bdo.payload.data = replay;
    bdo.payload.turno = 'manha';
  }
  telaSimples = telaRetomada();
  desenharFluxo();
  if (['agora', 'ticket', 'destino', 'chegada'].includes(telaSimples)) iniciarFluxo();
}

function telaRetomada() {
  const p = bdo?.payload || {};
  if (!p.placa || !p.rota_mapa) return 'cabecalho';
  if (!p.equipe_confirmada && !(p.coletores || []).length && !p.fiscal_id) return 'equipe';
  const saidaOk = p.inspecao_saida && (p.inspecao_saida.lanternas != null || p.inspecao_saida.pecas?.lanternas);
  if (!saidaOk) return 'insp-saida';
  if (!v(p.saida?.km) || !v(p.saida?.horimetro)) return 'saida';
  if (v(p.chegada?.horimetro)) return p.inspecao_chegada?.lanternas != null || p.inspecao_chegada?.pecas?.lanternas ? 'fechamento' : 'insp-chegada';
  const destinoBase = (p.viagens || []).some((vg) => vg.destino === 'base') || p.etapa_manual === 'Na base';
  if (destinoBase && ultimaAnalise?.na_base) return 'chegada';
  return 'agora';
}

const PASSOS = [
  'cabecalho', 'equipe', 'insp-saida', 'saida', 'viagem', 'almoco', 'chegada', 'insp-chegada', 'mecanico', 'conclusao', 'assinatura', 'resumo',
];

function desenharFluxo() {
  if (corrigindo) return desenharPasso();
  if (telaSimples === 'insp-saida' || telaSimples === 'insp-chegada') {
    passo = PASSOS.indexOf(telaSimples);
    return desenharPasso();
  }
  if (telaSimples === 'destino') return desenharDestino();
  bdoNaTela = true;
  tela = 'simples';
  document.body.classList.toggle('motorista', usuario?.papel !== 'trafego');
  checklistCtl?.destruir?.();
  checklistCtl = null;
  document.body.classList.remove('checklist-parada', 'painel-aberto');
  const soLeitura = bdo.status === 'enviado';
  const titulos = {
    cabecalho: 'Início', equipe: 'Equipe', saida: 'Saída', agora: 'Agora',
    ticket: 'Ticket', chegada: 'Chegada', fechamento: 'Fechamento',
  };
  const mapaVivo = app.querySelector('#mapa-el');
  html(`
    ${barra(titulos[telaSimples] || 'Agora')}
    <main>
      ${linhaTempoSimples()}
      <div class="card" id="corpo"></div>
      <p class="erro" id="erro"></p>
      ${soLeitura ? '' : '<p class="corrigir-link"><button type="button" class="link" id="abrir-corrigir">Corrigir</button></p>'}
    </main>
  `);
  ligarSair();
  const corpo = app.querySelector('#corpo');
  if (telaSimples === 'cabecalho') corpo.innerHTML = telaCabecalho(soLeitura) + botoesSimples('Continuar');
  if (telaSimples === 'equipe') corpo.innerHTML = telaEquipeSimples(soLeitura);
  if (telaSimples === 'saida') corpo.innerHTML = telaSaidaSimples(soLeitura);
  if (telaSimples === 'agora') corpo.innerHTML = telaAgora(soLeitura);
  // Reaproveita o mapa já aberto: sem internet ele não teria como carregar de novo.
  if (mapaVivo?.childElementCount) app.querySelector('#mapa-el')?.replaceWith(mapaVivo);
  if (telaSimples === 'ticket') corpo.innerHTML = telaTicketSimples(soLeitura);
  if (telaSimples === 'chegada') corpo.innerHTML = telaChegadaSimples(soLeitura);
  if (telaSimples === 'fechamento') corpo.innerHTML = telaFechamento(soLeitura);
  ligarCampos(telaSimples === 'cabecalho' ? 'cabecalho' : '', soLeitura);
  ligarFluxoSimples(soLeitura);
  if (!soLeitura) ligarRascunho();
  hidratarFotos();
  travarEmMovimento();
  if (telaSimples === 'agora') atualizarMapaNaTela().catch(() => {});
  else {
    setMapaAmpliado(false);
    destruirMapa();
  }
  app.querySelector('#abrir-corrigir')?.addEventListener('click', () => {
    corrigindo = true;
    passo = telaSimples === 'agora' || telaSimples === 'ticket' ? PASSOS.indexOf('viagem')
      : telaSimples === 'fechamento' ? PASSOS.indexOf('mecanico')
        : PASSOS.indexOf(telaSimples === 'cabecalho' || telaSimples === 'equipe' || telaSimples === 'saida' || telaSimples === 'chegada' ? telaSimples : 'cabecalho');
    desenharPasso();
  });
}

function linhaTempoSimples() {
  const etapa = etapaPorRastreio(ultimaAnalise, bdo.payload);
  const marcas = ['Garagem', 'Rota', 'Aterro', 'Base'];
  const mapa = {
    'Na garagem': 0, 'Indo para a rota': 0, 'Na rota': 1, 'Indo para o aterro': 1,
    'No aterro': 2, 'Escolher destino': 2, 'Voltando para a base': 3, 'Na base': 3,
  };
  if ((bdo.payload.viagens || []).length > 1) mapa['Indo para a rota'] = 1;
  const atual = telaSimples === 'agora' || telaSimples === 'ticket' || telaSimples === 'destino' ? (mapa[etapa] ?? 0) : (
    telaSimples === 'cabecalho' || telaSimples === 'equipe' || telaSimples === 'saida' || telaSimples === 'insp-saida' ? 0 : 3
  );
  return `<ol class="linha-tempo">${marcas.map((rot, i) => `<li class="${i === atual ? 'agora' : (i < atual ? 'feito' : '')}">${rot}</li>`).join('')}</ol>`;
}

function botoesSimples(rotulo) {
  return `<button type="button" id="seguir-simples">${rotulo}</button>`;
}

function pararFluxo() {
  if (fluxoTimer) clearInterval(fluxoTimer);
  fluxoTimer = null;
}

function horaTxt(iso) {
  return iso ? String(iso).slice(11, 16) : 'sem dado';
}

function correcaoManual(campo) {
  return Boolean(campo && campo.origem === 'motorista' && campo.motorista != null && campo.motorista !== '');
}

function aplicarAnaliseNoBdo(analise) {
  if (!bdo?.payload || !analise || analise.sem_pulso) return;
  const aplicar = (campo, sugestao) => {
    if (!campo || typeof campo !== 'object') return;
    if (sugestao?.valor != null && sugestao.valor !== '' && sugestao.origem !== 'sem_dado') {
      campo.rastreio = sugestao.valor;
      campo.aproximado = Boolean(sugestao.aproximado || sugestao.origem === 'aproximado');
      if (!correcaoManual(campo)) {
        campo.motorista = sugestao.valor;
        campo.origem = sugestao.origem;
      }
    }
  };
  aplicar(bdo.payload.saida.hora, analise.saida_base);
  if (!analise.saida_base?.valor) return;
  if (analise.na_base) aplicar(bdo.payload.chegada.hora, analise.retorno_base);
  else if (!correcaoManual(bdo.payload.chegada.hora) && bdo.payload.chegada.hora?.origem === 'rastreio') {
    bdo.payload.chegada.hora.rastreio = null;
    bdo.payload.chegada.hora.motorista = '';
    bdo.payload.chegada.hora.origem = 'sem_dado';
  }
  if (analise.km_rodado?.valor != null) bdo.payload.km_rodado_rastreio = analise.km_rodado.valor;
  const painel = Number(String(bdo.payload.saida.km?.motorista || '').replace(/\./g, ''));
  const odoSaida = analise.km_saida_rastreador?.valor;
  if (Number.isFinite(painel) && analise.km_rodado?.valor != null) {
    aplicar(bdo.payload.chegada.km, { valor: painel + Number(analise.km_rodado.valor), origem: 'calculado' });
  }
  (bdo.payload.viagens || []).forEach((viagem, i) => {
    const vg = analise.viagens?.[i];
    const setor = vg?.setor || analise.visitas_setor?.[i];
    const aterro = vg?.aterro || analise.visitas_aterro?.[i];
    if (setor) {
      aplicar(viagem.setor.chegada_hora, setor.entrada);
      aplicar(viagem.setor.saida_hora, setor.saida);
    }
    if (aterro) {
      aplicar(viagem.aterro.chegada_hora, aterro.entrada);
      aplicar(viagem.aterro.saida_hora, aterro.saida);
    }
    if (vg?.rotas?.length) {
      viagem.rotas = vg.rotas.map((r) => ({
        codigo: r.codigo,
        minutos: r.minutos || 0,
        chegada_hora: { rastreio: r.entrada?.valor || null, motorista: r.entrada?.valor || '', origem: r.entrada?.valor ? 'rastreio' : 'sem_dado' },
        saida_hora: { rastreio: r.saida?.valor || null, motorista: r.saida?.valor || '', origem: r.saida?.valor ? 'rastreio' : 'sem_dado' },
      }));
    }
    if (Number.isFinite(painel) && odoSaida != null && analise._odos) {
      const pares = [
        [viagem.setor, 'chegada_km', setor?.entrada?.valor],
        [viagem.setor, 'saida_km', setor?.saida?.valor],
        [viagem.aterro, 'chegada_km', aterro?.entrada?.valor],
        [viagem.aterro, 'saida_km', aterro?.saida?.valor],
      ];
      for (const [grupo, chave, instante] of pares) {
        if (!grupo || !instante) continue;
        const odo = analise._odos[instante];
        if (odo == null) continue;
        aplicar(grupo[chave], { valor: Math.round(painel + (odo - odoSaida)), origem: 'calculado' });
      }
    }
  });
}

function trazerCamposRastreio(remoto) {
  if (!remoto || !bdo?.payload) return;
  const copiar = (local, fonte) => {
    if (!local || typeof local !== 'object' || !fonte || typeof fonte !== 'object') return;
    if (fonte.rastreio != null) local.rastreio = fonte.rastreio;
    if (fonte.aproximado) local.aproximado = true;
    if (!correcaoManual(local) && fonte.motorista != null && fonte.motorista !== ''
      && (fonte.origem === 'rastreio' || fonte.origem === 'calculado' || fonte.origem === 'aproximado')) {
      local.motorista = fonte.motorista;
      local.origem = fonte.origem;
    }
  };
  copiar(bdo.payload.saida?.hora, remoto.saida?.hora);
  copiar(bdo.payload.chegada?.hora, remoto.chegada?.hora);
  copiar(bdo.payload.chegada?.km, remoto.chegada?.km);
  if (remoto.km_rodado_rastreio != null) bdo.payload.km_rodado_rastreio = remoto.km_rodado_rastreio;
  (bdo.payload.viagens || []).forEach((viagem, i) => {
    const remota = remoto.viagens?.[i];
    if (!remota) return;
    copiar(viagem.setor?.chegada_hora, remota.setor?.chegada_hora);
    copiar(viagem.setor?.saida_hora, remota.setor?.saida_hora);
    copiar(viagem.setor?.chegada_km, remota.setor?.chegada_km);
    copiar(viagem.setor?.saida_km, remota.setor?.saida_km);
    copiar(viagem.aterro?.chegada_hora, remota.aterro?.chegada_hora);
    copiar(viagem.aterro?.saida_hora, remota.aterro?.saida_hora);
    copiar(viagem.aterro?.chegada_km, remota.aterro?.chegada_km);
    copiar(viagem.aterro?.saida_km, remota.aterro?.saida_km);
  });
  if (remoto.trajetoria) {
    const local = bdo.payload.trajetoria || {};
    const mesmo = local.codigo === remoto.trajetoria.codigo && Number(local.parte) === Number(remoto.trajetoria.parte);
    bdo.payload.trajetoria = {
      ...remoto.trajetoria,
      parte: local.parte || remoto.trajetoria.parte,
      parte_escolhida: Boolean(local.parte_escolhida || remoto.trajetoria.parte_escolhida),
      feitos: mesclarFeitos(mesmo ? local.feitos : [], remoto.trajetoria.feitos),
    };
  }
}

function replayQuery() {
  const q = new URLSearchParams(location.search);
  return {
    dia: q.get('replay') || '',
    sem: q.get('sem_rastreio') === '1',
    ate: window.__BDO_REPLAY_ATE || q.get('ate') || '',
  };
}

function marcarSemSinal() {
  if (!semSinalDesde) semSinalDesde = Date.now();
  if (ultimaAnalise && !ultimaAnalise.sem_pulso) {
    ultimaEtapaBoa = etapaPorRastreio(ultimaAnalise, bdo?.payload) || ultimaEtapaBoa;
  }
}

async function consultarRastreio() {
  if (!bdo?.payload?.placa || !bdo?.payload?.data) return null;
  try {
    const nome = PASSOS[passo];
    try { if (corrigindo && nome) coletar(nome); } catch { /* tela sem campos */ }
    let data;
    const viagemAtual = bdo.payload.viagens?.[bdo.payload.viagens.length - 1];
    try {
      data = await api(`/api/rastreio/estado/${bdo.id}`);
      trazerCamposRastreio(data.payload);
    } catch {
      const q = new URLSearchParams({
        placa: bdo.payload.placa,
        data: bdo.payload.data,
        rota_mapa: viagemAtual?.rota_mapa || bdo.payload.rota_mapa || '',
        turno: bdo.payload.turno || '',
      });
      data = await api(`/api/rastreio/jornada?${q}`);
    }
    if (data.api_fora) {
      if (data.analise && !data.analise.sem_pulso) ultimaAnalise = data.analise;
      if (data.atualizado_em) ultimaAtualizacao = data.atualizado_em;
      marcarSemSinal();
      return { ...(data || {}), analise: ultimaAnalise, sem_sinal: true };
    }
    ultimaAnalise = data.analise || null;
    if (data.trajetoria) trazerCamposRastreio({ trajetoria: data.trajetoria });
    if (data.sem_dado && ultimaAnalise && !ultimaAnalise.sem_pulso) {
      marcarSemSinal();
      return { ...data, analise: ultimaAnalise, sem_sinal: true };
    }
    semSinalDesde = 0;
    ultimaAtualizacao = data.atualizado_em || ultimaAnalise?.ultimo?.em || agoraLocal();
    ultimaEtapaBoa = etapaPorRastreio(ultimaAnalise, bdo.payload);
    aplicarAnaliseNoBdo(ultimaAnalise);
    atualizarTicketEChegada();
    if (bdoNaTela) await persistir();
    const aviso = data.aviso_rota || null;
    bdo.aviso_rota = aviso || '';
    return data;
  } catch {
    marcarSemSinal();
    return { sem_dado: true, api_fora: true, analise: ultimaAnalise, sem_sinal: true };
  }
}

function atualizarTicketEChegada() {
  const viagens = bdo?.payload?.viagens || [];
  viagens.forEach((vg, i) => {
    const aterro = ultimaAnalise?.viagens?.[i]?.aterro || ultimaAnalise?.visitas_aterro?.[i];
    if (!vg?.ticket) return;
    if (!vg.ticket.entrada_em && (vg.aterro?.chegada_hora?.rastreio || aterro?.entrada?.valor)) {
      vg.ticket.entrada_em = vg.aterro?.chegada_hora?.rastreio || aterro.entrada.valor;
    }
    const saida = vg.aterro?.saida_hora?.rastreio || aterro?.saida?.valor;
    if (saida) vg.ticket.saida_em = saida;
  });
}

function avisarTicket() {
  try { navigator.vibrate?.([200, 80, 200]); } catch { /* sem vibração */ }
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 400);
  } catch { /* sem áudio */ }
}

function campoAberto() {
  const el = document.activeElement;
  if (el && (el.matches?.('input, textarea, select') || el.id === 'assina')) return true;
  return ['ticket', 'chegada', 'fechamento', 'insp-chegada', 'insp-saida'].includes(telaSimples)
    || (corrigindo && ['insp-chegada', 'insp-saida', 'assinatura', 'chegada'].includes(PASSOS[passo]));
}

function coletarRascunho() {
  if (!bdo?.payload) return;
  const p = bdo.payload;
  const hor = app.querySelector('#horimetro');
  if (hor && (telaSimples === 'chegada' || PASSOS[passo] === 'chegada')) setCampo(p.chegada, 'horimetro', hor.value);
  if (hor && (telaSimples === 'saida' || PASSOS[passo] === 'saida')) setCampo(p.saida, 'horimetro', hor.value);
  const km = app.querySelector('#km');
  if (km && (telaSimples === 'saida' || PASSOS[passo] === 'saida')) setCampo(p.saida, 'km', km.value);
  const i = (p.viagens || []).length - 1;
  const t = p.viagens?.[i]?.ticket;
  if (t) {
    const num = app.querySelector('#ticket-numero');
    const pe = app.querySelector('#ticket-entrada');
    const ps = app.querySelector('#ticket-saida');
    if (num) t.numero = num.value;
    if (pe) t.peso_entrada = pe.value;
    if (ps) t.peso_saida = ps.value;
    if (pe || ps) {
      t.peso_liquido = pesoLiquido(t.peso_entrada, t.peso_saida);
      const liq = app.querySelector('#ticket-liquido');
      if (liq) liq.textContent = Number(t.peso_liquido) > 0 ? `${formatarKg(t.peso_liquido)} kg` : '--';
    }
  }
  const desc = app.querySelector('#descricao');
  if (desc) {
    p.mecanico = p.mecanico || {};
    p.mecanico.descricao = desc.value;
  }
  const just = app.querySelector('#justificativa');
  if (just) p.justificativa = just.value;
}

async function guardarDigitacao() {
  if (!bdo || bdo.status === 'enviado') return;
  coletarRascunho();
  marcarDono(bdo, usuario);
  bdo.atualizado_em = agoraLocal();
  await salvarBdoLocal(bdo, usuario);
}

/** Trava a digitação com o caminhão andando e solta sozinho quando ele para, sem redesenhar a tela. */
function travarEmMovimento() {
  if (tela !== 'simples' || !bdo || bdo.status === 'enviado') return;
  const travar = Boolean(ultimaAnalise?.em_movimento && !ultimaAnalise?.no_aterro && telaSimples !== 'ticket');
  const aviso = app.querySelector('#aviso-trava');
  if (travar === Boolean(aviso)) return;
  app.querySelectorAll('input, select, textarea').forEach((el) => { el.disabled = travar; });
  if (aviso) aviso.remove();
  else app.querySelector('#corpo')?.insertAdjacentHTML('afterbegin', '<p class="aviso-movimento" id="aviso-trava">Caminhão em movimento. Digitação bloqueada.</p>');
}

function atualizarTextosVivos() {
  travarEmMovimento();
  atualizarTicketEChegada();
  const s = bdo?.payload?.chegada;
  const horaEl = app.querySelector('#chegada-hora');
  const kmEl = app.querySelector('#chegada-km');
  if (horaEl && s) horaEl.textContent = s.hora?.rastreio || v(s.hora) ? formatarHoraBr(s.hora?.rastreio || v(s.hora)) : 'sem dado';
  if (kmEl && s) kmEl.textContent = v(s.km) || s.km?.rastreio || 'sem dado';
  const saidaEl = app.querySelector('#ticket-saida-hora');
  const atual = bdo?.payload?.viagens?.[bdo.payload.viagens.length - 1];
  if (saidaEl) saidaEl.textContent = atual?.ticket?.saida_em ? formatarHoraBr(atual.ticket.saida_em) : '--:--';
}

function ligarRascunho() {
  app.querySelectorAll('input, textarea, select').forEach((el) => {
    if (el.type === 'file' || el.type === 'hidden' || el.type === 'password') return;
    el.addEventListener('input', () => { guardarDigitacao(); });
    el.addEventListener('change', () => { guardarDigitacao(); });
  });
}

async function cicloFluxo() {
  if (!bdoNaTela || !bdo || bdo.status === 'enviado') return;
  await guardarDigitacao();
  const data = await consultarRastreio();
  const analise = data?.analise || ultimaAnalise;
  if (data?.sem_sinal || data?.api_fora) {
    atualizarTextosVivos();
    if (!corrigindo && telaSimples === 'agora' && !campoAberto()) desenharFluxo();
    return;
  }
  if (!analise || analise.sem_pulso) return;
  const viagens = bdo.payload.viagens || [];
  const atual = viagens[viagens.length - 1];
  if (!corrigindo && ['chegada', 'fechamento', 'insp-chegada'].includes(telaSimples) && analise.saida_base?.valor && !analise.na_base) {
    telaSimples = 'agora';
    desenharFluxo();
    return;
  }
  if (!corrigindo && (telaSimples === 'agora' || telaSimples === 'ticket' || telaSimples === 'destino' || telaSimples === 'chegada' || telaSimples === 'fechamento' || telaSimples === 'insp-chegada')) {
    if (analise.no_aterro && atual && !atual.ticket?.numero) {
      if (telaSimples !== 'ticket') {
        ticketPasso = atual.ticket?.foto_data || atual.ticket?.foto ? 'dados' : 'foto';
        telaSimples = 'ticket';
        avisarTicket();
        desenharFluxo();
      } else {
        atualizarTextosVivos();
      }
      return;
    }
    if (!analise.no_aterro && atual?.aterro?.saida_hora?.rastreio && !atual.ticket?.numero) {
      avisarTicket();
      if (telaSimples !== 'ticket') {
        telaSimples = 'ticket';
        ticketPasso = atual.ticket?.foto_data || atual.ticket?.foto ? 'dados' : 'foto';
        desenharFluxo();
      } else {
        atualizarTextosVivos();
      }
      return;
    }
    if (telaSimples === 'ticket') {
      atualizarTextosVivos();
      if (atual?.ticket?.numero && atual?.aterro?.saida_hora?.rastreio && !atual.destino) {
        telaSimples = 'destino';
        desenharFluxo();
        return;
      }
      return;
    }
    if (telaSimples === 'chegada' || telaSimples === 'fechamento' || telaSimples === 'insp-chegada') {
      atualizarTextosVivos();
      return;
    }
    if (telaSimples === 'agora') {
      const aberto = campoAberto();
      const telaAntes = telaSimples;
      const etapa = etapaPorRastreio(analise, bdo.payload);
      const foiAterro = Boolean(atual?.aterro?.chegada_hora?.rastreio);
      if (etapa === 'Escolher destino' && (atual?.ticket?.numero || !foiAterro)) {
        telaSimples = foiAterro ? 'destino' : 'agora';
      }
      if (foiAterro && atual?.aterro?.saida_hora?.rastreio && !atual.destino) telaSimples = 'destino';
      if (!foiAterro && analise.na_base && analise.retorno_base?.valor && atual && !atual.destino) {
        atual.destino = 'base';
        telaSimples = 'chegada';
      }
      if (etapa === 'Na base' && atual?.destino === 'base') {
        telaSimples = 'chegada';
      }
      if (telaSimples !== telaAntes) desenharFluxo();
      else if (aberto) atualizarTextosVivos();
      else if (app.querySelector('#mapa-el') && String(app.querySelector('.etapa-agora')?.textContent || '').includes(etapa)) {
        atualizarTextosVivos();
        atualizarMapaNaTela().catch(() => {});
      } else desenharFluxo();
    }
    return;
  }
  if (campoAberto() || ['insp-chegada', 'insp-saida', 'assinatura', 'chegada', 'mecanico', 'conclusao'].includes(PASSOS[passo])) {
    atualizarTextosVivos();
    return;
  }
  if (analise.no_aterro && atual && !atual.ticket?.numero) {
    if (PASSOS[passo] !== 'viagem') {
      passo = PASSOS.indexOf('viagem');
      avisarTicket();
      desenharPasso();
      return;
    }
  }
  if (!analise.no_aterro && atual?.aterro?.saida_hora?.rastreio && !atual.ticket?.numero) {
    avisarTicket();
    if (PASSOS[passo] !== 'viagem') {
      passo = PASSOS.indexOf('viagem');
      desenharPasso();
      return;
    }
  }
  if (!analise.no_aterro && atual?.aterro?.saida_hora?.rastreio && !atual.destino) {
    desenharDestino();
    return;
  }
  if (analise.na_base && analise.retorno_base?.valor && PASSOS[passo] === 'viagem') {
    passo = PASSOS.indexOf('chegada');
    desenharPasso();
  }
}

function iniciarFluxo() {
  pararFluxo();
  cicloFluxo();
  fluxoTimer = setInterval(cicloFluxo, 5000);
}

function opcoesRota(atual) {
  return `<option value="">Escolha a rota</option>${(cache.rotas || []).map((r) => `<option value="${esc(r.codigo)}" ${atual === r.codigo ? 'selected' : ''}>${esc(r.codigo)} · ${esc(r.nome || '')}</option>`).join('')}`;
}

function desenharDestino() {
  tela = 'destino';
  html(`
    ${barra('Destino')}
    <main>
      <div class="card">
        <h1>Para onde agora?</h1>
        <button type="button" class="opcao" id="dest-mesma">${icone('caminhao')}<span>Voltar para a mesma rota<small>${esc(bdo.payload.viagens[bdo.payload.viagens.length - 1]?.rota_mapa || bdo.payload.rota_mapa || '')}</small></span></button>
        <button type="button" class="opcao" id="dest-rota">${icone('destino')}<span>Outra rota (apoio)<small>Ajudar outro caminhão</small></span></button>
        <button type="button" class="opcao" id="dest-base">${icone('garagem')}<span>Base<small>Encerrar a coleta de hoje</small></span></button>
        <div id="dest-extra"></div>
        <p class="erro" id="erro"></p>
      </div>
    </main>
  `);
  ligarSair();
  const viagem = bdo.payload.viagens[bdo.payload.viagens.length - 1];
  const extra = app.querySelector('#dest-extra');
  const erro = app.querySelector('#erro');
  app.querySelector('#dest-base').onclick = () => escolherDestino('base');
  app.querySelector('#dest-mesma').onclick = () => {
    escolherDestino('mesma_rota', { rota_mapa: viagem.rota_mapa || bdo.payload.rota_mapa });
  };
  app.querySelector('#dest-rota').onclick = async () => {
    extra.innerHTML = `
      <label>Rota da próxima viagem<select id="prox-rota">${opcoesRota('')}</select></label>
      <button type="button" id="conf-rota">Seguir</button>
      <h2>Caminhões na rua agora</h2>
      <div id="apoio-lista"></div>
    `;
    app.querySelector('#conf-rota').onclick = () => {
      const rota = app.querySelector('#prox-rota').value;
      if (!rota) { erro.textContent = 'Escolha a rota da próxima viagem.'; return; }
      escolherDestino('outra_rota', { rota_mapa: rota });
    };
    let lista = [];
    try { lista = await api('/api/rastreio/em-rota'); } catch { lista = []; }
    const apoio = extra.querySelector('#apoio-lista');
    apoio.innerHTML = lista.length
      ? lista.map((c, i) => `<button type="button" class="secundario dest-apoio-item" data-i="${i}"><span class="placa-rota">${esc(c.rota)}</span> ${esc(c.placa)}</button>`).join('')
      : '<p class="vazio">Nenhum caminhão encontrado agora. Escolha a rota na lista acima.</p>';
    apoio.querySelectorAll('.dest-apoio-item').forEach((btn) => {
      btn.onclick = () => {
        const item = lista[Number(btn.dataset.i)];
        if (!item?.rota || !item?.placa) { erro.textContent = 'Escolha a rota e a placa.'; return; }
        escolherDestino('apoio', { rota_mapa: item.rota, apoio_placa: item.placa });
      };
    });
  };
  async function escolherDestino(tipo, extraDados = {}) {
    viagem.destino = tipo;
    if (tipo === 'base') {
      if (!corrigindo) {
        telaSimples = 'agora';
        desenharFluxo();
        return;
      }
      passo = PASSOS.indexOf('chegada');
      desenharPasso();
      return;
    }
    const foiAterro = Boolean(viagem.aterro?.chegada_hora?.rastreio || viagem.ticket?.numero);
    if (!foiAterro) {
      if (extraDados.rota_mapa) viagem.rota_mapa = extraDados.rota_mapa;
      if (extraDados.apoio_placa) viagem.apoio_placa = extraDados.apoio_placa;
      viagem.destino = '';
    } else if ((bdo.payload.viagens || []).length < 6) {
      const nova = viagemVazia(extraDados.rota_mapa || '');
      nova.apoio_placa = extraDados.apoio_placa || '';
      bdo.payload.viagens.push(nova);
    }
    if (!corrigindo) {
      telaSimples = 'agora';
      desenharFluxo();
      return;
    }
    passo = PASSOS.indexOf('viagem');
    desenharPasso();
  }
}

function linhaTempo() {
  const marcas = [
    ['cabecalho', 'Início'], ['insp-saida', 'Checklist'], ['saida', 'Saída'],
    ['viagem', 'Viagem'], ['chegada', 'Base'], ['insp-chegada', 'Chegada'], ['assinatura', 'Fim'],
  ];
  const atual = PASSOS[passo];
  return `<ol class="linha-tempo">${marcas.map(([id, rot]) => {
    const i = PASSOS.indexOf(id);
    const cls = i < passo ? 'feito' : (id === atual || (i <= passo && PASSOS[passo] !== id && i === Math.max(...marcas.map(([m]) => PASSOS.indexOf(m)).filter((n) => n <= passo))) ? 'agora' : '');
    const agora = PASSOS.indexOf(atual) >= i && (marcas[marcas.findIndex(([m]) => m === id) + 1] ? passo < PASSOS.indexOf(marcas[marcas.findIndex(([m]) => m === id) + 1][0]) : true);
    return `<li class="${agora ? 'agora' : (passo > i ? 'feito' : '')}">${rot}</li>`;
  }).join('')}</ol>`;
}

function desenharPasso() {
  bdoNaTela = true;
  tela = 'passo';
  document.body.classList.toggle('motorista', usuario?.papel !== 'trafego');
  checklistCtl?.destruir?.();
  checklistCtl = null;
  document.body.classList.remove('checklist-parada', 'painel-aberto');
  const nome = PASSOS[passo];
  const soLeitura = bdo.status === 'enviado';
  const erroEnvio = bdo.erro_envio ? `<p class="erro">${esc(bdo.erro_envio)}</p>` : '';
  const titulo = {
    cabecalho: 'Cabeçalho', equipe: 'Equipe', 'insp-saida': 'Inspeção de saída', saida: 'Saída da garagem',
    viagem: 'Viagens', almoco: 'Almoço', chegada: 'Chegada na garagem', 'insp-chegada': 'Inspeção de chegada',
    mecanico: 'Problema mecânico', conclusao: 'Conclusão', assinatura: 'Assinatura', resumo: 'Resumo',
  }[nome];
  html(`
    ${barra(titulo)}
    <main>
      ${corrigindo ? linhaTempo() : linhaTempoSimples()}
      ${corrigindo ? '<p class="corrigir-link"><button type="button" class="link" id="voltar-agora">Voltar ao Agora</button></p>' : ''}
      <div class="card" id="corpo"></div>
      ${erroEnvio}
      <p class="erro" id="erro"></p>
    </main>
    <div class="acoes">
      <button type="button" class="secundario" id="voltar">${passo === 0 ? 'Lista' : 'Voltar'}</button>
      <button type="button" id="seguir">${passo === PASSOS.length - 1 ? (soLeitura ? 'Fechar' : 'Enviar') : 'Continuar'}</button>
    </div>
  `);
  ligarSair();
  const corpo = app.querySelector('#corpo');
  if (nome === 'cabecalho') corpo.innerHTML = telaCabecalho(soLeitura);
  if (nome === 'equipe') corpo.innerHTML = telaEquipe(soLeitura);
  if (nome === 'insp-saida' || nome === 'insp-chegada') corpo.innerHTML = htmlChecklist();
  if (nome === 'saida') corpo.innerHTML = telaSaida(soLeitura);
  if (nome === 'viagem') corpo.innerHTML = telaViagens(soLeitura);
  if (nome === 'almoco') corpo.innerHTML = telaAlmoco(soLeitura);
  if (nome === 'chegada') corpo.innerHTML = telaChegada(soLeitura);
  if (nome === 'mecanico') corpo.innerHTML = telaMecanico(soLeitura);
  if (nome === 'conclusao') corpo.innerHTML = telaConclusao(soLeitura);
  if (nome === 'assinatura') corpo.innerHTML = '<p>Assine com o dedo.</p><canvas class="assina" id="assina"></canvas><button type="button" class="secundario" id="limpar-ass">Limpar</button>';
  if (nome === 'resumo') corpo.innerHTML = telaResumo();
  ligarCampos(nome, soLeitura);
  if (!soLeitura) ligarRascunho();
  if (nome === 'insp-saida' || nome === 'insp-chegada') {
    const chave = nome === 'insp-saida' ? 'inspecao_saida' : 'inspecao_chegada';
    montarChecklist({
      raiz: corpo,
      insp: bdo.payload[chave],
      saida: nome === 'insp-chegada' ? bdo.payload.inspecao_saida : null,
      soLeitura,
      lerArquivo,
      onMudou: () => persistir(),
      placa: bdo.payload.placa,
      inicio: bdo.payload.checklist_pos?.[chave],
      onFase: (fase, painelAberto, indice) => {
        bdo.payload.checklist_pos = { ...(bdo.payload.checklist_pos || {}), [chave]: { fase, indice } };
        guardarDigitacao();
        document.body.classList.toggle('checklist-parada', fase === 'paradas');
        document.body.classList.toggle('painel-aberto', Boolean(painelAberto));
        const seguir = app.querySelector('#seguir');
        const acoes = app.querySelector('.acoes');
        if (seguir) seguir.hidden = fase === 'paradas' || Boolean(painelAberto);
        if (acoes) acoes.classList.toggle('unica', fase === 'paradas' || Boolean(painelAberto));
        if (painelAberto && acoes) acoes.hidden = true;
        else if (acoes) acoes.hidden = false;
      },
    }).then((ctl) => { checklistCtl = ctl; }).catch(() => { checklistCtl = null; });
  }
  hidratarFotos();
  if (ultimaAnalise?.em_movimento && !ultimaAnalise?.no_aterro && !soLeitura) {
    app.querySelectorAll('input, select, textarea').forEach((el) => { el.disabled = true; });
    app.querySelector('#corpo')?.insertAdjacentHTML('afterbegin', '<p class="aviso-movimento">Caminhão em movimento. Digitação bloqueada.</p>');
  }
  if (bdo.aviso_rota) app.querySelector('#corpo')?.insertAdjacentHTML('afterbegin', `<p class="erro">${esc(bdo.aviso_rota)}</p>`);
  app.querySelector('#voltar-agora')?.addEventListener('click', async () => {
    try { coletar(nome); } catch { /* formulário incompleto */ }
    await persistir();
    corrigindo = false;
    desenharFluxo();
  });
  app.querySelector('#voltar').onclick = async () => {
    try {
      if (!soLeitura) {
        try { coletar(nome); } catch { /* Voltar grava o que já foi digitado */ }
      }
      await fotosPendentes;
      await persistir();
    } catch (e) {
      app.querySelector('#erro').textContent = e.message;
      return;
    }
    if (!corrigindo && (nome === 'insp-saida' || nome === 'insp-chegada')) {
      telaSimples = nome === 'insp-saida' ? 'equipe' : 'chegada';
      desenharFluxo();
      return;
    }
    if (passo === 0) desenharLista();
    else { passo -= 1; desenharPasso(); }
  };
  app.querySelector('#seguir').onclick = async () => {
    try {
      coletar(nome);
      await fotosPendentes;
      if (nome === 'insp-saida' || nome === 'insp-chegada') {
        const av = checklistCtl?.avancar?.();
        if (av === 'parada') return;
        if (av === false) {
          app.querySelector('#erro').textContent = 'Marque as peças desta parada: Tudo certo aqui ou toque no defeito.';
          return;
        }
      }
      if ((nome === 'insp-saida' || nome === 'insp-chegada') && avisarDefeito(nome)) return;
      while (true) {
        const okPergunta = await perguntarMotorista();
        if (okPergunta === 'seguir') break;
        if (!okPergunta) return;
      }
      await persistir();
      if (nome === 'insp-saida') iniciarFluxo();
      if (!corrigindo && nome === 'insp-saida') {
        telaSimples = 'saida';
        desenharFluxo();
        return;
      }
      if (!corrigindo && nome === 'insp-chegada') {
        telaSimples = 'fechamento';
        desenharFluxo();
        return;
      }
      if (passo === PASSOS.length - 1) {
        if (soLeitura) return desenharLista();
        await enviarBdo();
        return;
      }
      passo += 1;
      desenharPasso();
    } catch (e) {
      app.querySelector('#erro').textContent = e.message;
    }
  };
}

function resumoCabecalho(p) {
  const turnoRot = { manha: 'manhã', tarde: 'tarde', noite: 'noite' }[p.turno] || p.turno || '';
  return `${p.ativo ? `${p.ativo}, ` : ''}${formatarDataBr(p.data)}, turno da ${turnoRot}`;
}

function telaCabecalho(ro) {
  const p = bdo.payload;
  if (!p.data) p.data = hojeBrt();
  if (!p.turno) p.turno = turnoAgora();
  const opcoes = cache.ativos.map((a) => `<option value="${esc(a.placa)}" ${p.placa === a.placa ? 'selected' : ''}>${esc(a.rotulo)}</option>`).join('');
  return `
    <div class="cena-caminhao" id="cena-caminhao" ${p.placa ? '' : 'hidden'}><img id="foto-caminhao" src="${fotoCaminhao(tipoDaPlaca(p.placa), 'esquerdo')}" alt=""></div>
    <label>Placa do caminhão<select id="placa" ${ro ? 'disabled' : ''}><option value="">Escolha a placa</option>${opcoes}</select></label>
    <label>Rota<select id="rota_mapa" ${ro ? 'disabled' : ''}><option value="">Escolha a rota</option>${(cache.rotas || []).map((r) => `<option value="${esc(r.codigo)}" ${p.rota_mapa === r.codigo ? 'selected' : ''}>${esc(r.codigo)} · ${esc(r.nome || '')}</option>`).join('')}</select></label>
    <p class="aviso" id="auto-cab">${esc(resumoCabecalho(p))}</p>
    <details class="corrigir-cab">
      <summary>Corrigir data, turno e prefixo</summary>
      <label>Prefixo<input id="ativo" value="${esc(p.ativo || '')}" ${ro ? 'disabled' : ''}></label>
      <label>Data<input id="data" type="date" value="${p.data || ''}" ${ro ? 'disabled' : ''}></label>
      <label>Turno<select id="turno" ${ro ? 'disabled' : ''}>
        <option value="manha" ${p.turno === 'manha' ? 'selected' : ''}>Manhã</option>
        <option value="tarde" ${p.turno === 'tarde' ? 'selected' : ''}>Tarde</option>
        <option value="noite" ${p.turno === 'noite' ? 'selected' : ''}>Noite</option>
      </select></label>
      <label>Roteiro do ticket<input id="roteiro" value="${p.roteiro || ''}" placeholder="02D16" ${ro ? 'disabled' : ''}></label>
    </details>
  `;
}

function opcoesPessoa(papel, atual, termo = '') {
  const lista = filtrarPorNome(cache.colaboradores, termo, papel);
  if (!lista.length) return '<option value="">sem dado</option>';
  return `<option value="">Escolha</option>${lista.map((c) => `<option value="${c.id}" ${String(atual) === String(c.id) ? 'selected' : ''}>${esc(c.nome)} · ${esc(c.cargo || '')}</option>`).join('')}`;
}

function telaEquipe(ro) {
  const p = bdo.payload;
  const cols = p.coletores || [];
  return `
    <label>Motorista<input value="${esc(p.motorista_nome || usuario?.nome || '')}" disabled></label>
    <label>Buscar coletor<input id="busca-coletor" value="${esc(buscaEquipe.coletor)}" ${ro ? 'disabled' : ''}></label>
    ${[0, 1, 2, 3].map((i) => `<label>Coletor ${i + 1}<select data-col="${i}" ${ro ? 'disabled' : ''}>${opcoesPessoa('coletor', cols[i] || '', buscaEquipe.coletor)}</select></label>`).join('')}
    <label>Buscar fiscal<input id="busca-fiscal" value="${esc(buscaEquipe.fiscal)}" ${ro ? 'disabled' : ''}></label>
    <label>Fiscal<select id="fiscal" ${ro ? 'disabled' : ''}>${opcoesPessoa('fiscal', p.fiscal_id, buscaEquipe.fiscal)}</select></label>
    <p class="aviso">Alteração de equipe</p>
    <label>Quem entrou<select id="quem_entrou" ${ro ? 'disabled' : ''}>${opcoesPessoa('', p.troca_equipe?.quem_entrou)}</select></label>
    <label>No lugar de<select id="no_lugar" ${ro ? 'disabled' : ''}>${opcoesPessoa('', p.troca_equipe?.no_lugar_de)}</select></label>
    <label>Horário<input id="troca_hora" type="time" value="${(p.troca_equipe?.horario || '').slice(11, 16) || p.troca_equipe?.horario || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Km<input id="troca_km" inputmode="numeric" value="${p.troca_equipe?.km || ''}" ${ro ? 'disabled' : ''}></label>
    ${cache.colaboradores.length ? '' : '<p class="aviso">Lista de colaboradores: sem dado.</p>'}
  `;
}

function sn(id, valor, ro) {
  const sim = valor === true ? 'marcado' : '';
  const nao = valor === false ? 'marcado' : '';
  return `<div class="sn" data-sn="${id}"><button type="button" data-v="1" class="${sim}" ${ro ? 'disabled' : ''}>Sim</button><button type="button" data-v="0" class="${nao}" ${ro ? 'disabled' : ''}>Não</button></div>`;
}

function telaInspecao(chave, ro) {
  const i = bdo.payload[chave];
  const itens = [
    ['lanternas', 'Lanternas e faróis'], ['auxiliares', 'Lanternas auxiliares'], ['setas', 'Setas e pisca-alerta'],
    ['stop', 'Lanternas stop'], ['agua', 'Água do radiador'], ['oleo', 'Óleo do motor'], ['extintor', 'Extintor'],
    ['triangulo', 'Triângulo'], ['radio', 'Rádio'], ['chorume', 'Caixa de chorume limpa'],
  ];
  return `
    <label>Vassouras<input data-k="vassouras" inputmode="numeric" value="${i.vassouras}" ${ro ? 'disabled' : ''}></label>
    <label>Pás<input data-k="pas" inputmode="numeric" value="${i.pas}" ${ro ? 'disabled' : ''}></label>
    <label>Enxadas<input data-k="enxadas" inputmode="numeric" value="${i.enxadas}" ${ro ? 'disabled' : ''}></label>
    <label>Garfos<input data-k="garfos" inputmode="numeric" value="${i.garfos}" ${ro ? 'disabled' : ''}></label>
    <p>Cabine/carroceria limpa?</p>${sn('cabine_limpa', i.cabine_limpa, ro)}
    <p>Cabine/carroceria danificada?</p>${sn('cabine_danificada', i.cabine_danificada, ro)}
    <label>Observações<input data-k="cabine_obs" value="${i.cabine_obs || ''}" ${ro ? 'disabled' : ''}></label>
    ${itens.map(([k, rot]) => `<p>${rot} OK?</p>${sn(k, i[k], ro)}`).join('')}
    <p>Velocímetro funcionando?</p>${sn('velocimetro', i.velocimetro, ro)}
    <p>Pneu careca?</p>${sn('pneu_careca', i.pneu_careca, ro)}
    <p>Pneu avariado?</p>${sn('pneu_avariado', i.pneu_avariado, ro)}
    <label>Posição do pneu<input data-k="pneu_posicao" value="${i.pneu_posicao || ''}" ${ro ? 'disabled' : ''}></label>
    <p>Abastecido?</p>${sn('abastecido', i.abastecido, ro)}
    <p>Lavado?</p>${sn('lavado', i.lavado, ro)}
    <label>Observação de defeito<input data-k="obs_defeito" value="${i.obs_defeito || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Foto do defeito<input id="foto-def" type="file" accept="image/*" capture="environment" ${ro ? 'disabled' : ''}></label>
    ${i.foto_data || i.foto ? `<img class="foto" data-foto="${esc(i.foto_data || i.foto)}" alt="defeito">` : ''}
    <p class="aviso">Nada vem pré-marcado. Defeito avisa o Tráfego e não impede a saída.</p>
    <p class="erro" id="aviso-defeito" hidden></p>
  `;
}

function inspecaoTemDefeito(insp = {}) {
  return inspecaoTemDefeitoCampos(insp);
}

function avisarDefeito(nome) {
  const chave = nome === 'insp-saida' ? 'inspecao_saida' : 'inspecao_chegada';
  const insp = bdo.payload[chave];
  if (!inspecaoTemDefeito(insp)) return false;
  if (!defeitosPendentes(insp, tipoDaPlaca(bdo.payload.placa)).length) return false;
  if (bdo.avisoDefeito === nome) return false;
  bdo.avisoDefeito = nome;
  const el = app.querySelector('#aviso-defeito');
  if (el) {
    el.hidden = false;
    el.textContent = 'Defeito sem foto nem observação. O Tráfego será avisado. Toque Continuar de novo para seguir.';
  }
  return true;
}

function telaSaida(ro) {
  const s = bdo.payload.saida;
  return `
    <p class="aviso">Rastreio: ${s.hora?.rastreio ? horaTxt(s.hora.rastreio) : 'sem dado'}${s.hora?.rastreio && v(s.hora) && String(v(s.hora)) !== String(s.hora.rastreio) ? ` · motorista ${horaTxt(v(s.hora))}` : ''}</p>
    <label>Horário<input id="hora" type="time" value="${String(v(s.hora)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Km<input id="km" inputmode="numeric" value="${v(s.km)}" ${ro ? 'disabled' : ''}></label>
    <label>Horímetro<input id="horimetro" inputmode="decimal" value="${v(s.horimetro)}" ${ro ? 'disabled' : ''}></label>
  `;
}

function telaChegada(ro) {
  const s = bdo.payload.chegada;
  return `
    <p class="aviso">Rastreio: ${s.hora?.rastreio ? horaTxt(s.hora.rastreio) : 'sem dado'}${s.hora?.rastreio && v(s.hora) && String(v(s.hora)) !== String(s.hora.rastreio) ? ` · motorista ${horaTxt(v(s.hora))}` : ''}</p>
    <p class="aviso">Km ${s.km?.origem === 'calculado' ? 'calculado' : ''}: ${s.km?.rastreio || v(s.km) || 'sem dado'}${bdo.payload.km_rodado_rastreio != null ? ` · rastreador ${bdo.payload.km_rodado_rastreio} km` : ''}</p>
    <label>Horário<input id="hora" type="time" value="${String(v(s.hora)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Km<input id="km" inputmode="numeric" value="${v(s.km)}" ${ro ? 'disabled' : ''}></label>
    <label>Horímetro<input id="horimetro" inputmode="decimal" value="${v(s.horimetro)}" ${ro ? 'disabled' : ''}></label>
  `;
}

function telaAlmoco(ro) {
  const a = bdo.payload.almoco;
  return `
    <label>Início<input id="inicio" type="time" value="${String(v(a.inicio)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Término<input id="termino" type="time" value="${String(v(a.termino)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
  `;
}

function telaViagens(ro) {
  return (bdo.payload.viagens || []).map((viagem, i) => `
    <h2>Viagem ${i + 1}</h2>
    <label>Rota da viagem<select data-v="${i}" data-rota="1" ${ro ? 'disabled' : ''}>${opcoesRota(viagem.rota_mapa || (i === 0 ? bdo.payload.rota_mapa : ''))}</select></label>
    ${viagem.apoio_placa ? `<p class="aviso">Apoio à placa ${esc(viagem.apoio_placa)}</p>` : ''}
    <p class="aviso">Setor — rastreio: ${viagem.setor.chegada_hora?.rastreio ? horaTxt(viagem.setor.chegada_hora.rastreio) : 'sem dado'} a ${viagem.setor.saida_hora?.rastreio ? horaTxt(viagem.setor.saida_hora.rastreio) : 'sem dado'}</p>
    <label>Chegada hora<input data-v="${i}" data-c="setor.chegada_hora" type="time" value="${String(v(viagem.setor.chegada_hora)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Chegada km<input data-v="${i}" data-c="setor.chegada_km" inputmode="numeric" value="${v(viagem.setor.chegada_km)}" ${ro ? 'disabled' : ''}></label>
    <label>Saída hora<input data-v="${i}" data-c="setor.saida_hora" type="time" value="${String(v(viagem.setor.saida_hora)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Saída km<input data-v="${i}" data-c="setor.saida_km" inputmode="numeric" value="${v(viagem.setor.saida_km)}" ${ro ? 'disabled' : ''}></label>
    <p class="aviso">Aterro — rastreio: ${viagem.aterro.chegada_hora?.rastreio ? horaTxt(viagem.aterro.chegada_hora.rastreio) : 'sem dado'} a ${viagem.aterro.saida_hora?.rastreio ? horaTxt(viagem.aterro.saida_hora.rastreio) : 'sem dado'}</p>
    <label>Chegada hora<input data-v="${i}" data-c="aterro.chegada_hora" type="time" value="${String(v(viagem.aterro.chegada_hora)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Chegada km<input data-v="${i}" data-c="aterro.chegada_km" inputmode="numeric" value="${v(viagem.aterro.chegada_km)}" ${ro ? 'disabled' : ''}></label>
    <label>Saída hora<input data-v="${i}" data-c="aterro.saida_hora" type="time" value="${String(v(viagem.aterro.saida_hora)).slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Saída km<input data-v="${i}" data-c="aterro.saida_km" inputmode="numeric" value="${v(viagem.aterro.saida_km)}" ${ro ? 'disabled' : ''}></label>
    <h2>Ticket</h2>
    <label>Nº<input data-v="${i}" data-t="numero" value="${viagem.ticket.numero || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Placa<input data-v="${i}" data-t="placa" value="${viagem.ticket.placa || bdo.payload.placa || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Motorista<input data-v="${i}" data-t="motorista" value="${viagem.ticket.motorista || bdo.payload.motorista_nome || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Operador<input data-v="${i}" data-t="operador" value="${viagem.ticket.operador || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Produto<input data-v="${i}" data-t="produto" value="${viagem.ticket.produto || 'RSD'}" ${ro ? 'disabled' : ''}></label>
    <label>Rota<input data-v="${i}" data-t="rota" value="${viagem.ticket.rota || bdo.payload.roteiro || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Fornecedor<input data-v="${i}" data-t="fornecedor" value="${viagem.ticket.fornecedor || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Cliente<input data-v="${i}" data-t="cliente" value="${viagem.ticket.cliente || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Tipo de carga<input data-v="${i}" data-t="tipo_carga" value="${viagem.ticket.tipo_carga || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Peso entrada<input data-v="${i}" data-t="peso_entrada" inputmode="decimal" value="${viagem.ticket.peso_entrada || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Peso saída<input data-v="${i}" data-t="peso_saida" inputmode="decimal" value="${viagem.ticket.peso_saida || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Peso líquido<input data-v="${i}" data-t="peso_liquido" inputmode="decimal" value="${viagem.ticket.peso_liquido || ''}" ${ro ? 'disabled' : ''}></label>
    <label>Entrada<input data-v="${i}" data-t="entrada_hora" type="time" value="${String(viagem.ticket.entrada_em || '').slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Saída<input data-v="${i}" data-t="saida_hora" type="time" value="${String(viagem.ticket.saida_em || '').slice(11, 16)}" ${ro ? 'disabled' : ''}></label>
    <label>Foto do ticket<input data-foto="${i}" type="file" accept="image/*" capture="environment" ${ro ? 'disabled' : ''}></label>
    ${viagem.ticket.foto_data || viagem.ticket.foto ? `<img class="foto" data-foto="${esc(viagem.ticket.foto_data || viagem.ticket.foto)}" alt="ticket">` : ''}
  `).join('') + (ro ? '' : '<button type="button" class="secundario" id="mais-viagem">Outra viagem</button>');
}

function telaMecanico(ro) {
  const m = bdo.payload.mecanico;
  return `
    <p>Direção</p>${sn('direcao', m.direcao, ro)}
    <p>Freios</p>${sn('freios', m.freios, ro)}
    <p>Hidráulico</p>${sn('hidraulico', m.hidraulico, ro)}
    <p>Outro</p>${sn('outro', m.outro, ro)}
    <label>Descrição<textarea id="descricao" ${ro ? 'disabled' : ''}>${m.descricao || ''}</textarea></label>
  `;
}

function telaConclusao(ro) {
  return `
    <p>Serviço concluído?</p>${sn('concluido', bdo.payload.concluido, ro)}
    <label>Justificativa<textarea id="justificativa" ${ro ? 'disabled' : ''}>${bdo.payload.justificativa || ''}</textarea></label>
  `;
}

async function perguntarMotorista() {
  const outros = (cache.bdos || []).filter((x) => x.payload?.placa === bdo.payload.placa && x.id !== bdo.id);
  const ultimo = outros[0];
  const kmUltimo = ultimo ? (v(ultimo.payload?.chegada?.km) || v(ultimo.payload?.saida?.km)) : null;
  const pesos = [];
  const tickets = [];
  for (const item of outros) {
    for (const vg of item.payload?.viagens || []) {
      const vazio = numMilhar(vg?.ticket?.peso_saida);
      if (vazio != null) pesos.push(vazio);
      if (vg?.ticket?.numero) tickets.push(String(vg.ticket.numero));
    }
  }
  const perguntas = perguntasMotorista(bdo.payload, {
    km_ultimo_bdo: kmUltimo,
    pesos_vazios_placa: pesos,
    tickets_outros: tickets,
  });
  bdo.payload.confirmacoes = bdo.payload.confirmacoes || [];
  const pendente = perguntas.find((p) => !bdo.payload.confirmacoes.includes(p.texto));
  if (!pendente) return 'seguir';
  return new Promise((resolve) => {
    app.querySelector('.pergunta')?.remove();
    const box = document.createElement('div');
    box.className = 'card pergunta';
    box.innerHTML = `<p>${esc(pendente.texto)}</p>
      <button type="button" id="perg-corrigir" class="secundario">Corrigir</button>
      <button type="button" id="perg-certo">Está certo</button>`;
    app.querySelector('#corpo')?.prepend(box);
    box.querySelector('#perg-corrigir').onclick = () => resolve(false);
    box.querySelector('#perg-certo').onclick = () => {
      bdo.payload.confirmacoes.push(pendente.texto);
      resolve(true);
    };
  });
}

function telaResumo() {
  const p = bdo.payload;
  const km = numMilhar(v(p.chegada.km)) - numMilhar(v(p.saida.km));
  const hori = numDecimal(v(p.chegada.horimetro)) - numDecimal(v(p.saida.horimetro));
  const tons = (p.viagens || []).reduce((s, vg) => s + (numMilhar(vg.ticket?.peso_liquido) || 0) / 1000, 0);
  const cor = p.verificacao?.cor || '';
  return `
    ${cor ? `<p class="cor-bdo ${esc(cor)}">BDO ${esc(cor)}</p>` : ''}
    <div class="calc">
      <div>Km total<strong>${Number.isFinite(km) ? km : '—'}</strong></div>
      <div>Horímetro<strong>${Number.isFinite(hori) ? `${String(Math.round(hori * 10) / 10).replace('.', ',')} h` : '—'}</strong></div>
      <div>Viagens<strong>${(p.viagens || []).length}</strong></div>
      <div>Toneladas<strong>${tons ? tons.toFixed(2).replace('.', ',') : '—'}</strong></div>
    </div>
    <p class="aviso">${p.ativo} · ${p.placa} · ${p.roteiro} · ${p.data} · ${p.turno}</p>
    <p class="liberacao">${esc(textoLiberacao(p.inspecao_saida || {}, tipoDaPlaca(p.placa)))}</p>
  `;
}

function ligarCampos(nome, ro) {
  if (nome === 'equipe' && !ro) {
    app.querySelector('#busca-coletor')?.addEventListener('input', (ev) => {
      buscaEquipe.coletor = ev.target.value;
      desenharPasso();
    });
    app.querySelector('#busca-fiscal')?.addEventListener('input', (ev) => {
      buscaEquipe.fiscal = ev.target.value;
      desenharPasso();
    });
  }
  if (nome === 'cabecalho' && !ro) {
    ['#data', '#turno'].forEach((id) => app.querySelector(id)?.addEventListener('change', (ev) => {
      bdo.payload[id.slice(1)] = ev.target.value;
      const auto = app.querySelector('#auto-cab');
      if (auto) auto.textContent = resumoCabecalho(bdo.payload);
    }));
    app.querySelector('#placa').onchange = () => {
      const placa = String(app.querySelector('#placa').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const a = cache.ativos.find((x) => x.placa === placa);
      if (a) {
        bdo.payload.placa = a.placa;
        bdo.payload.ativo = a.prefixo || '';
        const ativo = app.querySelector('#ativo');
        if (ativo) ativo.value = a.prefixo || '';
      }
      const cena = app.querySelector('#cena-caminhao');
      if (cena) {
        cena.hidden = !placa;
        cena.querySelector('img').src = fotoCaminhao(tipoDaPlaca(placa), 'esquerdo');
      }
      const auto = app.querySelector('#auto-cab');
      if (auto) auto.textContent = resumoCabecalho(bdo.payload);
    };
  }
  app.querySelectorAll('[data-sn]').forEach((box) => {
    box.querySelectorAll('button').forEach((btn) => {
      btn.onclick = () => {
        box.querySelectorAll('button').forEach((b) => b.classList.remove('marcado'));
        btn.classList.add('marcado');
      };
    });
  });
  app.querySelector('#mais-viagem')?.addEventListener('click', () => {
    coletar('viagem');
    if ((bdo.payload.viagens || []).length >= 6) return;
    bdo.payload.viagens.push(viagemVazia());
    desenharPasso();
  });
  app.querySelector('#foto-def')?.addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const chave = PASSOS[passo] === 'insp-saida' ? 'inspecao_saida' : 'inspecao_chegada';
    fotosPendentes = fotosPendentes.then(async () => {
      bdo.payload[chave].foto_data = await lerArquivo(file);
    });
  });
  app.querySelectorAll('[data-foto]').forEach((inp) => {
    inp.onchange = () => {
      const file = inp.files?.[0];
      if (!file) return;
      fotosPendentes = fotosPendentes.then(async () => {
        bdo.payload.viagens[Number(inp.dataset.foto)].ticket.foto_data = await lerArquivo(file);
      });
    };
  });
  if (nome === 'assinatura') ligarAssinatura(ro);
}

function lerArquivo(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 1280;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > max || h > max) {
        const s = Math.min(max / w, max / h);
        w = Math.max(1, Math.round(w * s));
        h = Math.max(1, Math.round(h * s));
      }
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const tentar = (larg, alt, qualidade) => {
        canvas.width = larg;
        canvas.height = alt;
        ctx.drawImage(img, 0, 0, larg, alt);
        return canvas.toDataURL('image/jpeg', qualidade);
      };
      let q = 0.82;
      let data = tentar(w, h, q);
      while (data.length * 0.75 > 300 * 1024 && q > 0.45) {
        q -= 0.08;
        data = tentar(w, h, q);
      }
      while (data.length * 0.75 > 300 * 1024 && w > 640) {
        w = Math.round(w * 0.85);
        h = Math.round(h * 0.85);
        data = tentar(w, h, 0.7);
      }
      resolve(data);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler a foto.'));
    };
    img.src = url;
  });
}

function ligarAssinatura(ro) {
  const canvas = app.querySelector('#assina');
  const ctx = canvas.getContext('2d');
  const escala = () => {
    const r = canvas.getBoundingClientRect();
    canvas.width = r.width;
    canvas.height = r.height;
    ctx.strokeStyle = '#145223';
    ctx.lineWidth = 2;
    if (bdo.payload.assinatura_motorista) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = bdo.payload.assinatura_motorista;
    }
  };
  escala();
  if (ro) return;
  let pintando = false;
  const pos = (ev) => {
    const r = canvas.getBoundingClientRect();
    const t = ev.touches ? ev.touches[0] : ev;
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  };
  const ini = (ev) => { pintando = true; const p = pos(ev); ctx.beginPath(); ctx.moveTo(p.x, p.y); ev.preventDefault(); };
  const mov = (ev) => { if (!pintando) return; const p = pos(ev); ctx.lineTo(p.x, p.y); ctx.stroke(); ev.preventDefault(); };
  const fim = () => {
    pintando = false;
    bdo.payload.assinatura_motorista = canvas.toDataURL('image/png');
    guardarDigitacao();
  };
  canvas.addEventListener('pointerdown', ini);
  canvas.addEventListener('pointermove', mov);
  canvas.addEventListener('pointerup', fim);
  canvas.addEventListener('pointerleave', fim);
  app.querySelector('#limpar-ass').onclick = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    bdo.payload.assinatura_motorista = '';
    guardarDigitacao();
  };
}

function horaCompleta(hora) {
  if (!hora) return '';
  return `${bdo.payload.data}T${hora}:00`;
}

function setCampo(obj, chave, valor) {
  const atual = obj[chave] && typeof obj[chave] === 'object' ? obj[chave] : campo('');
  const rastreio = atual.rastreio ?? null;
  const hora = chave.includes('hora') || chave === 'hora';
  const igualRastreio = rastreio != null && rastreio !== '' && (hora ? mesmoHorario(valor, rastreio) : String(valor ?? '') === String(rastreio));
  const igualAtual = hora ? mesmoHorario(valor, atual.motorista) : String(valor ?? '') === String(atual.motorista ?? '');
  if (atual.origem === 'motorista' && atual.motorista != null && atual.motorista !== '' && !igualRastreio) {
    obj[chave] = { ...atual, motorista: valor, origem: 'motorista', registrado_em: agoraLocal() };
    return;
  }
  if (!igualRastreio && valor !== '' && valor != null && String(valor) !== String(atual.motorista ?? '') && !igualAtual) {
    obj[chave] = { rastreio, motorista: valor, origem: 'motorista', registrado_em: agoraLocal(), aproximado: atual.aproximado };
    return;
  }
  if (igualRastreio || atual.origem === 'rastreio' || atual.origem === 'calculado' || atual.origem === 'aproximado') {
    obj[chave] = {
      ...atual,
      rastreio,
      motorista: igualRastreio ? (atual.motorista || rastreio) : (valor || atual.motorista),
      origem: atual.origem === 'motorista' && !igualRastreio ? 'motorista' : (atual.origem || 'rastreio'),
    };
    return;
  }
  obj[chave] = campo(valor, rastreio);
}

function coletar(nome) {
  const p = bdo.payload;
  if (nome === 'cabecalho') {
    p.placa = String(app.querySelector('#placa').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const escolhido = cache.ativos.find((x) => x.placa === p.placa);
    const prefixoCorrigido = String(app.querySelector('#ativo')?.value || '').trim();
    p.ativo = prefixoCorrigido || escolhido?.prefixo || p.ativo || '';
    if (escolhido) p.placa = escolhido.placa;
    p.rota_mapa = app.querySelector('#rota_mapa')?.value || '';
    p.roteiro = String(app.querySelector('#roteiro')?.value || p.roteiro || p.rota_mapa || '').trim();
    p.data = app.querySelector('#data')?.value || p.data || hojeBrt();
    p.turno = app.querySelector('#turno')?.value || p.turno || turnoAgora();
    if (p.viagens?.[0] && !p.viagens[0].rota_mapa) p.viagens[0].rota_mapa = p.rota_mapa;
  }
  if (nome === 'equipe') {
    p.coletores = [0, 1, 2, 3].map((i) => app.querySelector(`[data-col="${i}"]`)?.value || '').filter(Boolean);
    p.fiscal_id = app.querySelector('#fiscal').value;
    p.troca_equipe = {
      quem_entrou: app.querySelector('#quem_entrou').value,
      no_lugar_de: app.querySelector('#no_lugar').value,
      horario: horaCompleta(app.querySelector('#troca_hora').value),
      km: app.querySelector('#troca_km').value,
    };
  }
  if (nome === 'insp-saida' || nome === 'insp-chegada') {
    /* o checklist grava os mesmos campos da seção 4 direto no payload */
  }
  if (nome === 'saida' || nome === 'chegada') {
    const alvo = nome === 'saida' ? p.saida : p.chegada;
    setCampo(alvo, 'hora', horaCompleta(app.querySelector('#hora').value));
    setCampo(alvo, 'km', app.querySelector('#km').value);
    setCampo(alvo, 'horimetro', app.querySelector('#horimetro').value);
    normalizarVirada(p);
  }
  if (nome === 'almoco') {
    setCampo(p.almoco, 'inicio', horaCompleta(app.querySelector('#inicio').value));
    setCampo(p.almoco, 'termino', horaCompleta(app.querySelector('#termino').value));
    normalizarVirada(p);
  }
  if (nome === 'viagem') {
    app.querySelectorAll('[data-c]').forEach((inp) => {
      const viagem = p.viagens[Number(inp.dataset.v)];
      const [grupo, campoNome] = inp.dataset.c.split('.');
      const valor = inp.type === 'time' ? horaCompleta(inp.value) : inp.value;
      setCampo(viagem[grupo], campoNome, valor);
    });
    app.querySelectorAll('[data-rota]').forEach((sel) => {
      p.viagens[Number(sel.dataset.v)].rota_mapa = sel.value;
    });
    app.querySelectorAll('[data-t]').forEach((inp) => {
      const ticket = p.viagens[Number(inp.dataset.v)].ticket;
      if (inp.dataset.t === 'entrada_hora') ticket.entrada_em = horaCompleta(inp.value);
      else if (inp.dataset.t === 'saida_hora') ticket.saida_em = horaCompleta(inp.value);
      else ticket[inp.dataset.t] = inp.value;
    });
    normalizarVirada(p);
  }
  if (nome === 'mecanico') {
    app.querySelectorAll('[data-sn]').forEach((box) => {
      const marcado = box.querySelector('button.marcado');
      p.mecanico[box.dataset.sn] = marcado ? marcado.dataset.v === '1' : null;
    });
    p.mecanico.descricao = app.querySelector('#descricao').value;
  }
  if (nome === 'conclusao') {
    const marcado = app.querySelector('[data-sn="concluido"] button.marcado');
    p.concluido = marcado ? marcado.dataset.v === '1' : null;
    p.justificativa = app.querySelector('#justificativa').value;
    if (p.concluido === false && !p.justificativa.trim()) throw new Error('Justificativa obrigatória.');
  }
}

async function persistir() {
  if (bdo.status === 'enviado') return;
  coletarRascunho();
  await fotosPendentes;
  normalizarVirada(bdo.payload);
  marcarDono(bdo, usuario);
  bdo.atualizado_em = agoraLocal();
  await salvarBdoLocal(bdo, usuario);
  if (online() && token) {
    try {
      await api(`/api/bdos/${bdo.id}`, { method: 'PUT', body: { id: bdo.id, payload: bdo.payload } });
      if (bdo.status !== 'aguardando') await tirarDaFila(bdo.id);
    } catch {
      /* fica no aparelho */
    }
  }
}

async function enviarBdo() {
  if (!bdo.payload.assinatura_motorista) throw new Error('Assine antes de enviar.');
  bdo.erro_envio = '';
  if (!pertenceAoMotorista(bdo, usuario)) throw new Error('Este BDO é de outro motorista.');
  marcarDono(bdo, usuario);
  if (!online()) {
    bdo.status = 'aguardando';
    bdo.enviar = true;
    await salvarBdoLocal(bdo, usuario);
    html(`${barra('Aguardando envio')}<main><div class="card"><p>Sem internet. O BDO ficou aguardando envio e será sincronizado depois, sem duplicar.</p><button type="button" id="ok">Voltar</button></div></main>`);
    ligarSair();
    app.querySelector('#ok').onclick = desenharLista;
    return;
  }
  try {
    const salvo = await api(`/api/bdos/${bdo.id}/enviar`, { method: 'POST', body: { id: bdo.id, payload: bdo.payload } });
    bdo.status = 'enviado';
    bdo.enviar = false;
    bdo.payload = salvo.payload || bdo.payload;
    await salvarBdoLocal(bdo, usuario);
    await tirarDaFila(bdo.id);
    desenharLista();
  } catch (e) {
    if (falhaDeRede(e)) {
      bdo.status = 'aguardando';
      bdo.enviar = true;
      bdo.erro_envio = '';
      await salvarBdoLocal(bdo, usuario);
      agendarRetry();
      html(`${barra('Aguardando envio')}<main><div class="card"><p>Sinal fraco. O BDO ficou aguardando envio e será tentado de novo sozinho.</p><button type="button" id="ok">Voltar</button></div></main>`);
      ligarSair();
      app.querySelector('#ok').onclick = desenharLista;
      return;
    }
    bdo.status = 'rascunho';
    bdo.enviar = false;
    bdo.erro_envio = e.message;
    await salvarBdoLocal(bdo, usuario);
    throw e;
  }
}

function nomesEquipe(p) {
  const ids = [...(p.coletores || []), p.fiscal_id].filter(Boolean);
  return ids.map((id) => cache.colaboradores.find((c) => String(c.id) === String(id))?.nome || '').filter(Boolean);
}

function telaEquipeSimples(ro) {
  const p = bdo.payload;
  const ultimo = ultimoBdoDaPlaca(cache.bdos, p.placa, bdo.id) || (cache.bdos || []).find((x) => x.id !== bdo.id && (x.payload?.coletores || []).length);
  const nomes = ultimo ? nomesEquipe(ultimo.payload || {}) : [];
  const escolhidos = nomesEquipe(p);
  if (!p.equipe_modo) p.equipe_modo = nomes.length ? 'pergunta' : 'busca';
  if (p.equipe_modo === 'pergunta') {
    return `
      <h1>Mesma equipe do último BDO?</h1>
      <ul class="nomes">${nomes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      <button type="button" id="equipe-sim" ${ro ? 'disabled' : ''}>Sim</button>
      <button type="button" id="equipe-nao" class="secundario" ${ro ? 'disabled' : ''}>Não</button>
    `;
  }
  const lista = filtrarPessoa(cache.colaboradores, buscaEquipeSimples).filter((c) => c.papel === 'coletor' || c.papel === 'fiscal' || /coletor|fiscal|gari/i.test(c.cargo || ''));
  const ids = [...(p.coletores || []), p.fiscal_id].filter(Boolean);
  return `
    <h1>Quem vai com você?</h1>
    <div class="etiquetas">${ids.map((id) => {
      const c = cache.colaboradores.find((x) => String(x.id) === String(id));
      return `<button type="button" class="pill" data-remove="${id}" ${ro ? 'disabled' : ''}>${esc(c?.nome || id)}<span aria-label="tirar">×</span></button>`;
    }).join('') || '<span class="aviso">Ninguém escolhido ainda.</span>'}</div>
    <label>Buscar por nome ou matrícula<input id="busca-equipe" value="${esc(buscaEquipeSimples)}" ${ro ? 'disabled' : ''}></label>
    <div class="lista">${lista.filter((c) => !ids.map(String).includes(String(c.id))).slice(0, 8).map((c) => `<button type="button" class="item" data-add="${c.id}" ${ro ? 'disabled' : ''}><span>${esc(c.nome)}<small>${esc([c.matricula, c.cargo].filter(Boolean).join(', '))}</small></span></button>`).join('')}</div>
    ${p.perguntar_sem_coletor ? '<p>Nenhum coletor. Seguir mesmo assim?</p><button type="button" id="sem-coletor-sim">Sim</button><button type="button" id="sem-coletor-nao" class="secundario">Não</button>' : botoesSimples('Continuar')}
  `;
}

function telaSaidaSimples(ro) {
  const s = bdo.payload.saida;
  const hora = s.hora?.rastreio || valorCampoHora(s.hora);
  return `
    <h1>Painel do caminhão</h1>
    <p class="aviso">${hora ? `Saída às ${formatarHoraBr(hora)}, pelo rastreador.` : 'O horário de saída entra sozinho quando o caminhão sair da base.'}</p>
    <label>Km do painel<input id="km" inputmode="numeric" value="${esc(v(s.km))}" ${ro ? 'disabled' : ''}></label>
    <label>Horímetro<input id="horimetro" inputmode="decimal" value="${esc(v(s.horimetro))}" ${ro ? 'disabled' : ''}></label>
    ${botoesSimples('Continuar')}
  `;
}

function valorCampoHora(c) {
  return v(c);
}

function horaAtualizacao() {
  const iso = ultimaAtualizacao || ultimaAnalise?.ultimo?.em || '';
  return formatarHoraBr(iso) || String(iso).slice(11, 16) || '--:--';
}

function podeAvancarManual() {
  return Boolean(semSinalDesde) && (Date.now() - semSinalDesde >= 10 * 60 * 1000);
}

function linhaRota(r) {
  const ini = formatarHoraBr(r.chegada_hora?.rastreio || r.chegada_hora?.motorista) || '--:--';
  const fim = formatarHoraBr(r.saida_hora?.rastreio || r.saida_hora?.motorista) || '--:--';
  const min = Number(r.minutos);
  return `${r.codigo} ${ini}–${fim}${Number.isFinite(min) && min > 0 ? ` (${duracao(min)})` : ''}`;
}

function listaViagensDia() {
  const viagens = bdo.payload.viagens || [];
  return `<ol class="viagens-dia">${viagens.map((vg, i) => {
    const rotas = vg.rotas || [];
    const informada = String(vg.rota_mapa || '').toUpperCase();
    const principal = rotas.find((r) => r.codigo === informada) || rotas[0];
    const outras = rotas.filter((r) => r !== principal);
    const setor = `${formatarHoraBr(vg.setor?.chegada_hora?.rastreio || v(vg.setor?.chegada_hora)) || '--:--'}–${formatarHoraBr(vg.setor?.saida_hora?.rastreio || v(vg.setor?.saida_hora)) || '--:--'}`;
    const aterro = vg.aterro?.chegada_hora?.rastreio
      ? `Aterro ${formatarHoraBr(vg.aterro.chegada_hora.rastreio)}–${formatarHoraBr(vg.aterro.saida_hora?.rastreio) || '--:--'}`
      : '';
    const destaque = principal ? `<strong class="rota-informada">${esc(linhaRota(principal))}</strong>` : `<strong class="rota-informada">${esc(informada)}</strong> ${setor.startsWith('--') ? 'ainda não chegou' : esc(setor)}`;
    const tambem = outras.length ? `<div class="tambem">Também passou por: ${esc(outras.map(linhaRota).join(', '))}</div>` : '';
    return `<li><span class="vg-n">${i + 1}ª viagem</span><div>${destaque}${aterro ? `<div>${esc(aterro)}</div>` : ''}${tambem}</div></li>`;
  }).join('')}</ol>`;
}

function etapaMostraMapa(etapa) {
  return ['Na garagem', 'Indo para a rota', 'Na rota', 'Indo para o aterro', 'Voltando para a base'].includes(etapa);
}

function htmlMapaAgora(etapa, rota) {
  if (!etapaMostraMapa(etapa) || !rota) return '';
  const partes = mapaCache.partes || [];
  const escolher = etapa === 'Na rota' && partes.length > 1 && !bdo.payload.trajetoria?.parte_escolhida;
  const resumo = bdo.payload.trajetoria?.codigo === rota ? bdo.payload.trajetoria : null;
  const caminho = mapaCache.caminho;
  const waze = caminho?.waze || '';
  const naRota = etapa === 'Na rota';
  const dist = caminho?.distancia_m != null ? `${(caminho.distancia_m / 1000).toFixed(1).replace('.', ',')} km` : '';
  const prev = caminho?.chegada_prevista || '';
  const horaGuardada = caminho?.guardado_em ? formatarHoraBr(caminho.guardado_em) : '';
  return `
    <div class="mapa-bloco" id="mapa-bloco">
      ${naRota ? `<div class="mapa-curva" id="mapa-curva">${htmlCurva()}</div>` : ''}
      ${naRota ? `<div class="mapa-nums"><span class="feito">${esc(String(resumo?.percentual ?? 0))}%</span><span class="falta">faltam ${esc(String(resumo?.km_faltam ?? '—').replace('.', ','))} km</span></div>` : ''}
      ${escolher ? `<div class="mapa-partes"><p>Escolha a área</p>${partes.map((p) => `<button type="button" class="secundario" data-parte="${p.parte}">${esc(p.nome || `Área ${p.parte}`)}</button>`).join('')}</div>` : ''}
      ${mapaCache.traj === false && naRota ? '<p class="mapa-aviso">Trajetória ainda não disponível para esta rota.</p>' : ''}
      ${mapaCache.traj?.fora?.length && naRota ? '<p class="mapa-aviso">Vias tracejadas não se ligam no mapa: conferir na rua.</p>' : ''}
      ${caminho?.aproximado ? '<p class="mapa-aviso">ponto aproximado</p>' : ''}
      ${!naRota && (dist || prev) ? `<div class="mapa-info"><strong>${esc(dist)}</strong>${prev ? `<span>chega ${esc(prev)}</span>` : ''}${horaGuardada && caminho?.sem_caminho === false ? `<small>caminho de ${esc(horaGuardada)}</small>` : ''}</div>` : ''}
      <div class="mapa-caixa"><div class="mapa-el" id="mapa-el"></div></div>
      <div class="mapa-acoes">
        <button type="button" class="secundario" id="mapa-ampliar">${mapaAmpliado() ? 'Fechar mapa' : 'Ampliar mapa'}</button>
        ${waze && !naRota ? `<a id="abrir-waze" href="${esc(waze)}" target="_blank" rel="noopener">Abrir no Waze</a>` : ''}
        ${naRota ? `<button type="button" class="secundario" id="mapa-perto">${mapaCache.perto ? 'Ver rota toda' : 'Ver de perto'}</button>` : ''}
      </div>
    </div>
  `;
}

function htmlCurva() {
  const t = bdo?.payload?.trajetoria;
  const m = mapaCache.traj?.passos && t?.passo != null ? proximaManobra(mapaCache.traj, t.passo, ultimaAnalise?.ultimo) : null;
  if (!m) return '<b>Calculando a próxima curva</b>';
  const metros = Math.round(m.metros / 50) * 50;
  return `${icone(m.tipo)}<div><small>${metros ? `Em cerca de ${metros} m` : 'Agora'}</small><b>${esc(m.texto)}</b></div>`;
}

async function buscarTrajetoria(codigo, parte) {
  const local = await lerTrajetoriaLocal(codigo, parte);
  if (local?.passos) mapaCache.traj = local;
  try {
    const partes = await api(`/api/trajetoria/${encodeURIComponent(codigo)}`);
    mapaCache.partes = partes.partes || [];
    if (!partes.disponivel) {
      mapaCache.traj = false;
      return null;
    }
    const dados = await api(`/api/trajetoria/${encodeURIComponent(codigo)}/${parte}`);
    mapaCache.traj = dados;
    await guardarTrajetoria(codigo, parte, dados);
    return dados;
  } catch {
    return mapaCache.traj && mapaCache.traj !== false ? mapaCache.traj : local;
  }
}

async function buscarCaminho(etapa, rota, parte) {
  const pos = ultimaAnalise?.ultimo;
  const q = new URLSearchParams({
    placa: bdo.payload.placa || '',
    etapa,
    rota: rota || '',
    parte: String(parte || 1),
  });
  if (pos?.lat != null) {
    q.set('lat', String(pos.lat));
    q.set('lon', String(pos.lon));
  }
  try {
    const data = await api(`/api/caminho?${q}`);
    mapaCache.caminho = data;
    await kvSet(`caminho:${bdo.id}`, data);
    return data;
  } catch {
    const local = await kvGet(`caminho:${bdo.id}`);
    mapaCache.caminho = local || { waze: mapaCache.caminho?.waze || '', sem_caminho: true };
    if (!mapaCache.caminho.waze && mapaCache.traj?.passos?.[0]?.p?.[0]) {
      const p = mapaCache.traj.passos[0].p[0];
      mapaCache.caminho.waze = `https://waze.com/ul?ll=${p[0]}%2C${p[1]}&navigate=yes`;
    }
    return mapaCache.caminho;
  }
}

async function atualizarMapaNaTela() {
  if (!bdo?.payload || telaSimples !== 'agora') return;
  const p = bdo.payload;
  const sem = !ultimaAnalise || ultimaAnalise.sem_pulso;
  const etapa = semSinalDesde
    ? (ultimaEtapaBoa || p.etapa_manual || 'Na garagem')
    : (sem ? (p.etapa_manual || 'Na garagem') : etapaPorRastreio(ultimaAnalise, p));
  const rota = p.viagens?.[p.viagens.length - 1]?.rota_mapa || p.rota_mapa || '';
  if (!etapaMostraMapa(etapa) || !rota) {
    destruirMapa();
    return;
  }
  const parte = Number(p.trajetoria?.parte) || 1;
  mapaCache.codigo = rota;
  mapaCache.parte = parte;
  if (['Na rota', 'Na garagem', 'Indo para a rota'].includes(etapa)) {
    await buscarTrajetoria(rota, parte);
  }
  if (etapa !== 'Na rota') {
    await buscarCaminho(etapa, rota, parte);
    if (!mapaCache.caminho?.waze) await buscarTrajetoria(rota, parte);
    if (!mapaCache.caminho?.waze && mapaCache.traj?.passos?.[0]?.p?.[0]) {
      const pt = mapaCache.traj.passos[0].p[0];
      mapaCache.caminho = { ...(mapaCache.caminho || {}), waze: `https://waze.com/ul?ll=${pt[0]}%2C${pt[1]}&navigate=yes` };
    }
  } else {
    mapaCache.caminho = mapaCache.caminho || {};
  }

  // O avanço vem calculado do servidor. O aparelho só guarda e mostra.
  mapaCache.geo = mapaCache.traj?.passos
    ? geojsonTrajetoria(mapaCache.traj, p.trajetoria?.codigo === rota ? p.trajetoria.feitos : [], etapa === 'Na rota' ? (p.trajetoria?.passo || 0) : Infinity)
    : null;

  const bloco = app.querySelector('#mapa-bloco');
  const el = app.querySelector('#mapa-el');
  if (!bloco || !el) {
    desenharFluxo();
    return;
  }
  if (etapa === 'Na rota' && (mapaCache.partes || []).length > 1 && !p.trajetoria?.parte_escolhida && !bloco.querySelector('[data-parte]')) {
    desenharFluxo();
    return;
  }
  const curva = bloco.querySelector('#mapa-curva');
  if (curva) curva.innerHTML = htmlCurva();
  const nums = bloco.querySelector('.mapa-nums');
  if (nums && p.trajetoria?.km_faltam != null) {
    nums.innerHTML = `<span class="feito">${esc(String(p.trajetoria.percentual))}%</span><span class="falta">faltam ${esc(String(p.trajetoria.km_faltam).replace('.', ','))} km</span>`;
  }
  const waze = bloco.querySelector('#abrir-waze');
  if (waze && mapaCache.caminho?.waze) waze.href = mapaCache.caminho.waze;
  else if (!waze && etapa !== 'Na rota' && mapaCache.caminho?.waze) {
    const acoes = bloco.querySelector('.mapa-acoes');
    if (acoes && !acoes.querySelector('#abrir-waze')) {
      acoes.insertAdjacentHTML('beforeend', `<a id="abrir-waze" href="${esc(mapaCache.caminho.waze)}" target="_blank" rel="noopener">Abrir no Waze</a>`);
    }
  }
  try {
    await montarMapa(el, {
      geo: ['Na rota', 'Na garagem', 'Indo para a rota'].includes(etapa) ? mapaCache.geo : null,
      caminho: etapa === 'Na rota' ? null : mapaCache.caminho,
      pos: ultimaAnalise?.ultimo,
      seguir: etapa === 'Na rota' && mapaCache.perto,
    });
  } catch { /* mapa sem fundo: a trajetória já está no aparelho */ }

  const ampliar = bloco.querySelector('#mapa-ampliar');
  if (ampliar) {
    ampliar.onclick = () => {
      setMapaAmpliado(!mapaAmpliado());
      ampliar.textContent = mapaAmpliado() ? 'Fechar mapa' : 'Ampliar mapa';
    };
  }
  const perto = bloco.querySelector('#mapa-perto');
  if (perto) {
    perto.onclick = () => {
      mapaCache.perto = !mapaCache.perto;
      perto.textContent = mapaCache.perto ? 'Ver rota toda' : 'Ver de perto';
      atualizarMapaNaTela().catch(() => {});
    };
  }
  bloco.querySelectorAll('[data-parte]').forEach((btn) => {
    btn.onclick = async () => {
      bdo.payload.trajetoria = { ...(bdo.payload.trajetoria || {}), codigo: rota, parte: Number(btn.dataset.parte), parte_escolhida: true, feitos: [] };
      mapaCache.traj = null;
      await persistir();
      desenharFluxo();
    };
  });
}

function telaAgora(ro) {
  const p = bdo.payload;
  const semSinal = Boolean(semSinalDesde);
  const sem = !ultimaAnalise || ultimaAnalise.sem_pulso;
  const etapa = semSinal
    ? (ultimaEtapaBoa || p.etapa_manual || 'Na garagem')
    : (sem ? (p.etapa_manual || 'Na garagem') : etapaPorRastreio(ultimaAnalise, p));
  p.etapa_vista = etapa;
  const inicio = inicioDaEtapa(etapa, ultimaAnalise, p);
  const decorrido = minutosDecorridos(inicio, ultimaAnalise?.ultimo?.em || agoraLocal());
  const rota = p.viagens?.[p.viagens.length - 1]?.rota_mapa || p.rota_mapa || '';
  const alvo = {
    'Na garagem': rota, 'Indo para a rota': rota, 'Na rota': rota, 'Indo para o aterro': 'Aterro', 'Voltando para a base': 'Base',
  }[etapa] || '';
  const almoco = p.almoco || {};
  const almocoAberto = v(almoco.inicio) && !v(almoco.termino);
  let botao = '';
  if (semSinal && podeAvancarManual()) botao = `<button type="button" id="avancar-etapa">${etapa === 'Na base' ? 'Cheguei na base' : 'Avançar etapa'}</button>`;
  else if (!semSinal && etapa === 'No aterro' && !p.viagens?.[p.viagens.length - 1]?.ticket?.numero) botao = '<button type="button" id="abrir-ticket">Preencher ticket</button>';
  else if (!semSinal && etapa === 'Escolher destino') botao = '<button type="button" id="abrir-destino">Escolher destino</button>';
  else if (!semSinal && etapa === 'Na base') botao = '<button type="button" id="abrir-chegada">Informar chegada</button>';
  const almocoBtn = `<button type="button" class="secundario" id="almoco-btn">${almocoAberto ? 'Voltei do almoço' : 'Comecei o almoço'}</button>`;
  const atual = p.viagens?.[p.viagens.length - 1];
  const sairSemAterro = !semSinal && atual && !atual.aterro?.chegada_hora?.rastreio && (etapa === 'Indo para o aterro' || etapa === 'Na rota')
    ? '<button type="button" class="secundario" id="sair-sem-aterro">Sair da rota sem ir ao aterro</button>'
    : '';
  return `
    <div class="agora-etapa ${etapaMostraMapa(etapa) && rota ? 'com-mapa' : ''} etapa-${esc(etapa).replace(/\s+/g, '-')}">
      <p class="etapa-agora"><span class="agora-icone">${iconeEtapa(etapa)}</span>${esc(etapa)}</p>
      ${alvo ? `<p class="agora-alvo">${esc(alvo)}</p>` : ''}
      <p class="agora-tempo"><strong>${decorrido || '0 min'}</strong>${inicio ? ` desde ${formatarHoraBr(inicio)}` : ''}</p>
    </div>
    ${htmlMapaAgora(etapa, rota)}
    ${almocoAberto ? `<p class="aviso-movimento">Em almoço desde ${esc(formatarHoraBr(v(almoco.inicio)) || String(v(almoco.inicio)).slice(0, 5))}.</p>` : ''}
    ${semSinal ? `<p class="aviso-movimento">Sem sinal do rastreador, última atualização ${esc(horaAtualizacao())}</p>` : ''}
    ${listaViagensDia()}
    ${botao}
    ${sairSemAterro}
    ${almocoBtn}
    ${ro ? '' : ''}
  `;
}

function telaTicketSimples(ro) {
  const i = (bdo.payload.viagens || []).length - 1;
  const viagem = bdo.payload.viagens[i];
  const ultimo = ultimoTicketDaPlaca(cache.bdos, bdo.payload.placa, bdo.id);
  preencherTicketAutomatico(viagem.ticket, bdo.payload, ultimo);
  if (!viagem.ticket.entrada_em && viagem.aterro?.chegada_hora?.rastreio) viagem.ticket.entrada_em = viagem.aterro.chegada_hora.rastreio;
  if (!viagem.ticket.saida_em && viagem.aterro?.saida_hora?.rastreio) viagem.ticket.saida_em = viagem.aterro.saida_hora.rastreio;
  const foto = viagem.ticket.foto_data || viagem.ticket.foto;
  if (ticketPasso === 'foto' || !foto) {
    return `
      <h1>Foto do ticket da balança</h1>
      <p class="aviso">Deixe o papel inteiro dentro da foto, sem sombra.</p>
      <label class="btn-camera">${icone('camera')}Tirar foto do ticket<input id="foto-ticket" type="file" accept="image/*" capture="environment" ${ro ? 'disabled' : ''}></label>
      ${foto ? `<img class="foto" data-foto="${esc(foto)}" alt="ticket">` : ''}
    `;
  }
  const liquido = pesoLiquido(viagem.ticket.peso_entrada, viagem.ticket.peso_saida);
  viagem.ticket.peso_liquido = liquido;
  if (ticketPasso === 'confirma' && liquido) {
    return `
      <h1>O peso líquido é igual ao do ticket?</h1>
      <p class="peso">${esc(formatarKg(liquido))} <small>kg</small></p>
      <button type="button" id="ticket-igual">Sim</button>
      <button type="button" id="ticket-corrigir-peso" class="secundario">Corrigir</button>
    `;
  }
  return `
    ${foto ? `<img class="foto" data-foto="${esc(foto)}" alt="ticket">` : ''}
    <label>Número do ticket<input id="ticket-numero" inputmode="numeric" value="${esc(viagem.ticket.numero || '')}" ${ro ? 'disabled' : ''}></label>
    <div class="dupla"><label>Peso de entrada<input id="ticket-entrada" inputmode="decimal" value="${esc(viagem.ticket.peso_entrada || '')}" ${ro ? 'disabled' : ''}></label>
    <label>Peso de saída<input id="ticket-saida" inputmode="decimal" value="${esc(viagem.ticket.peso_saida || '')}" ${ro ? 'disabled' : ''}></label></div>
    <p class="liquido">Peso líquido <strong id="ticket-liquido">${liquido ? `${formatarKg(liquido)} kg` : '--'}</strong></p>
    <p class="aviso">Entrada no aterro ${viagem.ticket.entrada_em ? formatarHoraBr(viagem.ticket.entrada_em) : '--:--'}, saída <span id="ticket-saida-hora">${viagem.ticket.saida_em ? formatarHoraBr(viagem.ticket.saida_em) : '--:--'}</span></p>
    ${botoesSimples('Continuar')}
  `;
}

function telaChegadaSimples(ro) {
  const s = bdo.payload.chegada;
  return `
    <h1>Você chegou na base</h1>
    <div class="calc">
      <div>Chegada<strong id="chegada-hora">${s.hora?.rastreio || v(s.hora) ? formatarHoraBr(s.hora?.rastreio || v(s.hora)) : 'sem dado'}</strong></div>
      <div>Km calculado<strong id="chegada-km">${esc(v(s.km) || s.km?.rastreio || 'sem dado')}</strong></div>
    </div>
    <label>Horímetro<input id="horimetro" inputmode="decimal" value="${esc(v(s.horimetro))}" ${ro ? 'disabled' : ''}></label>
    ${botoesSimples('Confirmar km')}
  `;
}

function telaFechamento(ro) {
  const m = bdo.payload.mecanico || {};
  const mecSim = m.direcao || m.freios || m.hidraulico || m.outro;
  return `
    <p>Algum problema mecânico?</p>
    ${sn('mecanico_algum', bdo.payload.mecanico_algum ?? (mecSim ? true : (bdo.payload.mecanico_algum === false ? false : null)), ro)}
    <div id="mec-extra" ${bdo.payload.mecanico_algum ? '' : 'hidden'}>
      <p>Direção</p>${sn('direcao', m.direcao, ro)}
      <p>Freios</p>${sn('freios', m.freios, ro)}
      <p>Hidráulico</p>${sn('hidraulico', m.hidraulico, ro)}
      <p>Outro</p>${sn('outro', m.outro, ro)}
      <label>Descrição<textarea id="descricao" ${ro ? 'disabled' : ''}>${esc(m.descricao || '')}</textarea></label>
    </div>
    <p>Serviço concluído?</p>
    ${sn('concluido', bdo.payload.concluido, ro)}
    ${bdo.payload.concluido === false ? `<label>Justificativa<textarea id="justificativa" ${ro ? 'disabled' : ''}>${esc(bdo.payload.justificativa || '')}</textarea></label>` : ''}
    <p>Assine com o dedo</p>
    <canvas class="assina" id="assina"></canvas>
    <button type="button" class="secundario" id="limpar-ass">Limpar assinatura</button>
    ${botoesSimples(ro ? 'Fechar' : 'Enviar')}
  `;
}

function ligarFluxoSimples(ro) {
  if (ro) return;
  app.querySelector('#seguir-simples')?.addEventListener('click', () => avancarSimples().catch((e) => {
    const el = app.querySelector('#erro');
    if (el) el.textContent = e.message;
  }));
  app.querySelector('#equipe-sim')?.addEventListener('click', async () => {
    const ultimo = ultimoBdoDaPlaca(cache.bdos, bdo.payload.placa, bdo.id) || (cache.bdos || []).find((x) => x.id !== bdo.id && (x.payload?.coletores || []).length);
    bdo.payload.coletores = [...(ultimo?.payload?.coletores || [])];
    bdo.payload.fiscal_id = ultimo?.payload?.fiscal_id || '';
    bdo.payload.equipe_modo = 'ok';
    bdo.payload.equipe_confirmada = true;
    await persistir();
    telaSimples = 'insp-saida';
    desenharFluxo();
  });
  app.querySelector('#equipe-nao')?.addEventListener('click', () => {
    bdo.payload.equipe_modo = 'busca';
    desenharFluxo();
  });
  app.querySelector('#busca-equipe')?.addEventListener('input', (ev) => {
    buscaEquipeSimples = ev.target.value;
    desenharFluxo();
    app.querySelector('#busca-equipe')?.focus();
  });
  app.querySelectorAll('[data-add]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.add;
      const pessoa = cache.colaboradores.find((c) => String(c.id) === String(id));
      if (!pessoa) return;
      if (pessoa.papel === 'fiscal') bdo.payload.fiscal_id = pessoa.id;
      else {
        const cols = bdo.payload.coletores || [];
        if (!cols.map(String).includes(String(pessoa.id)) && cols.length < 4) cols.push(pessoa.id);
        bdo.payload.coletores = cols;
      }
      desenharFluxo();
    };
  });
  app.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.remove;
      bdo.payload.coletores = (bdo.payload.coletores || []).filter((x) => String(x) !== String(id));
      if (String(bdo.payload.fiscal_id) === String(id)) bdo.payload.fiscal_id = '';
      desenharFluxo();
    };
  });
  app.querySelector('#sem-coletor-sim')?.addEventListener('click', async () => {
    bdo.payload.perguntar_sem_coletor = false;
    bdo.payload.equipe_confirmada = true;
    await persistir();
    telaSimples = 'insp-saida';
    desenharFluxo();
  });
  app.querySelector('#sem-coletor-nao')?.addEventListener('click', () => {
    bdo.payload.perguntar_sem_coletor = false;
    desenharFluxo();
  });
  app.querySelector('#sair-sem-aterro')?.addEventListener('click', () => {
    telaSimples = 'destino';
    desenharFluxo();
  });
  app.querySelector('#avancar-etapa')?.addEventListener('click', async () => {
    if (!podeAvancarManual()) return;
    const atual = bdo.payload.etapa_manual || ultimaEtapaBoa || etapaPorRastreio(ultimaAnalise, bdo.payload) || 'Na garagem';
    const prox = proximaEtapaManual(atual);
    bdo.payload.etapa_manual = prox;
    ultimaEtapaBoa = prox;
    const agora = agoraLocal();
    const vg = bdo.payload.viagens[bdo.payload.viagens.length - 1];
    const gravarSeVazio = (campoHora) => {
      if (!campoHora) return;
      if (campoHora.rastreio) return;
      if (campoHora.motorista) return;
      campoHora.motorista = agora;
      campoHora.origem = 'motorista';
      campoHora.registrado_em = agora;
    };
    if (prox === 'Indo para a rota') gravarSeVazio(bdo.payload.saida.hora);
    if (prox === 'Na rota') gravarSeVazio(vg?.setor?.chegada_hora);
    if (prox === 'Indo para o aterro') gravarSeVazio(vg?.setor?.saida_hora);
    if (prox === 'No aterro') gravarSeVazio(vg?.aterro?.chegada_hora);
    if (prox === 'Escolher destino') gravarSeVazio(vg?.aterro?.saida_hora);
    if (prox === 'Na base') gravarSeVazio(bdo.payload.chegada.hora);
    await persistir();
    if (prox === 'No aterro') { telaSimples = 'ticket'; ticketPasso = 'foto'; }
    if (prox === 'Escolher destino') telaSimples = 'destino';
    if (prox === 'Na base') telaSimples = 'chegada';
    desenharFluxo();
  });
  app.querySelector('#abrir-ticket')?.addEventListener('click', () => { telaSimples = 'ticket'; ticketPasso = 'foto'; desenharFluxo(); });
  app.querySelector('#abrir-destino')?.addEventListener('click', () => { telaSimples = 'destino'; desenharFluxo(); });
  app.querySelector('#abrir-chegada')?.addEventListener('click', () => { telaSimples = 'chegada'; desenharFluxo(); });
  app.querySelector('#almoco-btn')?.addEventListener('click', async () => {
    const a = bdo.payload.almoco;
    if (v(a.inicio) && !v(a.termino)) setCampo(a, 'termino', agoraLocal());
    else setCampo(a, 'inicio', agoraLocal());
    await persistir();
    desenharFluxo();
  });
  app.querySelector('#foto-ticket')?.addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const i = bdo.payload.viagens.length - 1;
    fotosPendentes = fotosPendentes.then(async () => {
      bdo.payload.viagens[i].ticket.foto_data = await lerArquivo(file);
      ticketPasso = 'dados';
      desenharFluxo();
    });
  });
  app.querySelector('#ticket-igual')?.addEventListener('click', async () => {
    await persistir();
    telaSimples = 'agora';
    ticketPasso = 'foto';
    desenharFluxo();
  });
  app.querySelector('#ticket-corrigir-peso')?.addEventListener('click', () => {
    ticketPasso = 'dados';
    desenharFluxo();
  });
  if (telaSimples === 'fechamento') {
    ligarAssinatura(false);
    app.querySelector('[data-sn="mecanico_algum"]')?.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        bdo.payload.mecanico_algum = btn.dataset.v === '1';
        if (!bdo.payload.mecanico_algum) {
          bdo.payload.mecanico = { direcao: false, freios: false, hidraulico: false, outro: false, descricao: '' };
        }
        desenharFluxo();
      });
    });
    app.querySelector('[data-sn="concluido"]')?.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        bdo.payload.concluido = btn.dataset.v === '1';
        desenharFluxo();
      });
    });
  }
}

async function avancarSimples() {
  const erro = app.querySelector('#erro');
  if (erro) erro.textContent = '';
  if (telaSimples === 'cabecalho') {
    coletar('cabecalho');
    if (!bdo.payload.placa || !bdo.payload.rota_mapa) throw new Error('Escolha a placa e a rota.');
    if (!bdo.payload.roteiro) bdo.payload.roteiro = bdo.payload.rota_mapa;
    await persistir();
    telaSimples = 'equipe';
    desenharFluxo();
    return;
  }
  if (telaSimples === 'equipe') {
    if (!(bdo.payload.coletores || []).length && !bdo.payload.perguntar_sem_coletor) {
      bdo.payload.perguntar_sem_coletor = true;
      desenharFluxo();
      return;
    }
    bdo.payload.equipe_confirmada = true;
    bdo.payload.perguntar_sem_coletor = false;
    await persistir();
    telaSimples = 'insp-saida';
    desenharFluxo();
    return;
  }
  if (telaSimples === 'saida') {
    const km = app.querySelector('#km')?.value;
    const horimetro = app.querySelector('#horimetro')?.value;
    if (!km || !horimetro) throw new Error('Informe km do painel e horímetro.');
    setCampo(bdo.payload.saida, 'km', km);
    setCampo(bdo.payload.saida, 'horimetro', horimetro);
    if (ultimaAnalise?.saida_base?.valor) setCampo(bdo.payload.saida, 'hora', ultimaAnalise.saida_base.valor);
    await persistir();
    iniciarFluxo();
    telaSimples = 'agora';
    desenharFluxo();
    return;
  }
  if (telaSimples === 'ticket') {
    const i = bdo.payload.viagens.length - 1;
    const t = bdo.payload.viagens[i].ticket;
    t.numero = app.querySelector('#ticket-numero')?.value || t.numero;
    t.peso_entrada = app.querySelector('#ticket-entrada')?.value || t.peso_entrada;
    t.peso_saida = app.querySelector('#ticket-saida')?.value || t.peso_saida;
    t.peso_liquido = pesoLiquido(t.peso_entrada, t.peso_saida);
    if (!t.foto_data && !t.foto) throw new Error('Foto do ticket obrigatória.');
    if (!t.numero || !t.peso_entrada || !t.peso_saida) throw new Error('Informe nº e os dois pesos.');
    ticketPasso = 'confirma';
    desenharFluxo();
    return;
  }
  if (telaSimples === 'chegada') {
    const horimetro = app.querySelector('#horimetro')?.value;
    if (!horimetro) throw new Error('Informe o horímetro.');
    setCampo(bdo.payload.chegada, 'horimetro', horimetro);
    if (ultimaAnalise?.retorno_base?.valor) setCampo(bdo.payload.chegada, 'hora', ultimaAnalise.retorno_base.valor);
    await persistir();
    telaSimples = 'insp-chegada';
    desenharFluxo();
    return;
  }
  if (telaSimples === 'fechamento') {
    if (bdo.payload.mecanico_algum == null) throw new Error('Diga se houve problema mecânico.');
    if (bdo.payload.concluido == null) throw new Error('Diga se o serviço foi concluído.');
    if (bdo.payload.mecanico_algum) {
      app.querySelectorAll('#mec-extra [data-sn]').forEach((box) => {
        const marcado = box.querySelector('button.marcado');
        bdo.payload.mecanico[box.dataset.sn] = marcado ? marcado.dataset.v === '1' : null;
      });
      bdo.payload.mecanico.descricao = app.querySelector('#descricao')?.value || '';
    }
    bdo.payload.justificativa = app.querySelector('#justificativa')?.value || '';
    if (bdo.payload.concluido === false && !String(bdo.payload.justificativa).trim()) throw new Error('Justificativa obrigatória.');
    while (true) {
      const okPergunta = await perguntarMotorista();
      if (okPergunta === 'seguir') break;
      if (!okPergunta) return;
    }
    await persistir();
    await enviarBdo();
  }
}

async function desenharTrafego() {
  let status = { colaboradores_ativos: 0, ultima: null };
  let lista = [];
  let bdos = [];
  try { status = await api('/api/colaboradores/status'); } catch { /* offline */ }
  try {
    lista = await api('/api/trafego/colaboradores');
    await kvSet('trafego_colab', lista);
  } catch {
    lista = (await kvGet('trafego_colab')) || [];
  }
  try { bdos = await api('/api/bdos'); } catch { bdos = []; }
  const alertas = bdos.flatMap((b) => (b.alertas || []).map((a) => `${formatarDataBr(b.data)} ${b.roteiro || ''}: ${a}`));
  const visiveis = filtrarTrafego(lista, buscaTrafego, soMotoristasTrafego);
  html(`
    ${barra('Tráfego')}
    <main>
      <div class="card painel">
        <h1>${status.colaboradores_ativos || 0} colaboradores ativos</h1>
        <p class="aviso">${status.ultima ? `${status.ultima.ok ? 'Atualizado em' : 'A atualização falhou em'} ${formatarDataBr(status.ultima.em)} às ${formatarHoraBr(status.ultima.em)}` : 'Lista ainda não atualizada'}${status.token_configurado ? '' : '. Falta o token da API de Funcionários.'}</p>
        ${status.ultima && !status.ultima.ok ? `<p class="erro">${status.ultima.detalhe || ''}</p>` : ''}
        ${status.homonimos ? `<p class="erro">Há nomes repetidos na mesma empresa. Não foram juntados.</p>` : ''}
        <button type="button" id="atualizar">Atualizar colaboradores</button>
        <label>Buscar nome ou matrícula<input id="busca-trafego" value="${esc(buscaTrafego)}"></label>
        <label class="marcar"><input id="so-mot" type="checkbox" ${soMotoristasTrafego ? 'checked' : ''}> Só motoristas</label>
        <p class="erro" id="erro"></p>
      </div>
      ${alertas.length ? `<div class="card alertas"><h2>Alertas dos BDOs</h2><ul>${alertas.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
      <div class="lista pessoas">
        ${visiveis.map((c) => `
          <div class="item">
            <span>${esc(c.nome)}<small>${esc(c.cargo || 'sem cargo')}, ${c.ativo ? 'ativo' : 'inativo'}${c.homonimo ? ', nome repetido' : ''}</small></span>
            <span class="acoes-pessoa">
              <input data-mat="${c.id}" value="${esc(c.matricula || '')}" placeholder="Matrícula" inputmode="numeric">
              <button type="button" data-lib="${c.id}">Liberar</button>
              <button type="button" class="secundario" data-pin="${c.id}">Redefinir PIN</button>
            </span>
          </div>
        `).join('') || '<p class="aviso">Lista de colaboradores: sem dado.</p>'}
      </div>
    </main>
  `);
  ligarSair();
  app.querySelector('#busca-trafego')?.addEventListener('input', (ev) => {
    buscaTrafego = ev.target.value;
    desenharTrafego();
  });
  app.querySelector('#so-mot')?.addEventListener('change', (ev) => {
    soMotoristasTrafego = ev.target.checked;
    desenharTrafego();
  });
  app.querySelector('#atualizar').onclick = async () => {
    try {
      await api('/api/colaboradores/atualizar', { method: 'POST', body: {} });
      desenharTrafego();
    } catch (e) {
      app.querySelector('#erro').textContent = e.message;
    }
  };
  app.querySelectorAll('[data-lib]').forEach((btn) => {
    btn.onclick = async () => {
      const campo = app.querySelector(`[data-mat="${btn.dataset.lib}"]`);
      try {
        await api(`/api/trafego/liberar/${btn.dataset.lib}`, { method: 'POST', body: { matricula: campo?.value || '' } });
        desenharTrafego();
      } catch (e) {
        app.querySelector('#erro').textContent = e.message;
      }
    };
  });
  app.querySelectorAll('[data-pin]').forEach((btn) => {
    btn.onclick = async () => { await api(`/api/trafego/redefinir-pin/${btn.dataset.pin}`, { method: 'POST', body: {} }); desenharTrafego(); };
  });
}

export async function iniciar() {
  window.addEventListener('online', () => { sincronizarFila(); });
  setInterval(() => { sincronizarFila(); }, 20000);
  window.addEventListener('offline', () => {
    if (!document.querySelector('.offline') && usuario) {
      app.insertAdjacentHTML('afterbegin', '<div class="offline">Sem internet — salvando no aparelho</div>');
    }
  });
  if (token && usuario) {
    try {
      await api('/api/auth/me');
      await iniciarSessao();
      return;
    } catch (e) {
      if (e.status === 401) {
        sair(false);
      } else {
        await iniciarSessao();
        return;
      }
    }
  }
  desenharLogin();
}
