import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { initDb, get, run, all } from '../src/db.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const relogioArq = path.join(raiz, 'data', 'relogio-falso.json');
const API = 'http://localhost:3010/api';
const APP = 'http://localhost:5174/';
const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => fs.existsSync(p));
const PORTA_CDP = 9223;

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
    if (out.exceptionDetails) {
      throw new Error(out.exceptionDetails.text || 'erro na tela');
    }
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

function payloadTela(coletorId) {
  return {
    ativo: 'CCL-017',
    placa: 'SDK8H37',
    roteiro: '33BD',
    rota_mapa: '33BD',
    data: '2026-12-19',
    turno: 'manha',
    motorista_matricula: '999001',
    motorista_nome: 'MOTORISTA TESTE',
    coletores: coletorId ? [coletorId] : [],
    equipe_confirmada: true,
    inspecao_saida: { lanternas: true, pecas: { lanternas: 'ok' } },
    saida: { hora: campo('2026-12-19T07:10:07', 'rastreio'), km: campo('83232'), horimetro: campo('10154') },
    viagens: [{
      rota_mapa: '33BD',
      destino: 'base',
      setor: {
        chegada_hora: campo('2026-12-19T08:50:32', 'rastreio'),
        chegada_km: campo(''),
        saida_hora: campo('2026-12-19T13:48:17', 'rastreio'),
        saida_km: campo(''),
      },
      aterro: {
        chegada_hora: campo('2026-12-19T14:10:37', 'rastreio'),
        chegada_km: campo(''),
        saida_hora: campo('2026-12-19T14:45:18', 'rastreio'),
        saida_km: campo(''),
      },
      ticket: {
        numero: '191234', placa: 'SDK8H37', motorista: 'MOTORISTA TESTE', operador: '', produto: 'RSD',
        peso_entrada: '19290', peso_saida: '11050', peso_liquido: '8240',
        entrada_em: '2026-12-19T14:10:37', saida_em: '2026-12-19T14:45:18', foto: FOTO,
      },
      rotas: [],
    }],
    chegada: { hora: campo(''), km: campo(''), horimetro: campo('') },
    inspecao_chegada: {},
    concluido: null,
    assinatura_motorista: '',
  };
}

await initDb();
ok('navegador Edge ou Chrome presente', Boolean(EDGE), 'instale o Edge');
ok('API no ar', await fetch(`${API}/auth/motoristas?q=MOT`).then((r) => r.ok).catch(() => false));
ok('tela no ar', await fetch(APP).then((r) => r.ok).catch(() => false));

const mot = await get('SELECT id, pin_hash FROM colaboradores WHERE matricula = ?', ['999001']);
const coletor = await get('SELECT id FROM colaboradores WHERE matricula = ?', ['999002']);
const pinAntigo = mot?.pin_hash || null;
const pinTeste = `T${Date.now().toString().slice(-7)}`;
await run('UPDATE colaboradores SET pin_hash = ?, primeiro_acesso_liberado = 1 WHERE id = ?', [bcrypt.hashSync(pinTeste, 8), mot.id]);

const idBdo = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaae19';
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'bdoline-tela-'));
let edge = null;
let cdp = null;

try {
  const antigos = await all(`SELECT id FROM bdos WHERE motorista_matricula = '999001' AND placa = 'SDK8H37'`);
  for (const row of antigos) {
    await run('DELETE FROM tickets WHERE bdo_id = ?', [row.id]);
    await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [row.id]);
    await run('DELETE FROM bdos WHERE id = ?', [row.id]);
  }
  await run('DELETE FROM bdos WHERE id = ?', [idBdo]);
  await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [idBdo]);

  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-19', ate: '2026-12-19T14:50:00' });
  const login = await api('/auth/motorista', { method: 'POST', body: { matricula: '999001', pin: pinTeste } });
  const token = login.token;
  await api(`/bdos/${idBdo}`, { method: 'PUT', token, body: { id: idBdo, payload: payloadTela(coletor?.id) } });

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
  await cdp.send('Page.navigate', { url: APP });
  await new Promise((r) => setTimeout(r, 800));

  await cdp.eval(`
    localStorage.clear();
    sessionStorage.clear();
    location.reload();
  `);
  await new Promise((r) => setTimeout(r, 800));

  const loginTela = await cdp.eval(`
    (async () => {
      const user = document.querySelector('#matricula');
      const pin = document.querySelector('#pin');
      const entrar = document.querySelector('#entrar-mot');
      if (!user || !pin || !entrar) return document.body.innerText.slice(0, 120);
      user.value = '999001';
      pin.value = ${JSON.stringify(pinTeste)};
      entrar.click();
      return 'login';
    })()
  `);
  ok('abriu o login na tela', loginTela === 'login', String(loginTela));

  let lista = '';
  for (let i = 0; i < 20; i += 1) {
    lista = await cdp.eval('document.body.innerText');
    if (String(lista).includes('Novo BDO')) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  ok('entrou na lista de BDOs', String(lista).includes('Novo BDO'), String(lista).slice(0, 160));

  await cdp.eval(`document.querySelector('[data-id="${idBdo}"]')?.click()`);
  let agora = '';
  for (let i = 0; i < 20; i += 1) {
    agora = await cdp.eval('document.body.innerText');
    if (String(agora).includes('Voltando para a base') || String(agora).includes('Chegada')) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  ok('tela Agora abre voltando para a base', String(agora).includes('Voltando para a base'), String(agora).slice(0, 200));

  gravarRelogio({ ativo: true, placa: 'SDK8H37', dia: '2026-12-19', ate: '2026-12-19T16:00:00' });
  let chegada = '';
  for (let i = 0; i < 24; i += 1) {
    chegada = await cdp.eval('document.body.innerText');
    if (String(chegada).includes('Confirmar km') || String(chegada).includes('Horímetro')) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  ok('Chegada abre sozinha depois da base', String(chegada).includes('Confirmar km') && String(chegada).includes('Horímetro'), String(chegada).slice(0, 220));
  ok('não fica preso em Voltando para a base', !String(chegada).includes('Voltando para a base'), String(chegada).slice(0, 220));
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
  await run('DELETE FROM tickets WHERE bdo_id = ?', [idBdo]);
  await run('DELETE FROM acompanhamento_bdo WHERE bdo_id = ?', [idBdo]);
  await run('DELETE FROM bdos WHERE id = ?', [idBdo]);
  try { fs.rmSync(pasta, { recursive: true, force: true }); } catch { /* pasta temporária */ }
}

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase3b tela ok');
