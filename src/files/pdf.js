// The pdf.js build of unpdf, without unpdf's own entry, which looks for pdfjs-dist in a
// way the Forge bundler cannot resolve.
import { getDocument, OPS } from 'unpdf/pdfjs';
import { pdfHiddenReason } from '../rules/hidden.js';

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

// Hidden runs read from one file, so a PDF full of them cannot flood the rules.
const MAX_HIDDEN = 50;
// A gap in a TJ array wider than this, in thousandths of an em, is a space.
const SPACE_GAP = 100;
const IDENTITY = [1, 0, 0, 1, 0, 0];
const FILLS = new Set([
  OPS.fill,
  OPS.eoFill,
  OPS.fillStroke,
  OPS.eoFillStroke,
  OPS.closeFillStroke,
  OPS.closeEOFillStroke,
]);
// A fill this opaque hides what is under it.
const OPAQUE = 0.9;
const BREAKS = new Set([
  OPS.beginText,
  OPS.moveText,
  OPS.setLeadingMoveText,
  OPS.nextLine,
  OPS.setTextMatrix,
]);

// m1 then m2, matrices as [a b c d e f] in the PDF spec.
const multiply = ([a, b, c, d, e, f], [A, B, C, D, E, F]) => [
  a * A + b * C,
  a * B + b * D,
  c * A + d * C,
  c * B + d * D,
  e * A + f * C + E,
  e * B + f * D + F,
];

const glyphText = (glyphs) =>
  glyphs
    .map((g) =>
      typeof g === 'number' ? (g < -SPACE_GAP ? ' ' : '') : (g?.unicode ?? ''),
    )
    .join('');

// Glyph widths and TJ gaps are in thousandths of an em. Character and word spacing and
// horizontal scaling are left out: the position only has to say whether a run starts on
// the page, and text that pdf.js drops is kept anyway (see unreadRuns).
const advance = (glyphs, font) =>
  (glyphs.reduce(
    (sum, g) => sum + (typeof g === 'number' ? -g : (g?.width ?? 0)),
    0,
  ) *
    font) /
  1000;

// A margin of one line, so text that only touches the edge stays on the page.
const outside = ([x1, y1, x2, y2], x, y, size) => {
  const m = Math.max(size, 1);
  return x < x1 - m || x > x2 + m || y < y1 - m || y > y2 + m;
};

// The bounding box of a path, [x1 y1 x2 y2] in path space, through the CTM.
function pageBox([x1, y1, x2, y2], ctm) {
  const xs = [];
  const ys = [];
  for (const [x, y] of [
    [x1, y1],
    [x1, y2],
    [x2, y1],
    [x2, y2],
  ]) {
    const [, , , , px, py] = multiply([1, 0, 0, 1, x, y], ctm);
    xs.push(px);
    ys.push(py);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const inside = ([x1, y1, x2, y2], x, y) =>
  x >= x1 && x <= x2 && y >= y1 && y <= y2;

// The last opaque fill under the start of a run is its background, so white text on a
// dark box is visible. An opaque fill painted over it hides it.
function placeRuns(runs, fills) {
  return runs.map(({ order, ...run }) => {
    const under = fills.filter(
      (f) => f.alpha >= OPAQUE && inside(f.box, run.x, run.y),
    );
    if (under.some((f) => f.order > order)) return { ...run, covered: true };
    const background = under.findLast((f) => f.order < order)?.fill;
    return background ? { ...run, background } : run;
  });
}

const squeeze = (text) => text.replace(/\s+/g, '');

// getTextContent drops text off the page, and may drop more. Every run it does not give
// back is kept, so nothing the operators show is lost without a trace. Off the page always
// counts, since a word there can also happen to be on the page.
export function unreadRuns(runs, text) {
  const read = squeeze(text);
  const lines = [];
  let open = false;
  for (const { text: run, broken, offPage } of runs) {
    if (!squeeze(run) || (!offPage && read.includes(squeeze(run)))) {
      open = false;
      continue;
    }
    if (open && !broken) lines[lines.length - 1] += run;
    else lines.push(run);
    open = true;
  }
  return lines.map((l) => l.trim()).filter(Boolean);
}

// Text items from getTextContent have a size but no colour, and pdf.js merges and splits
// them, so they cannot be matched to operators. The operators give both: the size is
// the font size through the text matrix and the CTM, the same transform as a text item,
// and pdf.js turns every fill (rg, g, k, sc, scn) into setFillRGBColor with a hex value.
// A pattern fill is unknown and never counts as white. The render mode (Tr) and the fill
// alpha (ca, from an ExtGState) are part of the graphics state, so q and Q keep them.
// The position is where a run starts, from Td, TD, T*, Tm and the width of the glyphs
// before it. With the page box (`view`), a run that starts outside it is off the page.
// Filled paths give each run its background, or mark it covered (see placeRuns).
export function textRuns({ fnArray, argsArray }, view) {
  const stack = [];
  let state = {
    ctm: IDENTITY,
    fill: '#000000',
    size: 0,
    font: 0,
    mode: 0,
    alpha: 1,
  };
  let tm = IDENTITY;
  let line = IDENTITY;
  let leading = 0;
  let broken = true;
  const runs = [];
  const fills = [];
  const move = (tx, ty) => {
    line = multiply([1, 0, 0, 1, tx, ty], line);
    tm = line;
  };
  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    if (BREAKS.has(fn)) broken = true;
    switch (fn) {
      case OPS.save:
        stack.push(state);
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.paintFormXObjectBegin:
        stack.push(state);
        if (args?.[0]) {
          state = { ...state, ctm: multiply(Array.from(args[0]), state.ctm) };
        }
        break;
      case OPS.transform:
        state = { ...state, ctm: multiply(args, state.ctm) };
        break;
      case OPS.setFillRGBColor:
        state = { ...state, fill: args[0] };
        break;
      case OPS.setFillColorN:
        state = { ...state, fill: null };
        break;
      case OPS.setTextRenderingMode:
        state = { ...state, mode: args[0] };
        break;
      case OPS.setGState: {
        const ca = args[0]?.find(([key]) => key === 'ca');
        if (ca && Number.isFinite(ca[1])) state = { ...state, alpha: ca[1] };
        break;
      }
      case OPS.constructPath: {
        const [paint, , minMax] = args ?? [];
        if (FILLS.has(paint) && minMax?.length === 4) {
          fills.push({
            box: pageBox(Array.from(minMax), state.ctm),
            fill: state.fill,
            alpha: state.alpha,
            order: i,
          });
        }
        break;
      }
      case OPS.setFont:
        state = { ...state, size: Math.abs(args[1]), font: args[1] };
        break;
      case OPS.beginText:
        tm = line = IDENTITY;
        break;
      case OPS.setTextMatrix:
        tm = line = Array.from(args[0]);
        break;
      case OPS.moveText:
        move(args[0], args[1]);
        break;
      case OPS.setLeadingMoveText:
        leading = -args[1];
        move(args[0], args[1]);
        break;
      case OPS.setLeading:
        leading = args[0];
        break;
      case OPS.nextLine:
        move(0, -leading);
        break;
      case OPS.showText: {
        const [, , c, d, x, y] = multiply(tm, state.ctm);
        const size = state.size * Math.hypot(c, d);
        runs.push({
          text: glyphText(args[0]),
          size,
          fill: state.fill,
          mode: state.mode,
          alpha: state.alpha,
          x,
          y,
          ...(view && outside(view, x, y, size) && { offPage: true }),
          broken,
          order: i,
        });
        tm = multiply([1, 0, 0, 1, advance(args[0], state.font), 0], tm);
        broken = false;
        break;
      }
    }
  });
  return placeRuns(runs, fills);
}

// Neighbouring runs hidden the same way become one text. A Tj on the same line goes on
// the same word, since generators split words across operators.
export function hiddenRuns(runs) {
  const hidden = [];
  let last = null;
  for (const { text, broken, ...run } of runs) {
    const reason = pdfHiddenReason(run);
    if (!reason) {
      last = null;
      continue;
    }
    if (last?.reason === reason) {
      last.text += (broken ? ' ' : '') + text;
      continue;
    }
    last = { text, reason };
    hidden.push(last);
  }
  return hidden.filter(({ text }) => text.trim());
}

async function readPage(pdf, n) {
  const page = await pdf.getPage(n);
  const { items } = await page.getTextContent();
  const read = items
    .filter((item) => item.str != null)
    .map((item) => item.str + (item.hasEOL ? '\n' : ''))
    .join('');
  const runs = textRuns(await page.getOperatorList(), page.view);
  const unread = unreadRuns(runs, read);
  return {
    text: [read, ...unread].join('\n'),
    hidden: hiddenRuns(runs),
  };
}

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
      pages.push(await readPage(pdf, n));
    }
    if (past()) throw new PdfError('timeout');
    return {
      text: pages.map(({ text }) => text).join('\n'),
      hidden: pages.flatMap(({ hidden }) => hidden).slice(0, MAX_HIDDEN),
    };
  } finally {
    await task.destroy();
  }
}

// The plain text of a PDF, and the runs of it a reader cannot see, each with the reason.
// Throws PdfError with the reason when it cannot be read, in time or at all. A PDF
// without text (a scan, say) is an error too: it is not safe, only unread.
export async function pdfText(bytes, { ms = MAX_MS, now = Date.now } = {}) {
  const end = now() + ms;
  let result;
  try {
    result = await extract(bytes, () => now() > end);
  } catch (e) {
    throw e instanceof PdfError ? e : new PdfError('unreadable');
  }
  if (!result.text.trim()) throw new PdfError('no text');
  return result;
}
