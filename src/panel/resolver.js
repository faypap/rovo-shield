import { isForgePlatformError } from '@forge/api';
import Resolver from '@forge/resolver';
import { report } from '../log.js';
import { reviewIssue } from '../review.js';
import { readItem } from '../store/store.js';
import { lozengeOf, viewItem } from './view.js';

const refOf = ({ extension }) => ({
  product: 'jira',
  item: extension.issue.id,
});

const resolver = new Resolver();

// The issue comes from the context, which Forge guarantees, and never from the payload:
// Jira has already checked that this user may see it.
resolver.define('getItem', async ({ context }) => {
  const ref = refOf(context);
  try {
    return viewItem(await readItem(ref));
  } catch (e) {
    report('jira:panel', ref.item, { error: e.message });
    return { failed: true };
  }
});

// Only the hashes come from the browser. Who asks and for which issue does not.
resolver.define('review', async ({ context, payload }) => {
  const ref = refOf(context);
  const { accountId } = context;
  try {
    const { refused, reviews } = await reviewIssue(ref, {
      accountId,
      seen: payload?.seen,
    });
    const item = viewItem(await readItem(ref, undefined, reviews));
    return { refused, item };
  } catch (e) {
    // Forge shows its consent screen when these errors reach it.
    if (isForgePlatformError(e)) throw e;
    report('jira:review', ref.item, { error: e.message });
    return { refused: 'error' };
  }
});

export const onPanel = resolver.getDefinitions();

// The lozenge next to the panel title.
export async function onPanelStatus(payload) {
  const ref = refOf(payload);
  try {
    return {
      status: { type: 'lozenge', value: lozengeOf(await readItem(ref)) },
    };
  } catch (e) {
    report('jira:panel', ref.item, { error: e.message });
    return {
      status: { type: 'lozenge', value: { label: 'Error', type: 'default' } },
    };
  }
}
