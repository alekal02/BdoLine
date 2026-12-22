import { all, get } from './db.js';
import { numMilhar, valorMotorista } from './calculo.js';

export async function contextoVerificacao(placa, id) {
  const ultimoBdo = placa
    ? await get(
      `SELECT payload FROM bdos WHERE placa = ? AND id != ? ORDER BY data DESC, atualizado_em DESC LIMIT 1`,
      [placa, id],
    )
    : null;
  let kmUltimo = null;
  if (ultimoBdo?.payload) {
    try {
      const ant = JSON.parse(ultimoBdo.payload);
      kmUltimo = numMilhar(valorMotorista(ant.chegada?.km) ?? ant.chegada?.km)
        ?? numMilhar(valorMotorista(ant.saida?.km) ?? ant.saida?.km);
    } catch { kmUltimo = null; }
  }
  const ticketsPlaca = placa
    ? await all(
      `SELECT b.payload FROM bdos b WHERE b.placa = ? AND b.id != ? ORDER BY b.data DESC LIMIT 30`,
      [placa, id],
    )
    : [];
  const pesosVazios = [];
  const ticketsOutros = [];
  for (const rowT of ticketsPlaca) {
    try {
      const ant = JSON.parse(rowT.payload || '{}');
      for (const vg of ant.viagens || []) {
        const vazio = numMilhar(vg?.ticket?.peso_saida);
        if (vazio != null) pesosVazios.push(vazio);
        if (vg?.ticket?.numero) ticketsOutros.push(String(vg.ticket.numero));
      }
    } catch { /* ignora payload antigo */ }
  }
  return {
    km_ultimo_bdo: kmUltimo,
    pesos_vazios_placa: pesosVazios,
    tickets_outros: ticketsOutros,
  };
}
