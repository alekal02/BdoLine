import { haversine } from './geo.js';
import { emMs } from './tempo.js';
import { numDecimal, numMilhar, valorMotorista } from './calculo.js';

const GAP_SINAL_MS = 5 * 60 * 1000;
const SALTO_KMH = 120;
const CRUZ_MIN = 15;
const CRUZ_KM = 3;

function chavePulso(p) {
  return `${p?.em || ''}|${p?.lat ?? ''}|${p?.lon ?? ''}`;
}

function coordZerada(p) {
  const lat = Number(p?.lat);
  const lon = Number(p?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return true;
  return lat === 0 && lon === 0;
}

function velEntre(a, b) {
  const dt = (emMs(b.em) - emMs(a.em)) / 1000;
  if (!(dt > 0)) return 0;
  return (haversine(a.lat, a.lon, b.lat, b.lon) / dt) * 3.6;
}

export function classificarPulsos(pulsos, agoraIso = null) {
  const originais = [...(pulsos || [])];
  const marcados = [];
  const usados = [];
  const vistos = new Set();
  let anteriorOriginal = null;
  let anteriorUsado = null;
  for (const bruto of originais) {
    const p = { ...bruto };
    const marcas = [];
    const chave = chavePulso(p);
    if (vistos.has(chave)) marcas.push('repetido');
    vistos.add(chave);
    if (anteriorOriginal && String(p.em) < String(anteriorOriginal.em)) marcas.push('fora_de_ordem');
    if (agoraIso && String(p.em) > String(agoraIso)) marcas.push('futuro');
    if (coordZerada(p)) marcas.push('coordenada_zerada');
    if (anteriorUsado && !marcas.length && velEntre(anteriorUsado, p) > SALTO_KMH) marcas.push('salto_120');
    p.marcas = marcas;
    p.descartado = marcas.length > 0;
    marcados.push(p);
    if (!p.descartado) {
      usados.push(bruto);
      anteriorUsado = bruto;
    }
    anteriorOriginal = bruto;
  }
  usados.sort((a, b) => emMs(a.em) - emMs(b.em));
  return { marcados, usados, descartados: marcados.filter((p) => p.descartado) };
}

const DESLOC_SEM_SINAL_M = 200;

export function intervalosSemSinal(pulsos) {
  const lista = [...(pulsos || [])].sort((a, b) => emMs(a.em) - emMs(b.em));
  const gaps = [];
  for (let i = 1; i < lista.length; i += 1) {
    const ant = lista[i - 1];
    const atu = lista[i];
    const dt = emMs(atu.em) - emMs(ant.em);
    if (!(dt > GAP_SINAL_MS)) continue;
    const dist = haversine(ant.lat, ant.lon, atu.lat, atu.lon);
    if (dist > DESLOC_SEM_SINAL_M) gaps.push({ inicio: ant.em, fim: atu.em });
  }
  return gaps;
}

export function instanteAproximado(iso, gaps) {
  if (!iso) return false;
  return (gaps || []).some((g) => iso > g.inicio && iso < g.fim);
}

export function analisarHodometro(pulsos) {
  const lista = [...(pulsos || [])].sort((a, b) => emMs(a.em) - emMs(b.em));
  let diminuiu = false;
  let saltou = false;
  let odoKm = 0;
  let gpsKm = 0;
  let temOdo = false;
  for (let i = 1; i < lista.length; i += 1) {
    const a = lista[i - 1];
    const b = lista[i];
    gpsKm += haversine(a.lat, a.lon, b.lat, b.lon) / 1000;
    const ka = Number(a.km);
    const kb = Number(b.km);
    if (!(ka > 0) || !(kb > 0)) continue;
    temOdo = true;
    const da = ka >= 100000 ? ka / 1000 : ka;
    const db = kb >= 100000 ? kb / 1000 : kb;
    if (db < da) {
      diminuiu = true;
      continue;
    }
    const delta = db - da;
    const gps = haversine(a.lat, a.lon, b.lat, b.lon) / 1000;
    if (delta > Math.max(5, gps * 3 + 2)) saltou = true;
    else odoKm += delta;
  }
  const usar = temOdo && !diminuiu && !saltou;
  let diferenca_pct = null;
  let marca_10pct = false;
  if (usar && gpsKm > 0.5) {
    diferenca_pct = Math.abs(odoKm - gpsKm) / gpsKm * 100;
    marca_10pct = diferenca_pct > 10;
  }
  return {
    usar_hodometro: usar,
    diminuiu,
    saltou,
    odo_km: Math.round(odoKm * 10) / 10,
    gps_km: Math.round(gpsKm * 10) / 10,
    diferenca_pct: diferenca_pct == null ? null : Math.round(diferenca_pct * 10) / 10,
    marca_10pct,
  };
}

function horaDe(valor) {
  const s = String(valor && typeof valor === 'object' && 'motorista' in valor ? valor.motorista : valor || '');
  const m = s.match(/T(\d{2}):(\d{2})/) || s.match(/^(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}

function isoDe(valor) {
  if (valor && typeof valor === 'object') return valor.motorista || valor.rastreio || '';
  return valor || '';
}

function rastreadorDe(campo) {
  if (campo && typeof campo === 'object') return campo.rastreio ?? null;
  return null;
}

function motoristaDe(campo) {
  const v = valorMotorista(campo);
  if (v === null || v === undefined || v === '') return null;
  return v;
}

function minutosEntre(a, b) {
  if (!a || !b) return null;
  const ms = Math.abs(emMs(a) - emMs(b));
  if (!Number.isFinite(ms)) return null;
  return ms / 60000;
}

function origemAutomatica(origem) {
  return origem === 'rastreio' || origem === 'calculado' || origem === 'aproximado';
}

export function estadoCruzamento({ motorista, rastreio, tipo, origem, fonte }) {
  const temM = motorista != null && motorista !== '';
  const temR = rastreio != null && rastreio !== '';
  if (fonte !== 'ticket' && origemAutomatica(origem) && temR) {
    return { estado: 'so_rastreio', motorista: temM ? motorista : null, rastreio };
  }
  if (!temM && !temR) return { estado: 'sem_dado', motorista: null, rastreio: null };
  if (temM && !temR) return { estado: 'so_motorista', motorista, rastreio: null };
  if (!temM && temR) return { estado: 'so_rastreio', motorista: null, rastreio };
  if (tipo === 'km') {
    const dm = numMilhar(motorista);
    const dr = numMilhar(rastreio);
    if (dm == null || dr == null) return { estado: 'divergente', motorista, rastreio };
    const ok = Math.abs(dm - dr) <= CRUZ_KM;
    return { estado: ok ? 'confirmado' : 'divergente', motorista, rastreio };
  }
  const diff = minutosEntre(String(motorista).length <= 5 ? `1970-01-01T${motorista}:00` : motorista,
    String(rastreio).length <= 5 ? `1970-01-01T${rastreio}:00` : rastreio);
  const ok = diff != null && diff <= CRUZ_MIN;
  return { estado: ok ? 'confirmado' : 'divergente', motorista, rastreio };
}

function empurrarCruz(lista, nome, campo, tipo) {
  lista.push({
    campo: nome,
    tipo,
    origem: campo?.origem || null,
    ...estadoCruzamento({
      motorista: motoristaDe(campo),
      rastreio: rastreadorDe(campo),
      tipo,
      origem: campo?.origem,
    }),
    aproximado: Boolean(campo?.aproximado || campo?.origem === 'aproximado'),
  });
}

function aplicarResolucoes(cruzamentos, resolucoes) {
  const resolvidos = new Set((resolucoes || []).map((r) => r.campo).filter(Boolean));
  return (cruzamentos || []).map((c) => {
    if (c.estado === 'divergente' && resolvidos.has(c.campo)) {
      return { ...c, estado: 'confirmado', resolvido: true };
    }
    return c;
  });
}

export function cruzarBdo(payload = {}) {
  const campos = [];
  empurrarCruz(campos, 'saida.hora', payload.saida?.hora, 'hora');
  empurrarCruz(campos, 'saida.km', payload.saida?.km, 'km');
  for (const [i, viagem] of (payload.viagens || []).entries()) {
    empurrarCruz(campos, `viagem${i + 1}.setor.chegada_hora`, viagem.setor?.chegada_hora, 'hora');
    empurrarCruz(campos, `viagem${i + 1}.setor.chegada_km`, viagem.setor?.chegada_km, 'km');
    empurrarCruz(campos, `viagem${i + 1}.setor.saida_hora`, viagem.setor?.saida_hora, 'hora');
    empurrarCruz(campos, `viagem${i + 1}.setor.saida_km`, viagem.setor?.saida_km, 'km');
    empurrarCruz(campos, `viagem${i + 1}.aterro.chegada_hora`, viagem.aterro?.chegada_hora, 'hora');
    empurrarCruz(campos, `viagem${i + 1}.aterro.chegada_km`, viagem.aterro?.chegada_km, 'km');
    empurrarCruz(campos, `viagem${i + 1}.aterro.saida_hora`, viagem.aterro?.saida_hora, 'hora');
    empurrarCruz(campos, `viagem${i + 1}.aterro.saida_km`, viagem.aterro?.saida_km, 'km');
    const ticket = viagem.ticket || {};
    if (ticket.entrada_em || viagem.aterro?.chegada_hora?.rastreio) {
      campos.push({
        campo: `viagem${i + 1}.ticket.entrada`,
        tipo: 'hora',
        ...estadoCruzamento({
          motorista: ticket.entrada_em || null,
          rastreio: viagem.aterro?.chegada_hora?.rastreio || null,
          tipo: 'hora',
          fonte: 'ticket',
        }),
      });
    }
  }
  empurrarCruz(campos, 'chegada.hora', payload.chegada?.hora, 'hora');
  empurrarCruz(campos, 'chegada.km', payload.chegada?.km, 'km');
  return campos;
}

export function corDoBdo(cruzamentos = [], extras = {}) {
  if ((cruzamentos || []).some((c) => c.estado === 'divergente')) return 'vermelho';
  if (extras.hodometro_marcado) return 'amarelo';
  if ((cruzamentos || []).some((c) => c.aproximado)) return 'amarelo';
  const soMotorista = (cruzamentos || []).filter((c) => c.estado === 'so_motorista');
  const relevantes = soMotorista.filter((c) => !(c.campo === 'saida.km' && extras.km_painel_ok));
  if (relevantes.length) return 'amarelo';
  return 'verde';
}

function pontosSequencia(payload) {
  const pontos = [];
  const push = (rotulo, hora, km) => {
    pontos.push({
      rotulo,
      hora: isoDe(hora),
      km: numMilhar(motoristaDe(km) ?? km),
    });
  };
  push('saída da garagem', payload.saida?.hora, payload.saida?.km);
  for (const [i, viagem] of (payload.viagens || []).entries()) {
    push(`viagem ${i + 1} setor chegada`, viagem.setor?.chegada_hora, viagem.setor?.chegada_km);
    push(`viagem ${i + 1} setor saída`, viagem.setor?.saida_hora, viagem.setor?.saida_km);
    push(`viagem ${i + 1} aterro chegada`, viagem.aterro?.chegada_hora, viagem.aterro?.chegada_km);
    push(`viagem ${i + 1} aterro saída`, viagem.aterro?.saida_hora, viagem.aterro?.saida_km);
  }
  push('chegada na garagem', payload.chegada?.hora, payload.chegada?.km);
  return pontos;
}

function digitosPeso(v) {
  const n = numMilhar(v);
  if (n == null) return 0;
  return String(Math.round(Math.abs(n))).length;
}

export function perguntasMotorista(payload = {}, contexto = {}) {
  const perguntas = [];
  const pontos = pontosSequencia(payload);
  for (let i = 1; i < pontos.length; i += 1) {
    const ant = pontos[i - 1];
    const atu = pontos[i];
    if (ant.km != null && atu.km != null && atu.km < ant.km) {
      perguntas.push({
        codigo: 'km_menor',
        campo: atu.rotulo,
        texto: `Km de ${atu.rotulo} menor que o de ${ant.rotulo}. Está certo?`,
      });
    }
    if (ant.hora && atu.hora) {
      const atuMs = emMs(atu.hora);
      const antMs = emMs(ant.hora);
      if (Number.isFinite(atuMs) && Number.isFinite(antMs) && atuMs < antMs) {
        perguntas.push({
          codigo: 'hora_menor',
          campo: atu.rotulo,
          texto: `Horário de ${atu.rotulo} anterior ao de ${ant.rotulo}. Está certo?`,
        });
      }
    }
  }
  const kmPainel = numMilhar(motoristaDe(payload.saida?.km));
  const kmAnterior = numMilhar(contexto.km_ultimo_bdo);
  if (kmPainel != null && kmAnterior != null && kmPainel < kmAnterior) {
    perguntas.push({
      codigo: 'km_painel_menor',
      campo: 'saida.km',
      texto: `Km do painel menor que o do último BDO desta placa (${kmAnterior}). Está certo?`,
    });
  }
  const hSaida = numDecimal(motoristaDe(payload.saida?.horimetro));
  const hChegada = numDecimal(motoristaDe(payload.chegada?.horimetro));
  const tSaida = isoDe(payload.saida?.hora);
  const tChegada = isoDe(payload.chegada?.hora);
  if (hSaida != null && hChegada != null && tSaida && tChegada) {
    const horas = hChegada - hSaida;
    let dtH = (emMs(tChegada) - emMs(tSaida)) / 3600000;
    if (dtH < 0) dtH += 24;
    if (horas > dtH + 0.05) {
      perguntas.push({
        codigo: 'horimetro_maior',
        campo: 'horimetro',
        texto: 'Horas de horímetro maiores que o tempo entre saída e chegada. Está certo?',
      });
    }
  }
  const ticketsVistos = new Set(contexto.tickets_outros || []);
  for (const [i, viagem] of (payload.viagens || []).entries()) {
    const t = viagem?.ticket || {};
    if (!t.numero && t.peso_entrada == null && t.peso_saida == null && t.peso_liquido == null) continue;
    const entrada = numMilhar(t.peso_entrada);
    const saida = numMilhar(t.peso_saida);
    const liquido = numMilhar(t.peso_liquido);
    if (entrada != null && saida != null && liquido != null && entrada - saida !== liquido) {
      perguntas.push({
        codigo: 'peso_conta',
        campo: `ticket.${i + 1}`,
        texto: `Viagem ${i + 1}: entrada menos saída não bate com o líquido. Está certo?`,
      });
    }
    for (const [nome, valor] of [['entrada', t.peso_entrada], ['saída', t.peso_saida], ['líquido', t.peso_liquido]]) {
      if (valor === '' || valor == null) continue;
      if (digitosPeso(valor) > 0 && digitosPeso(valor) <= 3) {
        perguntas.push({
          codigo: 'peso_curto',
          campo: `ticket.${i + 1}.${nome}`,
          texto: `Viagem ${i + 1}: peso de ${nome} com 3 dígitos ou menos. Está certo?`,
        });
      }
    }
    const numero = String(t.numero || '').trim();
    if (numero && ticketsVistos.has(numero)) {
      perguntas.push({
        codigo: 'ticket_repetido',
        campo: `ticket.${i + 1}`,
        texto: `Ticket ${numero} repetido. Está certo?`,
      });
    }
    if (numero) ticketsVistos.add(numero);
    const vazios = contexto.pesos_vazios_placa || [];
    if (saida != null && vazios.length >= 5) {
      const media = vazios.reduce((s, n) => s + n, 0) / vazios.length;
      if (media > 0 && Math.abs(saida - media) / media > 0.25) {
        perguntas.push({
          codigo: 'peso_vazio_diferente',
          campo: `ticket.${i + 1}.peso_saida`,
          texto: `Viagem ${i + 1}: peso vazio muito diferente dos tickets anteriores desta placa. Está certo?`,
        });
      }
    }
  }
  return perguntas;
}

export function verificarBdo(payload = {}, contexto = {}) {
  const cruzamentos = aplicarResolucoes(cruzarBdo(payload), payload.resolucoes);
  const perguntas = perguntasMotorista(payload, contexto);
  const kmPainel = numMilhar(motoristaDe(payload.saida?.km));
  const kmAnterior = numMilhar(contexto.km_ultimo_bdo);
  const extras = {
    aproximado: Boolean(cruzamentos.some((c) => c.aproximado)),
    sem_sinal: Boolean(payload.sem_sinal),
    hodometro_marcado: Boolean(payload.hodometro_marcado),
    km_painel_ok: kmPainel != null && (kmAnterior == null || kmPainel >= kmAnterior),
  };
  return {
    perguntas,
    cruzamentos,
    cor: corDoBdo(cruzamentos, extras),
    nunca_alterar: true,
  };
}

export function horaCurta(valor) {
  return horaDe(valor);
}
