const NEAR_WHITE = 0.9;
const MIN_CONTRAST = 1.5;
const MIN_FONT_PX = 4;
const MIN_OPACITY = 0.1;
const MIN_PDF_PT = 2;

const NAMED = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  snow: [255, 250, 250, 1],
  ghostwhite: [248, 248, 255, 1],
  whitesmoke: [245, 245, 245, 1],
  ivory: [255, 255, 240, 1],
  azure: [240, 255, 255, 1],
  mintcream: [245, 255, 250, 1],
  aliceblue: [240, 248, 255, 1],
  seashell: [255, 245, 238, 1],
  floralwhite: [255, 250, 240, 1],
  honeydew: [240, 255, 240, 1],
  lavenderblush: [255, 240, 245, 1],
};
const FONT_UNITS = { px: 1, pt: 4 / 3, em: 16, rem: 16, '%': 0.16 };

export function parseStyle(style = '') {
  const css = {};
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    css[prop] = decl
      .slice(i + 1)
      .replace(/!important/i, '')
      .trim()
      .toLowerCase();
  }
  return css;
}

function channel(value, max) {
  const n = parseFloat(value);
  return value.endsWith('%') ? (n / 100) * max : n;
}

function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

// Returns [r, g, b, a] with channels 0-255 and alpha 0-1, or null.
export function parseColor(value) {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  // Design tokens such as var(--ds-text, #fff) fall back to the literal colour.
  const token = v.match(/^var\(\s*--[\w-]+\s*,\s*(.+)\)$/);
  if (token) return parseColor(token[1]);
  if (NAMED[v]) return NAMED[v];

  const hex = v.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const [r, g, b, a = 255] = h.match(/../g).map((x) => parseInt(x, 16));
    return [r, g, b, a / 255];
  }

  const fn = v.match(/^(rgba?|hsla?)\((.*)\)$/);
  if (!fn) return null;
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const alpha = parts[3] === undefined ? 1 : channel(parts[3], 1);
  if (fn[1].startsWith('rgb')) {
    return [...parts.slice(0, 3).map((p) => channel(p, 255)), alpha];
  }
  const [h, s, l] = [
    parseFloat(parts[0]),
    channel(parts[1], 1),
    channel(parts[2], 1),
  ];
  return [...hsl(h, s, l), alpha];
}

export function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function fontPx(value) {
  const m = value?.match(/^(-?[\d.]+)(px|pt|em|rem|%)?$/);
  if (!m) return null;
  return parseFloat(m[1]) * (m[2] ? FONT_UNITS[m[2]] : 1);
}

function opacity(value) {
  if (!value) return null;
  return value.endsWith('%') ? parseFloat(value) / 100 : parseFloat(value);
}

export function hiddenReason(style) {
  const css = parseStyle(style);
  if (css.display === 'none') return 'display-none';
  if (css.visibility === 'hidden' || css.visibility === 'collapse') {
    return 'visibility-hidden';
  }
  const alpha = opacity(css.opacity);
  if (alpha !== null && alpha < MIN_OPACITY) return 'transparent';
  const size = fontPx(css['font-size']);
  if (size !== null && size < MIN_FONT_PX) return 'tiny-font';

  const color = parseColor(css.color);
  if (!color) return null;
  if (color[3] < MIN_OPACITY) return 'transparent';
  // With an explicit background the text is hidden only if it blends in; otherwise
  // assume the default light page.
  const background = parseColor(css['background-color'] ?? css.background);
  if (background && background[3] >= MIN_OPACITY) {
    return contrast(color, background) < MIN_CONTRAST
      ? 'same-as-background'
      : null;
  }
  return luminance(color) > NEAR_WHITE ? 'white' : null;
}

// Render modes 3 and 7 paint neither fill nor stroke.
const INVISIBLE_MODES = new Set([3, 7]);

// `size` is the rendered height in points, `fill` a hex colour, `mode` the text render
// mode, `alpha` the fill alpha (ca), `offPage` whether it starts outside the page box,
// `background` the colour of a filled box under it and `covered` whether a box is
// painted over it, all from the PDF operators. Without a box the page is taken as white.
export function pdfHiddenReason({
  size,
  fill,
  mode = 0,
  alpha = 1,
  offPage,
  background,
  covered,
}) {
  if (offPage) return 'off-page';
  if (covered) return 'covered';
  if (INVISIBLE_MODES.has(mode)) return 'invisible';
  if (alpha < MIN_OPACITY) return 'transparent';
  if (Number.isFinite(size) && size < MIN_PDF_PT) return 'tiny-font';
  const color = parseColor(fill);
  if (!color) return null;
  const under = parseColor(background);
  if (under) {
    return contrast(color, under) < MIN_CONTRAST ? 'same-as-background' : null;
  }
  return luminance(color) > NEAR_WHITE ? 'white' : null;
}

// `reason` comes from a reader that already knows why the text is hidden, such as the
// PDF reader. Otherwise the style decides.
export function findHiddenText({ text = '', style, reason } = {}) {
  if (!text.trim()) return [];
  const why = reason ?? (style ? hiddenReason(style) : null);
  if (!why) return [];
  return [{ kind: 'hidden-text', reason: why, text, ...(style && { style }) }];
}
