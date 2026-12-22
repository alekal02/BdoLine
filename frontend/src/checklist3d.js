import * as THREE from 'three';

const CORES = {
  base: 0x2f6b3a,
  cabine: 0x1f4f8a,
  peca: 0xd9e2d4,
  destaque: 0xf2c230,
  ok: 0x2f9e44,
  defeito: 0xc92a2a,
  amarelo: 0xe67700,
  pneu: 0x222222,
  vidro: 0x9ec5e8,
};

function caixa(w, h, d, cor, nome) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color: cor }),
  );
  mesh.name = nome || '';
  mesh.userData.peca = nome || '';
  return mesh;
}

function cilindro(r, h, cor, nome) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, h, 8),
    new THREE.MeshLambertMaterial({ color: cor }),
  );
  mesh.name = nome || '';
  mesh.userData.peca = nome || '';
  mesh.rotation.z = Math.PI / 2;
  return mesh;
}

export function criarCaminhao() {
  const g = new THREE.Group();
  const chassi = caixa(1.6, 0.28, 4.4, 0x3d3d3d, '');
  chassi.position.set(0, 0.42, 0);
  g.add(chassi);

  const cabine = caixa(1.55, 1.15, 1.35, CORES.cabine, 'cabine');
  cabine.position.set(0, 1.15, 1.45);
  g.add(cabine);

  const vidro = caixa(1.35, 0.45, 0.08, CORES.vidro, 'velocimetro');
  vidro.position.set(0, 1.35, 2.14);
  g.add(vidro);

  const capo = caixa(1.5, 0.45, 0.7, CORES.base, 'oleo');
  capo.position.set(0, 0.85, 2.35);
  g.add(capo);

  const radiador = caixa(1.2, 0.5, 0.08, CORES.peca, 'agua');
  radiador.position.set(0, 0.78, 2.72);
  g.add(radiador);

  const farolE = caixa(0.28, 0.18, 0.08, 0xfff4c2, 'lanternas');
  farolE.position.set(-0.52, 0.78, 2.74);
  g.add(farolE);
  const farolD = farolE.clone();
  farolD.position.x = 0.52;
  g.add(farolD);

  const setaE = caixa(0.16, 0.12, 0.08, 0xf59f00, 'setas');
  setaE.position.set(-0.72, 0.95, 2.12);
  g.add(setaE);
  const setaD = setaE.clone();
  setaD.position.x = 0.72;
  g.add(setaD);

  const corpo = caixa(1.7, 1.45, 2.5, CORES.base, 'lataria');
  corpo.position.set(0, 1.25, -0.45);
  g.add(corpo);

  const latE = caixa(0.06, 1.2, 2.3, 0x3d8b4a, 'lataria_esq');
  latE.position.set(-0.88, 1.25, -0.45);
  g.add(latE);
  const latD = latE.clone();
  latD.userData.peca = 'lataria_dir';
  latD.name = 'lataria_dir';
  latD.position.x = 0.88;
  g.add(latD);

  const tampa = caixa(1.65, 1.2, 0.12, 0x245c30, 'chorume');
  tampa.position.set(0, 1.15, -1.76);
  g.add(tampa);

  const chorume = caixa(1.2, 0.28, 0.35, 0x4c6b4f, 'chorume');
  chorume.position.set(0, 0.42, -1.85);
  g.add(chorume);

  const stopE = caixa(0.22, 0.16, 0.08, 0xc92a2a, 'stop');
  stopE.position.set(-0.55, 1.45, -1.84);
  g.add(stopE);
  const stopD = stopE.clone();
  stopD.position.x = 0.55;
  g.add(stopD);

  const auxE = caixa(0.18, 0.12, 0.08, 0xffe066, 'auxiliares');
  auxE.position.set(-0.55, 1.15, -1.84);
  g.add(auxE);
  const auxD = auxE.clone();
  auxD.position.x = 0.55;
  g.add(auxD);

  const pneus = [
    ['pneu_de', -0.95, 1.45],
    ['pneu_dd', 0.95, 1.45],
    ['pneu_te', -0.95, -1.15],
    ['pneu_td', 0.95, -1.15],
  ];
  for (const [nome, x, z] of pneus) {
    const p = cilindro(0.38, 0.28, CORES.pneu, nome);
    p.position.set(x, 0.38, z);
    g.add(p);
  }

  const extintor = caixa(0.12, 0.32, 0.12, 0xc92a2a, 'extintor');
  extintor.position.set(-0.55, 0.85, 1.15);
  g.add(extintor);
  const triangulo = caixa(0.22, 0.2, 0.06, 0xf59f00, 'triangulo');
  triangulo.position.set(0.5, 0.78, 1.15);
  g.add(triangulo);
  const radio = caixa(0.28, 0.1, 0.16, 0x333333, 'radio');
  radio.position.set(0.35, 1.05, 1.55);
  g.add(radio);

  return g;
}

const CAMERAS = {
  frente: { pos: [0, 1.45, 4.4], look: [0, 1.0, 1.5] },
  esquerdo: { pos: [-4.5, 1.55, 0.15], look: [0, 1.0, 0] },
  traseira: { pos: [0, 1.45, -4.4], look: [0, 1.0, -1.1] },
  direito: { pos: [4.5, 1.55, 0.15], look: [0, 1.0, 0] },
  cabine: { pos: [1.9, 2.15, 2.7], look: [0, 1.15, 1.35] },
};

export function webglDisponivel() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

export function criarVista3d(canvas, { onPeca, onLento } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x0f1a12, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  scene.add(new THREE.AmbientLight(0xffffff, 0.85));
  const luz = new THREE.DirectionalLight(0xffffff, 0.7);
  luz.position.set(4, 8, 5);
  scene.add(luz);
  const chao = new THREE.Mesh(
    new THREE.CircleGeometry(5.5, 16),
    new THREE.MeshLambertMaterial({ color: 0x1b2a1e }),
  );
  chao.rotation.x = -Math.PI / 2;
  scene.add(chao);
  const caminhao = criarCaminhao();
  scene.add(caminhao);

  const raycaster = new THREE.Raycaster();
  const ponteiro = new THREE.Vector2();
  let yaw = 0;
  let arrastando = false;
  let moveu = 0;
  let ultimoX = 0;
  let vivo = true;
  let destino = { ...CAMERAS.frente };
  let atual = {
    pos: new THREE.Vector3(...CAMERAS.frente.pos),
    look: new THREE.Vector3(...CAMERAS.frente.look),
  };
  const lookAtual = new THREE.Vector3(...CAMERAS.frente.look);
  let quadros = 0;
  let lentoMs = 0;
  let ultimoT = performance.now();
  let avisouLento = false;

  function tamanho() {
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 240;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }

  function pintar(estados = {}, destaque = []) {
    caminhao.traverse((obj) => {
      if (!obj.isMesh || !obj.userData.peca) return;
      const peca = obj.userData.peca;
      const estado = estados[peca] || estados[peca.replace('lataria_esq', 'lataria').replace('lataria_dir', 'lataria')];
      let cor = CORES.peca;
      if (peca.startsWith('pneu')) cor = CORES.pneu;
      else if (peca === 'cabine') cor = CORES.cabine;
      else if (peca === 'lataria' || peca.startsWith('lataria')) cor = 0x3d8b4a;
      if (destaque.includes(peca) || destaque.includes(peca.replace('_esq', '').replace('_dir', ''))) cor = CORES.destaque;
      if (estado === 'ok') cor = CORES.ok;
      if (estado === 'defeito') cor = CORES.defeito;
      if (estado === 'pendente') cor = CORES.amarelo;
      obj.material.color.setHex(cor);
    });
  }

  function irPara(parada) {
    destino = CAMERAS[parada] || CAMERAS.frente;
  }

  function pecaEm(ev) {
    const r = canvas.getBoundingClientRect();
    const t = ev.changedTouches ? ev.changedTouches[0] : ev;
    ponteiro.x = ((t.clientX - r.left) / r.width) * 2 - 1;
    ponteiro.y = -((t.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(ponteiro, camera);
    const hits = raycaster.intersectObjects(caminhao.children, true);
    const hit = hits.find((h) => h.object.userData.peca);
    return hit?.object?.userData?.peca || '';
  }

  function down(ev) {
    arrastando = true;
    moveu = 0;
    ultimoX = (ev.touches ? ev.touches[0].clientX : ev.clientX);
  }
  function move(ev) {
    if (!arrastando) return;
    const x = (ev.touches ? ev.touches[0].clientX : ev.clientX);
    const dx = x - ultimoX;
    ultimoX = x;
    moveu += Math.abs(dx);
    yaw += dx * 0.01;
    caminhao.rotation.y = yaw;
    ev.preventDefault();
  }
  function up(ev) {
    if (!arrastando) return;
    arrastando = false;
    if (moveu < 8) {
      const peca = pecaEm(ev);
      if (peca) onPeca?.(peca);
    }
  }

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointerleave', up);

  function loop(agora) {
    if (!vivo) return;
    tamanho();
    const dt = agora - ultimoT;
    ultimoT = agora;
    quadros += 1;
    if (quadros > 8) lentoMs += dt;
    if (!avisouLento && quadros === 40 && lentoMs / 32 > 50) {
      avisouLento = true;
      onLento?.();
    }
    atual.pos.lerp(new THREE.Vector3(...destino.pos), 0.08);
    lookAtual.lerp(new THREE.Vector3(...destino.look), 0.08);
    camera.position.copy(atual.pos);
    camera.lookAt(lookAtual);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  tamanho();
  requestAnimationFrame(loop);

  return {
    irPara,
    pintar,
    destruir() {
      vivo = false;
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointerleave', up);
      renderer.dispose();
    },
  };
}
