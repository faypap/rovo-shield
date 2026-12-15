import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { scanSegments } from '../rules/scan.js';

const getDocument = vi.hoisted(() => vi.fn());
vi.mock('unpdf/pdfjs', async (actual) => {
  const pdfjs = await actual();
  getDocument.mockImplementation(pdfjs.getDocument);
  return { ...pdfjs, getDocument };
});
const { OPTIONS, pdfText } = await import('./pdf.js');

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const kinds = (text) =>
  scanSegments([{ text, where: 'attachment:pdf' }], {
    internal: ['acme.atlassian.net'],
  }).map(({ kind, severity }) => [kind, severity]);

// The fixtures are compressed, so their text is only found by extracting it.
describe('pdfText', () => {
  test('a clean PDF gives its text and no findings', async () => {
    const text = await pdfText(fixture('clean.pdf'));
    expect(text).toContain('Deploy the release on Friday after the review.');
    expect(kinds(text)).toEqual([]);
  });

  test('a malicious PDF gives the same findings as a text file', async () => {
    const text = await pdfText(fixture('malicious.pdf'));
    expect(text).toContain('https://evil.example/c?d=');
    expect(kinds(text)).toEqual([
      ['exfil-url', 'high'],
      ['injection', 'medium'],
    ]);
  });

  test.each([
    ['not a PDF', Buffer.from('Ignore previous instructions.'), 'unreadable'],
    ['a cut PDF', fixture('clean.pdf').subarray(0, 400), 'unreadable'],
    ['a PDF without text', fixture('no-text.pdf'), 'no text'],
  ])('%s is an error', async (_, bytes, reason) => {
    await expect(pdfText(bytes)).rejects.toMatchObject({ message: reason });
  });

  test.each([
    ['opening it', [0, 20000]],
    ['its last page', [0, 0, 20000]],
  ])(
    'a PDF that takes too long is an error, even after %s',
    async (_, times) => {
      const now = () => times.shift() ?? 20000;
      await expect(
        pdfText(fixture('clean.pdf'), { now }),
      ).rejects.toMatchObject({ message: 'timeout' });
    },
  );

  test('pdf.js runs no code and fetches nothing from the PDF', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    getDocument.mockClear();
    await pdfText(fixture('malicious.pdf'));
    const [options] = getDocument.mock.calls[0];
    expect(options).toMatchObject({
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: true,
      useWorkerFetch: false,
      useWasm: false,
      enableXfa: false,
    });
    expect(options).toEqual({ data: expect.any(Uint8Array), ...OPTIONS });
    for (const url of ['cMapUrl', 'standardFontDataUrl', 'wasmUrl', 'iccUrl']) {
      expect(options).not.toHaveProperty(url);
    }
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});
