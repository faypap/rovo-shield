import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Inline,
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

  useEffect(() => {
    invoke('getItem').then(setItem, () => setItem({ failed: true }));
  }, []);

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

  const [appearance, title] = STATUS[item.severity];
  return (
    <Stack space="space.200">
      <SectionMessage appearance={appearance} title={title}>
        <Text>
          {item.checked
            ? `Texts checked: ${item.checked}`
            : 'Pages are checked when they are created or edited.'}
        </Text>
      </SectionMessage>
      <Group {...item.flagged} />
      {item.low.total > 0 && <Low low={item.low} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Byline />
  </React.StrictMode>,
);
