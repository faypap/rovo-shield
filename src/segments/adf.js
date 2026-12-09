const EXPANDS = new Set(['expand', 'nestedExpand']);

export function adfSegments(doc) {
  const segments = [];
  const push = (segment, hidden) => {
    const s = hidden ? { ...segment, hidden } : segment;
    segments.push(s);
    return s;
  };

  function visit(node, hidden) {
    if (!node || typeof node !== 'object') return;
    const { type, attrs = {} } = node;

    // Smart links pasted as cards carry the URL in attrs.url instead of a link mark.
    if (attrs.url)
      push({ text: '', href: attrs.url, where: `adf:${type}` }, hidden);
    if ((type === 'mention' || type === 'status') && attrs.text) {
      push({ text: attrs.text, where: `adf:${type}` }, hidden);
    }
    if (type === 'media' && attrs.alt) {
      push({ text: attrs.alt, where: 'adf:media' }, hidden);
    }
    if (EXPANDS.has(type) && attrs.title) {
      push({ text: attrs.title, where: `adf:${type}:title` }, hidden);
    }
    if (!Array.isArray(node.content)) return;

    const inner = EXPANDS.has(type) ? 'collapsed' : hidden;
    let text = '';
    let link = null;
    for (const child of node.content) {
      if (child?.type !== 'text') {
        link = null;
        if (child?.type === 'hardBreak') text += '\n';
        else visit(child, inner);
        continue;
      }
      const value = child.text ?? '';
      text += value;
      const href = child.marks?.find((m) => m.type === 'link')?.attrs?.href;
      // Bold or italic splits one link into several text nodes with the same href.
      if (href && link?.href === href) link.text += value;
      else if (href)
        link = push({ text: value, href, where: 'adf:link' }, inner);
      else link = null;
    }
    if (text) push({ text, where: `adf:${type}` }, inner);
  }

  visit(doc);
  return segments;
}

export function issueSegments({ summary, description } = {}) {
  const head = summary ? [{ text: summary, where: 'jira:summary' }] : [];
  return [...head, ...adfSegments(description)];
}
