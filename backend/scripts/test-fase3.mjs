import {
  tipoDaPlaca, paradasDo, aplicarTudoCerto, desfazerPeca, contarDefeitos,
  textoLiberacao, perguntasOk, estadoPeca, sincronizarCampos,
} from '../../frontend/src/checklist.js';

let falhas = 0;
function ok(nome, cond, detalhe) {
  if (cond) console.log(`ok  ${nome}`);
  else {
    falhas += 1;
    console.log(`falhou  ${nome}${detalhe ? ` :: ${detalhe}` : ''}`);
  }
}

ok('SDK8H37 é toco', tipoDaPlaca('SDK8H37') === 'toco');
ok('VBE5G52 é truck', tipoDaPlaca('VBE5G52') === 'truck');
ok('toco sem pneu_ue', !paradasDo('toco').flatMap((p) => p.pecas).some((p) => p.id === 'pneu_ue'));
ok('truck tem pneu_ue e pneu_ud', ['pneu_ue', 'pneu_ud'].every((id) => paradasDo('truck').flatMap((p) => p.pecas).some((p) => p.id === id)));
ok('cabine sem abastecido', !paradasDo('toco').find((p) => p.id === 'cabine').pecas.some((p) => p.id === 'abastecido' || p.id === 'lavado'));

const insp = { pecas: { lanternas: 'defeito' }, pneus: {}, defeitos: { lanternas: { obs: 'quebrada', foto: '' } }, paradas: {} };
const frente = paradasDo('toco')[0];
aplicarTudoCerto(insp, frente);
ok('resto está certo mantém lanterna', insp.pecas.lanternas === 'defeito');
ok('resto marca o que faltava', insp.pecas.setas === 'ok' && insp.pecas.agua === 'ok' && insp.pecas.oleo === 'ok');
desfazerPeca(insp, frente.pecas[0]);
ok('desfazer tira o defeito', !insp.pecas.lanternas && !insp.defeitos.lanternas);

const truck = { pecas: {}, pneus: { pneu_te: 'careca' }, pneu_lado: { pneu_te: 'fora' }, defeitos: { pneu_te: { obs: 'careca', foto: '' } } };
sincronizarCampos(truck, 'truck');
ok('posição grava de fora', String(truck.pneu_posicao).includes('de fora'));
ok('1 defeito avisado', contarDefeitos(truck, 'truck') === 1);
ok('texto com defeito', textoLiberacao(truck, 'truck') === '1 defeito avisado ao Tráfego');
ok('texto liberado', textoLiberacao({ pecas: {}, pneus: {} }, 'toco') === 'Caminhão liberado');
ok('perguntas vazias', !perguntasOk({}));
ok('perguntas preenchidas', perguntasOk({ abastecido: true, lavado: false, vassouras: '2', pas: '1', enxadas: '0', garfos: '1' }));
ok('nada pré-marcado', estadoPeca({ pecas: {}, pneus: {} }, frente.pecas[0], null) === '');

if (falhas) {
  console.log(`falhas: ${falhas}`);
  process.exit(1);
}
console.log('fase3 ok');
