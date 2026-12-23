import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'node:async_hooks';
import bcrypt from 'bcryptjs';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const transacao = new AsyncLocalStorage();
let sqlite = null;
let cadeia = Promise.resolve();

function emSerie(fn) {
  if (transacao.getStore()) return fn();
  const corre = cadeia.then(() => transacao.run(true, fn));
  cadeia = corre.then(() => {}, () => {});
  return corre;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL,
  colaborador_id INTEGER,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS colaboradores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  matricula TEXT,
  nome TEXT NOT NULL,
  cargo TEXT,
  empresa TEXT,
  organograma TEXT,
  chave TEXT,
  homonimo INTEGER NOT NULL DEFAULT 0,
  equipe TEXT,
  turno TEXT,
  filial TEXT,
  filial_id TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  pin_hash TEXT,
  primeiro_acesso_liberado INTEGER NOT NULL DEFAULT 0,
  atualizado_em TEXT
);
CREATE TABLE IF NOT EXISTS bdos (
  id TEXT PRIMARY KEY,
  motorista_id INTEGER,
  motorista_matricula TEXT,
  ativo TEXT,
  placa TEXT,
  roteiro TEXT,
  data TEXT,
  turno TEXT,
  status TEXT NOT NULL DEFAULT 'rascunho',
  payload TEXT NOT NULL,
  calculos TEXT,
  alertas TEXT,
  criado_em TEXT,
  atualizado_em TEXT,
  enviado_em TEXT
);
CREATE TABLE IF NOT EXISTS tickets (
  numero TEXT PRIMARY KEY,
  bdo_id TEXT NOT NULL,
  viagem INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS correcoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bdo_id TEXT NOT NULL,
  campo TEXT NOT NULL,
  valor_antigo TEXT,
  valor_novo TEXT,
  autor TEXT,
  motivo TEXT,
  em TEXT
);
CREATE TABLE IF NOT EXISTS sincronizacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fonte TEXT NOT NULL,
  ok INTEGER NOT NULL,
  detalhe TEXT,
  em TEXT
);
CREATE TABLE IF NOT EXISTS configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT
);
CREATE TABLE IF NOT EXISTS alertas_rastreio (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bdo_id TEXT,
  placa TEXT,
  tipo TEXT,
  detalhe TEXT,
  viagem INTEGER NOT NULL DEFAULT 0,
  em TEXT
);
CREATE TABLE IF NOT EXISTS pulsos_rastreio (
  placa TEXT NOT NULL,
  em TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  vel REAL,
  ign INTEGER,
  km REAL,
  horimetro REAL,
  PRIMARY KEY (placa, em)
);
CREATE TABLE IF NOT EXISTS acompanhamento_bdo (
  bdo_id TEXT PRIMARY KEY,
  placa TEXT,
  ultimo_pulso TEXT,
  analise TEXT,
  atualizado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_bdos_motorista ON bdos (motorista_matricula, data);
CREATE INDEX IF NOT EXISTS idx_colab_matricula ON colaboradores (matricula);
`;

function migrarColaboradores() {
  const cols = sqlite.prepare('PRAGMA table_info(colaboradores)').all();
  const nomes = new Set(cols.map((c) => c.name));
  if (!nomes.has('empresa')) sqlite.exec('ALTER TABLE colaboradores ADD COLUMN empresa TEXT');
  if (!nomes.has('organograma')) sqlite.exec('ALTER TABLE colaboradores ADD COLUMN organograma TEXT');
  if (!nomes.has('chave')) sqlite.exec('ALTER TABLE colaboradores ADD COLUMN chave TEXT');
  if (!nomes.has('homonimo')) sqlite.exec('ALTER TABLE colaboradores ADD COLUMN homonimo INTEGER NOT NULL DEFAULT 0');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_colab_chave ON colaboradores (chave)');
  const alertasCols = sqlite.prepare('PRAGMA table_info(alertas_rastreio)').all();
  if (!alertasCols.some((c) => c.name === 'viagem')) {
    sqlite.exec('ALTER TABLE alertas_rastreio ADD COLUMN viagem INTEGER NOT NULL DEFAULT 0');
  }
  sqlite.exec(`DELETE FROM alertas_rastreio WHERE id NOT IN (
    SELECT MIN(id) FROM alertas_rastreio GROUP BY bdo_id, tipo, viagem
  )`);
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_alerta_unico ON alertas_rastreio (bdo_id, tipo, viagem)');
  sqlite.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_colab_matricula_unica
    ON colaboradores (matricula) WHERE matricula IS NOT NULL AND matricula != ''`);
}

export async function initDb() {
  fs.mkdirSync(path.dirname(config.sqlitePath), { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  sqlite = new DatabaseSync(config.sqlitePath);
  sqlite.exec('PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  sqlite.exec(SCHEMA);
  migrarColaboradores();
  await semear();
}

async function semear() {
  if (!config.trafegoPassword) return;
  const senhaHash = bcrypt.hashSync(config.trafegoPassword, 10);
  const trafego = await get('SELECT id, senha_hash FROM usuarios WHERE login = ?', [config.trafegoUser]);
  if (!trafego) {
    await run(
      'INSERT INTO usuarios (login, senha_hash, papel) VALUES (?, ?, ?)',
      [config.trafegoUser, senhaHash, 'trafego'],
    );
  } else if (!bcrypt.compareSync(config.trafegoPassword, trafego.senha_hash)) {
    await run('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [senhaHash, trafego.id]);
  }
}

export async function all(sql, params = []) {
  return emSerie(async () => (params.length ? sqlite.prepare(sql).all(...params) : sqlite.prepare(sql).all()));
}

export async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0];
}

export async function run(sql, params = []) {
  return emSerie(async () => {
    const info = params.length ? sqlite.prepare(sql).run(...params) : sqlite.prepare(sql).run();
    return { id: Number(info.lastInsertRowid || 0), changes: Number(info.changes || 0) };
  });
}

export async function transaction(fn) {
  if (transacao.getStore()) return fn();
  return emSerie(async () => transacao.run(true, async () => {
    // Reserva a gravação já na abertura: ler antes e gravar depois falha se outro processo gravar no meio.
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const resultado = await fn();
      sqlite.exec('COMMIT');
      return resultado;
    } catch (err) {
      try { sqlite.exec('ROLLBACK'); } catch { /* já desfeita */ }
      throw err;
    }
  }));
}
