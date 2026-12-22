import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { get } from './db.js';

export function assinar(usuario) {
  return jwt.sign(
    {
      id: usuario.id,
      login: usuario.login,
      papel: usuario.papel,
      colaborador_id: usuario.colaborador_id || null,
      matricula: usuario.matricula || null,
      nome: usuario.nome || null,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn },
  );
}

export async function autenticarTrafego(login, senha) {
  const usuario = await get(
    'SELECT id, login, senha_hash, papel, ativo FROM usuarios WHERE login = ? AND papel = ?',
    [String(login || '').trim(), 'trafego'],
  );
  if (!usuario || !usuario.ativo) return null;
  if (!bcrypt.compareSync(String(senha || ''), usuario.senha_hash)) return null;
  return { id: usuario.id, login: usuario.login, papel: 'trafego', nome: 'Tráfego' };
}

export async function buscarColaboradorMotorista({ matricula, nome, colaboradorId } = {}) {
  const chave = String(matricula || nome || '').trim();
  let colab = colaboradorId
    ? await get(
      `SELECT id, matricula, nome, cargo, pin_hash, ativo, primeiro_acesso_liberado
       FROM colaboradores WHERE id = ?`,
      [Number(colaboradorId)],
    )
    : await get(
      `SELECT id, matricula, nome, cargo, pin_hash, ativo, primeiro_acesso_liberado
       FROM colaboradores WHERE matricula = ?`,
      [chave],
    );
  if (!colab && chave && !/^\d+$/.test(chave)) {
    const { all } = await import('./db.js');
    const { normalizarTexto } = await import('./funcionarios.js');
    const alvo = normalizarTexto(chave);
    const rows = await all(
      `SELECT id, matricula, nome, cargo, pin_hash, ativo, primeiro_acesso_liberado
       FROM colaboradores WHERE ativo = 1 AND primeiro_acesso_liberado = 1`,
    );
    const hits = rows.filter((row) => /motorista/i.test(row.cargo || '') && normalizarTexto(row.nome) === alvo);
    if (hits.length === 1) colab = hits[0];
    else if (hits.length > 1) return { erro: 'Há mais de um motorista com esse nome. Escolha na lista.' };
  }
  return colab || null;
}

export async function autenticarMotorista(matricula, pin, colaboradorId = null) {
  const chave = String(matricula || '').trim();
  let colab = colaboradorId
    ? await get(
      `SELECT id, matricula, nome, cargo, pin_hash, ativo, primeiro_acesso_liberado
       FROM colaboradores WHERE id = ?`,
      [Number(colaboradorId)],
    )
    : await get(
      `SELECT id, matricula, nome, cargo, pin_hash, ativo, primeiro_acesso_liberado
       FROM colaboradores WHERE matricula = ?`,
      [chave],
    );
  if (!colab && chave && !/^\d+$/.test(chave)) {
    const { all } = await import('./db.js');
    const { normalizarTexto } = await import('./funcionarios.js');
    const alvo = normalizarTexto(chave);
    const rows = await all(
      `SELECT id, matricula, nome, cargo, pin_hash, ativo, primeiro_acesso_liberado
       FROM colaboradores WHERE ativo = 1 AND primeiro_acesso_liberado = 1`,
    );
    const hits = rows.filter((row) => /motorista/i.test(row.cargo || '') && normalizarTexto(row.nome) === alvo);
    if (hits.length === 1) colab = hits[0];
  }
  if (!colab || !colab.ativo) return { erro: 'Matrícula não encontrada.' };
  if (!colab.pin_hash) {
    if (!colab.primeiro_acesso_liberado) return { erro: 'Peça ao Tráfego para liberar o primeiro acesso.' };
    return { precisaPin: true, colaborador: colab };
  }
  if (!bcrypt.compareSync(String(pin || ''), colab.pin_hash)) return { erro: 'PIN inválido.' };
  return {
    usuario: {
      id: colab.id,
      login: colab.matricula,
      papel: 'motorista',
      colaborador_id: colab.id,
      matricula: colab.matricula,
      nome: colab.nome,
    },
  };
}

export async function exigirAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ erro: 'Faça login.' });
  try {
    req.usuario = jwt.verify(token, config.jwtSecret);
    return next();
  } catch {
    return res.status(401).json({ erro: 'Sessão expirada.' });
  }
}

export function exigirTrafego(req, res, next) {
  if (req.usuario?.papel !== 'trafego') return res.status(403).json({ erro: 'Acesso só do Tráfego.' });
  return next();
}

export function exigirMotorista(req, res, next) {
  if (req.usuario?.papel !== 'motorista') return res.status(403).json({ erro: 'Acesso só do motorista.' });
  return next();
}
