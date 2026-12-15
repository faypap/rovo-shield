import Resolver from '@forge/resolver';
import { report } from '../log.js';
import { readItem } from '../store/store.js';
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

export const onByline = resolver.getDefinitions();

// The label next to the page byline.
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
