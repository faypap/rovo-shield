# Rovo Shield

Forge app (Jira, Confluence, Rovo) that detects prompt injection in content AI agents read.
Runtime nodejs24.x. I run forge deploy, forge install and forge logs -n 50 myself.
Plan, decisions and model reviews are private notes outside the repo, in ../private-notes/.
API behaviour observed in the spike is in ../private-notes/spike-results.md: treat it as the source of truth for Forge and product APIs.

@AGENTS.md

## Rules

- Never put a whole path in a variable inside route from @forge/api. Build it from parts.
- Detection rules are pure functions with no Forge imports, tested with vitest.
- Classifier treats content as data: delimiters, JSON output, output validation, no tools, no egress.
- False positives matter: every rule needs clean and malicious test cases.

## Style

- Code like an experienced developer, not a tutorial. Few short comments, only the why.
- No em dashes, no emoji, no decorative section comments, no comments that restate code.
- Short natural names. ESLint + Prettier. Same for README and commit messages.
- Give me small, testable steps and exact commands. Write files directly; cat heredocs only for commands I run. No inline # comments in commands.

## Git

- Work directly on main, no feature branches.
- Commit and push only when I ask.

## Precedence

Where AGENTS.md conflicts with this file, this file wins (comments, who runs deploy/install).
