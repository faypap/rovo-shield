const PERCENT_RUN = /(?:%[0-9a-f]{2})+/gi;
const utf8 = new TextDecoder();

// Unlike decodeURIComponent, a stray or invalid escape cannot stop the rest from decoding.
export function decodePercent(s) {
  return s.replace(PERCENT_RUN, (run) =>
    utf8.decode(
      Uint8Array.from(run.slice(1).split('%'), (h) => parseInt(h, 16)),
    ),
  );
}
