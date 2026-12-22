const PARADAS = [
  {
    id: 'frente',
    titulo: 'Frente',
    pecas: [
      { id: 'lanternas', rotulo: 'Lanternas e faróis', campo: 'lanternas' },
      { id: 'setas', rotulo: 'Setas e pisca-alerta', campo: 'setas' },
      { id: 'agua', rotulo: 'Água do radiador', campo: 'agua' },
      { id: 'oleo', rotulo: 'Óleo do motor', campo: 'oleo' },
    ],
  },
  {
    id: 'esquerdo',
    titulo: 'Lado esquerdo',
    pecas: [
      { id: 'pneu_de', rotulo: 'Pneu dianteiro esquerdo', pneu: 'dianteiro esquerdo' },
      { id: 'pneu_te', rotulo: 'Pneu traseiro esquerdo', pneu: 'traseiro esquerdo' },
      { id: 'lataria_esq', rotulo: 'Lataria esquerda', campo: 'cabine_danificada', invertido: true },
    ],
  },
  {
    id: 'traseira',
    titulo: 'Traseira',
    pecas: [
      { id: 'stop', rotulo: 'Lanternas stop', campo: 'stop' },
      { id: 'auxiliares', rotulo: 'Lanternas auxiliares', campo: 'auxiliares' },
      { id: 'chorume', rotulo: 'Caixa de chorume', campo: 'chorume' },
    ],
  },
  {
    id: 'direito',
    titulo: 'Lado direito',
    pecas: [
      { id: 'pneu_dd', rotulo: 'Pneu dianteiro direito', pneu: 'dianteiro direito' },
      { id: 'pneu_td', rotulo: 'Pneu traseiro direito', pneu: 'traseiro direito' },
      { id: 'lataria_dir', rotulo: 'Lataria direita', campo: 'cabine_danificada', invertido: true },
    ],
  },
  {
    id: 'cabine',
    titulo: 'Cabine',
    pecas: [
      { id: 'extintor', rotulo: 'Extintor', campo: 'extintor' },
      { id: 'triangulo', rotulo: 'Triângulo', campo: 'triangulo' },
      { id: 'radio', rotulo: 'Rádio', campo: 'radio' },
      { id: 'velocimetro', rotulo: 'Velocímetro', campo: 'velocimetro' },
      { id: 'cabine', rotulo: 'Cabine limpa', campo: 'cabine_limpa' },
      { id: 'abastecido', rotulo: 'Abastecido', campo: 'abastecido' },
      { id: 'lavado', rotulo: 'Lavado', campo: 'lavado' },
    ],
    ferramentas: true,
  },
];

const ROTULO_PNEU = {
  pneu_de: 'dianteiro esquerdo',
  pneu_te: 'traseiro esquerdo',
  pneu_dd: 'dianteiro direito',
  pneu_td: 'traseiro direito',
};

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
  return insp;
}

function posicoesPneu(insp) {
  return Object.entries(insp.pneus || {})
    .filter(([, v]) => v === 'careca' || v === 'avariado')
    .map(([k]) => ROTULO_PNEU[k] || k);
}

function sincronizarCampos(insp) {
  const pneus = Object.values(insp.pneus || {});
  const marcados = Object.keys(insp.pneus || {}).length;
  if (marcados) {
    insp.pneu_careca = pneus.includes('careca') ? true : (pneus.every((v) => v === 'ok' || v === 'avariado') && pneus.length >= 4 ? false : insp.pneu_careca);
    insp.pneu_avariado = pneus.includes('avariado') ? true : (pneus.every((v) => v === 'ok' || v === 'careca') && pneus.length >= 4 ? false : insp.pneu_avariado);
    if (pneus.length >= 4 && !pneus.includes('careca')) insp.pneu_careca = false;
    if (pneus.length >= 4 && !pneus.includes('avariado')) insp.pneu_avariado = false;
    insp.pneu_posicao = posicoesPneu(insp).join(', ');
  }
  const pecas = insp.pecas || {};
  for (const parada of PARADAS) {
    for (const peca of parada.pecas) {
      if (peca.pneu) continue;
      const est = pecas[peca.id];
      if (!est) continue;
      if (peca.invertido) {
        if (est === 'defeito') insp[peca.campo] = true;
        else if (est === 'ok' && pecas.lataria_esq === 'ok' && pecas.lataria_dir === 'ok') insp.cabine_danificada = false;
      } else if (peca.campo === 'cabine_limpa') {
        insp.cabine_limpa = est === 'ok';
      } else {
        insp[peca.campo] = est === 'ok';
      }
    }
  }
}

function estadoPeca(insp, peca, saida) {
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

function svgCaminhao(parada, estados) {
  const cor = (id) => {
    const e = estados[id];
    if (e === 'ok') return '#2f9e44';
    if (e === 'defeito') return '#c92a2a';
    if (e === 'pendente') return '#e67700';
    return '#d9e2d4';
  };
  const vistas = {
    frente: `
      <rect x="70" y="40" width="180" height="90" rx="8" fill="#1f4f8a"/>
      <rect data-peca="agua" x="95" y="95" width="130" height="28" fill="${cor('agua')}"/>
      <rect data-peca="oleo" x="110" y="70" width="100" height="22" fill="${cor('oleo')}"/>
      <rect data-peca="lanternas" x="78" y="100" width="22" height="16" fill="${cor('lanternas')}"/>
      <rect data-peca="lanternas" x="220" y="100" width="22" height="16" fill="${cor('lanternas')}"/>
      <rect data-peca="setas" x="70" y="78" width="16" height="12" fill="${cor('setas')}"/>
      <rect data-peca="setas" x="234" y="78" width="16" height="12" fill="${cor('setas')}"/>
      <circle cx="95" cy="150" r="18" fill="#222"/>
      <circle cx="225" cy="150" r="18" fill="#222"/>`,
    esquerdo: `
      <rect x="40" y="50" width="70" height="70" rx="6" fill="#1f4f8a"/>
      <rect data-peca="lataria_esq" x="110" y="45" width="150" height="80" fill="${cor('lataria_esq')}"/>
      <circle data-peca="pneu_de" cx="90" cy="145" r="20" fill="${cor('pneu_de') === '#d9e2d4' ? '#222' : cor('pneu_de')}"/>
      <circle data-peca="pneu_te" cx="220" cy="145" r="20" fill="${cor('pneu_te') === '#d9e2d4' ? '#222' : cor('pneu_te')}"/>`,
    traseira: `
      <rect x="70" y="40" width="180" height="100" rx="6" fill="#245c30"/>
      <rect data-peca="stop" x="85" y="55" width="24" height="16" fill="${cor('stop')}"/>
      <rect data-peca="stop" x="211" y="55" width="24" height="16" fill="${cor('stop')}"/>
      <rect data-peca="auxiliares" x="85" y="80" width="24" height="14" fill="${cor('auxiliares')}"/>
      <rect data-peca="auxiliares" x="211" y="80" width="24" height="14" fill="${cor('auxiliares')}"/>
      <rect data-peca="chorume" x="110" y="145" width="100" height="22" fill="${cor('chorume')}"/>
      <circle cx="95" cy="150" r="16" fill="#222"/>
      <circle cx="225" cy="150" r="16" fill="#222"/>`,
    direito: `
      <rect data-peca="lataria_dir" x="60" y="45" width="150" height="80" fill="${cor('lataria_dir')}"/>
      <rect x="210" y="50" width="70" height="70" rx="6" fill="#1f4f8a"/>
      <circle data-peca="pneu_td" cx="100" cy="145" r="20" fill="${cor('pneu_td') === '#d9e2d4' ? '#222' : cor('pneu_td')}"/>
      <circle data-peca="pneu_dd" cx="230" cy="145" r="20" fill="${cor('pneu_dd') === '#d9e2d4' ? '#222' : cor('pneu_dd')}"/>`,
    cabine: `
      <rect data-peca="cabine" x="60" y="35" width="200" height="120" rx="8" fill="${cor('cabine') === '#d9e2d4' ? '#1f4f8a' : cor('cabine')}"/>
      <rect data-peca="velocimetro" x="120" y="50" width="80" height="28" fill="${cor('velocimetro')}"/>
      <rect data-peca="radio" x="175" y="90" width="40" height="16" fill="${cor('radio')}"/>
      <rect data-peca="extintor" x="80" y="95" width="16" height="36" fill="${cor('extintor')}"/>
      <rect data-peca="triangulo" x="220" y="110" width="24" height="20" fill="${cor('triangulo')}"/>
      <rect data-peca="abastecido" x="70" y="160" width="80" height="18" fill="${cor('abastecido')}"/>
      <rect data-peca="lavado" x="170" y="160" width="80" height="18" fill="${cor('lavado')}"/>`,
  };
  return `<svg class="caminhao-2d" viewBox="0 0 320 190" role="img" aria-label="Caminhão ${parada}">${vistas[parada] || vistas.frente}</svg>`;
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
      <button type="button" class="tudo-certo" id="tudo-certo">Tudo certo aqui</button>
      <div class="pecas-parada" id="pecas-parada"></div>
      <div id="ferramentas" hidden></div>
      <div id="painel-defeito" hidden></div>
      <p class="aviso">Nada vem marcado antes do toque. Defeito avisa o Tráfego e não impede a saída.</p>
      <p class="erro" id="aviso-defeito" hidden></p>
    </div>
  `;
}

export async function montarChecklist({
  raiz, insp, saida, soLeitura, onMudou, lerArquivo,
}) {
  garantir(insp);
  let indice = 0;
  let vista = null;
  let modo = '2d';
  let pecaAtiva = '';

  const titulo = raiz.querySelector('#parada-titulo');
  const modoEl = raiz.querySelector('#modo-vista');
  const canvas = raiz.querySelector('#canvas-3d');
  const vista2d = raiz.querySelector('#vista-2d');
  const pecasEl = raiz.querySelector('#pecas-parada');
  const ferEl = raiz.querySelector('#ferramentas');
  const painel = raiz.querySelector('#painel-defeito');
  const btnTudo = raiz.querySelector('#tudo-certo');

  function estadosAtuais() {
    const mapa = {};
    for (const parada of PARADAS) {
      for (const peca of parada.pecas) mapa[peca.id] = estadoPeca(insp, peca, saida);
    }
    return mapa;
  }

  function pintarVista() {
    const estados = estadosAtuais();
    const parada = PARADAS[indice];
    if (modo === '3d' && vista) {
      vista.irPara(parada.id);
      vista.pintar(estados, parada.pecas.map((p) => p.id));
    } else {
      vista2d.innerHTML = svgCaminhao(parada.id, estados);
      vista2d.querySelectorAll('[data-peca]').forEach((el) => {
        el.style.cursor = soLeitura ? 'default' : 'pointer';
        el.addEventListener('click', () => tocarPeca(el.getAttribute('data-peca')));
      });
    }
  }

  function desenharParada() {
    const parada = PARADAS[indice];
    titulo.textContent = `${indice + 1}/5 · ${parada.titulo}`;
    const estados = estadosAtuais();
    pecasEl.innerHTML = parada.pecas.map((p) => {
      const est = estados[p.id];
      const marca = est === 'ok' ? 'certo' : est === 'defeito' ? 'defeito' : est === 'pendente' ? 'pendente' : '';
      return `<button type="button" class="peca-btn ${marca}" data-peca="${p.id}" ${soLeitura ? 'disabled' : ''}>${p.rotulo}</button>`;
    }).join('');
    pecasEl.querySelectorAll('[data-peca]').forEach((btn) => {
      btn.onclick = () => tocarPeca(btn.dataset.peca);
    });
    if (parada.ferramentas) {
      ferEl.hidden = false;
      ferEl.innerHTML = ['vassouras', 'pas', 'enxadas', 'garfos'].map((k) => {
        const rot = { vassouras: 'Vassouras', pas: 'Pás', enxadas: 'Enxadas', garfos: 'Garfos' }[k];
        const val = insp[k] === '' || insp[k] == null ? '—' : insp[k];
        return `<div class="qtd"><span>${rot}</span>
          <button type="button" data-q="${k}" data-d="-1" ${soLeitura ? 'disabled' : ''}>−</button>
          <strong>${val}</strong>
          <button type="button" data-q="${k}" data-d="1" ${soLeitura ? 'disabled' : ''}>+</button></div>`;
      }).join('');
      ferEl.querySelectorAll('[data-q]').forEach((btn) => {
        btn.onclick = () => {
          const k = btn.dataset.q;
          const atual = Number(insp[k] || 0);
          insp[k] = String(Math.max(0, atual + Number(btn.dataset.d)));
          onMudou?.();
          desenharParada();
        };
      });
    } else {
      ferEl.hidden = true;
      ferEl.innerHTML = '';
    }
    btnTudo.hidden = Boolean(soLeitura);
    pintarVista();
  }

  function abrirDefeito(peca, tipoPneu) {
    pecaAtiva = peca;
    painel.hidden = false;
    painel.innerHTML = `
      <p>Defeito: foto ou observação curta.</p>
      ${tipoPneu ? `<p class="aviso">Pneu ${ROTULO_PNEU[peca] || ''} · ${tipoPneu}</p>` : ''}
      <label>Observação<input id="obs-peca" value="${insp.obs_defeito || ''}"></label>
      <button type="button" class="secundario" id="falar-obs" style="width:100%;margin-bottom:.5rem">Falar observação</button>
      <label>Foto<input id="foto-peca" type="file" accept="image/*" capture="environment"></label>
      <button type="button" id="ok-defeito" style="width:100%">Guardar defeito</button>
    `;
    painel.querySelector('#falar-obs').onclick = () => {
      const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Rec) {
        painel.querySelector('#obs-peca').focus();
        return;
      }
      const rec = new Rec();
      rec.lang = 'pt-BR';
      rec.onresult = (ev) => {
        painel.querySelector('#obs-peca').value = ev.results[0][0].transcript;
      };
      rec.start();
    };
    painel.querySelector('#foto-peca').onchange = async (ev) => {
      const file = ev.target.files?.[0];
      if (!file || !lerArquivo) return;
      insp.foto_data = await lerArquivo(file);
    };
    painel.querySelector('#ok-defeito').onclick = () => {
      const obs = painel.querySelector('#obs-peca').value.trim();
      if (obs) insp.obs_defeito = obs;
      painel.hidden = true;
      sincronizarCampos(insp);
      onMudou?.();
      desenharParada();
    };
  }

  function marcarOk(pecaId) {
    const peca = PARADAS.flatMap((p) => p.pecas).find((p) => p.id === pecaId);
    if (!peca) return;
    if (peca.pneu) insp.pneus[pecaId] = 'ok';
    else insp.pecas[pecaId] = 'ok';
    sincronizarCampos(insp);
    onMudou?.();
    desenharParada();
  }

  function tocarPeca(pecaId) {
    if (soLeitura) return;
    const peca = PARADAS.flatMap((p) => p.pecas).find((p) => p.id === pecaId)
      || PARADAS.flatMap((p) => p.pecas).find((p) => p.campo === pecaId);
    if (!peca) return;
    if (peca.pneu) {
      painel.hidden = false;
      painel.innerHTML = `
        <p>Pneu ${peca.pneu}</p>
        <button type="button" id="pneu-ok" style="width:100%;margin-bottom:.4rem">Pneu certo</button>
        <button type="button" class="perigo" id="pneu-careca" style="width:100%;margin-bottom:.4rem">Careca</button>
        <button type="button" class="perigo" id="pneu-avariado" style="width:100%">Avariado</button>
      `;
      painel.querySelector('#pneu-ok').onclick = () => { painel.hidden = true; marcarOk(peca.id); };
      painel.querySelector('#pneu-careca').onclick = () => {
        insp.pneus[peca.id] = 'careca';
        sincronizarCampos(insp);
        abrirDefeito(peca.id, 'careca');
        desenharParada();
      };
      painel.querySelector('#pneu-avariado').onclick = () => {
        insp.pneus[peca.id] = 'avariado';
        sincronizarCampos(insp);
        abrirDefeito(peca.id, 'avariado');
        desenharParada();
      };
      return;
    }
    insp.pecas[peca.id] = 'defeito';
    sincronizarCampos(insp);
    abrirDefeito(peca.id);
    desenharParada();
  }

  btnTudo.onclick = () => {
    if (soLeitura) return;
    const parada = PARADAS[indice];
    for (const peca of parada.pecas) {
      if (peca.pneu) insp.pneus[peca.id] = 'ok';
      else insp.pecas[peca.id] = 'ok';
    }
    if (parada.ferramentas) {
      for (const k of ['vassouras', 'pas', 'enxadas', 'garfos']) {
        if (insp[k] === '' || insp[k] == null) insp[k] = '0';
      }
    }
    insp.paradas[parada.id] = agoraLocal();
    sincronizarCampos(insp);
    painel.hidden = true;
    onMudou?.();
    if (indice < PARADAS.length - 1) indice += 1;
    desenharParada();
  };

  async function tentar3d() {
    if (forcar2d()) return false;
    try {
      const mod = await import('./checklist3d.js');
      if (!mod.webglDisponivel()) return false;
      canvas.hidden = false;
      vista2d.hidden = true;
      vista = mod.criarVista3d(canvas, {
        onPeca: (nome) => {
          const id = nome === 'lataria' ? (PARADAS[indice].id === 'direito' ? 'lataria_dir' : 'lataria_esq') : nome;
          tocarPeca(id);
        },
        onLento: () => cair2d('Desenho 2D: o 3D ficou lento.'),
      });
      modo = '3d';
      modoEl.textContent = 'Caminhão 3D · gire com o dedo';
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
    modoEl.textContent = msg || 'Desenho 2D';
    desenharParada();
  }

  const ok3d = await tentar3d();
  if (!ok3d) cair2d(forcar2d() ? 'Desenho 2D' : 'Desenho 2D: este aparelho não usa 3D.');
  else desenharParada();

  return {
    destruir() { vista?.destruir(); },
    avancar() {
      const parada = PARADAS[indice];
      const estados = estadosAtuais();
      const falta = parada.pecas.some((p) => !estados[p.id] || estados[p.id] === 'pendente');
      if (falta) return false;
      insp.paradas[parada.id] = insp.paradas[parada.id] || agoraLocal();
      if (indice < PARADAS.length - 1) {
        indice += 1;
        desenharParada();
        return 'parada';
      }
      sincronizarCampos(insp);
      return true;
    },
    completo() {
      sincronizarCampos(insp);
      return PARADAS.every((parada) => parada.pecas.every((p) => {
        const e = estadoPeca(insp, p, null);
        return e === 'ok' || e === 'defeito';
      }));
    },
  };
}

export function inspecaoTemDefeitoCampos(insp = {}) {
  if (insp.cabine_danificada === true || insp.cabine_limpa === false) return true;
  if (insp.pneu_careca === true || insp.pneu_avariado === true) return true;
  return ['lanternas', 'auxiliares', 'setas', 'stop', 'agua', 'oleo', 'extintor', 'triangulo', 'radio', 'chorume', 'velocimetro']
    .some((k) => insp[k] === false);
}
