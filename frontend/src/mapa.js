const ESTILO = 'https://tiles.openfreemap.org/styles/positron';
const ESTILO_VAZIO = {
  version: 8,
  sources: {},
  layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#e9edec' } }],
};

let carga = null;
let mapa = null;
let mapaEl = null;
let ampliado = false;
let enquadre = '';
let mexeu = false;

async function carregarMapLibre() {
  if (!carga) {
    carga = Promise.all([
      import('maplibre-gl'),
      import('maplibre-gl/dist/maplibre-gl.css'),
      import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
    ]).then(([mod, , trabalhador]) => {
      const lib = mod.default?.Map ? mod.default : mod;
      // Sem este endereço o MapLibre abre, mas não desenha nenhuma linha.
      const endereco = trabalhador.default?.default || trabalhador.default;
      lib.setWorkerUrl(new URL(String(endereco), window.location.href).href);
      return lib;
    });
  }
  return carga;
}

function boundsDe(geo) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const ver = (lon, lat) => {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    minLon = Math.min(minLon, lon);
    minLat = Math.min(minLat, lat);
    maxLon = Math.max(maxLon, lon);
    maxLat = Math.max(maxLat, lat);
  };
  for (const f of geo?.features || []) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'LineString') g.coordinates.forEach((c) => ver(c[0], c[1]));
    if (g.type === 'Polygon') (g.coordinates[0] || []).forEach((c) => ver(c[0], c[1]));
    if (g.type === 'Point') ver(g.coordinates[0], g.coordinates[1]);
  }
  if (!Number.isFinite(minLon)) return null;
  return [[minLon, minLat], [maxLon, maxLat]];
}

function garantirFontes(map, geo, caminho, pos) {
  const dados = geo || { type: 'FeatureCollection', features: [] };
  if (map.getSource('traj')) map.getSource('traj').setData(dados);
  else {
    map.addSource('traj', { type: 'geojson', data: dados });
    map.addLayer({
      id: 'contorno',
      type: 'line',
      source: 'traj',
      filter: ['==', ['get', 'contorno'], 1],
      paint: { 'line-color': '#0d4f96', 'line-width': 2, 'line-opacity': 0.7 },
    });
    map.addLayer({
      id: 'fora',
      type: 'line',
      source: 'traj',
      filter: ['==', ['get', 'fora'], 1],
      paint: { 'line-color': '#74401d', 'line-width': 3, 'line-dasharray': [2, 2] },
    });
    map.addLayer({
      id: 'passagem',
      type: 'line',
      source: 'traj',
      filter: ['all', ['!=', ['get', 'contorno'], 1], ['!=', ['get', 'fora'], 1], ['==', ['get', 'coleta'], 0]],
      paint: { 'line-color': '#2f7bcb', 'line-width': 4 },
    });
    map.addLayer({
      id: 'falta',
      type: 'line',
      source: 'traj',
      filter: ['all', ['==', ['get', 'coleta'], 1], ['==', ['get', 'feito'], 0]],
      paint: { 'line-color': '#ff7a1a', 'line-width': 5 },
    });
    map.addLayer({
      id: 'feito',
      type: 'line',
      source: 'traj',
      filter: ['all', ['==', ['get', 'coleta'], 1], ['==', ['get', 'feito'], 1]],
      paint: { 'line-color': '#1faa63', 'line-width': 5 },
    });
    map.addLayer({
      id: 'frente-borda',
      type: 'line',
      source: 'traj',
      filter: ['==', ['get', 'frente'], 1],
      paint: { 'line-color': '#fff', 'line-width': 9 },
    });
    map.addLayer({
      id: 'frente',
      type: 'line',
      source: 'traj',
      filter: ['==', ['get', 'frente'], 1],
      paint: { 'line-color': '#0d4f96', 'line-width': 5 },
    });
  }

  const linhaCam = caminho?.linha?.length
    ? { type: 'Feature', geometry: { type: 'LineString', coordinates: caminho.linha }, properties: {} }
    : { type: 'FeatureCollection', features: [] };
  if (map.getSource('caminho')) map.getSource('caminho').setData(linhaCam);
  else {
    map.addSource('caminho', { type: 'geojson', data: linhaCam });
    map.addLayer({
      id: 'caminho',
      type: 'line',
      source: 'caminho',
      paint: { 'line-color': '#0d4f96', 'line-width': 5 },
    });
  }

  const ponto = pos?.lat != null
    ? { type: 'Feature', geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] }, properties: {} }
    : { type: 'FeatureCollection', features: [] };
  if (map.getSource('caminhao')) map.getSource('caminhao').setData(ponto);
  else {
    map.addSource('caminhao', { type: 'geojson', data: ponto });
    map.addLayer({
      id: 'caminhao',
      type: 'circle',
      source: 'caminhao',
      paint: { 'circle-radius': 7, 'circle-color': '#161c1f', 'circle-stroke-width': 3, 'circle-stroke-color': '#ffc72c' },
    });
  }
}

export function destruirMapa() {
  if (mapa) {
    try { mapa.remove(); } catch { /* mapa já saiu */ }
  }
  mapa = null;
  mapaEl = null;
  enquadre = '';
  mexeu = false;
}

let emCurso = null;
let pendente = null;

/** Uma montagem por vez: a tela atualiza a cada 5 s e a primeira abertura pode demorar mais que isso. */
export function montarMapa(el, dados) {
  pendente = { el, dados };
  if (!emCurso) {
    emCurso = (async () => {
      while (pendente) {
        const vez = pendente;
        pendente = null;
        if (vez.el?.isConnected) await montar(vez.el, vez.dados);
      }
    })().finally(() => { emCurso = null; });
  }
  return emCurso;
}

async function montar(el, { geo, caminho, pos, seguir = false } = {}) {
  if (!el) return null;
  const maplibregl = await carregarMapLibre();
  if (mapa && mapaEl !== el) destruirMapa();
  if (!mapa) {
    mapaEl = el;
    let estilo = ESTILO;
    try {
      const ping = await fetch(ESTILO, { signal: AbortSignal.timeout(3000) });
      if (!ping.ok) estilo = ESTILO_VAZIO;
    } catch {
      estilo = ESTILO_VAZIO;
    }
    mapa = new maplibregl.Map({
      container: el,
      style: estilo,
      center: [-49.3, -16.82],
      zoom: 13,
      attributionControl: { compact: true },
    });
    mapa.on('dragstart', () => { mexeu = true; });
    await new Promise((resolve) => {
      if (mapa.loaded()) resolve();
      else mapa.once('load', resolve);
      setTimeout(resolve, 2500);
    });
  }
  try {
    garantirFontes(mapa, geo, caminho, pos);
  } catch {
    mapa.once('load', () => garantirFontes(mapa, geo, caminho, pos));
  }
  // De perto segue o caminhão; de longe enquadra uma vez. Quem arrastou o mapa não é interrompido.
  const modo = seguir && pos?.lat != null ? 'perto' : `longe:${caminho?.linha?.length ? 'caminho' : 'rota'}`;
  if (modo !== enquadre) mexeu = false;
  if (modo === 'perto') {
    if (!mexeu) mapa.easeTo({ center: [pos.lon, pos.lat], zoom: enquadre === modo ? mapa.getZoom() : 16, duration: enquadre === modo ? 800 : 0 });
  } else if (modo !== enquadre) {
    const b = caminho?.linha?.length
      ? boundsDe({ features: [{ geometry: { type: 'LineString', coordinates: caminho.linha } }] })
      : (geo ? boundsDe({ features: [...geo.features, ...(pos?.lat != null ? [{ geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] } }] : [])] }) : null);
    if (b) mapa.fitBounds(b, { padding: 28, maxZoom: 16, duration: 0 });
    else if (pos?.lat != null) mapa.jumpTo({ center: [pos.lon, pos.lat], zoom: 14 });
  }
  enquadre = modo;
  mapa.resize();
  return mapa;
}

export function mapaAmpliado() {
  return ampliado;
}

export function setMapaAmpliado(v) {
  ampliado = Boolean(v);
  document.body.classList.toggle('mapa-cheio', ampliado);
  if (mapa) setTimeout(() => mapa.resize(), 50);
}
