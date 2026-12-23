import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { cercaContem, distanciaBases, geoContem, haversine, normPlaca } from './geo.js';
import {
  acharVeiculo,
  historicoVeiculo,
  listarEventosAtuais,
  listarVeiculos,
  pulsoDeEvento,
  tokenFulltrack,
} from './fulltrack.js';
import { calcularJornada, deslocarDia, transicoesAterro } from './jornada.js';
import { acharRotaMapa, carregarRotas, listarRotasPublicas, rotaContem, rotaDoPonto } from './rotas.js';
import { emMs, isoBrt } from './tempo.js';
import { ativosColeta } from './frota.js';
import {
  analisarHodometro,
  classificarPulsos,
  instanteAproximado,
  intervalosSemSinal,
} from './verificacao.js';

const TRABALHO_MS = 10 * 60 * 1000;
const TRABALHO_KM = 1;
const GAP_MS = 10 * 60 * 1000;
const PARADO_OFF_MS = 5 * 60 * 1000;
const VEL_PARADO = 3;

export function carregarCercas() {
  const versionado = path.join(config.rootDir, 'geo', 'cercas.json');
  const arquivo = fs.existsSync(versionado) ? versionado : path.join(config.rootDir, 'data', 'cercas.json');
  return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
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

function campoSemDado() {
  return { valor: null, origem: 'sem_dado' };
}

function campoRastreio(valor, aproximado = false) {
  if (valor == null || valor === '') return campoSemDado();
  return aproximado
    ? { valor, origem: 'aproximado', aproximado: true }
    : { valor, origem: 'rastreio' };
}

function campoCalculado(valor) {
  return valor != null && valor !== '' ? { valor, origem: 'calculado' } : campoSemDado();
}

function horaDeIso(iso) {
  return String(iso || '').slice(11, 16);
}

function dataDeIso(iso) {
  return String(iso || '').slice(0, 10);
}

export function odometroKm(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n >= 100000 ? n / 1000 : n;
}

function kmEntrePulsos(a, b) {
  const ka = odometroKm(a?.km);
  const kb = odometroKm(b?.km);
  if (ka != null && kb != null && kb >= ka) return kb - ka;
  return null;
}

function setorUnico(visitas, codigo) {
  if (!visitas?.length) return null;
  return {
    codigo: codigo || visitas[0].codigo,
    entrada: visitas[0].entrada,
    saida: visitas.at(-1).saida,
    km: visitas.reduce((s, v) => s + (v.km || 0), 0),
    minutos: visitas.reduce((s, v) => s + (v.minutos || 0), 0),
  };
}

function principalDaViagem(trabalhadas) {
  if (!trabalhadas?.length) return null;
  return [...trabalhadas].sort((a, b) => b.minutos - a.minutos || b.km - a.km)[0];
}

function kmHaversine(pontos) {
  let m = 0;
  for (let i = 1; i < pontos.length; i += 1) {
    m += haversine(pontos[i - 1].lat, pontos[i - 1].lon, pontos[i].lat, pontos[i].lon);
  }
  return m / 1000;
}

function pulsoEm(pontos, iso) {
  if (!iso || !pontos.length) return null;
  let escolhido = pontos[0];
  for (const p of pontos) {
    if (p.em <= iso) escolhido = p;
    else break;
  }
  return escolhido;
}

function kmRodado(pontos, inicio, fim) {
  if (!inicio) return null;
  const a = pulsoEm(pontos, inicio);
  const b = pulsoEm(pontos, fim || pontos.at(-1)?.em);
  const d = kmEntrePulsos(a, b);
  if (d != null) return Math.round(d);
  return null;
}

function saidaNoTurno(iso, dia, turno) {
  if (!iso) return false;
  const d = dataDeIso(iso);
  const h = horaDeIso(iso);
  if (!turno) return !dia || d === dia;
  if (turno === 'manha') return d === dia && h >= '04:00' && h < '12:00';
  if (turno === 'tarde') return d === dia && h >= '12:00' && h < '18:00';
  if (turno === 'noite') {
    const seguinte = deslocarDia(dia, 1);
    return (d === dia && h >= '15:00') || (d === seguinte && h < '08:00');
  }
  return !dia || d === dia;
}

function janelaTurno(dia, turno) {
  if (!dia) return { inicio: null, fim: null };
  if (turno === 'noite') return { inicio: `${dia}T15:00:00`, fim: `${deslocarDia(dia, 1)}T08:00:00` };
  if (turno === 'tarde') return { inicio: `${dia}T12:00:00`, fim: `${dia}T23:59:59` };
  if (turno === 'manha') return { inicio: `${dia}T04:00:00`, fim: `${dia}T18:00:00` };
  return { inicio: `${dia}T00:00:00`, fim: `${deslocarDia(dia, 1)}T08:00:00` };
}

function viagensDaBase(eventos) {
  const saidas = (eventos || []).filter((e) => e.tipo === 'saida');
  const entradas = (eventos || []).filter((e) => e.tipo === 'entrada');
  const usadas = new Set();
  return saidas.map((saida) => {
    const retorno = entradas.find((entrada) => !usadas.has(entrada) && entrada.em > saida.em);
    if (retorno) usadas.add(retorno);
    return { saida: saida.em, retorno: retorno?.em || null };
  });
}

function escolherViagem(trips, dia, turno, pontos, cercas) {
  if (!trips.length) return null;
  if (!turno) return trips[0];
  const doTurno = trips.filter((t) => saidaNoTurno(t.saida, dia, turno));
  if (turno === 'noite') {
    const trabalho = doTurno.find((t) => outingEhTrabalho(pontos, t.saida, t.retorno, cercas));
    if (trabalho) return trabalho;
  }
  return doTurno[0] || null;
}

function dentroRota(codigo, ponto) {
  const rota = acharRotaMapa(codigo);
  return Boolean(rota && rotaContem(rota, ponto.lat, ponto.lon));
}

function paradoDesligado(ponto) {
  return Number(ponto?.vel || 0) <= VEL_PARADO && Number(ponto?.ign) === 0;
}

function tempoTrabalhoMs(bloco) {
  let ms = 0;
  for (let i = 1; i < bloco.length; i += 1) {
    const dt = emMs(bloco[i].em) - emMs(bloco[i - 1].em);
    if (dt <= 0) continue;
    if (paradoDesligado(bloco[i - 1]) && paradoDesligado(bloco[i])) continue;
    ms += dt;
  }
  return ms;
}

function visitasTrabalhoRota(pontos, codigo) {
  const rota = acharRotaMapa(codigo);
  if (!rota) return [];
  const visitas = [];
  let inicio = null;
  let ultimoDentro = null;
  let bloco = [];
  let offDesde = null;
  const fechar = () => {
    if (!inicio || !ultimoDentro) return;
    const dur = tempoTrabalhoMs(bloco);
    const kmOdo = kmEntrePulsos(inicio, ultimoDentro);
    const km = kmOdo != null ? kmOdo : kmHaversine(bloco);
    if (dur >= TRABALHO_MS && km >= TRABALHO_KM) {
      visitas.push({
        codigo,
        entrada: inicio.em,
        saida: ultimoDentro.em,
        km: Math.round(km * 10) / 10,
        minutos: Math.round(dur / 60000),
      });
    }
    inicio = null;
    ultimoDentro = null;
    bloco = [];
    offDesde = null;
  };
  for (const ponto of pontos) {
    const dentro = rotaContem(rota, ponto.lat, ponto.lon);
    if (dentro) {
      if (inicio && ultimoDentro && emMs(ponto.em) - emMs(ultimoDentro.em) >= GAP_MS) fechar();
      if (paradoDesligado(ponto)) {
        if (offDesde == null) offDesde = emMs(ponto.em);
        if (emMs(ponto.em) - offDesde > PARADO_OFF_MS) {
          fechar();
          continue;
        }
      } else {
        offDesde = null;
      }
      if (!inicio) inicio = ponto;
      ultimoDentro = ponto;
      bloco.push(ponto);
      continue;
    }
    offDesde = null;
    if (inicio && ultimoDentro && emMs(ponto.em) - emMs(ultimoDentro.em) < GAP_MS) continue;
    fechar();
  }
  fechar();
  return visitas;
}

function rotasTrabalhadas(pontos) {
  const saida = [];
  for (const rota of listarRotasPublicas()) {
    const visitas = visitasTrabalhoRota(pontos, rota.codigo);
    if (!visitas.length) continue;
    const minutos = visitas.reduce((s, v) => s + v.minutos, 0);
    const km = visitas.reduce((s, v) => s + v.km, 0);
    saida.push({
      codigo: rota.codigo,
      nome: rota.nome,
      minutos,
      km,
      entrada: visitas[0].entrada,
      saida: visitas.at(-1).saida,
      visitas,
    });
  }
  saida.sort((a, b) => a.entrada.localeCompare(b.entrada) || b.minutos - a.minutos);
  return saida;
}

function outingEhTrabalho(pontos, t0, t1, cercas) {
  const janela = pontos.filter((p) => p.em >= t0 && (!t1 || p.em < t1));
  if (!janela.length) return false;
  const aterros = cercas.filter((c) => c.tipo === 'aterro');
  const aterro = transicoesAterro(janela, (p) => aterros.some((c) => cercaContem(c, p.lat, p.lon)));
  if ((aterro.eventos || []).some((e) => e.tipo === 'entrada')) return true;
  return rotasTrabalhadas(janela).length > 0;
}

function retornoDoTurno(eventos, pontos, saida, fimJanela, cercas) {
  if (!saida) return null;
  const entradas = (eventos || []).filter((e) => e.tipo === 'entrada' && e.em > saida && (!fimJanela || e.em <= fimJanela));
  const saidas = (eventos || []).filter((e) => e.tipo === 'saida' && e.em > saida);
  let escolhida = null;
  for (const entrada of entradas) {
    escolhida = entrada.em;
    const proxSaida = saidas.find((s) => s.em > entrada.em && (!fimJanela || s.em <= fimJanela));
    if (!proxSaida) break;
    const proxEntrada = entradas.find((e) => e.em > proxSaida.em);
    const ate = proxEntrada?.em || fimJanela;
    if (outingEhTrabalho(pontos, proxSaida.em, ate, cercas)) break;
  }
  return escolhida;
}

function visitasAterroNoTurno(visitas, saida, retorno, fimJanela) {
  return (visitas || []).filter((v) => {
    if (saida && v.entrada < saida) return false;
    if (retorno && v.entrada > retorno) return false;
    if (fimJanela && v.entrada > fimJanela) return false;
    return true;
  });
}

function kmCampoNoInstante(pontos, instante, origemKm) {
  if (!instante || origemKm == null) return campoSemDado();
  const p = pulsoEm(pontos, instante);
  const odo = odometroKm(p?.km);
  if (odo == null) return campoSemDado();
  return campoRastreio(Math.round(odo));
}

/** Está na rota da viagem agora? Tolera 3 min fora, para a rua da divisa não trocar a etapa. */
function permanenciaNaRota(pontos, codigo) {
  const ultimo = pontos.at(-1);
  if (!ultimo || !codigo) return null;
  let desde = null;
  let anterior = emMs(ultimo.em);
  for (let i = pontos.length - 1; i >= 0; i -= 1) {
    const em = emMs(pontos[i].em);
    if (anterior - em > (desde ? GAP_MS : 3 * 60 * 1000)) break;
    if (dentroRota(codigo, pontos[i])) {
      desde = pontos[i].em;
      anterior = em;
    }
  }
  return desde ? { codigo, desde } : null;
}

export function analisarPulsos(pulsos, opcoes = {}) {
  const agora = opcoes.agora || isoBrt();
  const classe = classificarPulsos(pulsos, agora);
  const pontos = classe.usados;
  const hodometro = analisarHodometro(pontos);
  const gaps = intervalosSemSinal(pontos);
  const marcaHora = (iso) => campoRastreio(iso, instanteAproximado(iso, gaps));
  if (!pontos.length) {
    return {
      sem_pulso: true,
      saida_base: campoSemDado(),
      retorno_base: campoSemDado(),
      visitas_aterro: [],
      visitas_setor: [],
      viagens: [],
      rota_detectada: null,
      rotas_trabalhadas: [],
      em_movimento: false,
      ultimo: null,
      km: campoSemDado(),
      km_rodado: campoSemDado(),
      horimetro: campoSemDado(),
      pulsos_descartados: classe.descartados.length,
      descartes: classe.descartados.map((p) => ({ em: p.em, marcas: p.marcas })),
      sem_sinal: false,
      intervalos_sem_sinal: [],
      hodometro,
    };
  }
  const cercas = carregarCercas();
  const jornada = calcularJornada(pontos, cercas, { dia: opcoes.turno === 'noite' ? null : (opcoes.dia || null) });
  const trips = viagensDaBase(jornada.eventos_base);
  const janela = janelaTurno(opcoes.dia, opcoes.turno);
  const cercasEscolha = carregarCercas();
  const trip = opcoes.turno
    ? escolherViagem(trips, opcoes.dia, opcoes.turno, pontos, cercasEscolha)
    : (trips.find((t) => !opcoes.dia || dataDeIso(t.saida) === opcoes.dia) || trips[0] || null);
  const saida = trip?.saida || (!opcoes.turno ? jornada.saida_base : null);
  const retorno = retornoDoTurno(jornada.eventos_base, pontos, saida, janela.fim, cercas)
    || (opcoes.turno ? null : (jornada.retorno_base || trip?.retorno || null));
  const visitasAterro = saida ? visitasAterroNoTurno(jornada.visitas, saida, retorno, janela.fim) : [];
  const pontosTurno = !saida ? [] : pontos.filter((p) => {
    if (p.em < saida) return false;
    if (retorno && p.em > retorno) return false;
    if (janela.fim && p.em > janela.fim) return false;
    return true;
  });
  const rotasTurno = rotasTrabalhadas(pontosTurno);
  const codigoMapa = String(opcoes.rota_mapa || '').trim().toUpperCase();
  const rotaInformada = acharRotaMapa(codigoMapa);
  const viagens = [];
  const ultimoAterro = visitasAterro.at(-1);
  const nViagens = !saida
    ? 0
    : Math.max(visitasAterro.length + (ultimoAterro?.saida && !retorno ? 1 : 0), 1);
  for (let i = 0; i < nViagens; i += 1) {
    const ini = i === 0 ? saida : (visitasAterro[i - 1]?.saida || saida);
    const fim = visitasAterro[i]?.entrada || retorno || janela.fim;
    const fatia = pontos.filter((p) => (!ini || p.em >= ini) && (!fim || p.em <= fim));
    const trabalhadas = rotasTrabalhadas(fatia);
    const principal = principalDaViagem(trabalhadas);
    const rotaViagem = String(opcoes.rotas_viagem?.[i] || (i === 0 ? codigoMapa : '') || principal?.codigo || '').trim().toUpperCase();
    const visitasSetor = rotaViagem ? visitasTrabalhoRota(fatia, rotaViagem) : [];
    const rotasViagem = trabalhadas.map((r) => ({
      codigo: r.codigo,
      entrada: r.entrada,
      saida: r.saida,
      minutos: r.minutos,
      km: r.km,
    })).sort((a, b) => String(a.entrada).localeCompare(String(b.entrada)));
    viagens.push({
      rota_mapa: rotaViagem || null,
      rota_principal: principal?.codigo || null,
      rotas_trabalhadas: trabalhadas,
      rotas: rotasViagem,
      setor: setorUnico(visitasSetor, rotaViagem),
      aterro: visitasAterro[i] || null,
    });
  }
  const visitasSetor = [];
  for (const vg of viagens) {
    if (vg.setor) visitasSetor.push(vg.setor);
  }
  const ultimo = pontosTurno.at(-1) || pontos.at(-1);
  const rotaAgora = ultimo ? rotaDoPonto(ultimo.lat, ultimo.lon) : null;
  const bases = cercas.filter((c) => c.tipo === 'base');
  const aterros = cercas.filter((c) => c.tipo === 'aterro');
  const naBase = ultimo ? bases.some((c) => cercaContem(c, ultimo.lat, ultimo.lon)) : false;
  const noAterro = ultimo ? aterros.some((c) => cercaContem(c, ultimo.lat, ultimo.lon)) : false;
  const kmRodadoTurno = hodometro.usar_hodometro ? kmRodado(pontos, saida, retorno || ultimo?.em) : null;
  const odoSaida = hodometro.usar_hodometro ? odometroKm(pulsoEm(pontos, saida)?.km) : null;
  return {
    sem_pulso: false,
    saida_base: marcaHora(saida),
    retorno_base: marcaHora(retorno),
    visitas_aterro: visitasAterro.map((v) => ({
      entrada: marcaHora(v.entrada),
      saida: marcaHora(v.saida),
      entrada_km: kmCampoNoInstante(pontos, v.entrada, odoSaida),
      saida_km: kmCampoNoInstante(pontos, v.saida, odoSaida),
    })),
    visitas_setor: visitasSetor.map((v) => ({
      entrada: marcaHora(v.entrada),
      saida: marcaHora(v.saida),
      codigo: v.codigo || codigoMapa || null,
    })),
    viagens: viagens.map((vg) => ({
      rota_mapa: vg.rota_mapa,
      rota_principal: vg.rota_principal,
      rotas_trabalhadas: vg.rotas_trabalhadas.map((r) => r.codigo),
      rotas_minutos: vg.rotas_trabalhadas.map((r) => ({ codigo: r.codigo, minutos: r.minutos, km: r.km })),
      rotas: (vg.rotas || []).map((r) => ({
        codigo: r.codigo,
        entrada: marcaHora(r.entrada),
        saida: marcaHora(r.saida),
        minutos: r.minutos || 0,
        km: r.km || 0,
      })),
      setor: vg.setor ? {
        entrada: marcaHora(vg.setor.entrada),
        saida: marcaHora(vg.setor.saida),
        codigo: vg.setor.codigo,
      } : null,
      aterro: vg.aterro ? {
        entrada: marcaHora(vg.aterro.entrada),
        saida: marcaHora(vg.aterro.saida),
      } : null,
    })),
    setor_sem_poligono: Boolean(codigoMapa) && !rotaInformada,
    rota_mapa_usada: codigoMapa || viagens[0]?.rota_mapa || null,
    rota_detectada: rotasTurno[0]
      ? { codigo: rotasTurno[0].codigo, nome: rotasTurno[0].nome }
      : (rotaAgora ? { codigo: rotaAgora.codigo, nome: rotaAgora.nome } : (rotaInformada ? { codigo: rotaInformada.codigo, nome: rotaInformada.nome } : null)),
    rotas_trabalhadas: rotasTurno.map((r) => r.codigo),
    na_base: naBase,
    no_aterro: noAterro,
    rota_agora: saida && !naBase && !noAterro
      ? permanenciaNaRota(pontosTurno.filter((p) => p.em >= (visitasAterro.at(-1)?.saida || saida)), viagens.at(-1)?.rota_mapa)
      : null,
    em_movimento: Number(pontos.at(-1)?.vel) > 10 && Math.abs(emMs(agora) - emMs(pontos.at(-1).em)) <= 3 * 60 * 1000,
    ultimo: ultimo ? { em: ultimo.em, vel: ultimo.vel, lat: ultimo.lat, lon: ultimo.lon, km: ultimo.km } : null,
    km: kmRodadoTurno != null ? campoRastreio(kmRodadoTurno) : campoSemDado(),
    km_rodado: kmRodadoTurno != null ? campoRastreio(kmRodadoTurno) : campoSemDado(),
    km_saida_rastreador: odoSaida != null ? campoRastreio(Math.round(odoSaida)) : campoSemDado(),
    km_chegada_rastreador: retorno ? kmCampoNoInstante(pontos, retorno, odoSaida) : campoSemDado(),
    horimetro: campoSemDado(),
    idas_aterro: visitasAterro.length,
    viagens_base: trips.length,
    pulsos_descartados: classe.descartados.length,
    descartes: classe.descartados.map((p) => ({ em: p.em, marcas: p.marcas })),
    sem_sinal: gaps.length > 0,
    intervalos_sem_sinal: gaps,
    hodometro,
    saida_confirmada: Boolean(saida),
  };
}

export function conferirDestino(analise, rotaInformada, indiceViagem = 0) {
  if (!analise?.saida_base?.valor) return null;
  const informada = String(rotaInformada || '').trim().toUpperCase();
  if (!informada || analise?.setor_sem_poligono) return null;
  const viagem = analise?.viagens?.[indiceViagem];
  const principal = String(viagem?.rota_principal || '').trim().toUpperCase();
  if (!principal || principal === informada) return null;
  return `Caminhão trabalhou na rota ${principal}, diferente da informada ${informada}.`;
}

function correcaoManual(campo) {
  if (!campo || typeof campo !== 'object') return false;
  if (campo.origem !== 'motorista') return false;
  return campo.motorista != null && campo.motorista !== '';
}

function aplicarCampo(campo, sugestao) {
  if (!campo || typeof campo !== 'object') return campo;
  if (sugestao?.valor != null && sugestao.valor !== '' && sugestao.origem !== 'sem_dado') {
    campo.rastreio = sugestao.valor;
    campo.aproximado = Boolean(sugestao.aproximado || sugestao.origem === 'aproximado');
    if (!correcaoManual(campo)) {
      campo.motorista = sugestao.valor;
      campo.origem = sugestao.origem === 'aproximado' ? 'aproximado' : sugestao.origem;
    }
  } else if (!campo.rastreio) {
    campo.rastreio = null;
  }
  return campo;
}

function kmCalculado(painelSaida, odoSaida, odoEvento) {
  if (painelSaida == null || odoSaida == null || odoEvento == null) return campoSemDado();
  return campoCalculado(Math.round(painelSaida + (odoEvento - odoSaida)));
}

function numPainel(v) {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function aplicarRastreioNoPayload(payload, analise) {
  const p = payload || {};
  p.saida = p.saida || {};
  p.chegada = p.chegada || {};
  aplicarCampo(p.saida.hora, analise.saida_base);
  if (analise.saida_base?.valor) aplicarCampo(p.chegada.hora, analise.retorno_base);
  const painelSaida = numPainel(p.saida.km?.motorista ?? p.saida.km);
  const odoSaida = analise.km_saida_rastreador?.valor ?? null;
  const odoChegada = analise.km_chegada_rastreador?.valor ?? null;
  if (analise.km_rodado?.origem === 'rastreio') {
    p.km_rodado_rastreio = analise.km_rodado.valor;
  }
  if (painelSaida != null && odoSaida != null && odoChegada != null) {
    aplicarCampo(p.chegada.km, kmCalculado(painelSaida, odoSaida, odoChegada));
  } else if (analise.km_rodado?.origem === 'rastreio' && painelSaida != null) {
    aplicarCampo(p.chegada.km, campoCalculado(painelSaida + analise.km_rodado.valor));
  }
  p.sem_sinal = Boolean(analise.sem_sinal);
  p.rastreio_aproximado = Boolean(
    analise.saida_base?.aproximado || analise.retorno_base?.aproximado
    || (analise.viagens || []).some((v) => v.setor?.entrada?.aproximado || v.setor?.saida?.aproximado
      || v.aterro?.entrada?.aproximado || v.aterro?.saida?.aproximado),
  );
  p.hodometro_marcado = Boolean(analise.hodometro?.marca_10pct || analise.hodometro?.diminuiu || analise.hodometro?.saltou);
  if (!analise.saida_base?.valor) {
    p.viagens = Array.isArray(p.viagens) ? p.viagens : [];
    return p;
  }
  const viagens = Array.isArray(p.viagens) ? p.viagens : [];
  const n = Math.max(viagens.length, analise.viagens?.length || 0, analise.visitas_aterro.length, analise.visitas_setor.length);
  for (let i = 0; i < n; i += 1) {
    if (!viagens[i]) continue;
    const vg = analise.viagens?.[i];
    const setor = vg?.setor || (i === 0 ? analise.visitas_setor[0] : analise.visitas_setor[i]);
    const aterro = vg?.aterro || analise.visitas_aterro[i];
    if (vg?.rota_mapa && !viagens[i].rota_mapa) viagens[i].rota_mapa = vg.rota_mapa;
    if (vg?.rotas?.length) {
      viagens[i].rotas = vg.rotas.map((r) => ({
        codigo: r.codigo,
        minutos: r.minutos || 0,
        chegada_hora: { rastreio: r.entrada?.valor || null, motorista: r.entrada?.valor || '', origem: r.entrada?.valor ? 'rastreio' : 'sem_dado' },
        saida_hora: { rastreio: r.saida?.valor || null, motorista: r.saida?.valor || '', origem: r.saida?.valor ? 'rastreio' : 'sem_dado' },
      }));
    }
    if (setor) {
      aplicarCampo(viagens[i].setor.chegada_hora, setor.entrada);
      aplicarCampo(viagens[i].setor.saida_hora, setor.saida);
    }
    if (aterro) {
      aplicarCampo(viagens[i].aterro.chegada_hora, aterro.entrada);
      aplicarCampo(viagens[i].aterro.saida_hora, aterro.saida);
    }
    if (painelSaida != null && odoSaida != null) {
      const pares = [
        [viagens[i].setor, 'chegada_km', setor?.entrada?.valor],
        [viagens[i].setor, 'saida_km', setor?.saida?.valor],
        [viagens[i].aterro, 'chegada_km', aterro?.entrada?.valor],
        [viagens[i].aterro, 'saida_km', aterro?.saida?.valor],
      ];
      for (const [grupo, chave, instante] of pares) {
        if (!grupo || !instante) continue;
        const odo = analise._odos?.[instante];
        if (odo == null) continue;
        aplicarCampo(grupo[chave], kmCalculado(painelSaida, odoSaida, odo));
      }
    }
  }
  p.viagens = viagens;
  return p;
}

export function anexarOdometros(analise, pulsos) {
  const mapa = {};
  for (const p of pulsos || []) {
    const odo = odometroKm(p.km);
    if (odo != null) mapa[p.em] = odo;
  }
  const instantes = [
    analise.saida_base?.valor,
    analise.retorno_base?.valor,
    ...(analise.visitas_setor || []).flatMap((v) => [v.entrada?.valor, v.saida?.valor]),
    ...(analise.visitas_aterro || []).flatMap((v) => [v.entrada?.valor, v.saida?.valor]),
  ].filter(Boolean);
  const odos = {};
  const ordenados = [...(pulsos || [])].sort((a, b) => emMs(a.em) - emMs(b.em));
  for (const iso of instantes) {
    const p = pulsoEm(ordenados, iso);
    const odo = odometroKm(p?.km);
    if (odo != null) odos[iso] = odo;
  }
  analise._odos = odos;
  return analise;
}

const cachePulsos = new Map();

function chaveCache(placa) {
  return normPlaca(placa);
}

export function pulsosEmCache(placa) {
  return cachePulsos.get(chaveCache(placa)) || [];
}

export function gravarPulsosCache(placa, pulsos) {
  const chave = chaveCache(placa);
  const atuais = cachePulsos.get(chave) || [];
  const mapa = new Map(atuais.map((p) => [`${p.em}|${p.lat}|${p.lon}`, p]));
  for (const p of pulsos || []) mapa.set(`${p.em}|${p.lat}|${p.lon}`, p);
  const lista = [...mapa.values()].sort((a, b) => (a.em < b.em ? -1 : 1));
  cachePulsos.set(chave, lista);
  return lista;
}

export function janelaBusca(dia, turno) {
  return janelaTurno(dia, turno);
}

export async function pulsosIntervalo(placa, inicioIso, fimIso) {
  const { pulsosFalsos } = await import('./rastreio-falso.js');
  const falsos = pulsosFalsos(placa, inicioIso, fimIso);
  if (falsos) return falsos;
  const token = await tokenFulltrack();
  const veiculos = await listarVeiculos(token);
  const veiculo = acharVeiculo(veiculos, placa);
  if (!veiculo) return [];
  const id = veiculo.ras_vei_id || veiculo.id;
  return historicoVeiculo(token, id, inicioIso, fimIso);
}

export async function pulsosDoTurno(placa, dia, turno, ateIso) {
  const janela = janelaTurno(dia, turno || 'manha');
  const inicio = janela.inicio || `${dia}T00:00:00`;
  const fim = ateIso || janela.fim || `${dia}T23:59:59`;
  const { lerRelogioFalso, pulsosFalsos } = await import('./rastreio-falso.js');
  const relogio = lerRelogioFalso();
  if (relogio) {
    if (relogio.offline) {
      const err = new Error('sem dado');
      err.apiFora = true;
      throw err;
    }
    const pulsos = pulsosFalsos(placa, inicio, fim) || [];
    cachePulsos.set(chaveCache(placa), pulsos);
    return pulsos;
  }
  const cached = pulsosEmCache(placa).filter((p) => p.em >= inicio && p.em <= fim);
  const ultimo = cached.at(-1)?.em;
  const buscarDe = ultimo || inicio;
  if (!ultimo || ultimo < fim) {
    try {
      const novos = await pulsosIntervalo(placa, buscarDe, fim);
      gravarPulsosCache(placa, novos);
    } catch {
      if (!cached.length) throw new Error('sem dado');
    }
  }
  return pulsosEmCache(placa).filter((p) => p.em >= inicio && p.em <= fim);
}

export async function pulsosDoDia(placa, dia, ateIso) {
  return pulsosDoTurno(placa, dia, 'noite', ateIso || `${deslocarDia(dia, 1)}T08:00:00`);
}

export async function pulsosNovos(placa, dia, turno) {
  const janela = janelaTurno(dia, turno);
  const { lerRelogioFalso, pulsosFalsos } = await import('./rastreio-falso.js');
  const relogio = lerRelogioFalso();
  if (relogio) {
    if (relogio.offline) {
      const err = new Error('sem dado');
      err.apiFora = true;
      throw err;
    }
    const pulsos = pulsosFalsos(placa, janela.inicio, janela.fim) || [];
    cachePulsos.set(chaveCache(placa), pulsos);
    return pulsos;
  }
  const cached = pulsosEmCache(placa);
  const noTurno = cached.filter((p) => (!janela.inicio || p.em >= janela.inicio) && (!janela.fim || p.em <= janela.fim));
  const inicio = noTurno.at(-1)?.em || janela.inicio;
  const fim = janela.fim;
  const agora = ateAgora(fim);
  const novos = await pulsosIntervalo(placa, inicio, agora);
  gravarPulsosCache(placa, novos);
  return pulsosEmCache(placa).filter((p) => (!janela.inicio || p.em >= janela.inicio) && (!janela.fim || p.em <= janela.fim));
}

function ateAgora(fimJanela) {
  const agora = new Date();
  const brt = new Date(agora.getTime() - 3 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  const iso = `${brt.getUTCFullYear()}-${p(brt.getUTCMonth() + 1)}-${p(brt.getUTCDate())}T${p(brt.getUTCHours())}:${p(brt.getUTCMinutes())}:${p(brt.getUTCSeconds())}`;
  if (fimJanela && iso > fimJanela) return fimJanela;
  return iso;
}

export async function pulsoAtual(placa) {
  const token = await tokenFulltrack();
  const eventos = await listarEventosAtuais(token);
  const alvo = normPlaca(placa);
  const ev = eventos.find((item) => normPlaca(item.ras_vei_placa || item.placa) === alvo);
  return ev ? pulsoDeEvento(ev) : null;
}

export function placasColeta() {
  return new Set(ativosColeta().map((a) => normPlaca(a.placa)));
}

export function caminhoesEmRotaDePulsos(pulsosPorPlaca) {
  const saida = [];
  const coleta = placasColeta();
  for (const [placa, pulsos] of Object.entries(pulsosPorPlaca || {})) {
    if (!coleta.has(normPlaca(placa))) continue;
    const trabalhadas = rotasTrabalhadas(pulsos || []);
    if (!trabalhadas.length) continue;
    const atual = trabalhadas.find((r) => {
      const ultimo = pulsos.at(-1);
      return ultimo && dentroRota(r.codigo, ultimo);
    }) || trabalhadas.at(-1);
    saida.push({
      placa: normPlaca(placa),
      rota: atual.codigo,
      em: atual.saida,
      minutos: atual.minutos,
      km: atual.km,
    });
  }
  return saida;
}

export async function caminhoesEmRota() {
  const token = await tokenFulltrack();
  const eventos = await listarEventosAtuais(token);
  const coleta = placasColeta();
  const porPlaca = {};
  const agora = ateAgora(null);
  const inicio = new Date(Date.now() - 25 * 60 * 1000);
  const brt = new Date(inicio.getTime() - 3 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  const inicioIso = `${brt.getUTCFullYear()}-${p(brt.getUTCMonth() + 1)}-${p(brt.getUTCDate())}T${p(brt.getUTCHours())}:${p(brt.getUTCMinutes())}:${p(brt.getUTCSeconds())}`;
  for (const ev of eventos) {
    const pulso = pulsoDeEvento(ev);
    if (!pulso || !coleta.has(normPlaca(pulso.placa))) continue;
    gravarPulsosCache(pulso.placa, [pulso]);
  }
  const placas = [...coleta];
  for (const placa of placas) {
    const recentes = pulsosEmCache(placa).filter((x) => x.em >= inicioIso);
    if (recentes.length >= 8) {
      porPlaca[placa] = recentes;
      continue;
    }
    try {
      const hist = await pulsosIntervalo(placa, inicioIso, agora);
      gravarPulsosCache(placa, hist);
      porPlaca[placa] = pulsosEmCache(placa).filter((x) => x.em >= inicioIso);
    } catch {
      porPlaca[placa] = recentes;
    }
  }
  return caminhoesEmRotaDePulsos(porPlaca);
}

export function diferencaMin(a, b) {
  if (!a || !b) return null;
  const ms = Math.abs(emMs(a) - emMs(b));
  if (!Number.isFinite(ms)) return null;
  return Math.round(ms / 60000);
}

export function trabalhouNaRota(pulsos, codigo) {
  return visitasTrabalhoRota(pulsos || [], codigo).length > 0;
}

export { geoContem, distanciaBases, carregarRotas };
