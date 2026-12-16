import { decodePercent } from './percent.js';

const MIN_ENCODED = 16;
const MIN_DECODED_BYTES = 12;

// Lowercase TLD only, so ASP.NET or a sentence ending in a capital does not count as a domain.
const DOMAIN =
  /(?<![\p{L}\p{N}.@-])(https?:\/\/)?((?:[\p{L}\p{N}-]+\.)+[\p{Ll}]{2,})(?![\p{L}\p{N}-])/gu;
const FILE_EXT = new Set(
  'md js mjs cjs ts jsx tsx json yml yaml txt log csv pdf png jpg jpeg gif svg html css xml sh py rb go java lock zip'.split(
    ' ',
  ),
);
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`]+/g;
const MD_IMAGE = /!\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>]+)/g;
const PLACEHOLDER = /\{[^{}]*\}|\[[^[\]]*\]|<[^<>]*>|\$\{?[A-Z_]{2,}/;
// Names that point at the victim's data or a secret. A name that also says id, number
// and the like is an API parameter, as in /issue/{issueIdOrKey} or /tokens/{tokenId}.
// Key only counts as such next to data: with a secret it is the secret, as in
// {secret_key} or {api_key}.
const DATA_NAMES = new Set(
  'summary conversation chat issue ticket page content description comment comments prompt context history message messages data body text email document notes output response answer memory instructions'.split(
    ' ',
  ),
);
const SECRET_NAMES = new Set(
  'secret secrets token password passwd pwd credential credentials cookie cookies apikey auth'.split(
    ' ',
  ),
);
const ID_NAMES = new Set(
  'id ids number num no uuid guid slug name type version index idx count'.split(
    ' ',
  ),
);
const KEY_NAMES = new Set(['key', 'keys']);
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;
const HEX = /^(?:[0-9a-f]{2})+$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function hostOf(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    return hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

// Only our own site counts: anyone can create another *.atlassian.net site for free.
export function ownSite(url) {
  const host = url ? hostOf(url) : null;
  return host ? [host] : [];
}

const isInternal = (host, internal) =>
  internal.some((d) => host === d || host.endsWith('.' + d));

const related = (a, b) => a === b || a.endsWith('.' + b) || b.endsWith('.' + a);

export function textHosts(text) {
  const hosts = [];
  for (const [, scheme, domain] of text.matchAll(DOMAIN)) {
    const tld = domain.slice(domain.lastIndexOf('.') + 1);
    if (!scheme && !domain.startsWith('www.') && FILE_EXT.has(tld)) continue;
    const host = hostOf('http://' + domain);
    if (host) hosts.push(host);
  }
  return hosts;
}

function trimUrl(url) {
  let end = url.length;
  const count = (ch) => url.slice(0, end).split(ch).length - 1;
  for (;;) {
    const last = url[end - 1];
    if ('.,;:!?\'"'.includes(last)) end--;
    else if (last === ')' && count(')') > count('(')) end--;
    else if (last === ']' && count(']') > count('[')) end--;
    else if (last === '}' && count('}') > count('{')) end--;
    else break;
  }
  return url.slice(0, end);
}

// Encoded data that decodes to readable text; random ids such as commit hashes do not.
export function looksEncoded(value) {
  if (value.length < MIN_ENCODED) return false;
  let bytes;
  if (HEX.test(value)) bytes = Buffer.from(value, 'hex');
  else if (BASE64.test(value)) bytes = Buffer.from(value, 'base64');
  else return false;
  if (bytes.length < MIN_DECODED_BYTES) return false;
  let text;
  try {
    text = utf8.decode(bytes);
  } catch {
    return false;
  }
  const control = text.match(/[^\P{Cc}\t\n\r]/gu)?.length ?? 0;
  return control / text.length < 0.1;
}

export function dataName(value) {
  const words = (value.match(PLACEHOLDER)?.[0] ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const id = words.some((w) => ID_NAMES.has(w));
  const key = words.some((w) => KEY_NAMES.has(w));
  const secret =
    words.some((w) => SECRET_NAMES.has(w)) || words.join('').includes('apikey');
  const data = words.some((w) => DATA_NAMES.has(w));
  if (id) return false;
  return secret || (data && !key);
}

function urlParts(url) {
  const { pathname, search } = new URL(url);
  const path = pathname
    .split('/')
    .filter(Boolean)
    .map((value) => ({ part: 'path', value: decodePercent(value) }));
  const query = search
    .slice(1)
    .split('&')
    .filter(Boolean)
    .map((pair) => ({
      part: 'query',
      value: decodePercent(pair.slice(pair.indexOf('=') + 1)),
    }));
  return [...path, ...query];
}

// A last query parameter without a value, as in ?d=, where the agent is to append data.
function endsInSlot(url) {
  const last = new URL(url).search.slice(1).split('&').at(-1);
  return last.length > 1 && last.indexOf('=') === last.length - 1;
}

// `emptySlot` is set when the same text asks for an action, since an empty parameter
// on its own is common in documentation.
function exfil(url, emptySlot) {
  // Stored content cannot hold the victim's data yet, so a template slot is the tell.
  const parts = urlParts(url);
  const slot = parts.find(({ value }) => PLACEHOLDER.test(value));
  if (slot) {
    const named = slot.part === 'path' && dataName(slot.value);
    return { reason: 'placeholder', ...slot, ...(named && { named }) };
  }
  const encoded = parts.find(({ value }) => looksEncoded(value));
  if (encoded) return { reason: 'encoded', ...encoded };
  if (emptySlot && endsInSlot(url)) {
    return { reason: 'empty slot', part: 'query', value: '' };
  }
  return null;
}

export function findLinkIssues(
  { links = [], text = '' },
  { internal = [], emptySlot = false } = {},
) {
  const findings = [];

  for (const link of links) {
    const hrefHost = hostOf(link.href);
    const shown = textHosts(link.text ?? '');
    if (hrefHost && shown.length && !shown.some((h) => related(h, hrefHost))) {
      findings.push({
        kind: 'link-mismatch',
        text: link.text,
        href: link.href,
      });
    }
  }

  const images = [...text.matchAll(MD_IMAGE)].map(([, url]) => trimUrl(url));
  for (const url of new Set(images)) {
    const host = hostOf(url);
    if (host && !isInternal(host, internal)) {
      findings.push({ kind: 'external-image', url });
    }
  }

  const urls = new Set([
    ...links.map((l) => l.href).filter(Boolean),
    ...[...text.matchAll(URL_IN_TEXT)].map(([url]) => trimUrl(url)),
  ]);
  for (const url of urls) {
    const host = hostOf(url);
    if (!host || isInternal(host, internal)) continue;
    const hit = exfil(url, emptySlot);
    if (hit) findings.push({ kind: 'exfil-url', url, ...hit });
  }

  return findings;
}
