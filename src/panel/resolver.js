import Resolver from '@forge/resolver';
import { report } from '../log.js';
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
