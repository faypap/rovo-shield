import { titleOf } from '../panel/view.js';

const MAX_SOURCES = 10;

function lineOf(nameOf, { source, findings }) {
  const titles = findings
    .filter(({ severity }) => severity === 'high')
    .map(({ kind }) => titleOf(kind));
  return `${nameOf(source)}: ${[...new Set(titles)].join(', ')}`;
}

// Only our own words, keys and ids. Agents read this issue too, and its project can have
// other readers than the one the content came from. `place` is what holds the content
// (issue, page), `view` where its findings are.
export function riskIssue({ label, href, place, view, nameOf }, sources) {
  const more = sources.length - MAX_SOURCES;
  return {
    summary: `Prompt injection risk in ${label}`,
    paragraphs: [
      `Rovo Shield found high risk content in ${label}. The content is not repeated here.`,
      { text: `Open ${label}`, href },
      ...sources.slice(0, MAX_SOURCES).map((source) => lineOf(nameOf, source)),
      ...(more > 0 ? [`${more} more not listed`] : []),
      `What to do: open the ${place}, check the findings in its Rovo Shield ${view}, then remove the content or mark it as reviewed. Keep AI agents away from the ${place} until then.`,
      'Closing this issue does not mark the content as reviewed.',
    ],
  };
}

// New high content of an item whose security issue is still open, in the same words.
export function riskComment({ label, place, view, nameOf }, sources) {
  const more = sources.length - MAX_SOURCES;
  return [
    `Rovo Shield found more high risk content in ${label}. The content is not repeated here.`,
    ...sources.slice(0, MAX_SOURCES).map((source) => lineOf(nameOf, source)),
    ...(more > 0 ? [`${more} more not listed`] : []),
    `Check the findings in the Rovo Shield ${view} of the ${place}.`,
  ];
}
