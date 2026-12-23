import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { initDb, get } from '../src/db.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const projeto = path.join(raiz, '..');
dotenv.config({ path: path.join(projeto, 'env', '.env') });
dotenv.config({ path: path.join(raiz, '.env') });

const API = 'http://localhost:3010/api';
let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

async function api(caminho, { method = 'GET', body, token, raw = false } = {}) {
  const res = await fetch(`${API}${caminho}`, {
    method,
    headers: {
      ...(raw ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.erro || `HTTP ${res.status}`);
  return data;
}

await initDb();
ok('API no ar', await fetch('http://localhost:3010/api/health').then((r) => r.ok).catch(() => false));

const login = process.env.TRAFEGO_USER || 'trafego';
const senha = process.env.TRAFEGO_PASSWORD || '';
ok('credencial de tráfego configurada', Boolean(senha));
let token = '';
try {
  const auth = await api('/auth/trafego', { method: 'POST', body: { login, senha } });
  token = auth.token;
} catch (e) {
  ok('login tráfego', false, e.message);
}

if (token) {
  const lista = await api('/trafego/bdos?data=2026-12-22', { token });
  const ids = (lista.itens || []).map((i) => i.id);
  ok('lista tem BDO com divergência', ids.includes('a1111111-1111-4111-8111-111111111102'));
  ok('lista tem BDO com 2 viagens', ids.includes('a1111111-1111-4111-8111-111111111103'));
  const primeiro = lista.itens[0];
  ok('problemas primeiro', primeiro?.cor === 'vermelho', primeiro?.cor);
  const duas = lista.itens.find((i) => i.id === 'a1111111-1111-4111-8111-111111111103');
  ok('linha com 2 viagens', Number(duas?.viagens) === 2, String(duas?.viagens));
  ok('filtro placa', (await api('/trafego/bdos?data=2026-12-22&placa=SCN3G79', { token })).itens.every((i) => i.placa === 'SCN3G79'));
  ok('filtro turno', (await api('/trafego/bdos?data=2026-12-22&turno=noite', { token })).itens.every((i) => i.turno === 'noite'));
  ok('filtro rota', (await api('/trafego/bdos?data=2026-12-22&rota=12AD', { token })).itens.some((i) => i.id === duas.id));

  const det = await api('/trafego/bdos/a1111111-1111-4111-8111-111111111102', { token });
  ok('divergência com motivo', (det.divergencias || []).some((d) => /15 min/.test(d.motivo)));
  ok('horário rastreador e motorista', Boolean(det.payload?.saida?.hora?.rastreio && det.payload?.saida?.hora?.motorista));
  ok('ticket com foto', Boolean(det.payload?.viagens?.[0]?.ticket?.foto));
  ok('checklist com defeito', det.payload?.inspecao_saida?.lanternas === false);
  ok('assinatura presente', Boolean(det.payload?.assinatura_motorista));

  const det2 = await api('/trafego/bdos/a1111111-1111-4111-8111-111111111103', { token });
  ok('detalhe 2 viagens', (det2.payload?.viagens || []).length === 2);

  let semMotivo = '';
  try {
    await api('/trafego/corrigir/a1111111-1111-4111-8111-111111111102', {
      method: 'POST', token, body: { campo: 'saida.hora', valor: '2026-12-22T07:40:00' },
    });
  } catch (e) { semMotivo = e.message; }
  ok('correção exige motivo', /motivo/i.test(semMotivo), semMotivo);

  const original = det.payload.saida.hora.motorista;
  await api('/trafego/corrigir/a1111111-1111-4111-8111-111111111102', {
    method: 'POST',
    token,
    body: { campo: 'saida.hora', valor: '2026-12-22T07:40:00', motivo: 'Horário do rastreador conferido' },
  });
  const depois = await api('/trafego/bdos/a1111111-1111-4111-8111-111111111102', { token });
  ok('original do motorista permanece', depois.payload.saida.hora.motorista === original, depois.payload.saida.hora.motorista);
  ok('correção gravada no campo', depois.payload.saida.hora.trafego === '2026-12-22T07:40:00');
  const corr = (depois.correcoes || []).at(-1);
  ok('tabela correções tem autor e hora', Boolean(corr?.autor && corr?.em && corr?.motivo));

  await api('/trafego/avaliar/a1111111-1111-4111-8111-111111111101', {
    method: 'POST', token, body: { resultado: 'aprovado', observacao: 'Conferido no teste' },
  });
  const aval = await api('/trafego/bdos/a1111111-1111-4111-8111-111111111101', { token });
  ok('BDO aprovado com observação', aval.avaliacao?.resultado === 'aprovado' && /teste/.test(aval.avaliacao?.observacao || ''));

  const pdf = await api('/trafego/pdf/a1111111-1111-4111-8111-111111111101', { token, raw: true });
  const pdfBuf = Buffer.from(await pdf.arrayBuffer());
  ok('PDF gerado', pdf.ok && pdfBuf.slice(0, 4).toString() === '%PDF', pdfBuf.slice(0, 8).toString());
  ok('PDF tem saída e ticket', /SA.DA DA GARAGEM/.test(pdfBuf.toString('latin1')) && pdfBuf.toString('latin1').includes('417158'));

  const xls = await api('/trafego/excel?de=2026-12-22&ate=2026-12-22', { token, raw: true });
  const xlsBuf = Buffer.from(await xls.arrayBuffer());
  ok('Excel do período', xls.ok && xlsBuf.slice(0, 2).toString() === 'PK');

  const alvo = 'a1111111-1111-4111-8111-111111111102';
  const corrigir = (campo, valor) => api(`/trafego/corrigir/${alvo}`, { method: 'POST', token, body: { campo, valor, motivo: 'teste' } });
  const kmAntes = depois.calculos.km_total;
  const rKm = await corrigir('chegada.km', '50190');
  ok('correção de km muda o total', rKm.detalhe.calculos.km_total === kmAntes + 10, `${kmAntes} ${rKm.detalhe.calculos.km_total}`);
  const rHora = await corrigir('saida.hora', '07:35');
  ok('hora digitada vira data e hora', rHora.detalhe.payload.saida.hora.trafego === '2026-12-22T07:35:00', rHora.detalhe.payload.saida.hora.trafego);
  const rPeso = await corrigir('viagem1.ticket.peso_saida', '10.900');
  ok('peso corrigido refaz líquido e toneladas', rPeso.detalhe.calculos.toneladas === 7.1 && String(rPeso.detalhe.payload.viagens[0].ticket.originais.peso_saida) === '11000', JSON.stringify(rPeso.detalhe.calculos));
  let recusa = '';
  try { await corrigir('__proto__.x', '1'); } catch (e) { recusa = e.message; }
  ok('campo desconhecido é recusado', /não pode/.test(recusa));

  const colab = await api('/trafego/colaboradores', { token });
  ok('aba colaboradores responde', Array.isArray(colab));
}

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase6 ok');
