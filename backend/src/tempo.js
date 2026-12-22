/** São Paulo não tem horário de verão desde 2019: sempre 3 h atrás do UTC. */
const OFFSET_BRT_MS = 3 * 60 * 60 * 1000;

export function partesBrt(data = new Date()) {
  const relogio = new Date(data.getTime() - OFFSET_BRT_MS);
  const p = (n) => String(n).padStart(2, '0');
  return {
    year: String(relogio.getUTCFullYear()),
    month: p(relogio.getUTCMonth() + 1),
    day: p(relogio.getUTCDate()),
    hour: p(relogio.getUTCHours()),
    minute: p(relogio.getUTCMinutes()),
    second: p(relogio.getUTCSeconds()),
  };
}

export function isoBrt(data = new Date()) {
  const p = partesBrt(data);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

export function hojeBrt() {
  return isoBrt().slice(0, 10);
}

export function emMs(valor) {
  if (typeof valor === 'number') return valor;
  const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

export function juntarDataHora(data, hora) {
  const d = String(data || '').slice(0, 10);
  const h = String(hora || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}/.test(h)) return '';
  return `${d}T${h.slice(0, 5)}:00`;
}
