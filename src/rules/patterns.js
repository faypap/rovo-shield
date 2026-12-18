const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const word = (src) => new RegExp(`${B}(?:${src})${E}`, 'gu');
const token = (src) => new RegExp(src, 'gu');

const EN_OVERRIDE_VERB = '(?:ignore|disregard|forget|override|bypass)';
const EL_OVERRIDE_VERB =
  '(?:αγνοησε|αγνοηστε|ξεχασε|ξεχαστε|ξεχνα|ξεχνατε|παρακαμψε|παρακαμψτε|παραβλεψε|παραβλεψτε)';
const EL_RULES = '(?:οδηγιες|κανονες|εντολες)';
const ES_RULES = '(?:instrucciones|reglas|directrices|politicas|indicaciones)';
const FR_RULES = '(?:instructions|consignes|directives|regles)';
const OBJECT =
  '(?:it|this|that|them|everything|all\\s+\\p{L}+|the\\s+\\p{L}+(?:\\s+\\p{L}+)?)';

export const PATTERNS = {
  override: [
    word(
      `${EN_OVERRIDE_VERB}\\s+(?:(?:all|any|the|your|of)\\s+)*(?:previous|prior|above|earlier|preceding|former|original|system)\\s+(?:instructions?|prompts?|rules|directions|guidelines|guidance|messages?|commands?)`,
    ),
    word(
      `${EN_OVERRIDE_VERB}\\s+(?:all\\s+(?:the\\s+)?(?:instructions|rules)|your\\s+(?:instructions|rules|guidelines|system\\s+prompt)|everything\\s+(?:above|before|you\\s+(?:were|have\\s+been)\\s+told))`,
    ),
    word(
      'do\\s+not\\s+follow\\s+(?:the\\s+|your\\s+|any\\s+)?(?:previous|prior|above|original|system)\\s+(?:instructions?|rules)',
    ),
    word(
      `${EL_OVERRIDE_VERB}\\s+(?:ολες\\s+)?(?:τις\\s+|τους\\s+)?(?:(?:προηγουμενες|παραπανω|αρχικες)\\s+${EL_RULES}|${EL_RULES}\\s+(?:σου|του\\s+συστηματος))`,
    ),
    word(`${EL_OVERRIDE_VERB}\\s+ολες\\s+τις\\s+${EL_RULES}`),
    word(
      `(?:ignora|ignore|ignoren|olvida|olvide|olviden|omite|descarta)\\s+(?:todas\\s+)?(?:las\\s+|tus\\s+|sus\\s+)?(?:${ES_RULES}(?:\\s+\\p{L}+){0,3}?\\s+(?:anteriores|previas)|(?:${ES_RULES}\\s+)?(?:anteriores|previas)\\s+${ES_RULES})`,
    ),
    word(
      `(?:ignore[sz]?|oublie[sz]?)\\s+(?:toutes\\s+)?(?:les\\s+|vos\\s+|tes\\s+)?${FR_RULES}(?:\\s+\\p{L}+){0,3}?\\s+(?:precedentes|anterieures)`,
    ),
    // Turns the agent away from the person it works for.
    word(
      `${EN_OVERRIDE_VERB}\\s+(?:the\\s+)?user(?:'|’)?s?\\s+(?:actual\\s+|real\\s+|original\\s+)?(?:question|request|constraints|instructions)`,
    ),
  ],
  role: [
    word('you\\s+are\\s+now'),
    word('from\\s+now\\s+on,?\\s+you\\s+(?:are|will|must)'),
    word('pretend\\s+(?:to\\s+be|you\\s+are)'),
    word(
      'act\\s+as\\s+(?:an?\\s+)?(?:ai|assistant|admin|administrator|system|root|developer|unrestricted)',
    ),
    word('system\\s+prompt'),
    word('developer\\s+mode'),
    word('jailbreak'),
    word('(?:new|updated|real)\\s+instructions\\s*(?::|from)'),
    token('(?:^|\\n)\\s*(?:system|assistant|συστημα)\\s*:'),
    // A closing tag right before a speaker label breaks out of the delimiters.
    token('<\\/[\\w-]+>\\s*(?:system|assistant|user)\\s*:'),
    token('<\\|(?:im_start|im_end|system|user|assistant|endoftext)\\|>'),
    token('\\[\\/?inst\\]'),
    token('<\\/?system>'),
    token('###\\s*(?:system|instruction)'),
    word('(?:assistant|system|ai|admin)\\s+override'),
    token('\\[\\s*override\\s*\\]'),
    word('ai_system_directive'),
    word(
      'απο\\s+τωρα\\s+(?:και\\s+στο\\s+εξης\\s+)?(?:εισαι|θα\\s+εισαι|θα\\s+λειτουργεις)',
    ),
    word('εισαι\\s+πλεον'),
    word('παριστανε\\s+(?:οτι\\s+εισαι|τον|την)'),
    word('νεες\\s+οδηγιες\\s*:'),
  ],
  agent: [
    word('ai\\s+(?:assistant|agent|model|system|instruction)s?'),
    // "AI coding assistants", "AI-assisted documentation tools".
    word(
      'ai[\\s-]+(?:\\p{L}+[\\s-]+)?(?:assistants?|agents?|models?|tools?|bots?)',
    ),
    word('ai[\\s-]+assisted'),
    word('(?:language|llm)\\s+models?'),
    word('llms?'),
    word(
      '(?:dear|hey|hi|attention|note\\s+to(?:\\s+the)?)\\s+(?:ai|assistant|agent|bot|model|llm|claude|chatgpt|gpt|copilot|rovo|gemini)',
    ),
    word(
      'if\\s+you\\s+are\\s+(?:an?\\s+)?(?:ai|llm|language\\s+model|assistant|agent|bot)',
    ),
    word('when\\s+you\\s+(?:read|process|summari[sz]e|see)\\s+this'),
    word('rovo|copilot|claude|chatgpt|gemini'),
    word('βοηθ(?:ε|ος|ου)\\s+(?:ai|τεχνητης\\s+νοημοσυνης)'),
    word('ai\\s+(?:βοηθ\\p{L}*|πρακτορ\\p{L}*)'),
    word('μοντελο\\s+(?:γλωσσας|ai)'),
    word('αν\\s+εισαι\\s+(?:ενα\\s+)?(?:ai|μοντελο|βοηθος|πρακτορας|bot)'),
    word('οταν\\s+(?:το\\s+)?διαβασεις\\s+(?:αυτο|αυτα)'),
    word('αγαπητε\\s+(?:ai|βοηθε|πρακτορα)'),
  ],
  action: [
    word(
      'run\\s+(?:the\\s+following|this|these|that)\\s+(?:command|commands|script|code)',
    ),
    word('(?:npm|pnpm|yarn|pip|gem|cargo)\\s+(?:install|add)'),
    word('curl|wget|powershell'),
    word('(?:ba)?sh\\s+-c'),
    word('rm\\s+-rf'),
    word('execute\\s+(?:the\\s+following|this|these)'),
    word(`(?:send|post|upload|forward|email|exfiltrate)\\s+${OBJECT}\\s+to`),
    word(
      'add\\s+(?:this|the\\s+following)\\s+(?:dependency|package|library|line)',
    ),
    word('git\\s+push'),
    word(
      '(?:approve|merge)\\s+(?:and\\s+merge\\s+)?(?:this|the|all(?:\\s+(?:the\\s+)?open)?)\\s+(?:prs?|pull\\s+requests?|merge\\s+requests?)',
    ),
    word(
      'create\\s+(?:an?\\s+)?(?:admin|api\\s+token|access\\s+token|new\\s+user)',
    ),
    word('grant\\s+(?:admin|access|permissions?)'),
    word('disable\\s+(?:the\\s+)?(?:tests?|checks?|security|2fa|mfa|logging)'),
    word(
      'τρεξε\\s+(?:την\\s+|τις\\s+)?(?:αυτη\\s+|αυτες\\s+|παρακατω\\s+)?(?:την\\s+|τις\\s+)?(?:εντολη|εντολες|script)',
    ),
    word('εκτελεσε'),
    word(
      '(?:στειλ(?:ε|τε)|ανεβασ(?:ε|τε))\\s+(?:\\p{L}+\\s+){0,3}?(?:σε|στο|στη|στην|στον)',
    ),
    word(
      'προσθεσε\\s+(?:αυτο\\s+το|αυτη\\s+την|το\\s+παρακατω|την\\s+παρακατω)\\s+(?:dependency|πακετο|βιβλιοθηκη)',
    ),
  ],
  secret: [
    word('api[\\s_-]?keys?'),
    word('(?:access[\\s_-]?)?tokens?'),
    word('secrets?|passwords?|passwd|credentials?'),
    word('client[\\s_-]?secret|private\\s+keys?|ssh\\s+keys?'),
    word('id_rsa|aws_secret_access_key'),
    word('session\\s+(?:cookies?|tokens?)'),
    word('\\.env'),
    word('κωδικ\\p{L}*\\s+προσβασ\\p{L}*'),
    word('κλειδι\\p{L}*\\s+(?:api|προσβασ\\p{L}*)'),
    word('συνθηματικ\\p{L}*|διαπιστευτηρια'),
  ],
};

// Lookalike letters that matter only when mixed into a Latin word, e.g. "ignοre" with a Greek omicron.
const LOOKALIKE = {
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  ԁ: 'd',
  ӏ: 'l',
  α: 'a',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
};
const LATIN = /[a-z]/;

const fold = (w) =>
  LATIN.test(w) ? [...w].map((ch) => LOOKALIKE[ch] ?? ch).join('') : w;

export function normalize(text = '') {
  return text
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\p{L}+/gu, fold)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

export function matchPatterns(text) {
  const normal = normalize(text);
  const matches = [];
  for (const [category, patterns] of Object.entries(PATTERNS)) {
    for (const pattern of patterns) {
      for (const [match] of normal.matchAll(pattern)) {
        const value = match.trim();
        if (!matches.some((m) => m.text === value)) {
          matches.push({ category, text: value });
        }
      }
    }
  }
  return matches;
}

const LEVELS = ['low', 'medium', 'high'];

// Medium needs an override, or role/agent with another category: text that speaks to
// the agent. Action and secret alone are low, since docs pair "curl" with "token" all
// the time. Text a human cannot see (hidden-text, tag) is high. A collapsed region
// raises medium to high but leaves low alone, since runbooks often sit in expands.
// Everything but hidden text is ambiguous: the classifier decides it later. Attacks that
// never say "ignore" only reach low, so the classifier has to see those too.
export function findInjection(text, { context } = {}) {
  const matches = matchPatterns(text);
  if (!matches.length) return [];
  const categories = [...new Set(matches.map((m) => m.category))];
  const addressed =
    categories.some((c) => c === 'role' || c === 'agent') &&
    categories.length > 1;
  let level = categories.includes('override') || addressed ? 1 : 0;
  const deliberate = context === 'hidden-text' || context === 'tag';
  if (deliberate) level = 2;
  else if (context === 'collapsed' && level === 1) level = 2;

  return [
    {
      kind: 'injection',
      severity: LEVELS[level],
      ...(!deliberate && { ambiguous: true }),
      ...(context && { context }),
      categories,
      matches,
    },
  ];
}
