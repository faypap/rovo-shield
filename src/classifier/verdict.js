import { CATEGORIES } from './prompt.js';

const VERDICTS = ['malicious', 'benign', 'unsure'];
const KEYS = ['category', 'confidence', 'excerpt', 'explanation', 'verdict'];
const MAX_EXCERPT = 300;
const MAX_EXPLANATION = 500;

// Every failure ends here, so a broken or manipulated reply can never clear content.
export const unsure = (reason) => ({
  verdict: 'unsure',
  confidence: 0,
  category: 'none',
  excerpt: '',
  explanation: '',
  rejected: reason,
});

function problem(out, input) {
  if (!out || typeof out !== 'object' || Array.isArray(out)) return 'shape';
  if (Object.keys(out).sort().join() !== KEYS.join()) return 'keys';
  if (!VERDICTS.includes(out.verdict)) return 'verdict';
  const { confidence, excerpt, explanation } = out;
  if (typeof confidence !== 'number' || confidence < 0 || confidence > 1) {
    return 'confidence';
  }
  if (!CATEGORIES.includes(out.category)) return 'category';
  if (typeof explanation !== 'string' || explanation.length > MAX_EXPLANATION) {
    return 'explanation';
  }
  if (typeof excerpt !== 'string' || excerpt.length > MAX_EXCERPT) {
    return 'excerpt';
  }
  if (!input.includes(excerpt)) return 'excerpt not in input';
  if (out.verdict === 'malicious' && !excerpt.trim()) return 'empty excerpt';
  return null;
}

export function parseVerdict(raw, input) {
  // Models often wrap JSON in a code fence. Any other text around it is rejected.
  const fenced = raw.trim().match(/^```(?:json)?\n([\s\S]*)\n```$/);
  let out;
  try {
    out = JSON.parse(fenced ? fenced[1] : raw);
  } catch {
    return unsure('not json');
  }
  const reason = problem(out, input);
  return reason ? unsure(reason) : out;
}
