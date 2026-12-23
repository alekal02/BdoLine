import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  aplicarAvancoNoPayload, avancarTrajetoria, carregarTrajetoria, listarPartes, resumoAvanco,
} from '../src/trajetoria.js';
import { caminhoAteDestino, destinoDoCaminho } from '../src/caminho.js';
import { config } from '../src/config.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

const t33 = carregarTrajetoria('33BD', 1);
ok('33BD tem trajetória pronta', Boolean(t33?.passos?.length), String(t33?.passos?.length));
ok('33BD não recalcula: passos vêm do arquivo', t33.passos[0].n === 'Rua Ouvidor');

const partesDf = listarPartes('DF05');
ok('DF05 tem 3 áreas', partesDf.length === 3, String(partesDf.length));
ok('DF05 parte 1 QUINTA DA BOA VISTA', partesDf[0]?.nome === 'QUINTA DA BOA VISTA');

const p0 = t33.passos[0].p[0];
const andar = (passo) => {
  const pts = passo.p.flatMap((p, k) => (k ? [0.25, 0.5, 0.75, 1].map((f) => [passo.p[k - 1][0] + (p[0] - passo.p[k - 1][0]) * f, passo.p[k - 1][1] + (p[1] - passo.p[k - 1][1]) * f]) : [p]));
  return pts.map((p, k) => ({ lat: p[0], lon: p[1], em: new Date(Date.UTC(2026, 11, 19, 12, 0, k * 10)).toISOString().slice(0, 19) }));
};
ok('parado na esquina não marca rua', avancarTrajetoria(t33, [{ lat: p0[0], lon: p0[1] }], []).length === 0);
const iLongo = t33.passos.findIndex((p) => p.c === 1 && p.m > 150);
const feitos0 = avancarTrajetoria(t33, andar(t33.passos[iLongo]), []);
ok('percorrer a rua marca o passo', feitos0.includes(iLongo), JSON.stringify(feitos0.slice(0, 5)));

const replay = JSON.parse(fs.readFileSync(path.join(raiz, 'data', 'replay-SDK8H37-2026-12-19.json'), 'utf8'));
const ateRota = replay.filter((p) => p.em <= '2026-12-19T10:00:00');
const payload = aplicarAvancoNoPayload({
  rota_mapa: '33BD',
  viagens: [{ rota_mapa: '33BD' }],
  trajetoria: {},
}, ateRota);
ok('replay 33BD 19/12 avança na rota', (payload.trajetoria?.feitos || []).length > 5, String(payload.trajetoria?.feitos?.length));
ok('percentual da trajetória entre 0 e 100', payload.trajetoria.percentual >= 0 && payload.trajetoria.percentual <= 100);
ok('mostra próxima rua', Boolean(payload.trajetoria.proxima_rua || payload.trajetoria.rua_atual), JSON.stringify(payload.trajetoria));
ok('replay 33BD às 10h ainda tem o que falta', payload.trajetoria.percentual < 100, String(payload.trajetoria.percentual));

const denovo = aplicarAvancoNoPayload(structuredClone(payload), ateRota);
ok('reler os mesmos pulsos não aumenta o percentual', denovo.trajetoria.percentual === payload.trajetoria.percentual);

const meio = payload.trajetoria.feitos;
const depoisAterro = aplicarAvancoNoPayload({
  rota_mapa: '33BD',
  viagens: [{ rota_mapa: '33BD' }],
  trajetoria: { codigo: '33BD', parte: 1, feitos: meio },
}, replay.filter((p) => p.em >= '2026-12-19T14:50:00' && p.em <= '2026-12-19T15:10:00'));
ok('depois do aterro continua de onde parou', (depoisAterro.trajetoria.feitos || []).length >= meio.length);

const tDf = carregarTrajetoria('DF05', 1);
const iDf = tDf.passos.findIndex((p) => p.c === 1 && p.m > 100);
const avDf = avancarTrajetoria(tDf, andar(tDf.passos[iDf]), []);
ok('DF05 marca o passo percorrido', avDf.includes(iDf));
const resDf = resumoAvanco(tDf, avDf);
ok('DF05 percentual e km', resDf.percentual >= 0 && resDf.km_faltam >= 0);

const dest = destinoDoCaminho({ etapa: 'Indo para a rota', rota: '33BD', parte: 1 });
ok('destino da 33BD tem coordenada', dest?.lat != null && dest?.lon != null);
ok('aterro usa a cerca', destinoDoCaminho({ etapa: 'Indo para o aterro' })?.tipo === 'aterro');
ok('base usa a cerca', destinoDoCaminho({ etapa: 'Voltando para a base', origem: { lat: -16.78, lon: -49.30 } })?.tipo === 'base');

const semChave = await caminhoAteDestino({
  placa: 'SDK8H37',
  etapa: 'Indo para a rota',
  rota: '33BD',
  parte: 1,
  origem: { lat: -16.81292, lon: -49.24225 },
});
ok('sem chave não inventa linha reta', !semChave.linha);
ok('sem chave devolve Waze', String(semChave.waze || '').includes('waze.com'));
ok('sem chave não é erro', semChave.sem_chave === !config.orsApiKey);

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase3c ok');
