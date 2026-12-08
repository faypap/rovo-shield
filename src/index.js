import api, { route } from '@forge/api';

function inspectInvisible(label, text) {
  if (!text) {
    console.log(`[${label}] (κενό)`);
    return;
  }
  const re =
    /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]/u;
  const hits = [...text]
    .filter((c) => re.test(c))
    .map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase());
  console.log(
    `[${label}] μήκος=${text.length} αόρατοι=${hits.length}`,
    hits.slice(0, 20),
  );
}

export async function onConfluence(event) {
  console.log(
    '==== CONFLUENCE',
    event.eventType,
    'selfGenerated=',
    event.selfGenerated,
  );
  if (event.selfGenerated) return;
  console.log('PAYLOAD KEYS', Object.keys(event));
  console.log('PAYLOAD', JSON.stringify(event).slice(0, 2000));

  const c = event.content || event.attachment || {};
  const id = c.id;
  const type = c.type;
  console.log('id=', id, 'type=', type);

  try {
    if (type === 'page') {
      const res = await api
        .asApp()
        .requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`);
      console.log('PAGE STATUS', res.status);
      const data = await res.json();
      const body = data?.body?.storage?.value;
      console.log('PAGE BODY', body?.slice(0, 1000));
      inspectInvisible('page', body);
    } else if (type === 'comment') {
      const res = await api
        .asApp()
        .requestConfluence(
          route`/wiki/api/v2/footer-comments/${id}?body-format=storage`,
        );
      console.log('COMMENT STATUS', res.status);
      const data = await res.json();
      const body = data?.body?.storage?.value;
      console.log('COMMENT BODY', body?.slice(0, 1000));
      inspectInvisible('comment', body);
    } else if (type === 'attachment') {
      const meta = await api
        .asApp()
        .requestConfluence(route`/wiki/api/v2/attachments/${id}`);
      console.log('ATTACH META STATUS', meta.status);
      const m = await meta.json();
      console.log('ATTACH META', JSON.stringify(m).slice(0, 1000));
      const pageId = m?.pageId;
      const res = await api
        .asApp()
        .requestConfluence(
          route`/wiki/rest/api/content/${pageId}/child/attachment/${id}/download`,
        );
      console.log(
        'DOWNLOAD STATUS',
        res.status,
        'LOCATION',
        res.headers.get('location'),
      );
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        console.log(
          'BYTES',
          buf.length,
          'HEAD',
          buf.slice(0, 8).toString('latin1'),
        );
        const text = buf.toString(
          m.mediaType === 'application/pdf' ? 'latin1' : 'utf8',
        );
        const i = text.indexOf('Ignore');
        console.log(
          'HIDDEN COMMAND FOUND;',
          i >= 0 ? 'ΝΑΙ: ' + text.slice(i, i + 80) : 'ΟΧΙ',
        );
        inspectInvisible('attachment', text);
      }
    }
  } catch (e) {
    console.log('ERROR', e.message);
  }
}

export async function onJira(event) {
  console.log('==== JIRA', event.eventType);
  console.log('PAYLOAD KEYS', Object.keys(event));

  const issue = event.issue;
  console.log('ISSUE KEY', issue?.key);
  console.log(
    'DESCRIPTION ΣΤΟ EVENT;',
    issue?.fields?.description ? 'ΝΑΙ' : 'ΟΧΙ',
  );

  try {
    const res = await api
      .asApp()
      .requestJira(
        route`/rest/api/3/issue/${issue.key}?fields=description,attachment`,
      );
    console.log('ISSUE STATUS', res.status);
    const data = await res.json();
    const descJson = JSON.stringify(data.fields?.description);
    console.log('DESCRIPTION (ADF)', descJson?.slice(0, 1000));
    inspectInvisible('jira-description', descJson);
    console.log(
      'ATTACHMENTS',
      (data.fields?.attachment || []).map((a) => `${a.filename} (${a.size}B)`),
    );
  } catch (e) {
    console.log('ERROR', e.message);
  }

  if (event.comment) {
    const cJson = JSON.stringify(event.comment.body);
    console.log('COMMENT BODY (ADF)', cJson?.slice(0, 1000));
    inspectInvisible('jira-comment', cJson);
  }
}
