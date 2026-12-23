import './style.css';
import { iniciar } from './app.js';

async function limparServiceWorkerDev() {
  if (!('serviceWorker' in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(regs.map((r) => r.unregister()));
  if (window.caches) {
    const nomes = await caches.keys();
    await Promise.all(nomes.map((n) => caches.delete(n)));
  }
}

function mostrarAtualizacao(reg) {
  if (document.querySelector('#atualizacao')) return;
  const barra = document.createElement('div');
  barra.id = 'atualizacao';
  barra.innerHTML = '<span>Atualização disponível</span><button type="button" id="atualizar-app">Atualizar</button>';
  document.body.appendChild(barra);
  barra.querySelector('#atualizar-app').onclick = () => {
    reg.waiting?.postMessage({ tipo: 'SKIP_WAITING' });
  };
}

async function registrarProducao() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('/sw.js');
  const ativarOuAvisar = (worker) => {
    if (!worker) return;
    if (navigator.serviceWorker.controller) mostrarAtualizacao(reg);
    else worker.postMessage({ tipo: 'SKIP_WAITING' });
  };
  if (reg.waiting) ativarOuAvisar(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const novo = reg.installing;
    novo?.addEventListener('statechange', () => {
      if (novo.state === 'installed') ativarOuAvisar(novo);
    });
  });
  // Na primeira visita não há versão antiga: recarregar só apagaria o que já foi digitado.
  let recarregando = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recarregando) return;
    recarregando = true;
    window.location.reload();
  });
}

if (import.meta.env.DEV) {
  limparServiceWorkerDev().catch(() => {});
} else {
  window.addEventListener('load', () => {
    registrarProducao().catch(() => {});
  });
}

iniciar();
