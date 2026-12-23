import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { initDb, get, run, all } from '../src/db.js';
import { carregarTrajetoria } from '../src/trajetoria.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const relogioArq = path.join(raiz, 'data', 'relogio-falso.json');
const API = 'http://localhost:3010/api';
const APP = 'http://localhost:5174/';
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => fs.existsSync(p));
const PORTA_CDP = 9224;

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}
function campo(motorista = '', origem = 'motorista') {
  return { rastreio: null, motorista, origem, registrado_em: '' };
}
function gravarRelogio(dados) {
  fs.writeFileSync(relogioArq, JSON.stringify(dados));
}
function limparRelogio() {
  if (fs.existsSync(relogioArq)) fs.unlinkSync(relogioArq);
}

async function api(caminho, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${caminho}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.erro || `HTTP ${res.status}`);
  return data;
}

async function esperar(url, tentativas = 40) {
  for (let i = 0; i < tentativas; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`sem resposta em ${url}`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (!msg.id || !this.pending.has(msg.id)) return;
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const out = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text || 'erro na tela');
    return out.result?.value;
  }
}

async function abrirCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('CDP não conectou')));
  });
  return new Cdp(ws);
}

function payloadBase({ rota, data, destino = '' }) {
  return {
    ativo: 'CCL-017',
    placa: 'SDK8H37',
    roteiro: rota,
    rota_mapa: rota,
    data,
    turno: 'manha',
    motorista_matricula: '999001',
    motorista_nome: 'MOTORISTA TESTE',
    coletores: [],
    equipe_confirmada: true,
    inspecao_saida: { lanternas: true, pecas: { lanternas: 'ok' } },
    saida: { hora: campo(`${data}T07:10:07`, 'rastreio'), km: campo('83232'), horimetro: campo('10154') },
    viagens: [{
      rota_mapa: rota,
      destino,
      setor: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
      aterro: { chegada_hora: campo(''), chegada_km: campo(''), saida_hora: campo(''), saida_km: campo('') },
      ticket: { numero: '', placa: 'SDK8H37', motorista: '', foto: '' },
      rotas: [],
    }],
    chegada: { hora: campo(''), km: campo(''), horimetro: campo('') },
    inspecao_chegada: {},
    concluido: null,
    assinatura_motorista: '',
  };
}

async function viewport(cdp, w, h) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: w, height: h, deviceScaleFactor: 1, mobile: true,
  });
}

async function esperarTexto(cdp, trecho, tentativas = 24) {
  let txt = '';
  for (let i = 0; i < tentativas; i += 1) {
    txt = await cdp.eval('document.body.innerText');
    if (String(txt).includes(trecho)) return txt;
    await new Promise((r) => setTimeout(r, 300));
  }
  return txt;
}

await initDb();
ok('navegador Edge ou Chrome presente', Boolean(EDGE), 'instale o Edge');
ok('API no ar', await fetch(`${API.replace('/api', '')}/api/health`).then((r) => r.ok).catch(() => false));
ok('tela no ar', await fetch(APP).then((r) => r.ok).catch(() => false));

const mot = await get('SELECT id, pin_hash FROM colaboradores WHERE matricula = ?', ['999001']);
const pinAntigo = mot?.pin_hash || null;
const pinTeste = `T${Date.now().toString().slice(-7)}`;
await run('UPDATE colaboradores SET pin_hash = ?, primeiro_acesso_liberado = 1 WHERE id = ?', [bcrypt.hashSync(pinTeste, 8), mot.id]);

const id33 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbd19';
const idDf = 'cccccccc-cccc-4ccc-8ccc-ccccccccdf05';
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'bdoline-3c-'));
let edge = null;
let cdp = null;

try {
  for (const id of [id33, idDf]) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [id]);
    await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id]);
    await run('DELETE FROM bdos WHERE id = ?', [id]);
  }
  const antigos = await all(`SELECT id FROM bdos WHERE motorista_matricula = '999001' AND placa = 'SDK8H37'`);
  for (const row of antigos) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [row.id]);
    await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [row.id]);
    await run('DELETE FROM bdos WHERE id = ?', [row.id]);
  }

  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-19', ate: '2026-12-19T10:05:00' });
  const login = await api('/auth/motorista', { method: 'POST', body: { matricula: '999001', pin: pinTeste } });
  const token = login.token;
  await api(`/bdos/${id33}`, { method: 'PUT', token, body: { id: id33, payload: payloadBase({ rota: '33BD', data: '2026-12-19' }) } });

  edge = spawn(EDGE, [
    '--headless=new',
    '--disable-gpu',
    `--remote-debugging-port=${PORTA_CDP}`,
    `--user-data-dir=${pasta}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });

  await esperar(`http://127.0.0.1:${PORTA_CDP}/json/version`);
  const alvos = await fetch(`http://127.0.0.1:${PORTA_CDP}/json/list`).then((r) => r.json());
  const pagina = alvos.find((a) => a.type === 'page') || alvos[0];
  cdp = await abrirCdp(pagina.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await viewport(cdp, 390, 780);
  await cdp.send('Page.navigate', { url: APP });
  await new Promise((r) => setTimeout(r, 800));
  await cdp.eval(`localStorage.clear(); sessionStorage.clear(); location.reload();`);
  await new Promise((r) => setTimeout(r, 800));

  await cdp.eval(`
    (async () => {
      const user = document.querySelector('#matricula');
      const pin = document.querySelector('#pin');
      const entrar = document.querySelector('#entrar-mot');
      user.value = '999001';
      pin.value = ${JSON.stringify(pinTeste)};
      entrar.click();
    })()
  `);
  await esperarTexto(cdp, 'Novo BDO');
  await cdp.eval(`document.querySelector('[data-id="${id33}"]')?.click()`);
  let agora = await esperarTexto(cdp, 'Na rota');
  ok('33BD 19/12 replay abre Na rota', String(agora).includes('Na rota'), String(agora).slice(0, 220));
  await new Promise((r) => setTimeout(r, 1500));
  const mapa33 = await cdp.eval(`({
    mapa: Boolean(document.querySelector('#mapa-el')),
    ampliar: Boolean(document.querySelector('#mapa-ampliar')),
    curva: document.querySelector('.mapa-curva')?.innerText || '',
    nums: document.querySelector('.mapa-nums')?.innerText || '',
    wazeErro: /ORS_API|chave inválida/i.test(document.body.innerText),
    abaixo: (() => {
      const placa = document.querySelector('.agora-etapa');
      const mapa = document.querySelector('#mapa-bloco');
      return Boolean(placa && mapa && placa.compareDocumentPosition(mapa) & Node.DOCUMENT_POSITION_FOLLOWING);
    })(),
  })`);
  ok('mapa abaixo da placa 390x780', mapa33.mapa && mapa33.abaixo, JSON.stringify(mapa33));
  ok('botão ampliar 33BD', mapa33.ampliar);
  ok('próxima curva e percentual 33BD', /vire|siga|retorno|rota/i.test(mapa33.curva) && /%/.test(mapa33.nums) && /faltam/i.test(mapa33.nums), JSON.stringify(mapa33));

  await viewport(cdp, 360, 640);
  await new Promise((r) => setTimeout(r, 400));
  const cabe = await cdp.eval(`({
    w: window.innerWidth, h: window.innerHeight,
    mapa: Boolean(document.querySelector('#mapa-el')),
    ampliar: Boolean(document.querySelector('#mapa-ampliar')),
  })`);
  ok('33BD cabe em 360x640', cabe.w === 360 && cabe.h === 640 && cabe.mapa && cabe.ampliar, JSON.stringify(cabe));

  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  });
  await cdp.eval('window.dispatchEvent(new Event("offline"))');
  await new Promise((r) => setTimeout(r, 600));
  const off = await cdp.eval(`({
    mapa: Boolean(document.querySelector('#mapa-el')),
    curva: document.querySelector('.mapa-curva')?.innerText || document.body.innerText,
    local: Boolean(window.indexedDB),
  })`);
  ok('33BD sem internet ainda mostra mapa/trajetória', off.mapa && /curva|Rua|Avenida|Na rota|%/i.test(off.curva), JSON.stringify(off).slice(0, 220));
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
  });

  const df = carregarTrajetoria('DF05', 1);
  const pulsosDf = [
    { em: '2026-12-21T07:10:00', lat: -16.81292, lon: -49.24225, vel: 0, ign: 1, km: 1000, horimetro: null },
    { em: '2026-12-21T07:18:00', lat: -16.81292, lon: -49.24225, vel: 0, ign: 1, km: 1000, horimetro: null },
  ];
  df.passos.slice(0, 18).forEach((passo, i) => {
    const pt = passo.p[0];
    const min = 40 + i;
    pulsosDf.push({
      em: `2026-12-21T07:${String(min).padStart(2, '0')}:00`,
      lat: pt[0],
      lon: pt[1],
      vel: 18,
      ign: 1,
      km: 8000 + i * 200,
      horimetro: null,
    });
  });
  const ultimoDf = df.passos[10].p[0];
  pulsosDf.push({ em: '2026-12-21T07:58:00', lat: ultimoDf[0], lon: ultimoDf[1], vel: 12, ign: 1, km: 11600, horimetro: null });
  pulsosDf.push({ em: '2026-12-21T08:00:00', lat: ultimoDf[0], lon: ultimoDf[1], vel: 10, ign: 1, km: 11700, horimetro: null });
  gravarRelogio({
    ativo: true,
    placa: 'SDK8H37',
    dia: '2026-12-21',
    pulsos: pulsosDf,
  });
  await api(`/bdos/${idDf}`, { method: 'PUT', token, body: { id: idDf, payload: payloadBase({ rota: 'DF05', data: '2026-12-21' }) } });
  await viewport(cdp, 390, 780);
  await cdp.send('Page.navigate', { url: APP });
  await new Promise((r) => setTimeout(r, 700));
  await esperarTexto(cdp, 'Novo BDO');
  await cdp.eval(`document.querySelector('[data-id="${idDf}"]')?.click()`);
  let telaDf = await esperarTexto(cdp, 'Na rota', 30);
  await new Promise((r) => setTimeout(r, 1500));
  telaDf = await cdp.eval('document.body.innerText');
  const partes = await cdp.eval(`document.querySelectorAll('[data-parte]').length`);
  ok('DF05 pede a área', partes >= 3 || /Escolha a área|QUINTA|CONRADO|ROMANA/i.test(telaDf), String(telaDf).slice(0, 240));
  if (partes >= 1) {
    await cdp.eval(`document.querySelector('[data-parte="1"]')?.click()`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  const mapaDf = await cdp.eval(`({
    mapa: Boolean(document.querySelector('#mapa-el')),
    ampliar: Boolean(document.querySelector('#mapa-ampliar')),
    texto: document.body.innerText.slice(0, 300),
  })`);
  ok('DF05 mostra mapa', mapaDf.mapa && mapaDf.ampliar, JSON.stringify(mapaDf));

  await viewport(cdp, 360, 640);
  const df360 = await cdp.eval(`Boolean(document.querySelector('#mapa-el') && document.querySelector('#mapa-ampliar'))`);
  ok('DF05 em 360x640', df360);

  const cam = await api('/caminho?placa=SDK8H37&etapa=Indo%20para%20a%20rota&rota=33BD&lat=-16.81&lon=-49.24', { token });
  ok('API caminho sem chave traz Waze', String(cam.waze || '').includes('waze.com'));
  ok('API caminho sem chave sem linha reta', !cam.linha);
} catch (err) {
  falhas += 1;
  console.log(`falhou  tela :: ${err.message}`);
} finally {
  try { cdp?.ws?.close(); } catch { /* fecha o CDP */ }
  if (edge?.pid) {
    try { process.kill(edge.pid); } catch { /* fecha o Edge */ }
  }
  limparRelogio();
  if (pinAntigo) await run('UPDATE colaboradores SET pin_hash = ? WHERE id = ?', [pinAntigo, mot.id]);
  for (const id of [id33, idDf]) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [id]);
    await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [id]);
    await run('DELETE FROM bdos WHERE id = ?', [id]);
  }
  try { fs.rmSync(pasta, { recursive: true, force: true }); } catch { /* pasta temporária */ }
}

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase3c tela ok');
