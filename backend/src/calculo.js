import { emMs } from './tempo.js';

export function numDecimal(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Peso e km: ponto é milhar (19.290 = 19290). Vírgula continua decimal. */
export function numMilhar(v) {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function num(v) {
  return numMilhar(v);
}

function campoMotorista(campo) {
  if (campo && typeof campo === 'object' && campo.trafego != null && campo.trafego !== '') return campo.trafego;
  if (campo && typeof campo === 'object' && 'motorista' in campo) return campo.motorista;
  return campo;
}

export function valorMotorista(campo) {
  return campoMotorista(campo);
}

export function calcularBdo(payload = {}) {
  const saidaKm = num(campoMotorista(payload.saida?.km));
  const chegadaKm = num(campoMotorista(payload.chegada?.km));
  const saidaHori = numDecimal(campoMotorista(payload.saida?.horimetro));
  const chegadaHori = numDecimal(campoMotorista(payload.chegada?.horimetro));
  const viagens = Array.isArray(payload.viagens) ? payload.viagens : [];
  const viagensComTicket = viagens.filter((v) => v?.ticket?.numero || v?.ticket?.peso_liquido);
  let toneladas = 0;
  for (const viagem of viagens) {
    const liquido = num(campoMotorista(viagem?.ticket?.peso_liquido));
    if (liquido !== null) toneladas += liquido / 1000;
  }
  const kmTotal = saidaKm !== null && chegadaKm !== null ? chegadaKm - saidaKm : null;
  const horasHorimetro = saidaHori !== null && chegadaHori !== null ? chegadaHori - saidaHori : null;
  return {
    km_total: kmTotal,
    horas_horimetro: horasHorimetro,
    viagens: viagensComTicket.length || viagens.length,
    toneladas: Math.round(toneladas * 100) / 100,
  };
}

function horaDe(valor) {
  const s = String(campoMotorista(valor) || '');
  const m = s.match(/T(\d{2}):(\d{2})/) || s.match(/^(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}

function somarDiaData(data) {
  const m = String(data || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
}

function dataTicketAceita(dataBdo, dataTicket, horaTicket, horaSaida) {
  if (!dataBdo || !dataTicket) return true;
  if (dataTicket === dataBdo) return true;
  return Boolean(horaSaida && horaTicket && horaTicket < horaSaida && dataTicket === somarDiaData(dataBdo));
}

export function conferirTicket(bdo, ticket) {
  const alertas = [];
  const entrada = num(ticket?.peso_entrada);
  const saida = num(ticket?.peso_saida);
  const liquido = num(ticket?.peso_liquido);
  if (entrada !== null && saida !== null && liquido !== null && entrada - saida !== liquido) {
    alertas.push('Peso de entrada menos saída não bate com o líquido.');
  }
  const placaBdo = String(bdo?.placa || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const placaTicket = String(ticket?.placa || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (placaBdo && placaTicket && placaBdo !== placaTicket) {
    alertas.push('Placa do ticket diferente da placa do BDO.');
  }
  const rotaBdo = String(bdo?.roteiro || '').trim().toUpperCase();
  const rotaTicket = String(ticket?.rota || '').trim().toUpperCase();
  if (rotaBdo && rotaTicket && rotaBdo !== rotaTicket) {
    alertas.push('Rota do ticket diferente do roteiro do BDO.');
  }
  const dataBdo = String(bdo?.data || '').slice(0, 10);
  const dataTicket = String(ticket?.entrada_em || ticket?.data || '').slice(0, 10);
  const horaTicket = horaDe(ticket?.entrada_em || ticket?.data);
  const horaSaida = horaDe(bdo?.saida_hora || bdo?.saida?.hora);
  if (!dataTicketAceita(dataBdo, dataTicket, horaTicket, horaSaida)) {
    alertas.push('Data do ticket diferente da data do BDO.');
  }
  const rastreioAterro = bdo?.aterro_rastreio_entrada || bdo?.aterro?.chegada_hora?.rastreio;
  const ticketEntrada = ticket?.entrada_em;
  if (rastreioAterro && ticketEntrada) {
    const diff = Math.abs(emMs(ticketEntrada) - emMs(rastreioAterro));
    if (Number.isFinite(diff) && diff > 15 * 60 * 1000) {
      alertas.push('Horário do ticket difere do rastreio no aterro em mais de 15 min.');
    }
  }
  return alertas;
}

export function validarCrescente(payload = {}) {
  const avisos = [];
  const pontos = [];
  const push = (rotulo, hora, km) => {
    const h = campoMotorista(hora);
    const k = num(campoMotorista(km));
    if (h || k !== null) pontos.push({ rotulo, hora: h, km: k, ms: h ? emMs(h) : NaN });
  };
  push('saída da garagem', payload.saida?.hora, payload.saida?.km);
  for (const [i, viagem] of (payload.viagens || []).entries()) {
    push(`viagem ${i + 1} setor chegada`, viagem.setor?.chegada_hora, viagem.setor?.chegada_km);
    push(`viagem ${i + 1} setor saída`, viagem.setor?.saida_hora, viagem.setor?.saida_km);
    push(`viagem ${i + 1} aterro chegada`, viagem.aterro?.chegada_hora, viagem.aterro?.chegada_km);
    push(`viagem ${i + 1} aterro saída`, viagem.aterro?.saida_hora, viagem.aterro?.saida_km);
  }
  push('chegada na garagem', payload.chegada?.hora, payload.chegada?.km);
  for (let i = 1; i < pontos.length; i += 1) {
    const ant = pontos[i - 1];
    const atu = pontos[i];
    if (ant.km !== null && atu.km !== null && atu.km < ant.km) {
      avisos.push(`Km de ${atu.rotulo} menor que o de ${ant.rotulo}.`);
    }
    if (Number.isFinite(ant.ms) && Number.isFinite(atu.ms)) {
      let atuMs = atu.ms;
      if (atuMs < ant.ms && atuMs + 24 * 60 * 60 * 1000 >= ant.ms) atuMs += 24 * 60 * 60 * 1000;
      if (atuMs < ant.ms) avisos.push(`Horário de ${atu.rotulo} anterior ao de ${ant.rotulo}.`);
    }
  }
  return avisos;
}

export function campoAuto(motorista, rastreio = null, origem = 'motorista', registradoEm) {
  return {
    rastreio: rastreio ?? null,
    motorista: motorista ?? null,
    origem: rastreio != null && motorista != null && String(rastreio) !== String(motorista)
      ? 'motorista'
      : (rastreio != null && (motorista == null || motorista === '') ? 'rastreio' : origem),
    registrado_em: registradoEm,
  };
}
