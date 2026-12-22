import { calcularBdo, conferirTicket, validarCrescente } from '../src/calculo.js';

const payload = {
  ativo: 'CCL-017',
  placa: 'SDK8H37',
  roteiro: '02D16',
  data: '2026-12-19',
  turno: 'manha',
  saida: { hora: '2026-12-19T07:07:00', km: 83232, horimetro: 10154 },
  viagens: [{
    setor: {
      chegada_hora: '2026-12-19T08:57:00', chegada_km: 83244,
      saida_hora: '2026-12-19T13:43:00', saida_km: 83287,
    },
    aterro: {
      chegada_hora: '2026-12-19T14:08:00', chegada_km: 83299,
      saida_hora: '2026-12-19T14:41:00', saida_km: 83304,
    },
    ticket: {
      numero: '417158',
      placa: 'SDK8H37',
      rota: '02D16',
      produto: 'RSD',
      peso_entrada: 19290,
      peso_saida: 11050,
      peso_liquido: 8240,
      entrada_em: '2026-12-19T14:14:00',
      saida_em: '2026-12-19T14:41:00',
    },
  }],
  chegada: { hora: '2026-12-19T15:43:00', km: 83323, horimetro: 10161 },
};

const calc = calcularBdo(payload);
const alertasTicket = conferirTicket(payload, payload.viagens[0].ticket);
const avisos = validarCrescente(payload);
const ok = calc.km_total === 91
  && calc.horas_horimetro === 7
  && calc.viagens === 1
  && calc.toneladas === 8.24
  && alertasTicket.length === 0
  && avisos.length === 0;

console.log(JSON.stringify({ calc, alertasTicket, avisos, ok }, null, 2));
if (!ok) process.exit(1);
