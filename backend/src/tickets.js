export function planejarTickets(viagens = []) {
  const gravar = [];
  const alertas = [];
  const vistos = new Set();
  for (const [i, viagem] of viagens.entries()) {
    const numero = String(viagem?.ticket?.numero || '').trim();
    if (!numero) continue;
    if (vistos.has(numero)) {
      alertas.push(`Ticket ${numero} repetido neste BDO.`);
      continue;
    }
    vistos.add(numero);
    gravar.push({ numero, viagem: i + 1 });
  }
  return { gravar, alertas };
}
