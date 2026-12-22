/** Ponto dentro de círculo (haversine) ou de polígono GeoJSON. */
export function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const p = Math.PI / 180;
  const dlat = (lat2 - lat1) * p;
  const dlon = (lon2 - lon1) * p;
  const a = Math.sin(dlat / 2) ** 2
    + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dlon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function anelContem(anel, x, y) {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const xi = anel[i][0];
    const yi = anel[i][1];
    const xj = anel[j][0];
    const yj = anel[j][1];
    const cruza = (yi > y) !== (yj > y)
      && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

function poligonoContem(coords, x, y) {
  if (!coords?.length || !anelContem(coords[0], x, y)) return false;
  for (let h = 1; h < coords.length; h += 1) {
    if (anelContem(coords[h], x, y)) return false;
  }
  return true;
}

export function geoContem(geom, lon, lat) {
  if (!geom) return false;
  if (geom.type === 'Polygon') return poligonoContem(geom.coordinates, lon, lat);
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates.some((poly) => poligonoContem(poly, lon, lat));
  }
  return false;
}

export function geometriaCerca(cerca) {
  if (!cerca?.poligono) return null;
  return typeof cerca.poligono === 'string' ? JSON.parse(cerca.poligono) : cerca.poligono;
}

export function cercaContem(cerca, lat, lon) {
  if (cerca.modo === 'circulo') {
    return haversine(lat, lon, Number(cerca.centro_lat), Number(cerca.centro_lon)) <= Number(cerca.raio_m);
  }
  return geoContem(geometriaCerca(cerca), lon, lat);
}

function distSegmentoMetros(lat, lon, lat1, lon1, lat2, lon2) {
  const cos = Math.cos((lat * Math.PI) / 180);
  const x1 = (lon1 - lon) * 111320 * cos;
  const y1 = (lat1 - lat) * 110540;
  const x2 = (lon2 - lon) * 111320 * cos;
  const y2 = (lat2 - lat) * 110540;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (!(len2 > 0)) return Math.hypot(x1, y1);
  let t = (-x1 * dx + -y1 * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x1 + t * dx, y1 + t * dy);
}

function distAnel(lat, lon, anel) {
  if (!anel?.length) return Infinity;
  let menor = Infinity;
  for (let i = 0; i < anel.length; i += 1) {
    const a = anel[i];
    const b = anel[(i + 1) % anel.length];
    if (!a || !b || a[0] === b[0] && a[1] === b[1]) continue;
    menor = Math.min(menor, distSegmentoMetros(lat, lon, a[1], a[0], b[1], b[0]));
  }
  return menor;
}

function distGeom(geom, lat, lon) {
  if (!geom) return Infinity;
  if (geom.type === 'Polygon') {
    return Math.min(...geom.coordinates.map((anel) => distAnel(lat, lon, anel)));
  }
  if (geom.type === 'MultiPolygon') {
    return Math.min(...geom.coordinates.flat().map((anel) => distAnel(lat, lon, anel)));
  }
  return Infinity;
}

/** Metros para fora da borda. 0 quando o ponto está dentro. */
export function distanciaBorda(cerca, lat, lon) {
  if (!cerca) return Infinity;
  if (cerca.modo === 'circulo') {
    const d = haversine(lat, lon, Number(cerca.centro_lat), Number(cerca.centro_lon)) - Number(cerca.raio_m);
    return d > 0 ? d : 0;
  }
  const geom = geometriaCerca(cerca);
  if (geoContem(geom, lon, lat)) return 0;
  return distGeom(geom, lat, lon);
}

export function distanciaBases(bases, lat, lon) {
  let menor = Infinity;
  for (const cerca of bases) {
    const d = distanciaBorda(cerca, lat, lon);
    if (d <= 0) return 0;
    if (d < menor) menor = d;
  }
  return menor;
}

export function normPlaca(placa) {
  return String(placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function fmtPlaca(placa) {
  const chave = normPlaca(placa);
  if (chave.length === 7) return `${chave.slice(0, 3)}-${chave.slice(3)}`;
  return chave;
}
