export function pertenceAoMotorista(bdo, usuario) {
  if (!bdo || !usuario) return false;
  const mat = String(bdo.motorista_matricula || bdo.payload?.motorista_matricula || '').trim();
  if (mat) return mat === String(usuario.matricula || '').trim();
  const id = bdo.motorista_id ?? bdo.payload?.motorista_id;
  return id != null && usuario.colaborador_id != null && String(id) === String(usuario.colaborador_id);
}

export function filtrarDoMotorista(lista, usuario) {
  return (lista || []).filter((item) => pertenceAoMotorista(item.bdo || item, usuario));
}

export function marcarDono(bdo, usuario) {
  if (!bdo || !usuario) return bdo;
  bdo.motorista_matricula = usuario.matricula || '';
  bdo.motorista_id = usuario.colaborador_id || bdo.motorista_id || null;
  if (bdo.payload) {
    bdo.payload.motorista_matricula = bdo.motorista_matricula;
    bdo.payload.motorista_id = bdo.motorista_id;
  }
  return bdo;
}
