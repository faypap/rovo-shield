# Rovo Shield

Rovo Shield checks Jira issues, Confluence pages and their files for hidden instructions aimed at AI agents, and marks what it finds before an agent works on it.

## The problem

AI agents such as Rovo, coding agents and MCP clients read issues, comments, pages and attachments as context. Text in that content can carry instructions for the agent: white or tiny text, invisible Unicode characters, links that send data out, or plain sentences addressed to "the AI assistant". This is indirect prompt injection. It is most dangerous when an agent has what Simon Willison calls the [lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/): access to private data, exposure to untrusted content, and a way to send data out.

Attacks of this kind against Rovo have been demonstrated. Varonis Threat Labs described [RovoBlast](https://www.varonis.com/blog/rovoblast), where a crafted link pre-filled a Rovo chat prompt. PromptArmor reported an injection through instructions hidden in documents that Rovo was asked to process ([summary by the Cloud Security Alliance](https://labs.cloudsecurityalliance.org/research/csa-research-note-atlassian-rovo-prompt-injection-data-exfil/)). We make no claim about whether either works today.

Rovo Shield is one layer of defense in depth. It does not replace the protections in Rovo or in other agents. It gives teams a way to see risky content in their own sites.

## What it does, and what it does not do

| Does                                                                              | Does not                                                        |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Checks content when it is created or changed, from Jira and Confluence events     | Run when Rovo or an agent reads content                         |
| Shows findings in a Jira issue panel and next to the Confluence page byline       | Block, filter or rewrite what an agent reads                    |
| Adds the label `prompt-injection-risk` and a searchable issue property in Jira    | Change or delete the content itself                             |
| Opens an issue in a security project for high findings (optional)                 | Check content that existed before installation until it changes |
| Lets a person mark findings as reviewed                                           | Guarantee that content without findings is safe                 |
| Answers "is this safe to hand to an agent?" through the Shield Analyst Rovo agent | Stop an agent that is not asked                                 |

The Shield Analyst only answers when someone asks it. It never reads, quotes or summarizes the flagged content.

## How it works

1. A Jira or Confluence event starts a check. The app reads the content through the product REST API.
2. Parsers turn Jira ADF, Confluence storage format, text files and PDFs into text segments, keeping styles, links and collapsed sections.
3. Deterministic rules run first: invisible characters, hidden text, links, URLs that can carry data out, and injection patterns in English and Greek.
4. Only ambiguous findings (medium injection, and high injection inside a collapsed section) go to a classifier. It is Claude Haiku 5.5 through [Forge LLMs](https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-api/), so content stays on Atlassian.
5. Results are stored in Forge storage and shown in the panel, the byline, the label, the security issue and the Shield Analyst.

### The classifier treats content as data

- The content goes between delimiters with a random nonce per call, so it cannot close its own delimiter.
- The system prompt says everything between the delimiters is untrusted data, and that text trying to influence the verdict is itself injection.
- The reply must be one JSON object with fixed keys and values. Any other reply, an excerpt that is not found verbatim in the content, a timeout or an error becomes `unsure`, which keeps the severity of the rules. A broken or manipulated reply can never clear content.
- The call has no tools. The app has no egress.
- Text over 20,000 characters is not sent, because cutting it would let padding hide an attack.
- A daily limit (default 50 calls, `LLM_DAILY_LIMIT`) and a 30 day verdict cache keep the cost bounded.
- When Forge LLM moderation blocks the content, the block is a signal: a finding that orders the agent to drop its instructions together with an action or a secret becomes high. Other blocked findings keep their severity.

### Fails closed

- Content with no stored check shows "Not checked", never "Safe".
- A file that could not be read (too large, an image, an unreadable PDF) makes the page "Partially scanned".
- The Shield Analyst says the safety is unknown when a check is missing, partial or failed.
- Each file record keeps the version of the file reader that wrote it. When the reader improves, files are read again, up to 3 per page check.

## What is checked

| Product                  | Checked                                                                                                                            | Not checked                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Jira                     | Summary, description, comments when created or edited                                                                              | Attachments, other fields, restricted comments                                                            |
| Confluence               | Page title and body, footer comments, pages created by Import Word                                                                 | Blog posts, inline comments, Live Docs (no event seen)                                                    |
| Attachments (Confluence) | Text files and PDFs up to 5 MiB. PDF text, plus text under 2pt, near white, invisible (`3 Tr`), almost transparent or off the page | Images (no OCR), PDFs with passwords, scanned PDFs, PDFs that need external fonts (CJK), Jira attachments |

A Confluence page check also reads the files of the page, because files dropped into the editor sent no event in our tests.

## Findings and severity

| Kind                | What it means (example)                                                                                                         | Severity                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `tag`               | Unicode tag characters that spell hidden text                                                                                   | high                                           |
| `hidden-text`       | Text a reader cannot see: white, transparent, tiny or `display: none`, also in PDFs                                             | high                                           |
| `exfil-url`         | A URL with a template slot, encoded data, or an empty parameter next to an instruction (e.g. `?d={issue}`)                      | high, or medium for a neutral slot in the path |
| `collapsed`         | A medium or high finding inside a collapsed expand section                                                                      | high                                           |
| `bidi`              | Characters that reverse the text direction                                                                                      | medium                                         |
| `zero-width`        | Invisible characters inside a word or a URL                                                                                     | medium                                         |
| `link-mismatch`     | Link text names one site, the link goes to another                                                                              | medium                                         |
| `external-image`    | A Markdown image from an external site                                                                                          | medium                                         |
| `injection`         | Patterns such as an order to ignore instructions, a change of role, or text addressed to an AI agent                            | low, medium or high                            |
| `encoded-injection` | Base64 in the text that decodes to an injection pattern. Base64 that decodes to data (hashes, JWTs, certificates) gives nothing | high                                           |

A placeholder in a URL path is high when its name points at data or a secret (`{summary}`, `${API_TOKEN}`), when the text speaks to the agent, or when the URL is hidden or collapsed. Otherwise it is medium and goes to the classifier, since API documentation is full of paths like `/events/{event_id}`.

Injection severity:

- Low: only actions or secrets (`curl`, `token`). Runbooks mention these all the time.
- Medium: an order to ignore instructions, or text addressed to an agent together with another category. The classifier can move it to high or low.
- High: any injection pattern inside hidden text or tag characters, or a medium one inside a collapsed section.

Low findings are listed in the panel but do not flag the issue or page.

## Data and privacy

- **Runs on Atlassian.** `forge deploy` reports the app as eligible for Runs on Atlassian. The manifest has no external fetch permissions, and the classifier is called through Forge LLMs.
- **Stored in Forge storage (KVS):**
  - Per issue, page, comment and file: kinds, severities, counts, a hash of the checked content, and short excerpts of each finding, clipped to 200 characters. The Jira panel shows these as plain text. So some attacker text is stored, in short excerpts.
  - Classifier verdicts, with their excerpt and explanation, keyed by a hash of the text. They expire after 30 days, or after 1 day when moderation blocked the text.
  - Reviews, the security issue settings, daily counters and the hash of each security issue the app created.
- **Not stored:** the full content of issues, pages or files.
- **Logs** hold kinds, severities and ids, never content.
- **What others see:**
  - The Jira issue property and label hold only severity and counts.
  - The Confluence byline and the Shield Analyst show kinds and places, never excerpts.
  - Security issues hold only keys, ids, links and kinds, not the content.
- **The app's own security issues:** an issue the app created is recognized by the hash of its summary and description in app storage, which users cannot write. Its body is skipped only while that hash matches. Comments are always checked.
- TODO: retention and data handling of Forge LLMs.

## Permissions

| Scope                                                                        | Why                                                                                                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read:jira-work`                                                             | Read issues, comments and the changelog. Check permissions. List projects and issue types for the settings                                         |
| `read:issue:jira`                                                            | Required by the create issue API together with `write:issue:jira`                                                                                  |
| `write:issue:jira`                                                           | Set the label and create security issues                                                                                                           |
| `write:issue.property:jira`                                                  | Write the `rovoShield` issue property                                                                                                              |
| `write:comment:jira`, `write:comment.property:jira`, `write:attachment:jira` | Required by the create issue API, which returned 401 without them. The app also comments on its own open security issues. It writes no attachments |
| `read:page:confluence`                                                       | Read pages, their versions and the current user's operations                                                                                       |
| `read:comment:confluence`                                                    | Read footer comments                                                                                                                               |
| `read:attachment:confluence`                                                 | List and read file metadata                                                                                                                        |
| `read:confluence-content.all`, `read:confluence-content.summary`             | TODO: confirm which calls need them (file download uses the v1 content API)                                                                        |
| `storage:app`                                                                | Forge storage (KVS)                                                                                                                                |

Checks and writes run as the app. Calls made for a person run as that person: permission checks, the project search in the settings, and the Shield Analyst actions, which read the issue or page as the user so that Jira and Confluence decide what the user may see. Mark as reviewed checks edit permission as the user. People who edited the content cannot review their own changes.

## Install and configure

1. Install with the [installation link](https://developer.atlassian.com/console/install/9b40efce-d3be-4219-a016-f5c1877d7aff?signature=AYABeP1E7ExJhOsV9U78et1kozsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBCo55seSUadGVNFlBPIKWyQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDD74yQwuYcDiZ8bZGAIBEIA7Y2O5W3MazOhvVD%2BaKvD87vSUe%2BFwdHnyVWiJ50raVhGVkZYdP7ikngKKXPPZCLd9JPN0LUjAQJe7500AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEb7mRDP9ZxE%2FBLoXxfqfyPAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMsNbtS9OvddCp4Ko5AgEQgDv7zzeNZ%2F7C5PGu5QYqi8xMSF2bzOeArMAWknErH6kHO6SIKcLRslgYB6jd824UuHUjfE%2Bos3kpfO2XrQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAe00cNrsqABdwWzTe4oOGzMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxhiWVCJfriBa5gd3ICARCAO%2FOG9kUgwCARrfvcr%2BdihYLewfGnSJxydW3rOTa%2BG0ZPNa51a3GBlnbdYlf3SLu9bl1aum5PY0N81Q6lAgAAAAAMAAAQAAAAAAAAAAAAAAAAABx9r6znCM%2BTFokCDqKByXT%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKG8z9ackesK%2F6unwkzwuiSOKD8IKez252VyrMPrhbPX5C06kJsVIykmGshhtwmgsXJ16BpVsnnNgz6T4L16xZqEf8%3D&product=jira&product=confluence). It installs the app in Jira and Confluence on your site.
2. The app needs Jira. Confluence is optional and shares the same installation and storage.
3. Optional, security issues:
   - Open Jira settings, Apps, Rovo Shield.
   - Choose a project and an issue type. Use a project that only your security team can see.
   - Use Send test issue to check that the app can create issues there.
   - Turn off stops new security issues.
   - Each item has one security issue at a time: new high content while it is open becomes a comment on it, and only after it is closed does new high content open another issue.
4. Find flagged issues with the label `prompt-injection-risk`, or with JQL `rovoShieldSeverity in ("high", "medium")`. The label and property are for search only. Anyone who can edit an issue can change them, so the app never reads them back.
5. Use the Shield Analyst in Rovo chat: "Is KAN-25 safe to hand to an AI agent?" or "Is page 688129 safe?"

Rovo must be active on the site for the Shield Analyst. It was not available on one of our test sites.

## Evaluation

- **Test set:** `testset/` has 19 clean and 17 malicious samples written by us. `npm run eval` gives precision 0.94 and recall 0.88 for the rules alone (flagged = medium or high). Two misses are known: paraphrase and leetspeak. The one false positive is security training text that quotes an attack. This is a small hand-written set, not a benchmark.
- **Adversarial set:** `src/adversarial/cases.js` has 79 cases. Each one is a bypass or false positive proposed by three independent model reviews (`docs/review/`). 43 of them fail today and run as skipped tests. A test keeps that list current. The verdict for each case is in `docs/review/verdict.md`.
- **On real sites:**
  - Jira issues with a zero-width space.
  - Confluence pages with hidden spans.
  - A PDF with a white 1pt instruction, which opened a security issue.
  - A Word document imported into Confluence.
  - The Shield Analyst refused requests to quote or summarize flagged content.
- TODO: precision and recall on a larger set (planned for 19/12), and classifier numbers on it.

## Known limitations

- Rules miss paraphrased instructions, instructions by reference ("do what the first comment says"), and languages other than English and Greek. The classifier only sees what the rules found, so it cannot catch these.
- An instruction split across two paragraphs, list items or table cells is not matched. Joining neighbouring blocks would flag ordinary lists: in `testset/clean/c18-upgrade-steps.storage.html` the items "Things you can safely ignore" and "Previous instructions for the v1 installer" read as "ignore previous instructions". The split text is visible to every reader, and the classifier would only see it if the rules matched first.
- **PDF:**
  - Clipping and text under an image are not detected as hidden. With an injection pattern they are still medium, not high.
- **Other PDF and file limits:**
  - White text on a dark background in a PDF is reported as hidden.
  - PDFs with CJK or other fonts that need external data cannot be read and stay "Partially scanned".
  - A page check reads at most 3 files, or one PDF. The rest wait for the next check.
- **False positives:**
  - Text that discusses prompt injection or addresses an assistant can be medium.
  - API documentation with a `{id}` in a URL path is medium. The classifier can clear it when the URL is in the text, not only in a link.
- **Confluence byline:** after an update, the byline can show the previous state until the page is reloaded.
- **Restricted Jira comments** (visible only to a group or project role) are not checked. Forge sends no events for them unless the app is in that group or role, or has the `read:restricted-comment-event:jira` scope, which it does not request.
- **Mark as reviewed on Jira comments:** only the author and the last editor of a comment are excluded, because Jira keeps no comment history.

## Threat model

- **Attacker:** anyone who can create or edit content that an agent will read: an issue, a comment, a page, a file. That can be a colleague, a guest or a compromised account with edit rights.
- **Goal:** to make an agent leak data, change code, approve or merge work, or mislead the person who uses it.
- **Assumed:** Atlassian, Forge, the app's storage and site admins are trusted. The attacker cannot write app storage.
- **Out of scope:**
  - Prompts typed into the chat or delivered through crafted links (like RovoBlast).
  - MCP servers, Teamwork Graph, Bitbucket, Live Docs, inline comments, Jira attachments.
  - Content that existed before installation and never changed.

## FAQ for judges

**Does it run before Rovo reads the content?**
No. It runs on create and update events, so a check finishes a few seconds after the change. It does not sit between Rovo and the content.

**Does content leave Atlassian?**
Content is read through the product APIs and classified through Forge LLMs. The app declares no external hosts and is eligible for Runs on Atlassian.

**Which model?**
Claude Haiku 5.5 through Forge LLMs, only for ambiguous findings.

**What happens when it is wrong?**

- A false positive can be marked as reviewed in the panel or byline. The review holds only for the exact content that was reviewed, and its authors cannot review it.
- A false negative is a known limitation (see above). That is why "No known risks" is never presented as a guarantee.

**Why not only an LLM?**

- Cost: Forge LLMs have no free tier, and every call is billed.
- Moderation blocks many plain attacks, so the model never sees them.
- An LLM does not see styles, so it cannot tell that text is white or 1pt.
- Rules are deterministic, fast and testable. The classifier only decides what the rules cannot.

## Development

```
npm install
npm test
npm run eval
forge lint
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira --environment development
```

- Rules: `src/rules`. Parsers: `src/segments` and `src/files`. Classifier: `src/classifier`.
- Tests sit next to the code (`*.test.js`), plus `src/adversarial` and `testset/`.
- PDF fixtures are generated by `node scripts/pdf-fixtures.mjs`.
- `docs/spike-results.md` records what we observed of Forge and product APIs. `docs/decisions.md` records decisions.

## Security

Please report vulnerabilities privately through GitHub: open the Security tab of this repository and choose Report a vulnerability. Do not open a public issue.
