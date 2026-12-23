import zlib from 'zlib';

/** PDF simples, sem dependência: caixas, textos e fotos em A4. O y começa no topo da página. */
const ALTURA = 842;

function escapar(s) {
  return String(s ?? '')
    .replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\xff]/g, '?')
    .replace(/([\\()])/g, '\\$1');
}

function largura(s, tam) {
  let w = 0;
  for (const ch of String(s ?? '')) {
    if (/[0-9]/.test(ch)) w += 0.556;
    else if (/[MW]/.test(ch)) w += 0.86;
    else if (/[A-ZÀ-Ý]/.test(ch)) w += 0.68;
    else if (/[ .,:;'!|il()\-/]/.test(ch)) w += 0.3;
    else w += 0.55;
  }
  return w * tam;
}

function jpeg(buf) {
  let i = 2;
  while (i < buf.length - 9 && buf[i] === 0xff) {
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xc3) {
      const cor = { 1: '/DeviceGray', 3: '/DeviceRGB', 4: '/DeviceCMYK' }[buf[i + 9]] || '/DeviceRGB';
      return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), cor, filtro: '/DCTDecode', dados: buf };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

/** PNG do canvas (assinatura): abre os pixels e assenta sobre fundo branco. */
function png(buf) {
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const canais = { 0: 1, 2: 3, 4: 2, 6: 4 }[buf[25]];
  if (buf[24] !== 8 || !canais || buf[28]) return null;
  const partes = [];
  for (let i = 8; i < buf.length - 8;) {
    const n = buf.readUInt32BE(i);
    if (buf.toString('latin1', i + 4, i + 8) === 'IDAT') partes.push(buf.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const cru = zlib.inflateSync(Buffer.concat(partes));
  const passo = w * canais;
  const px = Buffer.alloc(passo * h);
  for (let y = 0; y < h; y += 1) {
    const f = cru[y * (passo + 1)];
    for (let x = 0; x < passo; x += 1) {
      const a = x >= canais ? px[y * passo + x - canais] : 0;
      const b = y ? px[(y - 1) * passo + x] : 0;
      const c = x >= canais && y ? px[(y - 1) * passo + x - canais] : 0;
      let soma = 0;
      if (f === 1) soma = a;
      else if (f === 2) soma = b;
      else if (f === 3) soma = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        soma = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
      }
      px[y * passo + x] = (cru[y * (passo + 1) + 1 + x] + soma) & 255;
    }
  }
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i += 1) {
    const alfa = canais === 4 || canais === 2 ? px[i * canais + canais - 1] / 255 : 1;
    for (let k = 0; k < 3; k += 1) rgb[i * 3 + k] = Math.round(px[i * canais + (canais > 2 ? k : 0)] * alfa + 255 * (1 - alfa));
  }
  return { w, h, cor: '/DeviceRGB', filtro: '/FlateDecode', dados: zlib.deflateSync(rgb) };
}

function lerImagem(buf) {
  try {
    if (buf[0] === 0xff && buf[1] === 0xd8) return jpeg(buf);
    if (buf[0] === 0x89 && buf[1] === 0x50) return png(buf);
  } catch { /* foto estragada fica de fora */ }
  return null;
}

export function criarPdf() {
  const paginas = [[]];
  const imagens = [];
  const n = (v) => Number(v).toFixed(2);
  const ops = () => paginas[paginas.length - 1];
  return {
    pagina() { paginas.push([]); },
    texto(s, x, y, { tam = 9, negrito = false, centro = 0, max = 0 } = {}) {
      let t = String(s ?? '');
      let k = tam;
      if (max && largura(t, k) > max) {
        k = Math.max(tam * 0.72, tam * (max / largura(t, k)));
        while (t.length > 1 && largura(`${t}...`, k) > max && largura(t, k) > max) t = t.slice(0, -1);
        if (t !== String(s)) t = `${t.slice(0, -2)}...`;
      }
      const xx = centro ? x + (centro - largura(t, k)) / 2 : x;
      ops().push(`BT /${negrito ? 'F2' : 'F1'} ${n(k)} Tf ${n(xx)} ${n(ALTURA - y)} Td (${escapar(t)}) Tj ET`);
    },
    caixa(x, y, w, h, { fundo } = {}) {
      if (fundo != null) ops().push(`q ${fundo} g ${n(x)} ${n(ALTURA - y - h)} ${n(w)} ${n(h)} re f Q`);
      ops().push(`0.6 w ${n(x)} ${n(ALTURA - y - h)} ${n(w)} ${n(h)} re S`);
    },
    risco(x, y, x2) { ops().push(`0.6 w ${n(x)} ${n(ALTURA - y)} m ${n(x2)} ${n(ALTURA - y)} l S`); },
    quebrar(s, tam, max) {
      const linhas = [''];
      for (const p of String(s).split(' ')) {
        const t = linhas.at(-1) ? `${linhas.at(-1)} ${p}` : p;
        if (largura(t, tam) > max && linhas.at(-1)) linhas.push(p);
        else linhas[linhas.length - 1] = t;
      }
      return linhas;
    },
    imagem(buf, x, y, maxW, maxH) {
      const img = lerImagem(buf);
      if (!img) return;
      const f = Math.min(maxW / img.w, maxH / img.h);
      imagens.push(img);
      ops().push(`q ${n(img.w * f)} 0 0 ${n(img.h * f)} ${n(x)} ${n(ALTURA - y - img.h * f)} cm /Im${imagens.length - 1} Do Q`);
    },
    fechar() {
      const objs = [];
      const obj = (corpo, dados) => objs.push({ corpo, dados });
      const fim = 4 + imagens.length;
      obj('<< /Type /Catalog /Pages 2 0 R >>');
      obj(`<< /Type /Pages /Kids [${paginas.map((_, i) => `${fim + 1 + i * 2} 0 R`).join(' ')}] /Count ${paginas.length} >>`);
      obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      imagens.forEach((i) => obj(`<< /Type /XObject /Subtype /Image /Width ${i.w} /Height ${i.h} /ColorSpace ${i.cor} /BitsPerComponent 8 /Filter ${i.filtro} /Length ${i.dados.length} >>`, i.dados));
      const xo = imagens.map((_, i) => `/Im${i} ${5 + i} 0 R`).join(' ');
      paginas.forEach((p, i) => {
        obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${fim + 2 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xo} >> >> >>`);
        const dados = Buffer.from(p.join('\n'), 'latin1');
        obj(`<< /Length ${dados.length} >>`, dados);
      });
      const partes = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
      let pos = partes[0].length;
      const onde = [];
      const por = (b) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); partes.push(x); pos += x.length; };
      objs.forEach((o, i) => {
        onde.push(pos);
        por(`${i + 1} 0 obj\n${o.corpo}\n`);
        if (o.dados) { por('stream\n'); por(o.dados); por('\nendstream\n'); }
        por('endobj\n');
      });
      const xref = pos;
      por(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${onde.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
      return Buffer.concat(partes);
    },
  };
}
