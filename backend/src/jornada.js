import { cercaContem, distanciaBases, haversine } from './geo.js';

const permanenciaMs = 3 * 60 * 1000;

/** São Paulo não tem horário de verão desde 2019: sempre 3 h atrás do UTC, nunca o fuso do servidor. */
const OFFSET_BRT_MS = 3 * 60 * 60 * 1000;

export function partesBrt(data = new Date()) {
  const relogio = new Date(data.getTime() - OFFSET_BRT_MS);
  const p = (n) => String(n).padStart(2, '0');
  return {
    year: String(relogio.getUTCFullYear()),
    month: p(relogio.getUTCMonth() + 1),
    day: p(relogio.getUTCDate()),
    hour: p(relogio.getUTCHours()),
    minute: p(relogio.getUTCMinutes()),
    second: p(relogio.getUTCSeconds()),
  };
}

export function isoBrt(data = new Date()) {
  const p = partesBrt(data);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** '2026-11-15T06:47:52' em Brasília, comparado como relógio de parede. */
export function emMs(valor) {
  if (typeof valor === 'number') return valor;
  const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

export function hhmm(iso) {
  if (!iso) return null;
  return String(iso).slice(11, 16);
}

/**
 * Entrada ou saída só vale depois de ficar no novo lado por pelo menos 3 min.
 * Oscilação mais curta é descartada.
 */
export function transicoes(pontos, dentro, minMs = permanenciaMs) {
  let estado = null;
  let pendente = null;
  const eventos = [];
  for (const ponto of pontos) {
    const atual = dentro(ponto) ? 'dentro' : 'fora';
    if (pendente && atual === pendente.estado) {
      if (emMs(ponto.em) - emMs(pendente.em) >= minMs) {
        if (estado !== null && atual !== estado) {
          eventos.push({
            tipo: atual === 'dentro' ? 'entrada' : 'saida',
            em: pendente.em,
          });
        }
        estado = atual;
        pendente = null;
      }
      continue;
    }
    if (atual === estado) {
      pendente = null;
      continue;
    }
    pendente = { estado: atual, em: ponto.em };
  }
  return { eventos, estado };
}

function visitasDe(eventos) {
  const visitas = [];
  let aberta = null;
  for (const evento of eventos) {
    if (evento.tipo === 'entrada' && !aberta) aberta = evento.em;
    else if (evento.tipo === 'saida' && aberta) {
      visitas.push({ entrada: aberta, saida: evento.em });
      aberta = null;
    }
  }
  if (aberta) visitas.push({ entrada: aberta, saida: null });
  return visitas;
}

export function deslocarDia(dia, delta) {
  const [y, m, d] = String(dia).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

/** 14/11 22:10 quando o horário cai fora do dia do relatório. */
export function horaCelula(iso, dia) {
  if (!iso) return null;
  const hm = String(iso).slice(11, 16);
  if (!dia || String(iso).slice(0, 10) === dia) return hm;
  const [, m, d] = String(iso).slice(0, 10).split('-');
  return `${Number(d)}/${Number(m)} ${hm}`;
}

export function agoraBrtMs(data = new Date()) {
  const p = partesBrt(data);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

function dataDe(iso) {
  return String(iso || '').slice(0, 10);
}

function parear(saidas, entradas) {
  const usadas = new Set();
  return saidas.map((saida) => {
    const retorno = entradas.find((entrada) => !usadas.has(entrada) && entrada.em > saida.em);
    if (retorno) usadas.add(retorno);
    return { saida: saida.em, retorno: retorno?.em || null };
  });
}

function visitasDoDia(visitas, trips, dia) {
  const contadas = [];
  for (const visita of visitas) {
    const trip = trips.find((item) => visita.entrada >= item.saida && (!item.retorno || visita.entrada < item.retorno));
    if (trip) {
      if (dataDe(trip.saida) === dia) contadas.push(visita);
      continue;
    }
    if (dataDe(visita.entrada) === dia) contadas.push(visita);
  }
  return contadas;
}

function montarStatus(pontosDia, estado, fora, foraMs) {
  if (!pontosDia.length || !estado) return 'sem pulso';
  if (fora) return `FORA há ${duracao(foraMs || 0)}`;
  return 'DENTRO';
}

function semCerca(ordenados, aterros, dia) {
  const doDia = dia ? ordenados.filter((p) => dataDe(p.em) === dia) : ordenados;
  const aterro = transicoesAterro(ordenados, (p) => aterros.some((c) => cercaContem(c, p.lat, p.lon)));
  const visitas = visitasDe(aterro.eventos).filter((v) => !dia || dataDe(v.entrada) === dia);
  return {
    pulsos: doDia.length,
    primeiro: doDia[0]?.em || null,
    ultimo: doDia.at(-1)?.em || null,
    saida_base: null,
    retorno_base: null,
    ainda_fora: false,
    fora_desde: null,
    fora_ha: null,
    status: doDia.length ? 'SEM CERCA' : 'sem pulso',
    idas_aterro: visitas.length,
    visitas,
    eventos_base: [],
  };
}

const FORA_MS = 10 * 60 * 1000;
const FORA_M = 300;
const DENTRO_MS = 3 * 60 * 1000;

function explicitoParado(valor) {
  if (valor == null || valor === '') return false;
  const n = Number(valor);
  return Number.isFinite(n) && n <= 0;
}

/** Fora da cerca, parado ou com ignição desligada: não entra na conta. */
export function pulsoIgnorado(ponto, dentro) {
  if (dentro(ponto)) return false;
  return explicitoParado(ponto.ign) || explicitoParado(ponto.vel);
}

function velKmh(ponto, prev) {
  const vel = Number(ponto?.vel);
  if (ponto?.vel != null && ponto.vel !== '' && Number.isFinite(vel)) return vel;
  if (!prev) return 0;
  const seg = (emMs(ponto.em) - emMs(prev.em)) / 1000;
  if (!(seg > 0) || seg > 30 * 60) return 0;
  return (haversine(prev.lat, prev.lon, ponto.lat, ponto.lon) / seg) * 3.6;
}

/**
 * Saída real: fora do polígono, 10 min seguidos, mais de 300 m da borda
 * e algum pulso acima de 10 km/h. Retorno: 3 min dentro.
 */
export function movimentoReal(pontos, dentro, opcoes = {}) {
  const distancia = opcoes.distancia || (() => 0);
  const minFora = opcoes.minForaMs ?? FORA_MS;
  const minDist = opcoes.minDistM ?? FORA_M;
  const minVel = opcoes.minVel ?? 10;
  const minDentro = opcoes.minDentroMs ?? DENTRO_MS;
  const saidas = [];
  const entradas = [];
  let estado = null;
  let viuDentro = false;
  let foraEm = null;
  let foraDist = 0;
  let foraVel = false;
  let saidaAberta = null;
  let dentroEm = null;
  let prev = null;

  for (const ponto of pontos) {
    if (pulsoIgnorado(ponto, dentro)) continue;
    if (dentro(ponto)) {
      viuDentro = true;
      if (!saidaAberta) {
        foraEm = null;
        foraDist = 0;
        foraVel = false;
        dentroEm = null;
        estado = 'dentro';
        prev = ponto;
        continue;
      }
      if (!dentroEm) dentroEm = ponto.em;
      if (emMs(ponto.em) - emMs(dentroEm) >= minDentro) {
        entradas.push({ tipo: 'entrada', em: dentroEm });
        saidaAberta = null;
        foraEm = null;
        foraDist = 0;
        foraVel = false;
        dentroEm = null;
        estado = 'dentro';
      }
      prev = ponto;
      continue;
    }
    dentroEm = null;
    if (!viuDentro) {
      estado = 'fora';
      prev = ponto;
      continue;
    }
    if (saidaAberta) {
      prev = ponto;
      continue;
    }
    const vel = velKmh(ponto, prev);
    const dist = Number(distancia(ponto));
    if (!foraEm) {
      foraEm = ponto.em;
      foraDist = dist;
      foraVel = vel > minVel;
    } else {
      if (dist > foraDist) foraDist = dist;
      if (vel > minVel) foraVel = true;
    }
    if (emMs(ponto.em) - emMs(foraEm) >= minFora && foraDist > minDist && foraVel) {
      saidas.push({ tipo: 'saida', em: foraEm });
      saidaAberta = foraEm;
      estado = 'fora';
      foraEm = null;
    }
    prev = ponto;
  }
  if (!estado && pontos.length) estado = 'dentro';
  const eventos = [
    ...saidas,
    ...entradas,
  ].sort((a, b) => emMs(a.em) - emMs(b.em));
  return { estado, saidas, sinais: [], entradas, eventos };
}

/** Entrada no aterro: 3 min dentro e ter vindo de fora em movimento. */
export function transicoesAterro(pontos, dentro) {
  const eventos = [];
  let dentroEm = null;
  let aberta = false;
  let veio = false;
  let viuFora = false;
  let estado = null;
  let prev = null;
  for (const ponto of pontos) {
    if (!dentro(ponto)) {
      if (pulsoIgnorado(ponto, dentro)) continue;
      viuFora = true;
      if (velKmh(ponto, prev) > 0) veio = true;
      if (aberta) {
        eventos.push({ tipo: 'saida', em: ponto.em });
        aberta = false;
        estado = 'fora';
      }
      dentroEm = null;
      prev = ponto;
      continue;
    }
    if (!aberta && (!viuFora || !veio)) {
      if (velKmh(ponto, prev) > 0 && viuFora) veio = true;
      else {
        prev = ponto;
        continue;
      }
    }
    if (!dentroEm) dentroEm = ponto.em;
    if (!aberta && emMs(ponto.em) - emMs(dentroEm) >= DENTRO_MS) {
      eventos.push({ tipo: 'entrada', em: dentroEm });
      aberta = true;
      estado = 'dentro';
    }
    prev = ponto;
  }
  return { eventos, estado };
}

/** Saída = primeira saída real da base no dia. "Fora há" conta dessa saída até o último pulso. */
export function calcularJornada(pontos, cercas, opcoes = {}) {
  const ordenados = [...pontos].sort((a, b) => emMs(a.em) - emMs(b.em));
  const bases = cercas.filter((c) => c.tipo === 'base');
  const aterros = cercas.filter((c) => c.tipo === 'aterro');
  const dia = opcoes.dia || null;
  if (!bases.length) return semCerca(ordenados, aterros, dia);

  const dentroBase = (p) => bases.some((c) => cercaContem(c, p.lat, p.lon));
  const dentroAterro = (p) => aterros.some((c) => cercaContem(c, p.lat, p.lon));
  const doDia = dia ? ordenados.filter((p) => dataDe(p.em) === dia) : ordenados;
  const ultimo = doDia.at(-1)?.em || null;
  const instanteMs = opcoes.agoraMs != null ? opcoes.agoraMs : emMs(ultimo);
  const ateInstante = Number.isFinite(instanteMs)
    ? ordenados.filter((p) => emMs(p.em) <= instanteMs)
    : [];
  const distancia = (p) => distanciaBases(bases, p.lat, p.lon);
  const baseFim = movimentoReal(ateInstante, dentroBase, { distancia });
  const baseTudo = movimentoReal(ordenados, dentroBase, { distancia });
  const aterro = transicoesAterro(ordenados, dentroAterro);
  const trips = parear(
    baseTudo.eventos.filter((e) => e.tipo === 'saida'),
    baseTudo.eventos.filter((e) => e.tipo === 'entrada'),
  );
  const tripsDia = dia ? trips.filter((t) => dataDe(t.saida) === dia) : trips;
  const abertaAntes = dia
    ? [...trips].reverse().find((t) => dataDe(t.saida) < dia && (!t.retorno || t.retorno >= `${dia}T`))
    : null;
  const tripExibido = tripsDia[0] || (!tripsDia.length ? abertaAntes : null) || null;
  const saida = tripExibido?.saida || null;
  const oficinas = cercas.filter((c) => c.tipo === 'oficina');
  const ultimoPonto = doDia.at(-1) || null;
  const naOficina = Boolean(ultimoPonto && oficinas.some((c) => cercaContem(c, ultimoPonto.lat, ultimoPonto.lon)));
  const fora = baseFim.estado === 'fora' && !naOficina;
  const abertaNoFim = Number.isFinite(instanteMs)
    ? [...trips].reverse().find((t) => emMs(t.saida) <= instanteMs && (!t.retorno || emMs(t.retorno) > instanteMs))
    : null;
  let retorno = null;
  if (!fora) {
    const entradas = baseFim.eventos.filter((e) => e.tipo === 'entrada' && (!saida || e.em > saida));
    retorno = entradas.at(-1)?.em || null;
  } else if (abertaNoFim?.retorno) {
    retorno = abertaNoFim.retorno;
  }
  const visitasTodas = visitasDe(aterro.eventos);
  const visitas = dia ? visitasDoDia(visitasTodas, trips, dia) : visitasTodas;
  const foraDesde = fora ? (saida || doDia[0]?.em || null) : null;
  const foraMs = foraDesde && Number.isFinite(instanteMs) ? instanteMs - emMs(foraDesde) : null;
  const status = naOficina ? 'MANUTENÇÃO' : montarStatus(doDia, baseFim.estado, fora, foraMs);
  return {
    pulsos: doDia.length,
    primeiro: doDia[0]?.em || null,
    ultimo,
    saida_base: saida,
    retorno_base: retorno,
    ainda_fora: fora,
    fora_desde: foraDesde,
    fora_ha: foraMs != null ? duracao(foraMs) : null,
    status,
    idas_aterro: visitas.length,
    visitas,
    eventos_base: baseTudo.eventos,
  };
}

function duracao(ms) {
  const min = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}`;
  return `${m}min`;
}
