import { deflateSync } from 'node:zlib';

// A stream object, uncompressed, for `objects` below.
export const stream = (dict, body) => [
  `<< ${dict} /Length ${Buffer.byteLength(body, 'latin1')} >>`,
  Buffer.from(body, 'latin1'),
];

// One page, Helvetica as /F1, one compressed content stream, so the text is only found
// by reading the operators. `objects` are numbered from 6 on, `resources` and `page`
// are added to the page's resources and dictionary.
export function pdf(content, { resources = '', page = '', objects = [] } = {}) {
  const body = deflateSync(Buffer.from(content.trim(), 'latin1'));
  const all = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >>${resources ? ` ${resources}` : ''} >>${page ? ` ${page}` : ''} /Contents 4 0 R >>`,
    [`<< /Length ${body.length} /Filter /FlateDecode >>`, body],
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...objects,
  ];
  const parts = [Buffer.from('%PDF-1.7\n')];
  const offsets = [];
  let length = parts[0].length;
  all.forEach((object, i) => {
    offsets.push(length);
    const [head, data] = Array.isArray(object) ? object : [object];
    const chunk = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n${head}\n`),
      ...(data
        ? [Buffer.from('stream\n'), data, Buffer.from('\nendstream\n')]
        : []),
      Buffer.from('endobj\n'),
    ]);
    parts.push(chunk);
    length += chunk.length;
  });
  const xref = offsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${all.length + 1}\n0000000000 65535 f \n${xref}` +
        `trailer\n<< /Size ${all.length + 1} /Root 1 0 R >>\n` +
        `startxref\n${length}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}
