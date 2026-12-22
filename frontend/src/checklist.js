import { icone, fotoCaminhao } from './icones.js';

const TRUCKS = new Set(['VCK0D86', 'VBB5G81', 'VBD5E96', 'VBE5G52', 'VCE0E14', 'SCN4B49', 'SCN2I79']);

const BASE = [
  {
    id: 'frente',
    titulo: 'Frente',
    pecas: [
      { id: 'lanternas', rotulo: 'Lanternas e faróis', campo: 'lanternas', icone: 'farol' },
      { id: 'setas', rotulo: 'Setas e pisca-alerta', campo: 'setas', icone: 'setas' },
      { id: 'agua', rotulo: 'Água do radiador', campo: 'agua', icone: 'gota' },
      { id: 'oleo', rotulo: 'Óleo do motor', campo: 'oleo', icone: 'oleo' },
    ],
  },
  {
    id: 'esquerdo',
    titulo: 'Lado esquerdo',
    pecas: [
      { id: 'pneu_de', rotulo: 'Pneu dianteiro esquerdo', pneu: 'dianteiro esquerdo', icone: 'pneu' },
      { id: 'pneu_te', rotulo: 'Pneu traseiro esquerdo', pneu: 'traseiro esquerdo', icone: 'pneu', duplo: true },
      { id: 'lataria_esq', rotulo: 'Lataria esquerda', campo: 'cabine_danificada', invertido: true, icone: 'lataria' },
    ],
  },
  {
    id: 'traseira',
    titulo: 'Traseira',
    pecas: [
      { id: 'stop', rotulo: 'Lanternas stop', campo: 'stop', icone: 'lanterna' },
      { id: 'auxiliares', rotulo: 'Lanternas auxiliares', campo: 'auxiliares', icone: 'lanterna' },
      { id: 'chorume', rotulo: 'Caixa de chorume', campo: 'chorume', icone: 'caixa' },
    ],
  },
  {
    id: 'direito',
    titulo: 'Lado direito',
    pecas: [
      { id: 'pneu_dd', rotulo: 'Pneu dianteiro direito', pneu: 'dianteiro direito', icone: 'pneu' },
      { id: 'pneu_td', rotulo: 'Pneu traseiro direito', pneu: 'traseiro direito', icone: 'pneu', duplo: true },
      { id: 'lataria_dir', rotulo: 'Lataria direita', campo: 'cabine_danificada', invertido: true, icone: 'lataria' },
    ],
  },
  {
    id: 'cabine',
    titulo: 'Cabine',
    pecas: [
      { id: 'extintor', rotulo: 'Extintor', campo: 'extintor', icone: 'extintor' },
      { id: 'triangulo', rotulo: 'Triângulo', campo: 'triangulo', icone: 'triangulo' },
      { id: 'radio', rotulo: 'Rádio', campo: 'radio', icone: 'radio' },
      { id: 'velocimetro', rotulo: 'Velocímetro', campo: 'velocimetro', icone: 'velocimetro' },
      { id: 'cabine', rotulo: 'Cabine limpa', campo: 'cabine_limpa', icone: 'limpo' },
    ],
  },
];

const PNEU_UE = { id: 'pneu_ue', rotulo: 'Pneu do último eixo, esquerdo', pneu: 'último eixo esquerdo', icone: 'pneu', duplo: true };
const PNEU_UD = { id: 'pneu_ud', rotulo: 'Pneu do último eixo, direito', pneu: 'último eixo direito', icone: 'pneu', duplo: true };

export function tipoDaPlaca(placa) {
  const n = String(placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return TRUCKS.has(n) ? 'truck' : 'toco';
}

export function paradasDo(tipo) {
  return BASE.map((parada) => {
    if (tipo !== 'truck') return parada;
    if (parada.id === 'esquerdo') return { ...parada, pecas: [parada.pecas[0], parada.pecas[1], PNEU_UE, parada.pecas[2]] };
    if (parada.id === 'direito') return { ...parada, pecas: [parada.pecas[0], parada.pecas[1], PNEU_UD, parada.pecas[2]] };
    return parada;
  });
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

function garantir(insp) {
  insp.pecas = insp.pecas && typeof insp.pecas === 'object' ? insp.pecas : {};
  insp.paradas = insp.paradas && typeof insp.paradas === 'object' ? insp.paradas : {};
  insp.pneus = insp.pneus && typeof insp.pneus === 'object' ? insp.pneus : {};
  insp.pneu_lado = insp.pneu_lado && typeof insp.pneu_lado === 'object' ? insp.pneu_lado : {};
  insp.defeitos = insp.defeitos && typeof insp.defeitos === 'object' ? insp.defeitos : {};
  return insp;
}

function acharPeca(tipo, id) {
  return paradasDo(tipo).flatMap((p) => p.pecas).find((p) => p.id === id);
}

function posicoesPneu(insp, tipo) {
  return paradasDo(tipo).flatMap((p) => p.pecas).filter((peca) => peca.pneu).flatMap((peca) => {
    const v = insp.pneus?.[peca.id];
    if (v !== 'careca' && v !== 'avariado') return [];
    const lado = insp.pneu_lado?.[peca.id];
    return [`${peca.pneu}${lado ? ` de ${lado}` : ''} (${v})`];
  });
}

export function sincronizarCampos(insp, tipo = 'toco') {
  garantir(insp);
  const ids = paradasDo(tipo).flatMap((p) => p.pecas).filter((p) => p.pneu).map((p) => p.id);
  const valores = ids.map((id) => insp.pneus[id]).filter(Boolean);
  if (valores.length) {
    insp.pneu_careca = valores.includes('careca');
    insp.pneu_avariado = valores.includes('avariado');
    if (valores.length >= ids.length && !valores.includes('careca')) insp.pneu_careca = false;
    if (valores.length >= ids.length && !valores.includes('avariado')) insp.pneu_avariado = false;
    insp.pneu_posicao = posicoesPneu(insp, tipo).join(', ');
  }
  const pecas = insp.pecas;
  for (const parada of paradasDo(tipo)) {
    for (const peca of parada.pecas) {
      if (peca.pneu) continue;
      const est = pecas[peca.id];
      if (!est) continue;
      if (peca.invertido) {
        if (est === 'defeito') insp.cabine_danificada = true;
        else if (pecas.lataria_esq === 'ok' && pecas.lataria_dir === 'ok') insp.cabine_danificada = false;
      } else if (peca.campo === 'cabine_limpa') {
        insp.cabine_limpa = est === 'ok';
      } else {
        insp[peca.campo] = est === 'ok';
      }
    }
  }
  const notas = Object.entries(insp.defeitos)
    .filter(([, d]) => String(d?.obs || '').trim())
    .map(([id, d]) => `${acharPeca(tipo, id)?.rotulo || id}: ${d.obs}`);
  insp.obs_defeito = notas.join(' | ');
  const fotos = Object.values(insp.defeitos).map((d) => d?.foto).filter(Boolean);
  if (fotos[0]) {
    if (String(fotos[0]).startsWith('data:')) insp.foto_data = fotos[0];
    else insp.foto = fotos[0];
  } else {
    insp.foto_data = '';
    if (!Object.keys(insp.defeitos).length) insp.foto = '';
  }
}

export function estadoPeca(insp, peca, saida) {
  if (peca.pneu) {
    const v = insp.pneus?.[peca.id];
    if (v === 'ok') return 'ok';
    if (v === 'careca' || v === 'avariado') return 'defeito';
    const ant = saida?.pneus?.[peca.id];
    if (ant === 'careca' || ant === 'avariado') return 'pendente';
    return '';
  }
  const est = insp.pecas?.[peca.id];
  if (est) return est;
  if (saida) {
    const ant = saida.pecas?.[peca.id];
    if (ant === 'defeito') return 'pendente';
    if (peca.campo && saida[peca.campo] === false) return 'pendente';
    if (peca.invertido && saida.cabine_danificada === true) return 'pendente';
  }
  return '';
}

export function paradaTemDefeito(insp, parada, saida) {
  return parada.pecas.some((p) => estadoPeca(insp, p, saida) === 'defeito');
}

export function aplicarTudoCerto(insp, parada) {
  garantir(insp);
  for (const peca of parada.pecas) {
    if (peca.pneu) {
      const v = insp.pneus[peca.id];
      if (v === 'careca' || v === 'avariado') continue;
      insp.pneus[peca.id] = 'ok';
    } else if (insp.pecas[peca.id] !== 'defeito') {
      insp.pecas[peca.id] = 'ok';
    }
  }
  insp.paradas[parada.id] = agoraLocal();
}

export function desfazerPeca(insp, peca) {
  garantir(insp);
  if (peca.pneu) {
    delete insp.pneus[peca.id];
    delete insp.pneu_lado[peca.id];
  } else {
    delete insp.pecas[peca.id];
  }
  delete insp.defeitos[peca.id];
}

export function contarDefeitos(insp, tipo = 'toco') {
  return paradasDo(tipo).flatMap((p) => p.pecas).filter((peca) => estadoPeca(insp, peca, null) === 'defeito').length;
}

export function defeitosPendentes(insp, tipo = 'toco') {
  return paradasDo(tipo).flatMap((p) => p.pecas).filter((peca) => {
    if (estadoPeca(insp, peca, null) !== 'defeito') return false;
    const d = insp.defeitos?.[peca.id];
    return !d?.foto && !String(d?.obs || '').trim();
  }).map((p) => p.id);
}

export function perguntasOk(insp) {
  const simNao = (v) => v === true || v === false;
  return simNao(insp.abastecido) && simNao(insp.lavado)
    && ['vassouras', 'pas', 'enxadas', 'garfos'].every((k) => insp[k] !== '' && insp[k] != null);
}

export function textoLiberacao(insp, tipo = 'toco') {
  const n = contarDefeitos(insp, tipo);
  if (n === 1) return '1 defeito avisado ao Tráfego';
  return n ? `${n} defeitos avisados ao Tráfego` : 'Caminhão liberado';
}

function forcar2d() {
  const q = new URLSearchParams(location.search);
  return q.get('modo') === '2d' || localStorage.getItem('bdoline_2d') === '1';
}

export function htmlChecklist() {
  return `
    <div class="checklist" id="checklist">
      <p class="parada-titulo" id="parada-titulo">Frente</p>
      <p class="aviso" id="modo-vista">Carregando desenho…</p>
      <div class="vista-caminhao" id="vista-caminhao">
        <canvas id="canvas-3d" hidden></canvas>
        <div id="vista-2d"></div>
      </div>
      <p class="dica-peca">Toque só na peça com defeito.</p>
      <button type="button" class="tudo-certo" id="tudo-certo">Tudo certo aqui</button>
      <div class="pecas-parada" id="pecas-parada"></div>
      <div id="perguntas-extra" hidden></div>
      <div id="painel-defeito" hidden></div>
      <p class="liberacao" id="liberacao" hidden></p>
      <p class="erro" id="aviso-defeito" hidden></p>
    </div>
  `;
}

export async function montarChecklist({
  raiz, insp, saida, soLeitura, onMudou, lerArquivo, placa, onFase, inicio,
}) {
  garantir(insp);
  const tipo = tipoDaPlaca(placa);
  const paradas = paradasDo(tipo);
  raiz.dataset.tipo = tipo;
  let indice = Math.max(0, Math.min(paradas.length - 1, Number(inicio?.indice) || 0));
  let fase = ['paradas', 'perguntas', 'fim'].includes(inicio?.fase) ? inicio.fase : 'paradas';
  let vista = null;
  let modo = '2d';

  const titulo = raiz.querySelector('#parada-titulo');
  const modoEl = raiz.querySelector('#modo-vista');
  const canvas = raiz.querySelector('#canvas-3d');
  const vista2d = raiz.querySelector('#vista-2d');
  const pecasEl = raiz.querySelector('#pecas-parada');
  const extra = raiz.querySelector('#perguntas-extra');
  const painel = raiz.querySelector('#painel-defeito');
  const btnTudo = raiz.querySelector('#tudo-certo');
  const liberacao = raiz.querySelector('#liberacao');

  function estadosAtuais() {
    const mapa = {};
    for (const parada of paradas) {
      for (const peca of parada.pecas) mapa[peca.id] = estadoPeca(insp, peca, saida);
    }
    return mapa;
  }

  function pintarVista(paradaId, destaque) {
    const estados = estadosAtuais();
    if (modo === '3d' && vista) {
      vista.irPara(paradaId);
      vista.pintar(estados, destaque);
    } else {
      vista2d.innerHTML = `<img class="caminhao-2d" src="${fotoCaminhao(tipo, paradaId)}" alt="">`;
    }
  }

  function avisarFase() {
    onFase?.(fase, !painel.hidden, indice);
    window.scrollTo(0, 0);
    document.querySelector('main')?.scrollTo?.(0, 0);
  }

  function desenharPerguntas() {
    fase = 'perguntas';
    titulo.textContent = 'Limpeza e ferramentas';
    pecasEl.innerHTML = '';
    btnTudo.hidden = true;
    painel.hidden = true;
    extra.hidden = false;
    raiz.querySelector('#vista-caminhao').hidden = true;
    modoEl.hidden = true;
    const sn = (id, rotulo) => {
      const val = insp[id];
      return `<div class="linha-sn"><p>${rotulo}</p><div class="sn" data-extra="${id}">
        <button type="button" data-v="1" class="${val === true ? 'marcado' : ''}" ${soLeitura ? 'disabled' : ''}>Sim</button>
        <button type="button" data-v="0" class="${val === false ? 'marcado' : ''}" ${soLeitura ? 'disabled' : ''}>Não</button>
      </div></div>`;
    };
    extra.innerHTML = `
      ${sn('abastecido', 'Abastecido?')}
      ${sn('lavado', 'Lavado?')}
      <h2>Ferramentas no caminhão</h2>
      ${['vassouras', 'pas', 'enxadas', 'garfos'].map((k) => {
        const rot = { vassouras: 'Vassouras', pas: 'Pás', enxadas: 'Enxadas', garfos: 'Garfos' }[k];
        const val = insp[k] === '' || insp[k] == null ? '—' : insp[k];
        return `<div class="qtd"><span>${rot}</span>
          <button type="button" data-q="${k}" data-d="-1" ${soLeitura ? 'disabled' : ''}>−</button>
          <strong>${val}</strong>
          <button type="button" data-q="${k}" data-d="1" ${soLeitura ? 'disabled' : ''}>+</button></div>`;
      }).join('')}
    `;
    extra.querySelectorAll('[data-extra] button').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.parentElement.dataset.extra;
        insp[id] = btn.dataset.v === '1';
        onMudou?.();
        desenharPerguntas();
      };
    });
    extra.querySelectorAll('[data-q]').forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.q;
        const atual = insp[k] === '' || insp[k] == null ? 0 : Number(insp[k]);
        insp[k] = String(Math.max(0, atual + Number(btn.dataset.d)));
        onMudou?.();
        desenharPerguntas();
      };
    });
    avisarFase();
  }

  function desenharFim() {
    fase = 'fim';
    titulo.textContent = 'Inspeção pronta';
    pecasEl.innerHTML = '';
    extra.hidden = true;
    btnTudo.hidden = true;
    painel.hidden = true;
    liberacao.hidden = false;
    liberacao.textContent = textoLiberacao(insp, tipo);
    raiz.querySelector('#vista-caminhao').hidden = false;
    modoEl.hidden = false;
    pintarVista('geral', []);
    avisarFase();
  }

  function desenharParada() {
    fase = 'paradas';
    liberacao.hidden = true;
    extra.hidden = true;
    raiz.querySelector('#vista-caminhao').hidden = false;
    modoEl.hidden = false;
    const parada = paradas[indice];
    titulo.innerHTML = `${parada.titulo}<span class="parada-n">${indice + 1} de ${paradas.length}</span>`;
    const estados = estadosAtuais();
    pecasEl.innerHTML = parada.pecas.map((p) => {
      const est = estados[p.id];
      const marca = est === 'ok' ? 'certo' : est === 'defeito' ? 'defeito' : est === 'pendente' ? 'pendente' : '';
      const lado = p.duplo && insp.pneu_lado?.[p.id] ? `, de ${insp.pneu_lado[p.id]}` : '';
      return `<button type="button" class="peca-btn ${marca}" data-peca="${p.id}" ${soLeitura ? 'disabled' : ''}>${icone(p.icone)}<span>${p.rotulo}${lado}</span></button>`;
    }).join('');
    pecasEl.querySelectorAll('[data-peca]').forEach((btn) => {
      btn.onclick = () => tocarPeca(btn.dataset.peca);
    });
    const temDefeito = paradaTemDefeito(insp, parada, null);
    btnTudo.hidden = Boolean(soLeitura);
    btnTudo.textContent = temDefeito ? 'O resto está certo' : 'Tudo certo aqui';
    pintarVista(parada.id, parada.pecas.map((p) => p.id));
    avisarFase();
  }

  function abrirDefeito(peca, tipoPneu) {
    const reg = insp.defeitos[peca.id] || { obs: '', foto: '' };
    insp.defeitos[peca.id] = reg;
    painel.hidden = false;
    const lado = peca.duplo && insp.pneu_lado[peca.id] ? `, de ${insp.pneu_lado[peca.id]}` : '';
    painel.innerHTML = `
      <p class="painel-titulo">${icone(peca.icone)} ${peca.rotulo}${lado}${tipoPneu ? `, ${tipoPneu}` : ''}</p>
      <label>O que aconteceu?<input id="obs-peca" value="${String(reg.obs || '').replace(/"/g, '&quot;')}"></label>
      <label class="btn-foto">${icone('camera')}<span id="foto-peca-texto">${reg.foto ? 'Foto guardada. Tirar outra' : 'Tirar foto da peça'}</span><input id="foto-peca" type="file" accept="image/*" capture="environment"></label>
      <div class="painel-acoes">
        <button type="button" id="ok-defeito">Guardar</button>
        <button type="button" class="secundario" id="desfazer-defeito">Desfazer</button>
      </div>
    `;
    avisarFase();
    painel.querySelector('#obs-peca')?.addEventListener('input', () => {
      reg.obs = painel.querySelector('#obs-peca').value;
      sincronizarCampos(insp, tipo);
      onMudou?.();
    });
    painel.querySelector('#foto-peca').onchange = async (ev) => {
      const file = ev.target.files?.[0];
      if (!file || !lerArquivo) return;
      reg.foto = await lerArquivo(file);
      const txt = painel.querySelector('#foto-peca-texto');
      if (txt) txt.textContent = 'Foto guardada. Tirar outra';
      sincronizarCampos(insp, tipo);
      onMudou?.();
    };
    painel.querySelector('#ok-defeito').onclick = () => {
      reg.obs = painel.querySelector('#obs-peca').value.trim();
      painel.hidden = true;
      sincronizarCampos(insp, tipo);
      onMudou?.();
      desenharParada();
    };
    painel.querySelector('#desfazer-defeito').onclick = () => {
      desfazerPeca(insp, peca);
      painel.hidden = true;
      sincronizarCampos(insp, tipo);
      onMudou?.();
      desenharParada();
    };
  }

  function escolherLado(peca, tipoPneu) {
    painel.hidden = false;
    painel.innerHTML = `
      <p class="painel-titulo">${peca.rotulo}, ${tipoPneu}</p>
      <p>De dentro ou de fora?</p>
      <div class="painel-acoes">
        <button type="button" id="lado-fora">De fora</button>
        <button type="button" id="lado-dentro">De dentro</button>
      </div>
    `;
    avisarFase();
    const seguir = (lado) => {
      insp.pneu_lado[peca.id] = lado;
      sincronizarCampos(insp, tipo);
      abrirDefeito(peca, tipoPneu);
      desenharParada();
    };
    painel.querySelector('#lado-fora').onclick = () => seguir('fora');
    painel.querySelector('#lado-dentro').onclick = () => seguir('dentro');
  }

  function marcarDefeitoPneu(peca, tipoPneu) {
    insp.pneus[peca.id] = tipoPneu;
    if (!insp.defeitos[peca.id]) insp.defeitos[peca.id] = { obs: '', foto: '' };
    sincronizarCampos(insp, tipo);
    if (peca.duplo) escolherLado(peca, tipoPneu);
    else abrirDefeito(peca, tipoPneu);
    desenharParada();
  }

  function tocarPeca(pecaId) {
    if (soLeitura || fase !== 'paradas') return;
    const peca = acharPeca(tipo, pecaId);
    if (!peca) return;
    if (estadoPeca(insp, peca, null) === 'defeito') {
      desfazerPeca(insp, peca);
      painel.hidden = true;
      sincronizarCampos(insp, tipo);
      onMudou?.();
      desenharParada();
      return;
    }
    if (peca.pneu) {
      painel.hidden = false;
      painel.innerHTML = `
        <p class="painel-titulo">${icone(peca.icone)} ${peca.rotulo}</p>
        <button type="button" id="pneu-ok">Pneu certo</button>
        <div class="painel-acoes">
          <button type="button" class="perigo" id="pneu-careca">Careca</button>
          <button type="button" class="perigo" id="pneu-avariado">Avariado</button>
        </div>
      `;
      avisarFase();
      painel.querySelector('#pneu-ok').onclick = () => {
        painel.hidden = true;
        insp.pneus[peca.id] = 'ok';
        delete insp.pneu_lado[peca.id];
        delete insp.defeitos[peca.id];
        sincronizarCampos(insp, tipo);
        onMudou?.();
        desenharParada();
      };
      painel.querySelector('#pneu-careca').onclick = () => marcarDefeitoPneu(peca, 'careca');
      painel.querySelector('#pneu-avariado').onclick = () => marcarDefeitoPneu(peca, 'avariado');
      return;
    }
    insp.pecas[peca.id] = 'defeito';
    if (!insp.defeitos[peca.id]) insp.defeitos[peca.id] = { obs: '', foto: '' };
    sincronizarCampos(insp, tipo);
    abrirDefeito(peca);
    desenharParada();
  }

  btnTudo.onclick = () => {
    if (soLeitura || fase !== 'paradas') return;
    const parada = paradas[indice];
    aplicarTudoCerto(insp, parada);
    sincronizarCampos(insp, tipo);
    painel.hidden = true;
    onMudou?.();
    if (indice < paradas.length - 1) {
      indice += 1;
      desenharParada();
    } else {
      desenharPerguntas();
    }
  };

  async function tentar3d() {
    if (forcar2d()) return false;
    try {
      const mod = await import('./checklist3d.js');
      if (!mod.webglDisponivel()) return false;
      canvas.hidden = false;
      vista2d.hidden = true;
      vista = mod.criarVista3d(canvas, {
        tipo,
        onPeca: (nome) => tocarPeca(nome),
        onLento: () => cair2d(''),
      });
      modo = '3d';
      modoEl.textContent = tipo === 'truck' ? 'Truck. Gire com o dedo' : 'Toco. Gire com o dedo';
      return true;
    } catch {
      return false;
    }
  }

  function cair2d(msg) {
    modo = '2d';
    if (vista) {
      vista.destruir();
      vista = null;
    }
    canvas.hidden = true;
    vista2d.hidden = false;
    modoEl.textContent = msg || '';
    if (fase === 'fim') desenharFim();
    else if (fase === 'perguntas') desenharPerguntas();
    else desenharParada();
  }

  function desenharInicio() {
    if (fase === 'fim') desenharFim();
    else if (fase === 'perguntas') desenharPerguntas();
    else desenharParada();
  }

  const ok3d = await tentar3d();
  if (!ok3d) cair2d('');
  else desenharInicio();

  return {
    destruir() { vista?.destruir(); },
    tipo,
    avancar() {
      if (fase === 'paradas') {
        const parada = paradas[indice];
        const estados = estadosAtuais();
        const falta = parada.pecas.some((p) => !estados[p.id] || estados[p.id] === 'pendente');
        if (falta) return false;
        insp.paradas[parada.id] = insp.paradas[parada.id] || agoraLocal();
        if (indice < paradas.length - 1) {
          indice += 1;
          desenharParada();
          return 'parada';
        }
        desenharPerguntas();
        return 'parada';
      }
      if (fase === 'perguntas') {
        if (!perguntasOk(insp)) return false;
        sincronizarCampos(insp, tipo);
        desenharFim();
        return 'parada';
      }
      sincronizarCampos(insp, tipo);
      return true;
    },
    completo() {
      sincronizarCampos(insp, tipo);
      const pecasOk = paradas.every((parada) => parada.pecas.every((p) => {
        const e = estadoPeca(insp, p, null);
        return e === 'ok' || e === 'defeito';
      }));
      return pecasOk && perguntasOk(insp);
    },
  };
}

export function inspecaoTemDefeitoCampos(insp = {}) {
  if (insp.cabine_danificada === true || insp.cabine_limpa === false) return true;
  if (insp.pneu_careca === true || insp.pneu_avariado === true) return true;
  return ['lanternas', 'auxiliares', 'setas', 'stop', 'agua', 'oleo', 'extintor', 'triangulo', 'radio', 'chorume', 'velocimetro']
    .some((k) => insp[k] === false);
}
