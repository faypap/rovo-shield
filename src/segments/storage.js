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

export function storageSegments(html) {
  if (!html) return [];
  const segments = [];
  const tags = [];
  const blocks = [];
  const macros = [];
  const links = [];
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
      if (value && !isHref(tag, attr) && !STRUCTURAL.has(attr)) {
        push({ text: value, where: `storage:${tag}@${attr}` });
      }
    }

    const parent = tags.at(-1);
    tags.push(tag);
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
    for (const link of links) link.text += value;
  }

  function onclosetag(tag) {
    if (tag === 'br') return;
    tags.pop();
    if (tag === 'ac:parameter' && param) {
      const macro = macros.at(-1)?.name ?? 'macro';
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
