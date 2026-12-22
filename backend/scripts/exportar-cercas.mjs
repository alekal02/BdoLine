import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('C:/Projetos/Soltura/backend/data/soltura.db', { readOnly: true });
const nomes = ['ATERRO', 'BASE', 'Base compactadores'];
const rows = db.prepare(
  `SELECT nome, tipo, modo, centro_lat, centro_lon, raio_m, poligono, origem FROM cercas WHERE nome IN (?, ?, ?)`,
).all(...nomes);
if (rows.length !== 3) {
  console.error('cercas_encontradas=' + rows.length);
  process.exit(1);
}
const saida = rows.map((r) => ({
  nome: r.nome,
  tipo: r.tipo,
  modo: r.modo,
  centro_lat: r.centro_lat,
  centro_lon: r.centro_lon,
  raio_m: r.raio_m,
  poligono: r.poligono ? JSON.parse(r.poligono) : null,
  origem: r.origem,
}));
fs.mkdirSync('c:/Projetos/BDOLine/backend/geo', { recursive: true });
fs.writeFileSync('c:/Projetos/BDOLine/backend/geo/cercas.json', JSON.stringify(saida));
console.log('cercas=' + saida.map((c) => c.nome).join(','));
