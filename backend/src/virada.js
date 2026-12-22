function horaDe(valor) {
  const s = String(valor && typeof valor === 'object' && 'motorista' in valor ? valor.motorista : valor || '');
  const m = s.match(/T(\d{2}):(\d{2})/) || s.match(/^(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}

function somarDiaData(data) {
  const m = String(data || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return data;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`;
}

function aplicar(data, saidaHora, valor) {
  const h = horaDe(valor);
  if (!h || !data) return valor && typeof valor === 'object' ? valor.motorista || '' : (valor || '');
  const dia = saidaHora && h < saidaHora ? somarDiaData(data) : data;
  return `${dia}T${h}:00`;
}

function setHora(obj, chave, data, saidaHora) {
  if (!obj || obj[chave] == null || obj[chave] === '') return;
  if (typeof obj[chave] === 'object' && 'motorista' in obj[chave]) {
    obj[chave] = { ...obj[chave], motorista: aplicar(data, saidaHora, obj[chave]) };
  } else {
    obj[chave] = aplicar(data, saidaHora, obj[chave]);
  }
}

/** Cada horário parte da saída da garagem: só vai ao dia seguinte se a hora for menor que a da saída. */
export function normalizarVirada(payload = {}) {
  const data = String(payload.data || '').slice(0, 10);
  const saidaHora = horaDe(payload.saida?.hora);
  setHora(payload.saida, 'hora', data, saidaHora);
  for (const viagem of payload.viagens || []) {
    setHora(viagem.setor, 'chegada_hora', data, saidaHora);
    setHora(viagem.setor, 'saida_hora', data, saidaHora);
    setHora(viagem.aterro, 'chegada_hora', data, saidaHora);
    setHora(viagem.aterro, 'saida_hora', data, saidaHora);
    if (viagem.ticket) {
      if (viagem.ticket.entrada_em) viagem.ticket.entrada_em = aplicar(data, saidaHora, viagem.ticket.entrada_em);
      if (viagem.ticket.saida_em) viagem.ticket.saida_em = aplicar(data, saidaHora, viagem.ticket.saida_em);
    }
  }
  setHora(payload.almoco, 'inicio', data, saidaHora);
  setHora(payload.almoco, 'termino', data, saidaHora);
  setHora(payload.chegada, 'hora', data, saidaHora);
  if (payload.troca_equipe?.horario) {
    payload.troca_equipe.horario = aplicar(data, saidaHora, payload.troca_equipe.horario);
  }
  return payload;
}
