import zlib from 'zlib';

/** Planilha .xlsx sem dependência. Célula: número, texto ou { data: 'AAAA-MM-DD' }. */
function esc(v) {
  return String(v ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function letra(i) {
  return i < 26 ? String.fromCharCode(65 + i) : letra(Math.floor(i / 26) - 1) + letra(i % 26);
}

function celula(v, ref, estilo = 0) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
  if (typeof v === 'object') {
    const t = Date.parse(`${v.data}T00:00:00Z`);
    return Number.isFinite(t) ? `<c r="${ref}" s="2"><v>${t / 86400000 + 25569}</v></c>` : '';
  }
  return `<c r="${ref}" t="inlineStr" s="${estilo}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function folha({ colunas, linhas }) {
  const ult = letra(colunas.length - 1);
  const larg = colunas.map((c, i) => Math.min(40, Math.max(c.length + 3, ...linhas.map((l) => (typeof l[i] === 'object' ? 12 : String(l[i] ?? '').length + 2)))));
  const corpo = [colunas, ...linhas].map((l, r) => `<row r="${r + 1}">${l.map((v, i) => celula(v, `${letra(i)}${r + 1}`, r ? 0 : 1)).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${larg.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${corpo}</sheetData><autoFilter ref="A1:${ult}${linhas.length + 1}"/></worksheet>`;
}

const TABELA = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABELA[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(arquivos) {
  const partes = [];
  const indice = [];
  let pos = 0;
  for (const [nome, txt] of arquivos) {
    const cru = Buffer.from(txt, 'utf8');
    const def = zlib.deflateRawSync(cru);
    const nm = Buffer.from(nome);
    const cab = Buffer.alloc(26);
    cab.writeUInt16LE(20, 0);
    cab.writeUInt16LE(8, 4);
    cab.writeUInt16LE(0x21, 8);
    cab.writeUInt32LE(crc(cru), 10);
    cab.writeUInt32LE(def.length, 14);
    cab.writeUInt32LE(cru.length, 18);
    cab.writeUInt16LE(nm.length, 22);
    const fim = Buffer.alloc(14);
    fim.writeUInt32LE(pos, 10);
    partes.push(Buffer.from([0x50, 0x4b, 3, 4]), cab, nm, def);
    indice.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), cab, fim.subarray(0, 14), nm);
    pos += 30 + nm.length + def.length;
  }
  const dir = Buffer.concat(indice);
  const f = Buffer.alloc(22);
  f.writeUInt32LE(0x06054b50, 0);
  f.writeUInt16LE(arquivos.length, 8);
  f.writeUInt16LE(arquivos.length, 10);
  f.writeUInt32LE(dir.length, 12);
  f.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, f]);
}

export function criarXlsx(folhas) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const P = 'http://schemas.openxmlformats.org/package/2006';
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/>${folhas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${folhas.map((f, i) => `<sheet name="${esc(f.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${folhas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId99" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...folhas.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, folha(f)]),
  ]);
}
