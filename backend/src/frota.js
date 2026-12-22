/** Relação prefixo → placa copiada de C:\Projetos\Soltura (somente leitura). */
export const COLETA_LISTA = [
  ['CCL-001', 'SDI2B97'], ['CCL-002', 'SDI4H17'], ['CCL-003', 'SDG1J76'], ['CCL-004', 'SDF5G66'],
  ['CCL-005', 'SDJ5A17'], ['CCL-006', 'SDJ6C47'], ['CCL-007', 'SDE5I26'], ['CCL-008', 'SDG6D46'],
  ['CCL-009', 'SDE6B76'], ['CCL-010', 'SDN8J06'], ['CCL-011', 'SDN9G76'], ['CCL-012', 'SDN8F66'],
  ['CCL-013', 'SDO2J06'], ['CCL-014', 'SDI4I97'], ['CCL-015', 'SDI1H97'], ['CCL-016', 'SDM4D87'],
  ['CCL-017', 'SDK8H37'], ['CCL-018', 'RBM8I85'], ['CCL-019', 'SDO5B17'], ['CCL-020', 'SDN6J87'],
  ['CCL-021', 'SCW4F36'], ['CCL-022', 'SCH9B28'], ['CCL-023', 'RBL0C01'], ['CCL-024', 'RBM2G21'],
  ['CCL-025', 'RBK7H47'],
  ['CCL', 'VCK0D86'], ['CCL', 'VBB5G81'], ['CCL', 'VBD5E96'], ['CCL', 'VBE5G52'],
  ['Truck 04', 'VCE0E14'],
  ['DA', 'SCN4B49'], ['DA', 'SCN2I79'],
  ['Entulho', 'SCN3G79'],
];

export function normPlaca(placa) {
  return String(placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function fmtPlaca(placa) {
  const n = normPlaca(placa);
  if (n.length === 7) return `${n.slice(0, 3)}${n.slice(3)}`;
  return n;
}

export function ativosColeta() {
  return COLETA_LISTA.map(([prefixo, placa]) => ({
    prefixo,
    placa: normPlaca(placa),
    rotulo: `${prefixo} · ${normPlaca(placa)}`,
  }));
}

export function acharPorPlaca(placa) {
  const n = normPlaca(placa);
  if (!n) return null;
  const row = COLETA_LISTA.find(([, p]) => normPlaca(p) === n);
  return row ? { prefixo: row[0], placa: n } : null;
}

export function acharAtivo(prefixoOuPlaca, placaInformada) {
  const porPlaca = acharPorPlaca(placaInformada || prefixoOuPlaca);
  if (porPlaca) return porPlaca;
  const bruto = String(prefixoOuPlaca || '').trim().toUpperCase();
  if (!bruto) return null;
  const mesmos = COLETA_LISTA.filter(([prefixo]) => prefixo.toUpperCase() === bruto);
  if (mesmos.length === 1) return { prefixo: mesmos[0][0], placa: normPlaca(mesmos[0][1]) };
  if (mesmos.length > 1) return null;
  const soNumero = bruto.replace(/^CCL-?/, '').replace(/^0+/, '') || bruto;
  const porNumero = COLETA_LISTA.filter(([prefixo]) => {
    const n = prefixo.replace(/^CCL-?/, '').replace(/^0+/, '');
    return n === soNumero && /^CCL-\d+/.test(prefixo);
  });
  if (porNumero.length === 1) return { prefixo: porNumero[0][0], placa: normPlaca(porNumero[0][1]) };
  return null;
}
