import { kvs, WhereConditions } from '@forge/kvs';
import { summarize, toRecord } from './record.js';

const PAGE = 100;

// An item is an issue or a page: { product, item }. Its sources are `body` (title and
// main text), `comment:<id>` and `attachment:<id>`. Each has its own key, so scans that
// run in parallel cannot overwrite each other, and the summary is computed when read.
function prefix(type, { product, item }) {
  if (!product || !item) throw new Error(`no item for ${type}`);
  return `${type}:${product}:${item}:`;
}
const scanKey = (ref, source) => prefix('scan', ref) + source;
const reviewKey = (ref, source) => prefix('review', ref) + source;

async function readAll(keyPrefix) {
  const values = [];
  let cursor;
  do {
    let query = kvs
      .query()
      .where('key', WhereConditions.beginsWith(keyPrefix))
      .limit(PAGE);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    values.push(...page.results.map(({ value }) => value));
    cursor = page.nextCursor;
  } while (cursor);
  return values;
}

// A clean scan is saved too: it replaces old findings. A slow scan of an older version
// must not replace a newer one, so it is dropped.
export async function saveScan(ref, scan, now = new Date()) {
  const key = scanKey(ref, scan.source);
  const current = await kvs.get(key);
  if (current && current.version > scan.version) return false;
  await kvs.set(key, toRecord(scan, now));
  return true;
}

export async function removeSource(ref, source) {
  await kvs.delete(scanKey(ref, source));
  await kvs.delete(reviewKey(ref, source));
}

export async function readItem(ref) {
  const [scans, reviews] = await Promise.all([
    readAll(prefix('scan', ref)),
    readAll(prefix('review', ref)),
  ]);
  const bySource = new Map(reviews.map((review) => [review.source, review]));
  const sources = scans.map((scan) => {
    const review = bySource.get(scan.source);
    // A review holds only for the exact content that was reviewed.
    const valid = review?.hash === scan.hash;
    return {
      ...scan,
      review: valid ? { by: review.by, at: review.at } : null,
    };
  });
  return { summary: summarize(sources), sources };
}

// `hash` is the one the reviewer had on screen. If the content changed since then,
// nothing is saved. The caller checks that the user may review this item.
export async function markReviewed(
  ref,
  { source, hash, by },
  now = new Date(),
) {
  const scan = await kvs.get(scanKey(ref, source));
  if (!scan || scan.hash !== hash) return false;
  await kvs.set(reviewKey(ref, source), {
    source,
    hash,
    by,
    at: now.toISOString(),
  });
  return true;
}
