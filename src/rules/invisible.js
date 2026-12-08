const FLAG = 0x1f3f4;
const TAG_END = 0xe007f;
const MAX_FLAG_TAGS = 6;

const isTag = (cp) => cp >= 0xe0000 && cp <= TAG_END;
const isBidi = (cp) => cp >= 0x202a && cp <= 0x202e;
const isZeroWidth = (cp) =>
  (cp >= 0x200b && cp <= 0x200d) ||
  (cp >= 0x2060 && cp <= 0x2064) ||
  cp === 0xfeff;
const WORD = /^[\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}0-9]$/u;
const isWord = (ch) => ch !== undefined && WORD.test(ch);

function kindOf(cp) {
  if (isTag(cp)) return 'tag';
  if (isBidi(cp)) return 'bidi';
  if (isZeroWidth(cp)) return 'zero-width';
  return null;
}

const hex = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

// Subdivision flags such as England are a black flag followed by tag letters and a cancel tag.
function isFlag(prev, run) {
  if (prev?.cp !== FLAG || run.length > MAX_FLAG_TAGS + 1) return false;
  if (run.at(-1).cp !== TAG_END) return false;
  return run.slice(0, -1).every(({ cp }) => {
    const c = cp - 0xe0000;
    return (c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x7a);
  });
}

function decodeTags(run) {
  return run
    .map(({ cp }) => cp - 0xe0000)
    .filter((c) => c >= 0x20 && c <= 0x7e)
    .map((c) => String.fromCharCode(c))
    .join('');
}

function toFinding(kind, run, prev, next, strict) {
  if (kind === 'tag') {
    if (isFlag(prev, run)) return null;
    return { kind, index: run[0].index, text: decodeTags(run) };
  }
  if (kind === 'zero-width' && !strict) {
    if (run[0].index === 0 && run[0].cp === 0xfeff) run = run.slice(1);
    if (run.length === 0) return null;
    // Single joiners are normal in emoji, Persian and Thai; between Latin, Greek or Cyrillic letters they split words.
    if (run.length === 1 && !(isWord(prev?.ch) && isWord(next?.ch)))
      return null;
  }
  return { kind, index: run[0].index, codePoints: run.map((c) => hex(c.cp)) };
}

// strict flags every zero-width character, for places like URLs where none belong.
export function findInvisible(text, { strict = false } = {}) {
  if (!text) return [];
  const chars = [];
  let index = 0;
  for (const ch of text) {
    chars.push({ ch, cp: ch.codePointAt(0), index });
    index += ch.length;
  }

  const findings = [];
  for (let i = 0; i < chars.length;) {
    const kind = kindOf(chars[i].cp);
    if (!kind) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < chars.length && kindOf(chars[j].cp) === kind) j++;
    const finding = toFinding(
      kind,
      chars.slice(i, j),
      chars[i - 1],
      chars[j],
      strict,
    );
    if (finding) findings.push(finding);
    i = j;
  }
  return findings;
}
