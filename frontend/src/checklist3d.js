/**
 * Caminhão compactador 3D do checklist (modelo original, feito em código, sem marca).
 * tipo 'toco'  = 4x2, um eixo traseiro.   tipo 'truck' = 6x2, dois eixos traseiros.
 * Eixos: +Z frente, +Y cima, +X lado ESQUERDO do caminhão (motorista).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const PNEUS_POR_TIPO = {
  toco: ['pneu_de', 'pneu_dd', 'pneu_te', 'pneu_td'],
  truck: ['pneu_de', 'pneu_dd', 'pneu_te', 'pneu_td', 'pneu_ue', 'pneu_ud'],
};

const ESTADO = { ok: 0x18a34a, defeito: 0xe11d1d, pendente: 0xf08c00, destaque: 0xffc21a };

const MEDIDAS = {
  toco: { corpo: 3.75, traseiros: [-1.35] },
  truck: { corpo: 5.05, traseiros: [-1.45, -2.72] },
};
const EIXO_DIANTEIRO = 2.62;
const CAB_Z = 2.72;
const CORPO_FRENTE = 1.42;

function texturaFaixa() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 16;
  const x = c.getContext('2d');
  for (let i = 0; i < 4; i += 1) {
    x.fillStyle = i % 2 ? '#f4f4f4' : '#d01f1f';
    x.fillRect(i * 32, 0, 32, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function texturaPainel() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 192;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0f14'; x.fillRect(0, 0, 512, 192);
  const mostrador = (cx, r, marcas, max, valor) => {
    x.strokeStyle = '#e8eef5'; x.lineWidth = 4;
    x.beginPath(); x.arc(cx, 98, r, Math.PI * 0.75, Math.PI * 2.25); x.stroke();
    x.fillStyle = '#e8eef5'; x.font = 'bold 17px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i <= marcas; i += 1) {
      const a = Math.PI * (0.75 + 1.5 * (i / marcas));
      x.beginPath();
      x.moveTo(cx + Math.cos(a) * (r - 2), 98 + Math.sin(a) * (r - 2));
      x.lineTo(cx + Math.cos(a) * (r - 13), 98 + Math.sin(a) * (r - 13));
      x.stroke();
      x.fillText(String(Math.round((max * i) / marcas)), cx + Math.cos(a) * (r - 27), 98 + Math.sin(a) * (r - 27));
    }
    const a = Math.PI * (0.75 + 1.5 * valor);
    x.strokeStyle = '#ff4b2b'; x.lineWidth = 6;
    x.beginPath(); x.moveTo(cx, 98); x.lineTo(cx + Math.cos(a) * (r - 20), 98 + Math.sin(a) * (r - 20)); x.stroke();
    x.fillStyle = '#ff4b2b'; x.beginPath(); x.arc(cx, 98, 8, 0, 7); x.fill();
  };
  mostrador(140, 84, 6, 120, 0.02);
  mostrador(372, 84, 6, 30, 0.2);
  x.fillStyle = '#7fd4ff'; x.font = 'bold 20px sans-serif';
  x.fillText('km/h', 140, 160); x.fillText('x100 rpm', 372, 160);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function texturaSombra() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  x.filter = 'blur(12px)';
  x.fillStyle = 'rgba(12,22,32,.62)';
  x.fillRect(30, 26, 68, 204);
  return new THREE.CanvasTexture(c);
}

function materiais() {
  const P = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, ...o });
  return {
    branco: P({ color: 0xf3f5f6, roughness: 0.28, metalness: 0.05 }),
    verde: P({ color: 0x0f8a4c, roughness: 0.52 }),
    verdeEsc: P({ color: 0x0a5f36, roughness: 0.58 }),
    preto: P({ color: 0x17191c, roughness: 0.75 }),
    grafite: P({ color: 0x34393f, roughness: 0.5, metalness: 0.35 }),
    borracha: P({ color: 0x1b1c1e, roughness: 0.92 }),
    aro: P({ color: 0xc9ced3, roughness: 0.3, metalness: 0.75 }),
    metal: P({ color: 0xaab1b8, roughness: 0.28, metalness: 0.9 }),
    vidro: P({ color: 0x20303c, roughness: 0.06, metalness: 0.35 }),
    parabrisa: P({ color: 0x35505f, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.5 }),
    farol: P({ color: 0xf6fbff, roughness: 0.08, metalness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.25 }),
    laranja: P({ color: 0xff8a00, roughness: 0.25, emissive: 0xff7a00, emissiveIntensity: 0.3 }),
    vermelho: P({ color: 0xc81212, roughness: 0.25, emissive: 0xb00000, emissiveIntensity: 0.3 }),
    amarelo: P({ color: 0xf5c400, roughness: 0.45 }),
    faixa: P({ map: texturaFaixa(), roughness: 0.4 }),
    tecido: P({ color: 0x3d4650, roughness: 0.95 }),
    plastico: P({ color: 0x4a525a, roughness: 0.8 }),
    tapete: P({ color: 0x262b30, roughness: 1 }),
    painel: P({ map: texturaPainel(), roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.35 }),
    visor: P({ color: 0x0b2230, roughness: 0.2, emissive: 0x2cb7ff, emissiveIntensity: 0.55 }),
  };
}

/** Junta a geometria por peça e material: poucas chamadas de desenho em celular simples. */
class Montagem {
  constructor() { this.baldes = new Map(); }

  add(peca, mat, geo, pos = [0, 0, 0], rot = [0, 0, 0]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1),
    ));
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    const chave = `${peca}|${mat}`;
    if (!this.baldes.has(chave)) this.baldes.set(chave, []);
    this.baldes.get(chave).push(g);
  }

  fechar(mats) {
    const grupo = new THREE.Group();
    for (const [chave, lista] of this.baldes) {
      const [peca, mat] = chave.split('|');
      const base = mats[mat];
      const material = peca ? base.clone() : base;
      const mesh = new THREE.Mesh(mergeGeometries(lista), material);
      lista.forEach((g) => g.dispose());
      mesh.userData.peca = peca;
      mesh.userData.brilho = { cor: base.emissive.getHex(), forca: base.emissiveIntensity, tinta: base.color.getHex() };
      if (mat === 'parabrisa') mesh.renderOrder = 5;
      grupo.add(mesh);
    }
    return grupo;
  }
}

const cx = (w, h, d, r = 0.03, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cil = (r, h, s = 18) => new THREE.CylinderGeometry(r, r, h, s);

function forma(pontos) {
  const s = new THREE.Shape();
  pontos.forEach(([a, b], i) => (i ? s.lineTo(a, b) : s.moveTo(a, b)));
  s.closePath();
  return s;
}

/** Perfil desenhado em (z, y) e esticado em X, centrado. */
function perfilLateral(shape, largura, chanfro = 0.02) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(largura - chanfro * 2, 0.001), bevelEnabled: chanfro > 0, bevelSize: chanfro, bevelThickness: chanfro, bevelSegments: 2, curveSegments: 14,
  });
  g.translate(0, 0, -Math.max(largura - chanfro * 2, 0.001) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** Chapa entre dois pontos do perfil (z, y). */
function chapa(m, peca, mat, [z1, y1], [z2, y2], largura, esp, dz = 0, r = 0.02) {
  const comp = Math.hypot(z2 - z1, y2 - y1);
  const ang = Math.atan2(z2 - z1, y2 - y1);
  m.add(peca, mat, cx(largura, comp, esp, r), [0, (y1 + y2) / 2, (z1 + z2) / 2 + dz], [ang, 0, 0]);
}

function roda(m, peca, x, z, dupla) {
  const lado = Math.sign(x);
  const R = 0.52;
  const pneu = (xc) => {
    const L = 0.135;
    const pts = [[0.3, -L * 0.8], [0.36, -L], [0.46, -L], [0.505, -L * 0.82], [R, -L * 0.55], [R, L * 0.55], [0.505, L * 0.82], [0.46, L], [0.36, L], [0.3, L * 0.8]];
    m.add(peca, 'borracha', new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), 36), [xc, R, z], [0, 0, Math.PI / 2]);
    for (const s of [-0.055, 0, 0.055]) m.add(peca, 'preto', new THREE.TorusGeometry(R - 0.004, 0.009, 5, 36), [xc + s, R, z], [0, Math.PI / 2, 0]);
  };
  pneu(x);
  if (dupla) pneu(x - lado * 0.31);
  const fundo = dupla ? 0.1 : -0.02;
  const face = x + lado * (0.12 - fundo);
  const aro = [[0.0, 0.0], [0.17, 0.0], [0.2, 0.03], [0.26, 0.035], [0.29, 0.1 + fundo], [0.315, 0.115 + fundo], [0.315, -0.12], [0.0, -0.12]];
  m.add(peca, 'aro', new THREE.LatheGeometry(aro.map((p) => new THREE.Vector2(...p)).reverse(), 32), [face, R, z], [0, 0, -lado * Math.PI / 2]);
  m.add(peca, 'grafite', cil(0.085, 0.1, 18), [face + lado * 0.04, R, z], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    m.add(peca, 'grafite', cil(0.014, 0.035, 6), [face + lado * 0.015, R + Math.cos(a) * 0.135, z + Math.sin(a) * 0.135], [0, 0, Math.PI / 2]);
  }
}

function paralama(m, x, z, r, larg, ini = 0.06, arco = Math.PI - 0.12) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r + 0.035, ini, ini + arco, false);
  s.absarc(0, 0, r, ini + arco, ini, true);
  m.add('', 'preto', perfilLateral(s, larg, 0.008), [x, 0.52, z]);
}

function cabine(m) {
  const z = CAB_Z;
  const P = { rb: [z - 0.98, 1.0], fb: [z + 0.98, 1.0], fm: [z + 1.04, 1.98], wt: [z + 0.74, 2.86], tf: [z + 0.5, 3.0], tr: [z - 0.93, 3.02] };
  for (const lado of [1, -1]) {
    const s = new THREE.Shape();
    s.moveTo(...P.rb);
    s.lineTo(z - 0.7, 1.0);
    s.absarc(z - 0.1, 0.52, 0.72, Math.PI - 0.73, 0.73, true);
    s.lineTo(...P.fb);
    s.quadraticCurveTo(z + 1.06, 1.5, ...P.fm);
    s.lineTo(...P.wt);
    s.quadraticCurveTo(z + 0.7, 3.0, ...P.tf);
    s.lineTo(...P.tr);
    s.closePath();
    const j = forma([[z - 0.42, 2.0], [z + 0.83, 2.0], [z + 0.6, 2.72], [z - 0.42, 2.76]]);
    s.holes.push(new THREE.Path(j.getPoints()));
    m.add('', 'branco', perfilLateral(s, 0.09, 0.022), [lado * 1.17, 0, 0]);
    m.add('', 'parabrisa', perfilLateral(j, 0.03, 0), [lado * 1.17, 0, 0]);
    const x = lado * 1.217;
    m.add('', 'grafite', cx(0.008, 0.98, 0.014, 0.003), [x, 1.52, z - 0.47]);
    m.add('', 'grafite', cx(0.008, 0.72, 0.014, 0.003), [x, 1.64, z + 0.86]);
    m.add('', 'preto', cx(0.045, 0.05, 0.2, 0.02), [x + lado * 0.01, 1.83, z - 0.3]);
    m.add('', 'verde', cx(0.012, 0.16, 1.86, 0.005), [x - lado * 0.004, 1.62, z + 0.0]);
    m.add('', 'metal', cil(0.016, 0.85, 8), [lado * 1.25, 1.98, z - 0.62]);
    m.add('', 'preto', cx(0.34, 0.06, 0.34, 0.02), [lado * 1.05, 0.5, z + 0.74]);
    // retrovisores
    m.add('', 'preto', cil(0.018, 0.4, 8), [lado * 1.34, 2.62, z + 0.86], [0, 0, Math.PI / 2 - lado * 0.25]);
    m.add('', 'preto', cil(0.018, 0.36, 8), [lado * 1.34, 2.02, z + 0.92], [0, 0, Math.PI / 2]);
    m.add('', 'preto', cx(0.24, 0.58, 0.12, 0.05, 3), [lado * 1.5, 2.36, z + 0.88]);
    m.add('', 'metal', cx(0.19, 0.5, 0.01, 0.004), [lado * 1.5, 2.36, z + 0.815]);
    paralama(m, lado * 1.13, EIXO_DIANTEIRO, 0.62, 0.26);
  }
  chapa(m, '', 'branco', P.fb, P.fm, 2.3, 0.09, 0.01);
  chapa(m, '', 'branco', P.wt, P.tf, 2.3, 0.09, -0.02, 0.04);
  chapa(m, '', 'branco', P.tf, P.tr, 2.3, 0.09, 0, 0.04);
  chapa(m, '', 'branco', P.rb, P.tr, 2.3, 0.07);
  chapa(m, '', 'parabrisa', P.fm, P.wt, 2.27, 0.025);
  chapa(m, '', 'preto', [z + 1.04, 1.93], [z + 1.02, 2.03], 2.28, 0.075, 0.02);
  // quebra-sol e limpadores
  m.add('', 'grafite', cx(2.24, 0.16, 0.03, 0.012), [0, 2.83, z + 0.9], [-0.75, 0, 0]);
  for (const s of [-0.5, 0.45]) {
    m.add('', 'preto', cx(0.72, 0.022, 0.022, 0.008), [s, 2.1, z + 1.045], [-0.32, 0, 0.12]);
  }
  for (const s of [-0.85, -0.42, 0, 0.42, 0.85]) m.add('', 'laranja', cx(0.12, 0.05, 0.08, 0.02), [s, 3.07, z + 0.42]);

  // grade: água do radiador
  m.add('agua', 'preto', cx(1.72, 0.56, 0.06, 0.05, 3), [0, 1.6, z + 1.085], [0.03, 0, 0]);
  for (let i = 0; i < 5; i += 1) m.add('agua', 'metal', cx(1.6, 0.032, 0.045, 0.012), [0, 1.41 + i * 0.096, z + 1.115], [0.03, 0, 0]);
  // tampa de inspeção: óleo do motor
  m.add('oleo', 'verdeEsc', cx(1.72, 0.19, 0.06, 0.03), [0, 1.17, z + 1.06]);
  m.add('oleo', 'amarelo', new THREE.TorusGeometry(0.045, 0.014, 8, 18), [0.62, 1.17, z + 1.1]);
  m.add('oleo', 'amarelo', cil(0.042, 0.03, 16), [-0.62, 1.17, z + 1.095], [Math.PI / 2, 0, 0]);

  // para-choque
  m.add('', 'branco', cx(2.5, 0.46, 0.3, 0.09, 4), [0, 0.74, z + 1.05]);
  m.add('', 'preto', cx(2.4, 0.14, 0.26, 0.05, 3), [0, 0.45, z + 1.04]);
  m.add('', 'preto', cx(1.16, 0.2, 0.05, 0.03), [0, 0.76, z + 1.19]);
  m.add('', 'branco', cx(0.42, 0.13, 0.02, 0.01), [0, 0.76, z + 1.225]);
  for (const s of [1, -1]) {
    m.add('lanternas', 'preto', cx(0.4, 0.27, 0.06, 0.05, 3), [s * 0.86, 0.78, z + 1.185]);
    m.add('lanternas', 'farol', new THREE.SphereGeometry(0.1, 20, 12), [s * 0.79, 0.78, z + 1.16]);
    m.add('lanternas', 'metal', new THREE.TorusGeometry(0.103, 0.014, 8, 24), [s * 0.79, 0.78, z + 1.215]);
    m.add('lanternas', 'farol', cil(0.05, 0.05, 16), [s * 0.965, 0.78, z + 1.2], [Math.PI / 2, 0, 0]);
    m.add('lanternas', 'farol', cil(0.055, 0.03, 16), [s * 0.86, 0.47, z + 1.17], [Math.PI / 2, 0, 0]);
    m.add('setas', 'laranja', cx(0.1, 0.25, 0.2, 0.035, 3), [s * 1.17, 0.78, z + 1.13]);
    m.add('setas', 'laranja', cx(0.03, 0.07, 0.16, 0.012), [s * 1.225, 1.8, z + 0.78]);
  }

  // interior (parada "cabine")
  const d = z + 0.62;
  m.add('', 'plastico', cx(2.2, 0.36, 0.42, 0.09, 3), [0, 1.78, d + 0.1]);
  m.add('', 'plastico', cx(0.56, 0.7, 0.34, 0.06, 3), [-0.02, 1.5, d - 0.02]);
  m.add('velocimetro', 'preto', cx(0.6, 0.29, 0.12, 0.06, 3), [0.5, 1.98, d - 0.08], [0.28, 0, 0]);
  const mostr = new THREE.PlaneGeometry(0.52, 0.2);
  mostr.rotateY(Math.PI);
  m.add('velocimetro', 'painel', mostr, [0.5, 1.982, d - 0.146], [0.28, 0, 0]);
  m.add('', 'preto', new THREE.TorusGeometry(0.235, 0.02, 10, 36), [0.5, 1.76, d - 0.32], [0.95, 0, 0]);
  for (const a of [0, 2.1, 4.2]) m.add('', 'preto', cx(0.03, 0.22, 0.02, 0.008), [0.5 + Math.sin(a) * 0.11, 1.76 + Math.cos(a) * 0.065, d - 0.32 + Math.cos(a) * 0.09], [0.95, 0, -a]);
  m.add('', 'preto', cil(0.06, 0.05, 18), [0.5, 1.755, d - 0.315], [0.95 - Math.PI / 2, 0, 0]);
  m.add('radio', 'preto', cx(0.36, 0.16, 0.05, 0.02), [-0.02, 1.74, d - 0.2]);
  m.add('radio', 'visor', cx(0.2, 0.075, 0.012, 0.005), [0.0, 1.755, d - 0.228]);
  for (const s of [-0.15, 0.13]) m.add('radio', 'metal', cil(0.022, 0.03, 14), [s, 1.72, d - 0.235], [Math.PI / 2, 0, 0]);
  m.add('radio', 'preto', cx(0.07, 0.15, 0.05, 0.02), [-0.14, 1.57, d - 0.225]);
  m.add('extintor', 'vermelho', cil(0.07, 0.34, 20), [-0.42, 1.52, d - 0.26]);
  m.add('extintor', 'vermelho', new THREE.SphereGeometry(0.07, 18, 10), [-0.42, 1.69, d - 0.26]);
  m.add('extintor', 'preto', cil(0.022, 0.09, 10), [-0.42, 1.78, d - 0.26]);
  m.add('extintor', 'preto', cx(0.13, 0.025, 0.03, 0.01), [-0.45, 1.82, d - 0.26], [0, 0, 0.25]);
  m.add('extintor', 'branco', cx(0.09, 0.12, 0.012, 0.004), [-0.42, 1.53, d - 0.329]);
  const T = forma([[-0.17, 0], [0.17, 0], [0, 0.295]]);
  T.holes.push(new THREE.Path([[-0.095, 0.045], [0.095, 0.045], [0, 0.21]].map((p) => new THREE.Vector2(...p))));
  m.add('triangulo', 'vermelho', new THREE.ExtrudeGeometry(T, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 2 }), [-0.76, 1.44, d - 0.23], [-0.08, 0, 0]);
  m.add('cabine', 'tapete', cx(2.18, 0.04, 1.5, 0.01), [0, 1.08, z - 0.05]);
  for (const s of [0.5, -0.62]) {
    m.add('cabine', 'tecido', cx(0.54, 0.15, 0.4, 0.06, 3), [s, 1.36, z - 0.28]);
    m.add('', 'preto', cx(0.4, 0.2, 0.36, 0.03), [s, 1.2, z - 0.3]);
  }
  for (const s of [0.36, 0.5, 0.64]) m.add('', 'metal', cx(0.07, 0.12, 0.02, 0.01), [s, 1.2, d - 0.05], [0.5, 0, 0]);
}

function corpo(m, comp) {
  const z0 = CORPO_FRENTE; const z1 = z0 - comp;
  const meio = (s) => {
    const f = new THREE.Shape();
    f.moveTo(0, 1.02);
    f.lineTo(s * 0.98, 1.02);
    f.quadraticCurveTo(s * 1.17, 1.04, s * 1.2, 1.3);
    f.quadraticCurveTo(s * 1.29, 2.1, s * 1.18, 2.86);
    f.quadraticCurveTo(s * 1.13, 3.14, s * 0.86, 3.17);
    f.quadraticCurveTo(s * 0.4, 3.22, 0, 3.22);
    f.closePath();
    return f;
  };
  const bloco = (s, ini, c, esc, peca, mat) => {
    const g = new THREE.ExtrudeGeometry(meio(s), { depth: c, bevelEnabled: false, curveSegments: 12 });
    if (esc !== 1) { g.translate(0, -2.1, 0); g.scale(esc, esc, 1); g.translate(0, 2.1, 0); }
    m.add(peca, mat, g, [0, 0, ini]);
  };
  for (const s of [1, -1]) {
    const peca = s > 0 ? 'lataria_esq' : 'lataria_dir';
    bloco(s, z1, comp, 1, peca, 'verde');
    const n = Math.round(comp / 0.62);
    for (let i = 0; i <= n; i += 1) bloco(s, z1 + (comp - 0.075) * (i / n), 0.075, 1.022, peca, 'verdeEsc');
    const faixa = new THREE.PlaneGeometry(comp - 0.2, 0.09);
    const uv = faixa.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) * comp * 0.8);
    m.add('', 'faixa', faixa, [s * 1.238, 1.17, (z0 + z1) / 2], [0, s * Math.PI / 2, 0]);
    // protetor lateral
    for (const y of [0.52, 0.78]) m.add('', 'metal', cx(0.04, 0.09, 1.55, 0.015), [s * 1.16, y, 0.35]);
    for (const zz of [-0.25, 0.95]) m.add('', 'grafite', cx(0.05, 0.55, 0.06, 0.012), [s * 1.12, 0.76, zz]);
  }
  // cabeçote e tubos hidráulicos
  m.add('', 'verdeEsc', cx(2.2, 1.75, 0.12, 0.05), [0, 2.15, z0 + 0.03]);
  m.add('', 'metal', cil(0.045, 2.0, 14), [-0.95, 2.05, z0 + 0.15]);
  m.add('', 'grafite', cil(0.075, 1.0, 16), [-0.95, 1.75, z0 + 0.15]);
  return z1;
}

function traseira(m, z1) {
  const Z = (a) => z1 + a;
  const lado = [[0, 3.12], [-0.62, 3.08], [-1.18, 2.35], [-1.62, 1.42], [-1.62, 1.02], [-1.42, 0.86], [-0.2, 0.86], [0, 1.02]].map(([a, b]) => [Z(a), b]);
  const miolo = [[0, 3.05], [-0.6, 3.0], [-1.08, 2.34], [-0.86, 2.1], [-0.52, 1.78], [-0.5, 1.4], [-0.78, 1.12], [-1.2, 1.05], [-1.52, 1.18], [-1.56, 1.02], [-1.38, 0.9], [-0.2, 0.9], [0, 1.02]].map(([a, b]) => [Z(a), b]);
  m.add('', 'verde', perfilLateral(forma(miolo), 2.2, 0.01));
  for (const s of [1, -1]) {
    m.add('', 'verdeEsc', perfilLateral(forma(lado), 0.14, 0.03), [s * 1.13, 0, 0]);
    m.add('', 'grafite', cil(0.055, 1.25, 14), [s * 1.25, 2.35, Z(-0.62)], [0.62, 0, 0]);
    m.add('', 'metal', cil(0.032, 0.75, 12), [s * 1.25, 1.7, Z(-1.09)], [0.62, 0, 0]);
    // apoio dos coletores
    m.add('', 'amarelo', cil(0.022, 0.95, 10), [s * 1.27, 1.75, Z(-1.66)]);
    for (const y of [1.32, 2.18]) m.add('', 'amarelo', cil(0.018, 0.16, 8), [s * 1.27, y, Z(-1.58)], [Math.PI / 2, 0, 0]);
    m.add('', 'grafite', cx(0.52, 0.05, 0.42, 0.015), [s * 0.96, 0.42, Z(-1.68)]);
    m.add('', 'grafite', cx(0.05, 0.5, 0.05, 0.01), [s * 0.96, 0.66, Z(-1.5)]);
    // lanternas
    m.add('stop', 'preto', cx(0.17, 0.36, 0.05, 0.02), [s * 1.13, 1.22, Z(-1.665)]);
    m.add('stop', 'vermelho', cil(0.066, 0.05, 20), [s * 1.13, 1.305, Z(-1.69)], [Math.PI / 2, 0, 0]);
    m.add('stop', 'vermelho', cil(0.066, 0.05, 20), [s * 1.13, 1.14, Z(-1.69)], [Math.PI / 2, 0, 0]);
    m.add('auxiliares', 'preto', cx(0.17, 0.33, 0.05, 0.02), [s * 1.13, 2.42, Z(-1.2)], [0.45, 0, 0]);
    m.add('auxiliares', 'laranja', cil(0.062, 0.05, 20), [s * 1.13, 2.49, Z(-1.19)], [Math.PI / 2 + 0.45, 0, 0]);
    m.add('auxiliares', 'farol', cil(0.062, 0.05, 20), [s * 1.13, 2.345, Z(-1.26)], [Math.PI / 2 + 0.45, 0, 0]);
  }
  m.add('', 'grafite', cx(2.16, 0.1, 0.1, 0.03), [0, 1.16, Z(-1.56)]);
  const f = new THREE.PlaneGeometry(1.9, 0.1);
  const uv = f.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) * 1.6);
  m.add('', 'faixa', f, [0, 0.98, Z(-1.585)], [0, Math.PI, 0]);
  m.add('', 'metal', cil(0.05, 2.1, 14), [0, 2.02, Z(-0.93)], [0, 0, Math.PI / 2]);
  m.add('', 'grafite', cx(2.0, 0.5, 0.05, 0.02), [0, 1.82, Z(-0.78)], [0.75, 0, 0]);
  // caixa de chorume
  m.add('chorume', 'metal', cx(1.3, 0.34, 0.62, 0.06, 3), [0, 0.68, Z(-1.12)]);
  m.add('chorume', 'grafite', cx(1.34, 0.05, 0.66, 0.02), [0, 0.84, Z(-1.12)]);
  m.add('chorume', 'amarelo', new THREE.TorusGeometry(0.065, 0.016, 8, 20), [0.35, 0.66, Z(-1.5)]);
  m.add('chorume', 'grafite', cil(0.035, 0.12, 12), [0.35, 0.66, Z(-1.45)], [Math.PI / 2, 0, 0]);
  // giroflex
  for (const s of [0.9, -0.9]) m.add('', 'laranja', cil(0.075, 0.13, 18), [s, 3.17, Z(-0.3)]);
}

export function criarCaminhao(tipo = 'toco') {
  const med = MEDIDAS[tipo] || MEDIDAS.toco;
  const m = new Montagem();
  const z1 = CORPO_FRENTE - med.corpo;
  // chassi
  for (const s of [0.42, -0.42]) m.add('', 'preto', cx(0.1, 0.24, 3.5 - z1 + 0.6, 0.015), [s, 0.88, (3.5 + z1 - 0.6) / 2]);
  for (const zz of [EIXO_DIANTEIRO, ...med.traseiros]) m.add('', 'grafite', cil(0.075, 1.9, 14), [0, 0.52, zz], [0, 0, Math.PI / 2]);
  for (const zz of med.traseiros) m.add('', 'grafite', new THREE.SphereGeometry(0.24, 18, 12), [0, 0.54, zz]);
  m.add('', 'grafite', cil(0.05, 2.9, 12), [0, 0.68, 0.55], [Math.PI / 2, 0, 0]);
  m.add('', 'grafite', cx(0.85, 0.6, 1.0, 0.1), [0, 0.85, 2.7]);
  m.add('', 'metal', cil(0.27, 0.95, 26), [0.82, 0.72, 0.36], [Math.PI / 2, 0, 0]);
  for (const zz of [0.1, 0.62]) m.add('', 'preto', new THREE.TorusGeometry(0.275, 0.014, 6, 28), [0.82, 0.72, zz]);
  m.add('', 'grafite', cx(0.42, 0.42, 0.62, 0.04), [-0.82, 0.72, 0.55]);
  for (const y of [0.62, 0.86]) m.add('', 'preto', cil(0.1, 0.6, 16), [-0.82, y, -0.15], [Math.PI / 2, 0, 0]);
  // rodas
  roda(m, 'pneu_de', 1.08, EIXO_DIANTEIRO, false);
  roda(m, 'pneu_dd', -1.08, EIXO_DIANTEIRO, false);
  const nomes = [['pneu_te', 'pneu_td'], ['pneu_ue', 'pneu_ud']];
  med.traseiros.forEach((zz, i) => {
    roda(m, nomes[i][0], 1.1, zz, true);
    roda(m, nomes[i][1], -1.1, zz, true);
    for (const s of [1, -1]) paralama(m, s * 0.95, zz, 0.585, 0.56, 0.35, Math.PI - 0.7);
  });
  const fim = med.traseiros.at(-1) - 0.68;
  for (const s of [1, -1]) m.add('', 'preto', cx(0.56, 0.48, 0.02, 0.008), [s * 0.95, 0.5, fim]);
  cabine(m);
  corpo(m, med.corpo);
  traseira(m, z1);
  const g = m.fechar(materiais());
  const frente = CAB_Z + 1.25; const tras = z1 - 1.9;
  g.userData.medidas = { frente, tras, meio: (frente + tras) / 2, comp: frente - tras };
  return g;
}

function cameraDe(parada, med, aspecto) {
  const FOV = 34;
  const tan = Math.tan((FOV * Math.PI) / 360);
  const dist = (larg, alt) => Math.max(larg / (2 * tan * aspecto), alt / (2 * tan));
  const { meio, frente, tras, comp } = med;
  if (parada === 'frente') {
    const d = dist(3.7, 3.9);
    return { pos: [d * 0.36, 2.15, frente + d * 0.92], look: [0, 1.55, frente - 0.6], fov: FOV };
  }
  if (parada === 'traseira') {
    const d = dist(3.6, 3.9);
    return { pos: [d * 0.36, 2.2, tras - d * 0.92], look: [0, 1.6, tras + 0.6], fov: FOV };
  }
  if (parada === 'esquerdo' || parada === 'direito') {
    const s = parada === 'esquerdo' ? 1 : -1;
    const d = dist(comp * 1.02, 4) + 1.2;
    return { pos: [s * d, 2.1, meio + d * 0.1], look: [0, 1.5, meio], fov: FOV };
  }
  if (parada === 'cabine') return { pos: [0.0, 2.5, CAB_Z - 0.82], look: [-0.06, 1.66, CAB_Z + 0.6], fov: aspecto < 1.15 ? 72 : 62, dentro: true };
  const d = dist(comp * 0.98, 4.2) + 1.6; // geral: liberado / resumo
  return { pos: [d * 0.68, 3.1, meio + d * 0.74], look: [0, 1.4, meio], fov: FOV };
}

export function webglDisponivel() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2'));
  } catch {
    return false;
  }
}

export function criarVista3d(canvas, { tipo = 'toco', onPeca, onLento } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const cena = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  const sala = new RoomEnvironment();
  cena.environment = pm.fromScene(sala, 0.04).texture;
  cena.environmentIntensity = 0.75;
  pm.dispose();
  const sol = new THREE.DirectionalLight(0xfff4e0, 2.1);
  sol.position.set(6, 10, 7);
  cena.add(sol);
  const contra = new THREE.DirectionalLight(0xcfe4ff, 0.9);
  contra.position.set(-7, 6, -8);
  cena.add(contra);

  const caminhao = criarCaminhao(tipo);
  const med = caminhao.userData.medidas;
  const giro = new THREE.Group();
  giro.position.z = med.meio;
  caminhao.position.z = -med.meio;
  giro.add(caminhao);
  const sombra = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, med.comp * 1.28),
    new THREE.MeshBasicMaterial({ map: texturaSombra(), transparent: true, depthWrite: false }),
  );
  sombra.rotation.x = -Math.PI / 2;
  sombra.position.y = 0.005;
  giro.add(sombra);
  cena.add(giro);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 80);
  const pos = new THREE.Vector3();
  const olhar = new THREE.Vector3();
  let parada = 'frente';
  let yaw = 0;
  let yawAlvo = 0;
  let vivo = true;
  let largura = 0;
  let altura = 0;
  let inicio = true;
  let transicao = null;
  let destaques = new Set();
  let estadosAtuais = {};

  function tamanho() {
    const w = canvas.clientWidth || 320; const h = canvas.clientHeight || 300;
    if (w === largura && h === altura) return;
    largura = w; altura = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    inicio = inicio || !transicao;
  }

  /** Perto demais do zero, o corte da câmera faz a lataria piscar; só a cabine precisa dele. */
  function lente(dentro) {
    camera.near = dentro ? 0.05 : 0.6;
    camera.updateProjectionMatrix();
  }

  function aplicar(c) {
    pos.set(...c.pos); olhar.set(...c.look);
    camera.fov = c.fov;
    camera.position.copy(pos); camera.lookAt(olhar); lente(c.dentro);
  }

  /** Vai para a parada dando a volta no caminhão, sem atravessar a carroceria. */
  function irPara(nova) {
    yawAlvo = 0;
    if (nova === parada && !inicio) return;
    const de = { pos: pos.clone(), look: olhar.clone(), fov: camera.fov, dentro: parada === 'cabine' };
    parada = nova;
    if (inicio) return;
    transicao = { de, t: 0 };
  }

  const estadoDe = (p) => estadosAtuais[p];
  const eDestaque = (p) => destaques.has(p);

  function brilhos(tempo) {
    const pulso = 0.5 + 0.5 * Math.sin(tempo / 260);
    for (const mesh of caminhao.children) {
      const p = mesh.userData.peca;
      if (!p) continue;
      const b = mesh.userData.brilho; const mat = mesh.material;
      const est = estadoDe(p);
      if (est && ESTADO[est]) {
        const forte = est === 'defeito' ? 0.55 + 0.35 * pulso : 0.42;
        mat.color.setHex(b.tinta).lerp(new THREE.Color(ESTADO[est]), 0.55);
        mat.emissive.setHex(ESTADO[est]); mat.emissiveIntensity = forte;
      } else if (eDestaque(p)) {
        mat.color.setHex(b.tinta);
        mat.emissive.setHex(ESTADO.destaque);
        mat.emissiveIntensity = p.startsWith('lataria') ? 0.02 + 0.1 * pulso : 0.05 + 0.34 * pulso;
      } else {
        mat.color.setHex(b.tinta); mat.emissive.setHex(b.cor); mat.emissiveIntensity = b.forca;
      }
    }
  }

  function pintar(estados = {}, destaque = []) {
    estadosAtuais = estados;
    destaques = new Set(destaque);
  }

  const raio = new THREE.Raycaster();
  function pecaEm(ev) {
    const r = canvas.getBoundingClientRect();
    const px = ev.clientX - r.left; const py = ev.clientY - r.top;
    // dedo é grosso: testa o ponto e um anel de 18 px, preferindo as peças da parada
    let reserva = '';
    for (const [dx, dy] of [[0, 0], [18, 0], [-18, 0], [0, 18], [0, -18], [12, 12], [-12, 12], [12, -12], [-12, -12]]) {
      raio.setFromCamera(new THREE.Vector2(((px + dx) / r.width) * 2 - 1, -((py + dy) / r.height) * 2 + 1), camera);
      const hit = raio.intersectObjects(caminhao.children, false).find((h) => !h.object.material.transparent);
      const p = hit?.object?.userData?.peca || '';
      if (p && destaques.has(p)) return p;
      if (p && !reserva) reserva = p;
    }
    return destaques.size ? '' : reserva;
  }

  let toque = null;
  const down = (ev) => { toque = { x: ev.clientX, y: ev.clientY, soma: 0, yaw: yawAlvo }; canvas.setPointerCapture?.(ev.pointerId); };
  const move = (ev) => {
    if (!toque) return;
    toque.soma = Math.max(toque.soma, Math.hypot(ev.clientX - toque.x, ev.clientY - toque.y));
    if (toque.soma > 8 && parada !== 'cabine') yawAlvo = toque.yaw + (ev.clientX - toque.x) * 0.012;
  };
  const up = (ev) => {
    if (!toque) return;
    const parado = toque.soma <= 8;
    toque = null;
    if (parado) { const p = pecaEm(ev); if (p) onPeca?.(p); }
  };
  const cancela = () => { toque = null; };
  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancela);

  let antes = performance.now();
  let quadros = 0; let soma = 0; let avisou = false;

  function quadro(agora) {
    const dt = Math.min(agora - antes, 100);
    antes = agora;
    tamanho();
    const c = cameraDe(parada, med, camera.aspect);
    if (inicio) { aplicar(c); inicio = false; transicao = null; } else if (transicao) {
      transicao.t = Math.min(1, transicao.t + dt / 850);
      const t = transicao.t; const e = t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
      const { de } = transicao;
      if (de.dentro || c.dentro) {
        pos.lerpVectors(de.pos, new THREE.Vector3(...c.pos), e);
      } else {
        const a0 = Math.atan2(de.pos.x, de.pos.z - med.meio); const a1 = Math.atan2(c.pos[0], c.pos[2] - med.meio);
        let da = a1 - a0; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
        const r0 = Math.hypot(de.pos.x, de.pos.z - med.meio); const r1 = Math.hypot(c.pos[0], c.pos[2] - med.meio);
        const r = r0 + (r1 - r0) * e + Math.sin(Math.PI * e) * 1.2; const a = a0 + da * e;
        pos.set(Math.sin(a) * r, de.pos.y + (c.pos[1] - de.pos.y) * e, med.meio + Math.cos(a) * r);
      }
      olhar.lerpVectors(de.look, new THREE.Vector3(...c.look), e);
      camera.fov = de.fov + (c.fov - de.fov) * e;
      camera.position.copy(pos); camera.lookAt(olhar); lente(de.dentro || c.dentro);
      if (t >= 1) transicao = null;
    } else aplicar(c);
    yaw += (yawAlvo - yaw) * Math.min(1, dt / 90);
    giro.rotation.y = yaw;
    brilhos(agora);
    renderer.render(cena, camera);
  }

  function loop(agora) {
    if (!vivo) return;
    const dt = agora - antes;
    if (!document.hidden) {
      quadro(agora);
      quadros += 1;
      if (quadros > 10 && quadros <= 50 && dt < 1000) soma += dt;
      if (quadros === 50 && !avisou && soma / 40 > 55) { avisou = true; onLento?.(); }
    } else antes = agora;
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    irPara,
    pintar,
    quadro,
    info: () => ({ chamadas: renderer.info.render.calls, triangulos: renderer.info.render.triangles }),
    destruir() {
      vivo = false;
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancela);
      cena.traverse((o) => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); } });
      cena.environment?.dispose?.();
      renderer.dispose();
    },
  };
}
