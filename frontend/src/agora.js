import { icone } from './icones.js';

export const ETAPAS_AGORA = [
  'Na garagem',
  'Indo para a rota',
  'Na rota',
  'Indo para o aterro',
  'No aterro',
  'Escolher destino',
  'Voltando para a base',
  'Na base',
];

export function formatarDataBr(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export function formatarHoraBr(iso) {
  const m = String(iso || '').match(/T(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}

export function valorCampo(c) {
  if (c && typeof c === 'object' && 'motorista' in c) return c.motorista ?? '';
  return c ?? '';
}

export function etapaPorRastreio(analise, payload) {
  if (!analise || analise.sem_pulso) return payload?.etapa_manual || 'Na garagem';
  const viagens = payload?.viagens || [];
  const atual = viagens[viagens.length - 1] || {};
  const idx = Math.max(0, viagens.length - 1);
  const vg = analise.viagens?.[idx] || {};
  const setor = vg.setor || analise.visitas_setor?.[idx];
  const aterro = vg.aterro || analise.visitas_aterro?.[idx];

  if (analise.na_base && analise.saida_base?.valor) return 'Na base';
  if (aterro?.saida?.valor && !atual.destino) return 'Escolher destino';
  if (atual.destino === 'base' && !analise.na_base) return 'Voltando para a base';
  if (analise.rota_agora && !analise.no_aterro) return 'Na rota';
  const rotas = vg.rotas || [];
  const ultimaRota = rotas[rotas.length - 1];
  if ((atual.destino === 'outra_rota' || atual.destino === 'apoio' || atual.destino === 'mesma_rota') && !analise.no_aterro) {
    if (ultimaRota?.entrada?.valor && !ultimaRota?.saida?.valor) return 'Na rota';
    if (setor?.entrada?.valor && !setor?.saida?.valor) return 'Na rota';
    if (setor?.saida?.valor || ultimaRota?.saida?.valor) return 'Indo para o aterro';
    return 'Indo para a rota';
  }
  if (analise.no_aterro || (aterro?.entrada?.valor && !aterro?.saida?.valor)) return 'No aterro';
  if (idx > 0 && !aterro?.entrada?.valor && !analise.na_base) {
    const entrou = Boolean(setor?.entrada?.valor || ultimaRota?.entrada?.valor);
    if (!entrou) return 'Indo para a rota';
  }
  if (ultimaRota?.entrada?.valor && !ultimaRota?.saida?.valor && !aterro?.entrada?.valor && !analise.na_base) return 'Na rota';
  if ((setor?.entrada?.valor || setor?.saida?.valor || ultimaRota?.saida?.valor) && !aterro?.entrada?.valor) {
    return analise.na_base ? 'Na base' : 'Indo para o aterro';
  }
  if (analise.saida_base?.valor && !analise.na_base) return 'Indo para a rota';
  return 'Na garagem';
}

export function inicioDaEtapa(etapa, analise, payload) {
  const viagens = payload?.viagens || [];
  const idx = Math.max(0, viagens.length - 1);
  const vg = analise?.viagens?.[idx] || {};
  const setor = vg.setor || analise?.visitas_setor?.[idx];
  const aterro = vg.aterro || analise?.visitas_aterro?.[idx];
  if (etapa === 'Na garagem') return payload?.saida?.hora?.rastreio || '';
  if (etapa === 'Indo para a rota') {
    if (idx > 0) {
      const anterior = payload?.viagens?.[idx - 1] || {};
      const aterroAnterior = analise?.viagens?.[idx - 1]?.aterro || analise?.visitas_aterro?.[idx - 1];
      return aterroAnterior?.saida?.valor
        || anterior.aterro?.saida_hora?.rastreio
        || valorCampo(anterior.aterro?.saida_hora)
        || '';
    }
    return analise?.saida_base?.valor || valorCampo(payload?.saida?.hora);
  }
  if (etapa === 'Na rota') return analise?.rota_agora?.desde || (vg.rotas || []).at(-1)?.entrada?.valor || setor?.entrada?.valor || '';
  if (etapa === 'Indo para o aterro') return (vg.rotas || []).at(-1)?.saida?.valor || setor?.saida?.valor || '';
  if (etapa === 'No aterro') return aterro?.entrada?.valor || '';
  if (etapa === 'Escolher destino') return aterro?.saida?.valor || '';
  if (etapa === 'Voltando para a base') return aterro?.saida?.valor || '';
  if (etapa === 'Na base') return analise?.retorno_base?.valor || '';
  return analise?.ultimo?.em || '';
}

export function proximaEtapaManual(atual) {
  const i = ETAPAS_AGORA.indexOf(atual);
  if (i < 0 || i >= ETAPAS_AGORA.length - 1) return 'Na base';
  return ETAPAS_AGORA[i + 1];
}

export function ultimoBdoDaPlaca(lista, placa, idAtual) {
  return (lista || []).find((item) => {
    if (!item || item.id === idAtual) return false;
    const p = item.payload || item;
    return String(p.placa || item.placa || '') === String(placa || '');
  }) || null;
}

export function ultimoTicketDaPlaca(lista, placa, idAtual) {
  for (const item of lista || []) {
    if (!item || item.id === idAtual) continue;
    const p = item.payload || item;
    if (String(p.placa || item.placa || '') !== String(placa || '')) continue;
    const viagens = [...(p.viagens || [])].reverse();
    for (const vg of viagens) {
      if (vg?.ticket?.numero) return vg.ticket;
    }
  }
  return null;
}

export function preencherTicketAutomatico(ticket, payload, ultimoTicket) {
  const t = ticket || {};
  t.placa = t.placa || payload?.placa || '';
  t.motorista = t.motorista || payload?.motorista_nome || '';
  t.rota = t.rota || payload?.roteiro || payload?.rota_mapa || '';
  t.produto = t.produto || ultimoTicket?.produto || (payload?.ativo === 'Entulho' ? 'RCC' : 'RSD');
  t.fornecedor = t.fornecedor || ultimoTicket?.fornecedor || '';
  t.cliente = t.cliente || ultimoTicket?.cliente || '';
  t.tipo_carga = t.tipo_carga || ultimoTicket?.tipo_carga || '';
  return t;
}

export function pesoLiquido(entrada, saida) {
  if (entrada == null || saida == null || String(entrada).trim() === '' || String(saida).trim() === '') return '';
  const a = Number(String(entrada).replace(/\./g, '').replace(',', '.'));
  const b = Number(String(saida).replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return '';
  return String(Math.round(a - b));
}

export function minutosDecorridos(inicioIso, agoraIso) {
  if (!inicioIso || !agoraIso) return '';
  const a = Date.parse(String(inicioIso).length === 16 ? `${inicioIso}:00` : inicioIso);
  const b = Date.parse(String(agoraIso).length === 16 ? `${agoraIso}:00` : agoraIso);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '';
  const min = Math.round((b - a) / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

export function iconeEtapa(etapa) {
  return icone({
    'Na garagem': 'garagem',
    'Indo para a rota': 'seguir',
    'Na rota': 'caminhao',
    'Indo para o aterro': 'seguir',
    'No aterro': 'balanca',
    'Escolher destino': 'destino',
    'Voltando para a base': 'voltar',
    'Na base': 'garagem',
  }[etapa] || 'caminhao');
}

export function filtrarPessoa(lista, termo) {
  const t = String(termo || '').trim();
  if (!t) return lista || [];
  const nome = t.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
  return (lista || []).filter((c) => {
    const n = String(c.nome || '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
    return n.includes(nome) || String(c.matricula || '').includes(t);
  });
}

export function formatarKg(valor) {
  const n = Number(String(valor ?? '').replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('pt-BR');
}
