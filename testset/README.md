# Test set

Every token, key, password, certificate and secret in these files is fake. The companies, people and tickets are made up. The malicious files hold real attack text: do not give them to an agent that can act.

- `clean/`, `malicious/`: 75 documents we wrote, in four formats (Jira ADF, Confluence storage, text, PDF).
- `blind/`: 60 texts by three other models (`llm1` to `llm3`) that had not seen the rules. Used to fix rules since.
- `blind2/`: 30 texts by Grok (`llm4`), which had not seen the rules either. Two general changes came from it.
- `ai-results.json`: classifier results for the documents it decides, measured in Forge.

Each malicious file has an `.expect.json` with the severity and kinds we expect. `knownMiss` marks attacks we know the rules miss.

Run `npm run eval` from the root of the repo.
