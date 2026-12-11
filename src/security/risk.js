import { nameOf, titleOf } from '../panel/view.js';

const MAX_SOURCES = 10;

function lineOf({ source, findings }) {
  const titles = findings
    .filter(({ severity }) => severity === 'high')
    .map(({ kind }) => titleOf(kind));
  return `${nameOf(source)}: ${[...new Set(titles)].join(', ')}`;
}

// Only our own words, the issue key and comment ids. Agents read this issue too, and its
// project can have other readers than the one the content came from.
export function riskIssue(key, baseUrl, sources) {
  const more = sources.length - MAX_SOURCES;
  return {
    summary: `Prompt injection risk in ${key}`,
    paragraphs: [
      `Rovo Shield found high risk content in ${key}. The content is not repeated here.`,
      { text: `Open ${key}`, href: `${baseUrl}/browse/${key}` },
      ...sources.slice(0, MAX_SOURCES).map(lineOf),
      ...(more > 0 ? [`${more} more not listed`] : []),
      'What to do: open the issue, check the findings in its Rovo Shield panel, then remove the content or mark it as reviewed. Keep AI agents away from the issue until then.',
      'Closing this issue does not mark the content as reviewed.',
    ],
  };
}
