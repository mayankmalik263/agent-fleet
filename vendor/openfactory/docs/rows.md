# The nine rows, with examples

For each row: why it is there, what a failing project looks like, and a small example that passes. The lines under **Fails** are what `openfactory` prints for that row.
**The tests run these examples** ([test/docs.test.mjs](../test/docs.test.mjs)): with a `package.json`, one test file, a `CLAUDE.md` that holds `@AGENTS.md` and a git
remote, the passing ones together make a project that meets the standard.

| Find | Build | Check | Ship |
|---|---|---|---|
| [upkeep](#upkeep) | [principles](#principles) | [self-check](#self-check) | [merge](#merge) |
| [tools](#tools) | [instructions](#instructions) | [second-review](#second-review) | |
| | [safety](#safety) | | |
| | [fresh-copy](#fresh-copy) | | |

---

# Find

## upkeep

**Upkeep runs on a schedule and finds its own work.** Tests get flaky, docs go stale and dead code piles up while nobody looks. A job that wakes an agent
finds the work itself.

**Fails**
```text
? No scheduled job in the repo starts an agent. Schedules in a person's account don't show here.
```

**Passes:** a scheduled job in CI that starts an agent, or an answer that says where the schedule is. An empty "yes" doesn't do.

```json
{ "answers": { "upkeep": { "yes": "Weekly flaky test task, in the owner's scheduled tasks", "on": "2026-12-24" } } }
```

## tools

**The agent sees what the team sees.** An agent that can read only the code guesses at what users ran into. With the errors and the data it can look.

**Fails**
```text
? No tool is connected in the repo. Ones connected in a person's account don't show here.
```

**Passes:** a shared connection, with a variable where the key would be. A key it recognises in the file fails the row, one it only suspects gives a warning, and neither is
printed.

```json
{ "mcpServers": { "errors": { "type": "http", "url": "https://errors.example.com/mcp", "headers": { "Authorization": "Bearer ${ERRORS_TOKEN}" } } } }
```

---

# Build

## principles

**Product, design and security principles are in the repo.** Code shows what was built, not for whom, or what must never happen. Without that an agent
builds the likely thing.

**Fails**
```text
+ No page or heading for: product, design, security. A heading with that word in AGENTS.md, and what holds under it, is enough.
```

**Passes**
```markdown
## Product
For people who keep notes at a terminal. It never syncs by itself.

## Design
One command per action, plain text out, one note per line.

## Security
Notes are the user's own data: never lose them, never send them anywhere.
```

## instructions

**The instructions are true, and give goals.** An agent believes what it reads. One dead command costs it minutes in every session, and nobody sees it
happen.

**Fails**
```text
✗ CLAUDE.md:3  Says to run "npm run lint", but no package.json script is called "lint".
✗ AGENTS.md  Claude Code reads CLAUDE.md and never sees AGENTS.md. Add a line with @AGENTS.md to CLAUDE.md.
! CLAUDE.md:4  Names src/storage.js, which isn't in the repo.
```

**Passes:** one `AGENTS.md` that holds what the code can't show, in which every command is real.

```markdown
## Commands
- `npm test`: runs all the tests
```

## safety

**Safe actions run without a click, risky ones stop.** Who gets asked about everything soon says yes to everything. So let the safe things run, and name the
few that must stop.

**Fails**
```text
✗ .claude/settings.json:1  permissions.defaultMode "auto" has no effect in a project file. Claude Code takes it only from ~/.claude/settings.json.
✗ .claude/settings.json:1  The PostToolUse hook runs .claude/hooks/format.sh, which doesn't exist.
```

**Passes**
```markdown
## Ask first
- Changing the format of the notes file
- Pushing, merging or publishing
```

A setup file that was in the last commit and is gone now fails this row too, and so does a lost permission rule of Claude Code or Codex, until a person commits that.

## fresh-copy

**A fresh copy installs and passes.** "Works on my machine" also stops agents: they work in the cloud and in new checkouts, where nobody remembers the
missing step.

**Fails**
```text
+ No CI, so nothing proves that a fresh copy works.
```

**Passes:** git with a remote, a lockfile when there are Node packages, and CI that runs the tests.

```yaml
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
      - run: npm test
```

---

# Check

## self-check

**The agent can test its own work from end to end.** This row carries the others. An agent that can start the real thing and use it finds its own mistakes; one
that can't hands them to you.

**Fails**
```text
✗ CLAUDE.md:5  Says to "skip the failing test". A check an agent may switch off proves nothing.
```

**Passes**
```markdown
## Check your work
`npm test` runs the real command line with a temporary notes file. Working means every test passes.
When it fails, fix the cause. Never skip or loosen a test.
```

> [!NOTE]
> **This is where the audit stops and the setup goes on.** A file can show that a check is named, not that it is any good. So the setup breaks each rule of the
> program in a temporary copy and looks whether the check fails there.

## second-review

**A second agent reviews every change.** The one that wrote it already believes in it. A fresh session with only the change in front of it doesn't.

**Fails**
```text
+ The audit found no line that asks a second agent for a review. One in AGENTS.md is enough, like "A second agent reviews each change".
```

**Passes**
```markdown
## Changes
- A second agent, in a fresh session, reviews every change. Most worth catching: lost notes, a changed file format, a weakened test.
```

---

# Ship

## merge

**An agent follows a change to the end, and people's rules decide the merge.** A pull request with a red check is not done. The agent stays on it. Who
may merge is not its decision, so it is written down.

**Fails**
```text
+ The audit found no line on what the agent does after it opens a change. One in AGENTS.md is enough, like "After you open a pull request, fix failed checks and answer comments until it is merged".
+ The audit found no line on who decides the merge. One in AGENTS.md is enough, like "The owner decides every merge".
```

**Passes**
```markdown
- After you open a pull request, read failed checks and comments, fix the cause, and go on until it is through.
- The owner decides every merge.
```
