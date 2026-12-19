# Privacy

Last updated: 19 December 2026

Rovo Shield is a Forge app. It runs on Atlassian's infrastructure and makes no calls outside Atlassian. It has no analytics or tracking.

## What it reads

- Jira: summaries, descriptions and comments of issues, when they are created or changed.
- Confluence: pages, footer comments, and text and PDF attachments, when they are created or changed.
- When someone clicks "Mark as reviewed": the authors and editors of the content, to check that the reviewer did not write it. This list is not stored.

Text with an ambiguous finding is sent to Claude on Forge LLMs, Atlassian's hosted model service. The Forge LLM docs we read do not state a retention policy. Atlassian's AI trust page (https://www.atlassian.com/trust/ai) says its LLM providers work under zero data retention for Atlassian AI features; it does not name Forge LLMs.

## What it stores

In Forge storage, separately for each installation:

| Data                                                                                                        | Kept                                      |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Findings: kind, severity, place, short excerpts and URLs (up to 200 characters each), a hash of the content | Until replaced by a newer check           |
| Reviews: Atlassian account ID of the reviewer, time, content hash                                           | Until replaced by a newer review          |
| Classifier verdicts, with an excerpt (up to 300 characters) and a short explanation                         | 30 days, or 1 day if the call was blocked |
| Settings, the last status of flagged issues, and the IDs and content hashes of security issues              | Until changed                             |
| Daily counters and locks                                                                                    | Up to 2 days                              |

Full documents are not stored, but a short text can fit inside an excerpt.

Deleting a Jira comment deletes its findings and review. Deleting an issue, page, Confluence comment or attachment does not: those records stay until the app is uninstalled. Atlassian's docs say Forge storage is retained for 28 days after uninstall.

To remove all stored data, uninstall the app.

## What it writes to your site

- Jira issues with a medium or high finding get a label and a property with the severity, counts and review state.
- If you turn on security issues, the app creates them in the project you choose. They hold the issue key or page ID, a link and the kinds of findings, never the flagged text.

These stay in Jira after uninstall.

## Who can see it

- People who can open the issue see its findings and excerpts in the panel. The Confluence byline and the Shield Analyst agent show no excerpts.
- The developer can see the app's logs, unless your site does not share them. Logs hold IDs, kinds of findings, severities and error messages, not the text of findings. Atlassian keeps them for 30 days.

## Contact

Open an issue on this repository for privacy questions. Do not include personal or confidential data. Report vulnerabilities as described in the [README](README.md#security).
