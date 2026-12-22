export function normalizarBusca(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function filtrarPorNome(lista, termo, papel) {
  const t = normalizarBusca(termo);
  return (lista || []).filter((c) => {
    if (papel && c.papel !== papel) return false;
    if (!t) return true;
    return normalizarBusca(c.nome).includes(t);
  });
}

export function filtrarTrafego(lista, termo, soMotoristas = true) {
  const t = normalizarBusca(termo);
  return (lista || []).filter((c) => {
    if (soMotoristas && c.papel !== 'motorista' && !/motorista/i.test(c.cargo || '')) return false;
    if (!t) return true;
    return normalizarBusca(c.nome).includes(t) || String(c.matricula || '').includes(String(termo || '').trim());
  });
}
