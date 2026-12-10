// Content never reaches the logs. Macro, parameter and attribute names in `where` come
// from the document too, so only plain identifiers are kept.
const place = (where) => where.replace(/[^\w:@.-]/g, '_').slice(0, 80);

// Fixed values of ours that say where a verdict came from.
const origin = ({ verdict, blocked, skipped, cached }) => ({
  verdict,
  blocked,
  skipped,
  cached,
});

export const logFinding = ({
  kind,
  severity,
  where,
  categories,
  classifier,
}) => ({
  kind,
  severity,
  where: place(where),
  ...(categories && { categories }),
  ...(classifier && origin(classifier)),
});

export const report = (source, id, { findings, ...details }) =>
  console.log(
    JSON.stringify({
      source,
      id,
      ...details,
      ...(findings && { findings: findings.map(logFinding) }),
    }),
  );
