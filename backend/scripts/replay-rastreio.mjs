import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { analisarPulsos, diferencaMin, pulsosDoDia } from '../src/rastreio.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const papel = {
  saida_base: '2026-12-19T07:07:00',
  setor_chegada: '2026-12-19T08:57:00',
  setor_saida: '2026-12-19T13:43:00',
  aterro_chegada: '2026-12-19T14:08:00',
  aterro_saida: '2026-12-19T14:41:00',
  retorno_base: '2026-12-19T15:43:00',
};

function linha(nome, papelHora, rast) {
  const r = rast || null;
  const dif = diferencaMin(papelHora, r);
  return {
    campo: nome,
    papel: papelHora ? papelHora.slice(11, 16) : '—',
    rastreio: r ? String(r).slice(11, 16) : 'sem dado',
    diferenca_min: dif == null ? '—' : dif,
  };
}

async function garantirPulsos(placa, dia, arquivo) {
  if (fs.existsSync(arquivo)) return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const pulsos = await pulsosDoDia(placa, dia);
  fs.writeFileSync(arquivo, JSON.stringify(pulsos));
  return pulsos;
}

const placa = 'SDK8H37';
const dia = '2026-12-19';
const arq = path.join(raiz, 'data', `replay-${placa}-${dia}.json`);
const pulsos = await garantirPulsos(placa, dia, arq);
console.log(`pulsos_${dia}=${pulsos.length}`);

const aoVivo = [];
let analise = analisarPulsos([]);
for (const pulso of pulsos) {
  aoVivo.push(pulso);
  if (aoVivo.length === pulsos.length || aoVivo.length % 20 === 0) {
    analise = analisarPulsos(aoVivo, { dia, turno: 'manha', rota_mapa: '02D16' });
  }
}

const tabela = [
  linha('saída garagem', papel.saida_base, analise.saida_base?.valor),
  linha('setor chegada', papel.setor_chegada, analise.visitas_setor?.[0]?.entrada?.valor),
  linha('setor saída', papel.setor_saida, analise.visitas_setor?.[0]?.saida?.valor),
  linha('aterro chegada', papel.aterro_chegada, analise.visitas_aterro?.[0]?.entrada?.valor),
  linha('aterro saída', papel.aterro_saida, analise.visitas_aterro?.[0]?.saida?.valor),
  linha('chegada garagem', papel.retorno_base, analise.retorno_base?.valor),
];
console.log('campo | papel | rastreio | diferenca_min');
for (const row of tabela) {
  console.log(`${row.campo} | ${row.papel} | ${row.rastreio} | ${row.diferenca_min}`);
}
console.log(`idas_aterro_${dia}=${analise.idas_aterro || 0}`);
console.log(`rota_ticket=02D16 rota_mapa=${analise.rota_mapa_usada || 'sem dado'} setor_sem_poligono=${analise.setor_sem_poligono ? 'sim' : 'nao'}`);
console.log(`km_api=${analise.km?.origem || 'sem_dado'}`);
console.log(`horimetro_api=${analise.horimetro?.origem || 'sem_dado'}`);

const candidatos = ['2026-12-18', '2026-12-17', '2026-12-16', '2026-12-15', '2026-12-20', '2026-12-21'];
let dia2 = null;
for (const d of candidatos) {
  const arq2 = path.join(raiz, 'data', `replay-${placa}-${d}.json`);
  let pts = [];
  try { pts = await garantirPulsos(placa, d, arq2); } catch { pts = []; }
  const a = analisarPulsos(pts, { dia: d });
  console.log(`idas_aterro_${d}=${a.idas_aterro || 0} pulsos=${pts.length}`);
  if ((a.idas_aterro || 0) >= 2) {
    dia2 = { dia: d, analise: a, pulsos: pts.length };
    break;
  }
}
if (!dia2) {
  console.log('dia_2viagens=nao_encontrado_nesta_placa');
} else {
  console.log(`dia_2viagens=${dia2.dia} idas=${dia2.analise.idas_aterro} pulsos=${dia2.pulsos}`);
  for (const [i, v] of (dia2.analise.visitas_aterro || []).entries()) {
    console.log(`viagem_${i + 1}_aterro ${String(v.entrada?.valor || 'sem dado').slice(11, 16)} -> ${String(v.saida?.valor || 'sem dado').slice(11, 16)}`);
  }
}
