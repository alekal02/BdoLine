import { kvGet, kvSet } from './offline.js';

export function chaveTraj(codigo, parte) {
  return `traj:${String(codigo || '').toUpperCase()}:${Number(parte) || 1}`;
}

export async function guardarTrajetoria(codigo, parte, dados) {
  if (!dados) return;
  await kvSet(chaveTraj(codigo, parte), dados);
  await kvSet(`traj-partes:${String(codigo || '').toUpperCase()}`, dados._partes || null);
}

export async function lerTrajetoriaLocal(codigo, parte) {
  return kvGet(chaveTraj(codigo, parte));
}

function plano(p) {
  return [p[1] * 111320 * 0.9571, p[0] * 110540];
}

function comprimento(pts) {
  let m = 0;
  for (let k = 1; k < pts.length; k += 1) m += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return m;
}

function rumo(a, b) {
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}

function giroEntre(a, b) {
  const x = (a.p || []).map(plano);
  const y = (b.p || []).map(plano);
  if (x.length < 2 || y.length < 2) return 'reto';
  const g = ((rumo(y[0], y[1]) - rumo(x.at(-2), x.at(-1)) + 540) % 360) - 180;
  if (Math.abs(g) < 30) return 'reto';
  if (Math.abs(g) > 140) return 'retorno';
  return g > 0 ? 'esquerda' : 'direita';
}

/** Quanto falta andar no passo, a partir da posição do caminhão. */
function restoDoPasso(passo, pos) {
  const pts = (passo?.p || []).map(plano);
  if (pts.length < 2) return 0;
  if (pos?.lat == null) return comprimento(pts);
  const c = plano([Number(pos.lat), Number(pos.lon)]);
  let melhor = Infinity;
  let resto = comprimento(pts);
  let andado = 0;
  const total = resto;
  for (let k = 1; k < pts.length; k += 1) {
    const dx = pts[k][0] - pts[k - 1][0];
    const dy = pts[k][1] - pts[k - 1][1];
    const len = Math.hypot(dx, dy);
    const t = len ? Math.max(0, Math.min(1, ((c[0] - pts[k - 1][0]) * dx + (c[1] - pts[k - 1][1]) * dy) / (len * len))) : 0;
    const d = Math.hypot(pts[k - 1][0] + dx * t - c[0], pts[k - 1][1] + dy * t - c[1]);
    if (d < melhor) {
      melhor = d;
      resto = total - andado - len * t;
    }
    andado += len;
  }
  return melhor <= 60 ? resto : total;
}

export function proximaManobra(traj, i, pos) {
  const passos = traj?.passos || [];
  if (!passos.length) return null;
  if (i >= passos.length) return { tipo: 'fim', texto: 'Rota concluída', metros: 0 };
  let metros = restoDoPasso(passos[i], pos);
  let j = i;
  while (j + 1 < passos.length && giroEntre(passos[j], passos[j + 1]) === 'reto' && metros < 1500) {
    j += 1;
    metros += comprimento((passos[j].p || []).map(plano));
  }
  if (j + 1 >= passos.length) return { tipo: 'fim', texto: 'Fim da rota', metros };
  const tipo = giroEntre(passos[j], passos[j + 1]);
  const rua = passos[j + 1].n ? ` na ${passos[j + 1].n}` : '';
  const texto = { reto: 'Siga em frente', esquerda: 'Vire à esquerda', direita: 'Vire à direita', retorno: 'Faça o retorno' }[tipo];
  return { tipo, texto: `${texto}${rua}`, metros };
}

export function geojsonTrajetoria(traj, feitosLista, passo = 0) {
  const feitos = new Set(feitosLista || []);
  const features = [];
  const linha = (pontos, properties) => {
    const coords = (pontos || []).map((p) => [p[1], p[0]]);
    if (coords.length > 1) features.push({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coords } });
  };
  (traj?.passos || []).forEach((p, i) => linha(p.p, { feito: feitos.has(i) ? 1 : 0, coleta: p.c === 1 ? 1 : 0 }));
  let frente = 0;
  for (let i = passo; i < (traj?.passos || []).length && frente < 400; i += 1) {
    linha(traj.passos[i].p, { frente: 1 });
    frente += Number(traj.passos[i].m) || 0;
  }
  (traj?.fora || []).forEach((p) => linha(p, { fora: 1 }));
  (traj?.poligono || []).forEach((anel) => {
    if (anel?.length) features.push({ type: 'Feature', properties: { contorno: 1 }, geometry: { type: 'Polygon', coordinates: [anel.map((p) => [p[1], p[0]])] } });
  });
  return { type: 'FeatureCollection', features };
}

export function mesclarFeitos(a, b) {
  return [...new Set([...(a || []), ...(b || [])].map(Number))].sort((x, y) => x - y);
}
