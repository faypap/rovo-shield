import { Parser } from 'htmlparser2';

// Tags that do not end a block of text. Macros count as inline because status and
// similar macros sit inside a paragraph; their bodies are blocks.
const INLINE = new Set([
  'a',
  'abbr',
  'b',
  'br',
  'code',
  'del',
  'em',
  'font',
  'i',
  'ins',
  'mark',
  's',
  'small',
  'span',
  'strike',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'ac:emoticon',
  'ac:image',
  'ac:inline-comment-marker',
  'ac:link',
  'ac:link-body',
  'ac:parameter',
  'ac:placeholder',
  'ac:plain-text-link-body',
  'ac:structured-macro',
]);
const BODIES = new Set(['ac:rich-text-body', 'ac:plain-text-body']);
const BLANK = /^[ \t\r\n]*$/;
// Written by the editor, not the author.
const STRUCTURAL = new Set([
  'ac:name',
  'ac:schema-version',
  'ac:macro-id',
  'ac:local-id',
  'local-id',
  'data-layout',
  'ac:layout',
]);

const isInline = (tag) => INLINE.has(tag) || tag.startsWith('ri:');
const isHref = (tag, attr) =>
  (tag === 'a' && attr === 'href') || (tag === 'ri:url' && attr === 'ri:value');
const isStyle = (tag, attr) =>
  attr === 'style' || (tag === 'font' && attr === 'color');

function styleOf(tag, attrs) {
  const color = tag === 'font' && attrs.color ? `color: ${attrs.color};` : '';
  return [attrs.style, color].filter(Boolean).join(' ');
}

const BACKGROUND = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i;
// Panels take bgColor, table cells data-highlight-colour.
const PANELS = new Set(['panel', 'note', 'info', 'tip', 'warning']);

const backgroundOf = (attrs) =>
  attrs.style?.match(BACKGROUND)?.[1].trim() ??
  attrs['data-highlight-colour'] ??
  null;

export function storageSegments(html) {
  if (!html) return [];
  const segments = [];
  const tags = [];
  const blocks = [];
  const macros = [];
  const links = [];
  const styled = [];
  // Backgrounds of open elements and panel bodies, innermost last.
  const backgrounds = [];
  let text = '';
  let param = null;

  const hidden = () =>
    macros.some((m) => m.name === 'expand' && m.body) ? 'collapsed' : null;
  const push = (segment) => {
    const h = hidden();
    segments.push(h ? { ...segment, hidden: h } : segment);
  };
  const context = () =>
    macros.findLast((m) => m.body)?.name ?? blocks.at(-1) ?? 'body';

  function flush() {
    if (!BLANK.test(text)) push({ text, where: `storage:${context()}` });
    text = '';
  }

  function onopentag(tag, attrs) {
    if (tag === 'br') {
      text += '\n';
      return;
    }
    if (!isInline(tag)) {
      flush();
      blocks.push(tag);
      if (BODIES.has(tag) && macros.length) macros.at(-1).body = true;
    }

    // Attribute values such as titles, alt text and file names are content an agent may read.
    for (const [attr, value] of Object.entries(attrs)) {
      const skip =
        isHref(tag, attr) || isStyle(tag, attr) || STRUCTURAL.has(attr);
      if (value && !skip) {
        push({ text: value, where: `storage:${tag}@${attr}` });
      }
    }

    const parent = tags.at(-1);
    tags.push(tag);
    // A styled element becomes its own segment, so a rule can see which text the style
    // hides. Without a background of its own it gets the one it sits on, so white text
    // in a dark panel or table header is not hidden.
    const style = styleOf(tag, attrs);
    const inherited = backgrounds.at(-1)?.color;
    if (style) {
      styled.push({
        depth: tags.length,
        text: '',
        style:
          inherited && !BACKGROUND.test(style)
            ? `${style}; background-color: ${inherited};`
            : style,
        where: `storage:${tag}`,
      });
    }
    const own = backgroundOf(attrs);
    const panel =
      tag === 'ac:rich-text-body' ? macros.at(-1)?.background : null;
    if (own ?? panel) {
      backgrounds.push({ depth: tags.length, color: own ?? panel });
    }
    if (tag === 'a')
      links.push({ text: '', href: attrs.href, where: 'storage:a' });
    else if (tag === 'ac:link')
      links.push({ text: '', href: null, where: 'storage:ri:url' });
    else if (tag === 'ri:url' && parent === 'ac:link')
      links.at(-1).href = attrs['ri:value'];
    else if (tag === 'ri:url' && attrs['ri:value'])
      push({
        text: '',
        href: attrs['ri:value'],
        where: parent === 'ac:image' ? 'storage:ac:image' : 'storage:ri:url',
      });
    else if (tag === 'ac:structured-macro')
      macros.push({ name: attrs['ac:name'] || 'macro', body: false });
    else if (tag === 'ac:parameter')
      param = { name: attrs['ac:name'] || 'default', text: '' };
  }

  function ontext(value) {
    if (param) {
      param.text += value;
      return;
    }
    text += value;
    for (const open of [...links, ...styled]) open.text += value;
  }

  function onclosetag(tag) {
    if (tag === 'br') return;
    if (backgrounds.at(-1)?.depth === tags.length) backgrounds.pop();
    if (styled.at(-1)?.depth === tags.length) {
      const { text: inner, style, where } = styled.pop();
      // Kept without text when the style loads a URL, e.g. a background image.
      if (!BLANK.test(inner) || /url\(/i.test(style)) {
        push({ text: inner, style, where });
      }
    }
    tags.pop();
    if (tag === 'ac:parameter' && param) {
      const macro = macros.at(-1)?.name ?? 'macro';
      if (PANELS.has(macro) && param.name === 'bgColor') {
        macros.at(-1).background = param.text.trim();
      }
      if (param.text) {
        push({ text: param.text, where: `storage:${macro}:${param.name}` });
      }
      param = null;
    } else if (tag === 'a' || tag === 'ac:link') {
      const link = links.pop();
      if (link.href) push(link);
    } else if (tag === 'ac:structured-macro') {
      macros.pop();
    }
    if (!isInline(tag)) {
      flush();
      blocks.pop();
      if (BODIES.has(tag) && macros.length) macros.at(-1).body = false;
    }
  }

  const parser = new Parser(
    { onopentag, ontext, onclosetag },
    { recognizeSelfClosing: true, recognizeCDATA: true },
  );
  parser.write(html);
  parser.end();
  flush();
  return segments;
}
