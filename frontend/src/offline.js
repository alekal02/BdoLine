import { filtrarDoMotorista, marcarDono, pertenceAoMotorista } from './isolamento.js';

const DB = 'bdoline';
const VERSAO = 1;

function abrir() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('bdos')) db.createObjectStore('bdos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('fila')) db.createObjectStore('fila', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, modo, fn) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, modo);
    const s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

export async function kvGet(chave) {
  return tx('kv', 'readonly', (s) => s.get(chave));
}

export async function kvSet(chave, valor) {
  return tx('kv', 'readwrite', (s) => s.put(valor, chave));
}

export async function salvarBdoLocal(bdo, usuario) {
  marcarDono(bdo, usuario);
  await tx('bdos', 'readwrite', (s) => s.put(bdo));
  await tx('fila', 'readwrite', (s) => s.put({
    id: bdo.id,
    bdo,
    matricula: bdo.motorista_matricula || '',
    em: Date.now(),
  }));
}

export async function listarBdosLocais(usuario) {
  const db = await abrir();
  const todos = await new Promise((resolve, reject) => {
    const t = db.transaction('bdos', 'readonly');
    const req = t.objectStore('bdos').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  return usuario ? filtrarDoMotorista(todos, usuario) : [];
}

export async function lerBdoLocal(id, usuario) {
  const bdo = await tx('bdos', 'readonly', (s) => s.get(id));
  if (!bdo) return null;
  if (usuario && !pertenceAoMotorista(bdo, usuario)) return null;
  return bdo;
}

export async function listarFila(usuario) {
  const db = await abrir();
  const todos = await new Promise((resolve, reject) => {
    const t = db.transaction('fila', 'readonly');
    const req = t.objectStore('fila').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  return usuario ? filtrarDoMotorista(todos, usuario) : [];
}

export async function tirarDaFila(id) {
  return tx('fila', 'readwrite', (s) => s.delete(id));
}

export function novoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function online() {
  return navigator.onLine;
}
