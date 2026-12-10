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
  permission: 'You need the Edit issues permission to review this issue.',
  author:
    'You wrote or edited some of the flagged text, so someone else has to review it.',
  'unknown author':
    'Could not check who wrote the flagged text, so it cannot be reviewed now.',
  changed: 'The text changed. Check the findings again before you review them.',
  label:
    'The review is saved, but the label was not updated. It will be with the next change to the issue.',
  error: 'The review failed. Reload the page to see what was saved.',
};

// Quotes can hold an attacker's URL. They must stay strings inside Text: no Link, Image,
// AdfRenderer or anything else that could load or open them.
const Quote = ({ children }) => (
  <Text as="em" color="color.text.subtle">
    {children}
  </Text>
);

const Finding = ({ severity, title, reason, quotes, ai, explanation }) => (
  <Stack space="space.050">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={APPEARANCE[severity]}>{severity}</Lozenge>
      <Text weight="medium">{title}</Text>
    </Inline>
    {reason && <Text size="small">{reason}</Text>}
    {quotes.map((quote, i) => (
      <Quote key={i}>{quote}</Quote>
    ))}
    {ai && <Text size="small">{ai}</Text>}
    {explanation && <Text size="small">{explanation}</Text>}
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

const Panel = () => {
  const [item, setItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(null);

  useEffect(() => {
    invoke('getItem').then(setItem, () => setItem({ failed: true }));
  }, []);

  const review = async () => {
    setSaving(true);
    try {
      const result = await invoke('review', { seen: item.seen });
      if (result.item) setItem(result.item);
      setRefused(result.refused);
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

  const [appearance, title] = STATUS[item.severity];
  return (
    <Stack space="space.200">
      <SectionMessage appearance={appearance} title={title}>
        <Text>
          {item.checked
            ? `Texts checked: ${item.checked}`
            : 'Issues are checked when they are created, edited or commented on.'}
        </Text>
      </SectionMessage>
      <Group {...item.flagged} />
      {refused && (
        <SectionMessage appearance="warning">
          <Text>{REFUSED[refused]}</Text>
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
    <Panel />
  </React.StrictMode>,
);
