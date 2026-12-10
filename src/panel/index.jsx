import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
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
  unknown: ['information', 'Not checked yet'],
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
        <Text size="small">{`Reviewed ${new Date(review.at).toLocaleString()} by`}</Text>
        <User accountId={review.by} />
      </Inline>
    )}
    {findings.map((finding, i) => (
      <Finding key={i} {...finding} />
    ))}
  </Stack>
);

const Panel = () => {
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
      {item.sources.map(({ id, ...source }) => (
        <Source key={id} {...source} />
      ))}
      {item.more > 0 && (
        <Text size="small">{`${item.more} more not shown`}</Text>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
