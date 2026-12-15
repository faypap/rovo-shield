// The pdf.js build of unpdf, without unpdf's own entry, which looks for pdfjs-dist in a
// way the Forge bundler cannot resolve.
import { getDocument } from 'unpdf/pdfjs';

// Well within the 25s of an event invocation, which also downloads and scans the file.
const MAX_MS = 10000;

export class PdfError extends Error {}

// The PDF is attacker content: nothing in it may run code or fetch anything. pdf.js
// 6.5 has no eval path left (it dropped isEvalSupported), the option stays for older
// builds. Without useWorkerFetch and the cMap, font, wasm and ICC URLs, data a PDF asks
// for is never fetched, and with stopAtErrors a PDF that needs it fails and stays
// partial. XFA forms, images, streaming and range requests are off.
export const OPTIONS = Object.freeze({
  isEvalSupported: false,
  disableFontFace: true,
  useSystemFonts: false,
  stopAtErrors: true,
  useWorkerFetch: false,
  useWasm: false,
  enableXfa: false,
  fontExtraProperties: false,
  isOffscreenCanvasSupported: false,
  isImageDecoderSupported: false,
  disableAutoFetch: true,
  disableStream: true,
  disableRange: true,
  verbosity: 0,
});

const pageText = async (pdf, n) => {
  const { items } = await (await pdf.getPage(n)).getTextContent();
  return items
    .filter((item) => item.str != null)
    .map((item) => item.str + (item.hasEOL ? '\n' : ''))
    .join('');
};

// pdf.js blocks the event loop while it parses, so a timer would only fire after the
// whole file. The clock is checked between pages instead.
async function extract(bytes, past) {
  const task = getDocument({ data: new Uint8Array(bytes), ...OPTIONS });
  let pdf;
  try {
    pdf = await task.promise;
  } catch {
    await task.destroy();
    throw new PdfError('unreadable');
  }
  try {
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      if (past()) throw new PdfError('timeout');
      pages.push(await pageText(pdf, n));
    }
    if (past()) throw new PdfError('timeout');
    return pages.join('\n');
  } finally {
    await task.destroy();
  }
}

// The plain text of a PDF. Throws PdfError with the reason when it cannot be read, in
// time or at all. A PDF without text (a scan, say) is an error too: it is not safe,
// only unread.
export async function pdfText(bytes, { ms = MAX_MS, now = Date.now } = {}) {
  const end = now() + ms;
  let text;
  try {
    text = await extract(bytes, () => now() > end);
  } catch (e) {
    throw e instanceof PdfError ? e : new PdfError('unreadable');
  }
  if (!text.trim()) throw new PdfError('no text');
  return text;
}
