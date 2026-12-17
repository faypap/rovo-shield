import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Button,
  CodeBlock,
  Heading,
  Inline,
  Label,
  LoadingButton,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const REFUSED = {
  admin: 'Only Jira administrators can change these settings.',
  project: 'Choose a project.',
  type: 'Choose an issue type.',
  permission:
    'Rovo Shield needs the Browse projects and Create issues permissions in this project.',
  description: 'This issue type has no Description field.',
  create: 'Jira did not create the issue.',
  error: 'Something went wrong. Try again.',
};

const refusalText = ({ refused, missing, detail }) => {
  if (missing) {
    return `This issue type requires fields that Rovo Shield does not fill in: ${missing.join(', ')}.`;
  }
  const text = REFUSED[refused] ?? REFUSED.error;
  return detail ? `${text} ${detail}` : text;
};

const call = async (name, payload) => {
  try {
    return await invoke(name, payload);
  } catch {
    return { refused: 'error' };
  }
};

const projectOption = ({ id, key, name }) => ({
  value: id,
  label: `${name} (${key})`,
});
const typeOption = ({ id, name }) => ({ value: id, label: name });

// Development only: runs the bundled test set documents through the classifier and
// shows testset/ai-results.json to paste back into the repo.
const Eval = ({ model, files }) => {
  const [done, setDone] = useState(null);
  const [running, setRunning] = useState(false);

  const start = async () => {
    setRunning(true);
    setDone(null);
    const results = {};
    for (const file of files) {
      const result = await call('evalCase', { file });
      if (result.refused) {
        setDone({ error: `${file}: ${result.refused}` });
        setRunning(false);
        return;
      }
      results[file] = result;
    }
    const date = new Date().toISOString().slice(0, 10);
    setDone({ json: JSON.stringify({ model, date, results }, null, 2) });
    setRunning(false);
  };

  return (
    <Stack space="space.100" alignInline="start">
      <Heading size="small">Test set eval (development only)</Heading>
      <Text>{`${files.length} documents, one classifier call or more each.`}</Text>
      <LoadingButton isLoading={running} onClick={start}>
        Run eval
      </LoadingButton>
      {done?.error && (
        <SectionMessage appearance="warning">
          <Text>{done.error}</Text>
        </SectionMessage>
      )}
      {done?.json && <CodeBlock language="json" text={done.json} />}
    </Stack>
  );
};

const Settings = () => {
  const [target, setTarget] = useState(undefined);
  const [projects, setProjects] = useState([]);
  const [types, setTypes] = useState([]);
  const [project, setProject] = useState(null);
  const [type, setType] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [evalSet, setEvalSet] = useState(null);
  const lastSearch = useRef(0);
  const lastTypes = useRef(0);

  const warn = (result) =>
    setMessage({ appearance: 'warning', text: refusalText(result) });

  // Replies can arrive out of order, so only the last one counts.
  const findProjects = async (query) => {
    const search = ++lastSearch.current;
    const result = await call('findProjects', { query });
    if (search !== lastSearch.current) return;
    if (result.refused) warn(result);
    else setProjects(result.projects.map(projectOption));
  };

  const loadTypes = async (projectId) => {
    const load = ++lastTypes.current;
    setTypes([]);
    if (!projectId) return;
    const result = await call('getTypes', { projectId });
    if (load !== lastTypes.current) return;
    if (result.refused) warn(result);
    else setTypes(result.types.map(typeOption));
  };

  useEffect(() => {
    (async () => {
      const result = await call('getTarget');
      if (result.refused) {
        warn(result);
        setTarget(null);
        return;
      }
      // The saved project is shown as text. The form starts empty, so a new choice is
      // always a deliberate one.
      setTarget(result.target);
      findProjects('');
      const set = await call('evalFiles');
      if (set.files?.length) setEvalSet(set);
    })();
  }, []);

  const chooseProject = (option) => {
    setProject(option);
    setType(null);
    setMessage(null);
    loadTypes(option?.value);
  };

  const run = async (name, done) => {
    setBusy(name);
    setMessage(null);
    const result = await call(name, {
      projectId: project?.value,
      typeId: type?.value,
    });
    if (result.refused) warn(result);
    else setMessage({ appearance: 'success', text: done(result) });
    setBusy(null);
    return result;
  };

  const save = async () => {
    const result = await run('save', () => 'Settings saved.');
    if (result.target) setTarget(result.target);
  };
  const turnOff = async () => {
    const result = await run(
      'turnOff',
      () => 'Rovo Shield will not create security issues.',
    );
    if (result.refused) return;
    setTarget(null);
    setProject(null);
    setType(null);
    setTypes([]);
  };
  const sendTest = () =>
    run('sendTest', ({ key }) => `Created ${key}. You can delete it.`);

  if (target === undefined) return <Spinner label="Loading settings" />;

  const incomplete = !project || !type || busy !== null;
  return (
    <Stack space="space.200" alignInline="start">
      <Text>
        Rovo Shield can create an issue in a separate project when it finds high
        risk content. Choose a project that only your security team can see.
      </Text>
      <Text>
        {target
          ? `Security issues go to ${target.projectName} (${target.projectKey}) as ${target.typeName}.`
          : 'Security issues are off.'}
      </Text>
      <Stack>
        <Label labelFor="project">Project</Label>
        <Select
          id="project"
          options={projects}
          value={project}
          onChange={chooseProject}
          onInputChange={(text, { action }) => {
            if (action === 'input-change') findProjects(text);
          }}
          isSearchable
          isClearable
          placeholder="Search by name or key"
        />
      </Stack>
      <Stack>
        <Label labelFor="type">Issue type</Label>
        <Select
          id="type"
          options={types}
          value={type}
          onChange={setType}
          isDisabled={!types.length}
          placeholder="Choose an issue type"
        />
      </Stack>
      {message && (
        <SectionMessage appearance={message.appearance}>
          <Text>{message.text}</Text>
        </SectionMessage>
      )}
      <Inline space="space.100" shouldWrap>
        <LoadingButton
          appearance="primary"
          isLoading={busy === 'save'}
          isDisabled={incomplete}
          onClick={save}
        >
          Save
        </LoadingButton>
        <LoadingButton
          isLoading={busy === 'sendTest'}
          isDisabled={incomplete}
          onClick={sendTest}
        >
          Send test issue
        </LoadingButton>
        {target && (
          <Button
            appearance="subtle"
            isDisabled={busy !== null}
            onClick={turnOff}
          >
            Turn off
          </Button>
        )}
      </Inline>
      {evalSet && <Eval model={evalSet.model} files={evalSet.files} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Settings />
  </React.StrictMode>,
);
