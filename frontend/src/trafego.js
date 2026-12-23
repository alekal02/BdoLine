import { formatarDataBr, formatarHoraBr } from './agora.js';
import { filtrarTrafego } from './busca.js';

const API_ROOT = (() => {
  let base = String(import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(base) && /\/api$/i.test(base)) base = base.slice(0, -4);
  return base;
})();

let aba = 'bdos';
let filtros = { de: '', ate: '', turno: '', placa: '', rota: '' };
let relogio = null;
let buscaTrafego = '';
let soMotoristasTrafego = true;
let bdoAberto = '';

function token() {
  return localStorage.getItem('bdoline_token') || '';
}

function esc(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hojeBrt() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function originalDe(v) {
  if (v && typeof v === 'object' && 'motorista' in v) return v.motorista ?? '';
  if (v && typeof v === 'object' && 'valor_motorista' in v) return v.valor_motorista ?? '';
  return v ?? '';
}

function rastreioDe(v) {
  if (v && typeof v === 'object') return v.rastreio ?? '';
  return '';
}

function mostra(v, tipo) {
  if (v === null || v === undefined || v === '') return 'sem dado';
  if (tipo === 'hora') return formatarHoraBr(v) || String(v);
  return String(v);
}

async function api(caminho, opcoes = {}) {
  const res = await fetch(`${API_ROOT}${caminho}`, {
    ...opcoes,
    headers: {
      'Content-Type': 'application/json',
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...(opcoes.headers || {}),
    },
    body: opcoes.body ? JSON.stringify(opcoes.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.erro || 'Falha na API.');
  return data;
}

async function baixar(caminho, nome) {
  const res = await fetch(`${API_ROOT}${caminho}`, {
    headers: token() ? { Authorization: `Bearer ${token()}` } : {},
  });
  if (!res.ok) throw new Error('Falha ao exportar.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

async function urlFoto(caminho) {
  if (!caminho) return '';
  if (String(caminho).startsWith('data:')) return caminho;
  try {
    const res = await fetch(`${API_ROOT}${caminho}`, {
      headers: token() ? { Authorization: `Bearer ${token()}` } : {},
    });
    if (!res.ok) return '';
    return URL.createObjectURL(await res.blob());
  } catch {
    return '';
  }
}

function barra(app, titulo, sair) {
  app.innerHTML = '';
  return `<header><div class="tit"><strong>${esc(titulo)}</strong></div><div class="dir"><button type="button" id="sair">Sair</button></div></header>`;
}

function ligarSair(app, sair) {
  app.querySelector('#sair')?.addEventListener('click', () => sair(true));
}

function qsFiltro() {
  const p = new URLSearchParams();
  if (filtros.de) p.set('de', filtros.de);
  if (filtros.ate) p.set('ate', filtros.ate);
  if (filtros.turno) p.set('turno', filtros.turno);
  if (filtros.placa) p.set('placa', filtros.placa);
  if (filtros.rota) p.set('rota', filtros.rota);
  return p.toString();
}

const TURNOS = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };
const COR = { vermelho: 'Divergente', amarelo: 'Conferir', verde: 'Dados conferem' };

function numero(v, casas = 0) {
  return v == null || v === '' ? 'sem dado' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

function linhaCampo(rotulo, campo, tipo, chave, divergentes, original) {
  const corrigido = original !== undefined ? campo : (campo && typeof campo === 'object' ? campo.trafego : '');
  const mot = original !== undefined ? original : originalDe(campo);
  const motivo = divergentes.get(chave);
  return `<tr class="${motivo ? 'diverge' : ''}" data-linha="${esc(chave)}">
    <th scope="row">${esc(rotulo)}${motivo ? `<small>${esc(motivo)}</small>` : ''}</th>
    <td>${rastreioDe(campo) === '' ? '' : esc(mostra(rastreioDe(campo), tipo))}</td>
    <td>${esc(mostra(mot, tipo))}</td>
    <td>${corrigido ? `<b>${esc(mostra(corrigido, tipo))}</b>` : ''}</td>
    <td><button type="button" class="link corrige" data-campo="${esc(chave)}" data-tipo="${esc(tipo)}">Corrigir</button></td>
  </tr>`;
}

function defeitosHtml(insp = {}, nome) {
  const itens = [];
  const mapa = [
    ['lanternas', 'lanternas e faróis'], ['auxiliares', 'auxiliares'], ['setas', 'setas'], ['stop', 'stop'],
    ['agua', 'água'], ['oleo', 'óleo'], ['extintor', 'extintor'], ['triangulo', 'triângulo'],
    ['radio', 'rádio'], ['chorume', 'chorume'], ['velocimetro', 'velocímetro'],
  ];
  for (const [k, rot] of mapa) if (insp[k] === false) itens.push(`${rot} com defeito`);
  if (insp.cabine_limpa === false) itens.push('cabine suja');
  if (insp.cabine_danificada === true) itens.push('cabine danificada');
  if (insp.pneu_careca) itens.push(`pneu careca ${insp.pneu_posicao || ''}`.trim());
  if (insp.pneu_avariado) itens.push(`pneu avariado ${insp.pneu_posicao || ''}`.trim());
  for (const [peca, reg] of Object.entries(insp.defeitos || {})) {
    if (reg) itens.push(`${peca}${reg.obs ? `: ${reg.obs}` : ''}`);
  }
  if (!itens.length) return `<p class="aviso">${esc(nome)}: sem defeito.</p>`;
  return `<p><b>${esc(nome)}</b></p><ul>${itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
}

export async function desenharPainelTrafego(app, { sair }) {
  clearInterval(relogio);
  document.body.classList.remove('motorista');
  document.body.classList.add('trafego');
  if (bdoAberto) return desenharBdo(app, { sair });
  if (aba === 'colaboradores') return desenharColaboradores(app, { sair });
  if (!filtros.de) filtros.de = hojeBrt();
  if (!filtros.ate) filtros.ate = filtros.de;
  let dados = { itens: [] };
  try { dados = await api(`/api/trafego/bdos?${qsFiltro()}`); } catch (e) { dados = { itens: [], erro: e.message }; }
  const umDia = filtros.de === filtros.ate;
  app.innerHTML = `
    ${barra(app, 'Tráfego', sair)}
    ${htmlAbas()}
    <main class="painel-trafego">
      <div class="topo-lista">
        <h1>BDOs ${umDia ? `de ${esc(formatarDataBr(filtros.de))}` : `de ${esc(formatarDataBr(filtros.de))} a ${esc(formatarDataBr(filtros.ate))}`}</h1>
        <p id="resumo-dia">${htmlResumo(dados.itens)}</p>
      </div>
      <form class="filtros-trafego" id="form-filtro">
        <label>De<input id="f-de" type="date" value="${esc(filtros.de)}"></label>
        <label>Até<input id="f-ate" type="date" value="${esc(filtros.ate)}"></label>
        <label>Turno
          <select id="f-turno">
            <option value="">Todos</option>
            ${Object.entries(TURNOS).map(([k, r]) => `<option value="${k}" ${filtros.turno === k ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </label>
        <label>Placa<input id="f-placa" value="${esc(filtros.placa)}"></label>
        <label>Rota<input id="f-rota" value="${esc(filtros.rota)}"></label>
        <button type="submit" id="filtrar">Filtrar</button>
        <button type="button" id="excel" class="secundario">Baixar Excel</button>
      </form>
      <p class="erro" id="erro">${esc(dados.erro || '')}</p>
      <div class="tabela-wrap">
        <table class="tabela-bdos">
          <thead><tr>
            <th>Verificação</th>${umDia ? '' : '<th>Data</th>'}<th>Placa</th><th>Rota</th><th>Motorista</th><th>Turno</th><th>Etapa</th>
            <th class="num">Viagens</th><th class="num">Toneladas</th><th class="num">Km</th><th>Avaliação</th>
          </tr></thead>
          <tbody id="linhas-bdos">${htmlLinhas(dados.itens, umDia)}</tbody>
        </table>
      </div>
    </main>
  `;
  ligarSair(app, sair);
  ligarAbas(app, { sair });
  app.querySelector('#form-filtro').onsubmit = (ev) => {
    ev.preventDefault();
    filtros.de = app.querySelector('#f-de').value || hojeBrt();
    filtros.ate = app.querySelector('#f-ate').value || filtros.de;
    if (filtros.ate < filtros.de) filtros.ate = filtros.de;
    filtros.turno = app.querySelector('#f-turno').value;
    filtros.placa = app.querySelector('#f-placa').value.trim();
    filtros.rota = app.querySelector('#f-rota').value.trim();
    desenharPainelTrafego(app, { sair });
  };
  app.querySelector('#excel').onclick = async () => {
    try { await baixar(`/api/trafego/excel?${qsFiltro()}`, `bdos-${filtros.de}-a-${filtros.ate}.xlsx`); }
    catch (e) { app.querySelector('#erro').textContent = e.message; }
  };
  const corpo = app.querySelector('#linhas-bdos');
  const abrir = (alvo) => {
    const id = alvo.closest('[data-id]')?.dataset.id;
    if (!id) return;
    bdoAberto = id;
    desenharPainelTrafego(app, { sair });
  };
  corpo.onclick = (ev) => abrir(ev.target);
  corpo.onkeydown = (ev) => { if (ev.key === 'Enter') abrir(ev.target); };
  // Atualiza só as linhas, para não apagar um filtro que está sendo digitado.
  relogio = setInterval(async () => {
    if (!corpo.isConnected) { clearInterval(relogio); return; }
    if (document.hidden) return;
    try {
      const novo = await api(`/api/trafego/bdos?${qsFiltro()}`);
      if (!corpo.isConnected) return;
      corpo.innerHTML = htmlLinhas(novo.itens, umDia);
      app.querySelector('#resumo-dia').innerHTML = htmlResumo(novo.itens);
    } catch { /* tenta de novo no próximo minuto */ }
  }, 60000);
}

function htmlAbas() {
  return `<nav class="abas-trafego">
    <button type="button" id="aba-bdos" class="${aba === 'bdos' ? 'marcado' : ''}">BDOs</button>
    <button type="button" id="aba-colab" class="${aba === 'colaboradores' ? 'marcado' : ''}">Colaboradores</button>
  </nav>`;
}

function ligarAbas(app, { sair }) {
  const ir = (qual) => { aba = qual; bdoAberto = ''; desenharPainelTrafego(app, { sair }); };
  app.querySelector('#aba-bdos').onclick = () => ir('bdos');
  app.querySelector('#aba-colab').onclick = () => ir('colaboradores');
}

function htmlResumo(itens = []) {
  const cont = (c) => itens.filter((b) => b.cor === c).length;
  const t = itens.reduce((s, b) => s + (Number(b.toneladas) || 0), 0);
  const v = itens.reduce((s, b) => s + (Number(b.viagens) || 0), 0);
  return `<b>${itens.length}</b> BDOs, <b class="cor-vermelho">${cont('vermelho')}</b> com divergência, <b>${cont('amarelo')}</b> para conferir. <b>${v}</b> viagens e <b>${numero(t, 2)}</b> t.`;
}

function htmlLinhas(itens = [], umDia = true) {
  return itens.map((b) => `
    <tr data-id="${esc(b.id)}" tabindex="0">
      <td><span class="bolha ${esc(b.cor)}">${esc(COR[b.cor] || 'Sem dado')}</span></td>
      ${umDia ? '' : `<td>${esc(formatarDataBr(b.data).slice(0, 5))}</td>`}
      <td><b>${esc(b.placa)}</b></td>
      <td><span class="placa-rota">${esc(b.rota || b.roteiro || '?')}</span></td>
      <td>${esc(b.motorista)}</td>
      <td>${esc(TURNOS[b.turno] || b.turno)}</td>
      <td>${esc(b.etapa)}</td>
      <td class="num">${esc(b.viagens)}</td>
      <td class="num">${numero(b.toneladas, 2)}</td>
      <td class="num">${numero(b.km)}</td>
      <td>${b.avaliacao ? esc(b.avaliacao === 'aprovado' ? 'Aprovado' : 'Reprovado') : 'Pendente'}</td>
    </tr>
  `).join('') || `<tr><td colspan="${umDia ? 10 : 11}" class="vazio">Nenhum BDO neste filtro. Mude a data ou limpe a placa e a rota.</td></tr>`;
}

async function desenharBdo(app, { sair }) {
  let det;
  try { det = await api(`/api/trafego/bdos/${bdoAberto}`); }
  catch {
    bdoAberto = '';
    return desenharPainelTrafego(app, { sair });
  }
  const p = det.payload || {};
  const div = new Map((det.divergencias || []).map((d) => [d.campo, d.motivo]));
  const l = (...a) => linhaCampo(a[0], a[1], a[2], a[3], div, a[4]);
  const grupo = (t) => `<tr class="grupo"><th colspan="5" scope="colgroup">${t}</th></tr>`;
  const t = (v, chave) => (v.ticket?.originais && chave in v.ticket.originais ? [v.ticket[chave], v.ticket.originais[chave]] : ['', v.ticket?.[chave] ?? '']);
  const linhaTicket = (rot, v, i, chave) => l(rot, t(v, chave)[0], 'num', `viagem${i + 1}.ticket.${chave}`, t(v, chave)[1]);
  const defeitos = [p.inspecao_saida, p.inspecao_chegada].flatMap((insp, k) => Object.entries(insp?.defeitos || {}).filter(([, r]) => r?.foto).map(([peca, r]) => [`${k ? 'Chegada' : 'Saída'}: ${peca}`, r.foto]));
  app.innerHTML = `
    ${barra(app, 'Tráfego', sair)}
    ${htmlAbas()}
    <main class="painel-trafego">
      <button type="button" id="voltar" class="link">Voltar para a lista</button>
      <div class="topo-bdo">
        <span class="placa-rota">${esc(p.rota_mapa || det.roteiro || '?')}</span>
        <div><h1>${esc(det.placa)}, ${esc(det.motorista)}</h1>
        <p class="aviso">${esc(formatarDataBr(det.data))}, turno da ${esc((TURNOS[det.turno] || det.turno || '').toLowerCase())}. ${esc(det.etapa)}.</p></div>
        <span class="bolha ${esc(det.cor)}">${esc(COR[det.cor] || 'Sem dado')}</span>
        <button type="button" id="pdf" class="secundario">Baixar PDF</button>
      </div>
      <div class="colunas-bdo">
        <section>
          <table class="tabela-bdos tabela-campos">
            <thead><tr><th>Campo</th><th>Rastreador</th><th>Motorista</th><th>Tráfego</th><th></th></tr></thead>
            <tbody>
              ${grupo('Saída da garagem')}
              ${l('Horário', p.saida?.hora, 'hora', 'saida.hora')}${l('Km', p.saida?.km, 'km', 'saida.km')}${l('Horímetro', p.saida?.horimetro, 'num', 'saida.horimetro')}
              ${(p.viagens || []).map((v, i) => `
                ${grupo(`${i + 1}ª viagem, rota ${esc(v.rota_mapa || 'sem dado')}`)}
                ${l('Chegada no setor', v.setor?.chegada_hora, 'hora', `viagem${i + 1}.setor.chegada_hora`)}
                ${l('Saída do setor', v.setor?.saida_hora, 'hora', `viagem${i + 1}.setor.saida_hora`)}
                ${l('Chegada no aterro', v.aterro?.chegada_hora, 'hora', `viagem${i + 1}.aterro.chegada_hora`)}
                ${l('Saída do aterro', v.aterro?.saida_hora, 'hora', `viagem${i + 1}.aterro.saida_hora`)}
                ${linhaTicket('Número do ticket', v, i, 'numero')}${linhaTicket('Peso de entrada', v, i, 'peso_entrada')}${linhaTicket('Peso de saída', v, i, 'peso_saida')}
              `).join('')}
              ${grupo('Almoço')}
              ${l('Início', p.almoco?.inicio, 'hora', 'almoco.inicio')}${l('Término', p.almoco?.termino, 'hora', 'almoco.termino')}
              ${grupo('Chegada na garagem')}
              ${l('Horário', p.chegada?.hora, 'hora', 'chegada.hora')}${l('Km', p.chegada?.km, 'km', 'chegada.km')}${l('Horímetro', p.chegada?.horimetro, 'num', 'chegada.horimetro')}
            </tbody>
          </table>
        </section>
        <aside>
          <dl class="totais">
            <div><dt>Km</dt><dd>${numero(det.calculos?.km_total)}</dd></div>
            <div><dt>Viagens</dt><dd>${esc(det.calculos?.viagens ?? 0)}</dd></div>
            <div><dt>Toneladas</dt><dd>${numero(det.calculos?.toneladas, 2)}</dd></div>
          </dl>
          <section class="avaliar">
            <h2>${det.avaliacao ? `${det.avaliacao.resultado === 'aprovado' ? 'Aprovado' : 'Reprovado'} por ${esc(det.avaliacao.autor)}` : 'Aprovar este BDO?'}</h2>
            <label>Observação<textarea id="obs-aval" rows="2">${esc(det.avaliacao?.observacao || '')}</textarea></label>
            <p class="erro" id="erro-aval"></p>
            <div class="sn"><button type="button" id="aprovar">Aprovar</button><button type="button" id="reprovar">Reprovar</button></div>
          </section>
          ${(det.alertas || []).length ? `<section class="alertas"><h2>Alertas</h2><ul>${det.alertas.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></section>` : ''}
          <section><h2>Tickets</h2>
            ${(p.viagens || []).map((v, i) => `<figure>${v.ticket?.foto ? `<a target="_blank" rel="noopener"><img class="foto" data-foto="${esc(v.ticket.foto)}" alt="Ticket da ${i + 1}ª viagem"></a>` : ''}
              <figcaption>${i + 1}ª viagem, ticket ${esc(v.ticket?.numero || 'sem número')}, ${numero(String(v.ticket?.peso_liquido ?? '').replace(/\./g, ''))} kg${v.ticket?.foto ? '' : '. Sem foto.'}</figcaption></figure>`).join('') || '<p class="aviso">Nenhuma viagem.</p>'}
          </section>
          <section><h2>Checklist</h2>
            ${defeitosHtml(p.inspecao_saida, 'Saída')}${defeitosHtml(p.inspecao_chegada, 'Chegada')}
            ${defeitos.map(([rot, foto]) => `<figure><a target="_blank" rel="noopener"><img class="foto" data-foto="${esc(foto)}" alt="${esc(rot)}"></a><figcaption>${esc(rot)}</figcaption></figure>`).join('')}
          </section>
          <section><h2>Assinatura do motorista</h2>
            ${p.assinatura_motorista ? `<img class="foto assinatura" data-foto="${esc(p.assinatura_motorista)}" alt="Assinatura do motorista">` : '<p class="aviso">Sem assinatura.</p>'}
          </section>
          ${(det.correcoes || []).length ? `<section><h2>Correções feitas</h2><ul class="historico">${det.correcoes.map((c) => `<li><b>${esc(c.rotulo)}</b>: de ${esc(c.antigo_txt)} para ${esc(c.novo_txt)}. ${esc(c.motivo)}<small>${esc(c.autor)}, ${esc(formatarDataBr(c.em))} às ${esc(formatarHoraBr(c.em))}</small></li>`).join('')}</ul></section>` : ''}
        </aside>
      </div>
    </main>
  `;
  ligarSair(app, sair);
  ligarAbas(app, { sair });
  app.querySelector('#voltar').onclick = () => { bdoAberto = ''; desenharPainelTrafego(app, { sair }); };
  app.querySelector('#pdf').onclick = async () => {
    try { await baixar(`/api/trafego/pdf/${det.id}`, `bdo-${det.placa}-${det.data}.pdf`); }
    catch (e) { app.querySelector('#erro-aval').textContent = e.message; }
  };
  app.querySelectorAll('.corrige').forEach((btn) => {
    btn.onclick = () => {
      app.querySelector('#linha-corrigir')?.remove();
      const linha = btn.closest('tr');
      linha.insertAdjacentHTML('afterend', `<tr id="linha-corrigir"><td colspan="5"><form>
        <label>Valor certo<input id="valor-novo" ${btn.dataset.tipo === 'hora' ? 'type="time"' : 'inputmode="decimal"'} required></label>
        <label>Motivo<input id="motivo-cor" required></label>
        <button type="submit" id="salvar-cor">Gravar correção</button>
        <button type="button" class="secundario" id="cancelar-cor">Cancelar</button>
        <p class="erro" id="erro-cor"></p></form></td></tr>`);
      const caixa = app.querySelector('#linha-corrigir');
      caixa.querySelector('#valor-novo').focus();
      caixa.querySelector('#cancelar-cor').onclick = () => caixa.remove();
      caixa.querySelector('form').onsubmit = async (ev) => {
        ev.preventDefault();
        const y = window.scrollY;
        try {
          await api(`/api/trafego/corrigir/${det.id}`, {
            method: 'POST',
            body: { campo: btn.dataset.campo, valor: caixa.querySelector('#valor-novo').value, motivo: caixa.querySelector('#motivo-cor').value },
          });
          await desenharBdo(app, { sair });
          window.scrollTo(0, y);
        } catch (e) {
          caixa.querySelector('#erro-cor').textContent = e.message;
        }
      };
    };
  });
  const avaliar = async (resultado) => {
    try {
      await api(`/api/trafego/avaliar/${det.id}`, { method: 'POST', body: { resultado, observacao: app.querySelector('#obs-aval').value } });
      desenharBdo(app, { sair });
    } catch (e) {
      app.querySelector('#erro-aval').textContent = e.message;
    }
  };
  app.querySelector('#aprovar').onclick = () => avaliar('aprovado');
  app.querySelector('#reprovar').onclick = () => {
    if (!app.querySelector('#obs-aval').value.trim()) {
      app.querySelector('#erro-aval').textContent = 'Escreva na observação o motivo da reprovação.';
      return;
    }
    avaliar('reprovado');
  };
  app.querySelector(det.avaliacao?.resultado === 'aprovado' ? '#aprovar' : (det.avaliacao ? '#reprovar' : '#nada'))?.classList.add('marcado');
  for (const img of app.querySelectorAll('img[data-foto]')) {
    const src = await urlFoto(img.dataset.foto);
    if (src) {
      img.src = src;
      if (img.parentElement.tagName === 'A') img.parentElement.href = src;
    }
  }
}

async function desenharColaboradores(app, { sair }) {
  let status = { colaboradores_ativos: 0, ultima: null };
  let lista = [];
  try { status = await api('/api/colaboradores/status'); } catch { /* offline */ }
  try { lista = await api('/api/trafego/colaboradores'); } catch { lista = []; }
  const visiveis = filtrarTrafego(lista, buscaTrafego, soMotoristasTrafego);
  app.innerHTML = `
    ${barra(app, 'Tráfego', sair)}
    ${htmlAbas()}
    <main class="painel-trafego">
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
  `;
  ligarSair(app, sair);
  ligarAbas(app, { sair });
  app.querySelector('#busca-trafego')?.addEventListener('input', (ev) => {
    buscaTrafego = ev.target.value;
    clearTimeout(relogio);
    relogio = setTimeout(async () => {
      await desenharColaboradores(app, { sair });
      const campo = app.querySelector('#busca-trafego');
      campo?.focus();
      campo?.setSelectionRange(campo.value.length, campo.value.length);
    }, 350);
  });
  app.querySelector('#so-mot')?.addEventListener('change', (ev) => {
    soMotoristasTrafego = ev.target.checked;
    desenharColaboradores(app, { sair });
  });
  app.querySelector('#atualizar').onclick = async () => {
    try {
      await api('/api/colaboradores/atualizar', { method: 'POST', body: {} });
      desenharColaboradores(app, { sair });
    } catch (e) {
      app.querySelector('#erro').textContent = e.message;
    }
  };
  app.querySelectorAll('[data-lib]').forEach((btn) => {
    btn.onclick = async () => {
      const campo = app.querySelector(`[data-mat="${btn.dataset.lib}"]`);
      try {
        await api(`/api/trafego/liberar/${btn.dataset.lib}`, { method: 'POST', body: { matricula: campo?.value || '' } });
        desenharColaboradores(app, { sair });
      } catch (e) {
        app.querySelector('#erro').textContent = e.message;
      }
    };
  });
  app.querySelectorAll('[data-pin]').forEach((btn) => {
    btn.onclick = async () => {
      await api(`/api/trafego/redefinir-pin/${btn.dataset.pin}`, { method: 'POST', body: {} });
      desenharColaboradores(app, { sair });
    };
  });
}
