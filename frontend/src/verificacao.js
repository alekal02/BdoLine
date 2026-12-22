function numMilhar(v) {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function numDecimal(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function motoristaDe(campo) {
  if (campo && typeof campo === 'object' && 'motorista' in campo) {
    if (campo.motorista === null || campo.motorista === undefined || campo.motorista === '') return null;
    return campo.motorista;
  }
  if (campo === null || campo === undefined || campo === '') return null;
  return campo;
}

function isoDe(valor) {
  if (valor && typeof valor === 'object') return valor.motorista || '';
  return valor || '';
}

function emMs(valor) {
  const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

function digitosPeso(v) {
  const n = numMilhar(v);
  if (n == null) return 0;
  return String(Math.round(Math.abs(n))).length;
}

export function perguntasMotorista(payload = {}, contexto = {}) {
  const perguntas = [];
  const pontos = [];
  const push = (rotulo, hora, km) => {
    pontos.push({ rotulo, hora: isoDe(hora), km: numMilhar(motoristaDe(km) ?? km) });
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
    if (ant.km != null && atu.km != null && atu.km < ant.km) {
      perguntas.push({ codigo: 'km_menor', texto: `Km de ${atu.rotulo} menor que o de ${ant.rotulo}. Está certo?` });
    }
    if (ant.hora && atu.hora) {
      const atuMs = emMs(atu.hora);
      const antMs = emMs(ant.hora);
      if (Number.isFinite(atuMs) && Number.isFinite(antMs) && atuMs < antMs) {
        perguntas.push({ codigo: 'hora_menor', texto: `Horário de ${atu.rotulo} anterior ao de ${ant.rotulo}. Está certo?` });
      }
    }
  }
  const kmPainel = numMilhar(motoristaDe(payload.saida?.km));
  const kmAnterior = numMilhar(contexto.km_ultimo_bdo);
  if (kmPainel != null && kmAnterior != null && kmPainel < kmAnterior) {
    perguntas.push({
      codigo: 'km_painel_menor',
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
        texto: 'Horas de horímetro maiores que o tempo entre saída e chegada. Está certo?',
      });
    }
  }
  const vistos = new Set(contexto.tickets_outros || []);
  for (const [i, viagem] of (payload.viagens || []).entries()) {
    const t = viagem?.ticket || {};
    const entrada = numMilhar(t.peso_entrada);
    const saida = numMilhar(t.peso_saida);
    const liquido = numMilhar(t.peso_liquido);
    if (entrada != null && saida != null && liquido != null && entrada - saida !== liquido) {
      perguntas.push({ codigo: 'peso_conta', texto: `Viagem ${i + 1}: entrada menos saída não bate com o líquido. Está certo?` });
    }
    for (const [nome, valor] of [['entrada', t.peso_entrada], ['saída', t.peso_saida], ['líquido', t.peso_liquido]]) {
      if (valor === '' || valor == null) continue;
      if (digitosPeso(valor) > 0 && digitosPeso(valor) <= 3) {
        perguntas.push({ codigo: 'peso_curto', texto: `Viagem ${i + 1}: peso de ${nome} com 3 dígitos ou menos. Está certo?` });
      }
    }
    const numero = String(t.numero || '').trim();
    if (numero && vistos.has(numero)) {
      perguntas.push({ codigo: 'ticket_repetido', texto: `Ticket ${numero} repetido. Está certo?` });
    }
    if (numero) vistos.add(numero);
    const vazios = contexto.pesos_vazios_placa || [];
    if (saida != null && vazios.length >= 5) {
      const media = vazios.reduce((s, n) => s + n, 0) / vazios.length;
      if (media > 0 && Math.abs(saida - media) / media > 0.25) {
        perguntas.push({
          codigo: 'peso_vazio_diferente',
          texto: `Viagem ${i + 1}: peso vazio muito diferente dos tickets anteriores desta placa. Está certo?`,
        });
      }
    }
  }
  return perguntas;
}

export function mesmoHorario(a, b) {
  const ha = String(a || '').match(/T(\d{2}:\d{2})/) || String(a || '').match(/^(\d{2}:\d{2})/);
  const hb = String(b || '').match(/T(\d{2}:\d{2})/) || String(b || '').match(/^(\d{2}:\d{2})/);
  if (ha && hb) return ha[1] === hb[1];
  return String(a || '') === String(b || '');
}
