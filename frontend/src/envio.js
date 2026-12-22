export function falhaDeRede(err) {
  if (!err) return false;
  if (err.offline) return true;
  if (err.status) return false;
  return true;
}

export function statusAposFalhaEnvio(err) {
  return falhaDeRede(err) ? 'aguardando' : 'rascunho';
}
