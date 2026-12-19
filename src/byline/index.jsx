import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  User,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const APPEARANCE = { high: 'danger', medium: 'warning', low: 'neutral' };
const STATUS = {
  high: ['error', 'High risk for AI agents'],
  medium: ['warning', 'Possible risk for AI agents'],
  low: ['information', 'Low risk'],
  none: ['success', 'No known risks found'],
  reviewed: ['success', 'Reviewed'],
  unknown: ['information', 'Not checked yet'],
};

const REFUSED = {
  permission: 'You need permission to edit this page to review it.',
  author:
    'You wrote or edited some of the flagged content, so someone else has to review it.',
  'unknown author':
    'Could not check everyone who wrote the flagged content, so it cannot be reviewed now. Pages with more than 100 versions cannot be reviewed.',
  changed:
    'The content changed. Check the findings again before you review them.',
  error: 'The review failed. Reload the page to see what was saved.',
};

const UNREAD = {
  'too large': 'too large',
  // Saved by 5.7.0 to 5.9.0, until the file is read again.
  pdf: 'PDF, checked at the next edit of the page',
  'pdf unreadable': 'PDF could not be read',
  'pdf timeout': 'PDF took too long to read',
  'pdf no text': 'PDF has no text, it may be a scan',
  image: 'image, not supported yet',
  'not supported': 'file type not supported',
  'not read yet': 'checked at the next edit of the page',
  'no list': 'the list of files could not be read',
};

const Finding = ({ severity, title, reason, ai }) => (
  <Stack space="space.050">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={APPEARANCE[severity]}>{severity}</Lozenge>
      <Text weight="medium">{title}</Text>
    </Inline>
    {reason && <Text size="small">{reason}</Text>}
    {ai && <Text size="small">{ai}</Text>}
  </Stack>
);

const Source = ({ name, review, findings }) => (
  <Stack space="space.150">
    <Text>
      <Strong>{name}</Strong>
    </Text>
    {review && (
      <Inline space="space.050" alignBlock="center" shouldWrap>
        <Text size="small">Reviewed by</Text>
        <User accountId={review.reviewedBy} />
        <Text size="small">
          {`on ${new Date(review.reviewedAt).toLocaleString()}`}
        </Text>
      </Inline>
    )}
    {findings.map((finding, i) => (
      <Finding key={i} {...finding} />
    ))}
  </Stack>
);

const Group = ({ sources, more }) => (
  <Stack space="space.200">
    {sources.map(({ id, name, review, findings }) => (
      <Source key={id} name={name} review={review} findings={findings} />
    ))}
    {more > 0 && <Text size="small">{`${more} more not shown`}</Text>}
  </Stack>
);

const Low = ({ low }) => {
  const [open, setOpen] = useState(false);
  const findings = low.total === 1 ? 'finding' : 'findings';
  return (
    <Stack space="space.150" alignInline="start">
      <Button
        appearance="subtle"
        spacing="compact"
        onClick={() => setOpen(!open)}
      >
        {`${open ? 'Hide' : 'Show'} ${low.total} low ${findings}`}
      </Button>
      {open && <Group {...low} />}
    </Stack>
  );
};

const Byline = () => {
  const [item, setItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    invoke('getItem').then(setItem, () => setItem({ failed: true }));
  }, []);

  const review = async () => {
    setSaving(true);
    try {
      const result = await invoke('review', { seen: item.seen });
      if (result.item) setItem(result.item);
      setRefused(result.refused);
      setDone(!result.refused);
    } catch {
      setRefused('error');
    }
    setSaving(false);
  };

  if (!item) return <Spinner label="Loading findings" />;
  if (item.failed) {
    return (
      <SectionMessage appearance="warning" title="Could not load the findings">
        <Text>Reload the page to try again.</Text>
      </SectionMessage>
    );
  }
  if (item.unsupported) {
    return (
      <SectionMessage appearance="information" title="Not checked">
        <Text>Rovo Shield checks pages, not blog posts.</Text>
      </SectionMessage>
    );
  }

  const partial = item.partial.length > 0;
  const unread = item.partial
    .map(({ name, reason }) => `${name} (${UNREAD[reason] ?? reason})`)
    .join(', ');
  const [appearance, title] =
    partial && !item.flagged.total
      ? ['warning', 'Partially scanned']
      : STATUS[item.severity];
  return (
    <Stack space="space.200">
      <SectionMessage appearance={appearance} title={title}>
        <Text>
          {item.checked
            ? `Texts checked: ${item.checked}`
            : 'Pages are checked when they are created or edited.'}
        </Text>
      </SectionMessage>
      {partial && (
        <SectionMessage appearance="warning">
          <Text>{`Not checked: ${unread}`}</Text>
        </SectionMessage>
      )}
      <Group {...item.flagged} />
      {refused && (
        <SectionMessage appearance="warning">
          <Text>{REFUSED[refused]}</Text>
        </SectionMessage>
      )}
      {done && (
        <SectionMessage appearance="success">
          <Text>
            The review is saved. Close this dialog to update the label.
          </Text>
        </SectionMessage>
      )}
      {Object.keys(item.seen).length > 0 && (
        <LoadingButton isLoading={saving} onClick={review}>
          Mark as reviewed
        </LoadingButton>
      )}
      {item.low.total > 0 && <Low low={item.low} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Byline />
  </React.StrictMode>,
);
