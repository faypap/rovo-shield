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
// must not replace a newer one, so it is dropped and null is returned.
export async function saveScan(ref, scan, now = new Date()) {
  const key = scanKey(ref, scan.source);
  const current = await kvs.get(key);
  if (current && current.version > scan.version) return null;
  const record = toRecord(scan, now);
  await kvs.set(key, record);
  return record;
}

// The stored scan of one source, or null.
export const readScan = async (ref, source) =>
  (await kvs.get(scanKey(ref, source))) ?? null;

export async function removeSource(ref, source) {
  await kvs.delete(scanKey(ref, source));
  await kvs.delete(reviewKey(ref, source));
}

// The docs do not promise that a query sees a write that was just made. `changed` maps
// the sources this invocation wrote to their new record, or to null when removed, and
// `reviewed` maps them to their new review.
export async function readItem(ref, changed = new Map(), reviewed = new Map()) {
  const [scans, reviews] = await Promise.all([
    readAll(prefix('scan', ref)),
    readAll(prefix('review', ref)),
  ]);
  const bySource = new Map([
    ...reviews.map((review) => [review.source, review]),
    ...reviewed,
  ]);
  const current = new Map(scans.map((scan) => [scan.source, scan]));
  for (const [source, record] of changed) {
    if (record) current.set(source, record);
    else current.delete(source);
  }
  const sources = [...current.values()].map((scan) => {
    const review = bySource.get(scan.source);
    // A review holds only for the exact content that was reviewed.
    const valid = review?.hash === scan.hash;
    return {
      ...scan,
      review: valid
        ? { reviewedBy: review.reviewedBy, reviewedAt: review.reviewedAt }
        : null,
    };
  });
  return { summary: summarize(sources), sources };
}

// `hash` is the one the reviewer had on screen. If the content changed since then,
// nothing is saved. The caller checks that the user may review this item.
// The review has its own key: written into the scan record, it could overwrite a scan
// that finished in between and bring old content back.
export async function markReviewed(
  ref,
  { source, hash, reviewedBy },
  now = new Date(),
) {
  const scan = await kvs.get(scanKey(ref, source));
  if (!scan || scan.hash !== hash) return null;
  const review = {
    source,
    hash,
    reviewedBy,
    reviewedAt: now.toISOString(),
  };
  await kvs.set(reviewKey(ref, source), review);
  return review;
}
