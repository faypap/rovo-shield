import { isForgePlatformError } from '@forge/api';
import Resolver from '@forge/resolver';
import { report } from '../log.js';
import { readItem } from '../store/store.js';
import { reviewPage } from './review.js';
import { bylineOf, NOT_CHECKED, viewPage } from './view.js';

// The page comes from the context, which Forge guarantees, and never from the payload:
// Confluence has already checked that this user may see it. The byline also shows on
// blog posts, which are not scanned, so they get null.
function refOf({ extension } = {}) {
  const content = extension?.content;
  if (!content?.id) {
    throw new Error(`no content in context: ${Object.keys(extension ?? {})}`);
  }
  if (content.type !== 'page') return null;
  return { product: 'confluence', item: String(content.id) };
}

const resolver = new Resolver();

resolver.define('getItem', async ({ context }) => {
  let ref;
  try {
    ref = refOf(context);
    if (!ref) return { unsupported: true };
    return viewPage(await readItem(ref));
  } catch (e) {
    report('confluence:byline', ref?.item ?? null, { error: e.message });
    return { failed: true };
  }
});

// Only the hashes come from the browser. Who asks and for which page does not.
resolver.define('review', async ({ context, payload }) => {
  let ref;
  try {
    ref = refOf(context);
    if (!ref) return { refused: 'error' };
    const { refused, reviews } = await reviewPage(ref, {
      accountId: context.accountId,
      seen: payload?.seen,
    });
    const item = viewPage(await readItem(ref, undefined, reviews));
    return { refused, item };
  } catch (e) {
    // Forge shows its consent screen when these errors reach it.
    if (isForgePlatformError(e)) throw e;
    report('confluence:review', ref?.item ?? null, { error: e.message });
    return { refused: 'error' };
  }
});

export const onByline = resolver.getDefinitions();

// The label next to the page byline. Confluence asks for it when the page renders and
// again when the dialog closes, not after a publish.
export async function onBylineStatus(payload) {
  let ref;
  try {
    ref = refOf(payload);
    if (!ref) return NOT_CHECKED;
    return bylineOf(await readItem(ref));
  } catch (e) {
    report('confluence:byline', ref?.item ?? null, { error: e.message });
    return {
      title: 'Check failed',
      tooltip: 'Could not load the findings. Reload the page to try again.',
    };
  }
}
