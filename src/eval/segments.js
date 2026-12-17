import { pdfText } from '../files/pdf.js';
import { adfSegments, issueSegments } from '../segments/adf.js';
import { storageSegments } from '../segments/storage.js';

// Test set files by extension. `raw` is a Buffer, as read from disk or sent to the trigger.
export const FORMATS = [
  ['.storage.html', 'storage'],
  ['.adf.json', 'adf'],
  ['.txt', 'txt'],
  ['.pdf', 'pdf'],
];

// Hidden runs first, as the file scan in index.js builds them. Throws PdfError for a
// PDF that cannot be read.
export async function segmentsOf(format, raw) {
  if (format === 'storage') return storageSegments(raw.toString('utf8'));
  if (format === 'adf') {
    const json = JSON.parse(raw.toString('utf8'));
    return json.type === 'doc' ? adfSegments(json) : issueSegments(json);
  }
  if (format === 'txt') {
    return [{ text: raw.toString('utf8'), where: 'attachment:text' }];
  }
  if (format === 'pdf') {
    const { text, hidden } = await pdfText(raw);
    return [
      ...hidden.map((run) => ({ ...run, where: 'attachment:pdf' })),
      { text, where: 'attachment:pdf' },
    ];
  }
  throw new Error(`unknown format ${format}`);
}
