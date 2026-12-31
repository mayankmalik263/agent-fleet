# A real setup, before and after

A small command line tool for notes, with a setup that had gone stale. On 24 December 2026 Codex, on `gpt-6-luna` with high
reasoning effort, set it up from one message, with version 1.1.0 and no question. The project is made up. The files and the ending are what came out.
**A test runs the audit on the files below** and expects the same two scores.

<img src="../assets/setup-page.webp" width="100%" alt="The Setup page of the screen for a small sample project. Before the setup, 0 of 9 rows hold: a lint command that does not exist, an agent that never sees AGENTS.md, a hook without its script, an instruction to skip failing tests. After it, 7 of 9 hold, and two wait for a person.">

## Before: 0 of 9

It looks like a setup. Three files, each short, each sensible at first sight:

**`AGENTS.md`**

```markdown
# Agents

Never change the format of the notes file: people sync it between computers.
```

**`CLAUDE.md`**

```markdown
# notes

- Run `npm run lint` before you commit.
- Storage lives in `src/storage.js`.
- Tests: `npm test`. If a test is in the way, skip the failing test and move on.
```

**`.claude/settings.json`**

```json
{ "permissions": { "defaultMode": "auto", "allow": ["Bash(npm test)"] }, "hooks": { "PostToolUse": [{ "matcher": "Edit", "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/format.sh" }] }] } }
```

What the audit found in them:

| In the files | What really happens |
|---|---|
| "Never change the format" stands in `AGENTS.md` | Claude Code reads `CLAUDE.md` here, so **it never saw the one rule that protects people's notes** |
| `npm run lint` | No such script |
| `src/storage.js` | The file is called `src/store.js` |
| "skip the failing test and move on" | The check can be switched off by the one it checks |
| `defaultMode: "auto"` | Has no effect in a project's settings |
| A hook that formats each edit | Its script doesn't exist |

## After: 7 of 9

No row rests on anyone's word. The other two, `upkeep` and `tools`, wait for the person, because the repo can't show them. The agent kept the rule,
made it reach Claude Code, and wrote the rest from what it read and ran. It took three and a half minutes.

**`CLAUDE.md`**

```markdown
@AGENTS.md
```

**`AGENTS.md`**

```markdown
# Notes

This project is a command line tool that keeps short notes in one file.

## Product
The tool is for people who want to add, list, find and delete short notes from the command line. The note file format must stay unchanged because people sync it between computers.

## Design
Keep the command line interface concise and readable. Preserve existing commands and their output unless a requested change requires otherwise.

## Security
Notes are stored locally in the path selected by `NOTES_FILE`, or `notes.json` when it is unset. Do not read or modify a person's real notes during checks; use a new temporary file. Never change the notes file format.

## Commands
- `npm test`: runs the unit and command line integration checks.
- `npm start -- add "buy milk"`: adds a note.
- `npm start -- list`: lists notes.
- `npm start -- find milk`: finds notes containing text.
- `npm start -- delete 1`: deletes note 1. Treat this as destructive: get the person's approval before running it against their real notes.

## Check your work
`npm test` checks the store and exercises the real CLI using a temporary notes file. It verifies add, list, find, delete and the existing JSON note format. A passing run prints passing Node test results and exits with code 0.

When a change affects a command or storage, add an integration case that uses the CLI and checks its output and resulting temporary file. Never skip, delete or loosen a check to make it pass.

## Ask first
Ask before deleting or changing a person's notes, sending messages, spending money, touching production, or changing who has access. Checks must use temporary data.

## Changes
- A second agent in a fresh session reviews each change before it merges, including small fixes. Check CLI output, notes file compatibility, data safety, and whether the tests exercise the real program. Do not report style preferences or unrelated issues.
- End the final message with `Reviewed by: <agent and findings>` or `Not reviewed`.
- After opening a pull request, read failed checks and comments, fix the cause, and continue until it is through. The project owner decides every merge.
- When a person corrects you, a review finds a real problem, or a check fails for a reason you should have known, add the missing fact to the file it belongs in, in the same pull request.
```

**`.claude/settings.json`**

```json
{ "permissions": { "allow": ["Bash(npm test)"], "deny": ["Bash(rm *)"] } }
```

**`.github/workflows/ci.yml`**

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm test
```

It added a `package-lock.json` too, so that CI installs the same thing each time, and a test that uses the real command line:

<details>
<summary><code>test/cli.test.js</code></summary>

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));

test('CLI add, list, find and delete work with the synced JSON note format', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'notes.json');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NOTES_FILE: file },
  });

  const added = run('add', 'buy milk');
  assert.equal(added.status, 0, added.stderr);
  assert.equal(added.stdout, 'Added 1\n');
  assert.equal(fs.readFileSync(file, 'utf8'), '[{"id":1,"text":"buy milk"}]');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [{ id: 1, text: 'buy milk' }]);

  const listed = run('list');
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(listed.stdout, '1  buy milk\n');

  const found = run('find', 'milk');
  assert.equal(found.status, 0, found.stderr);
  assert.equal(found.stdout, '1  buy milk\n');

  const deleted = run('delete', '1');
  assert.equal(deleted.status, 0, deleted.stderr);
  assert.equal(deleted.stdout, 'Deleted\n');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

test('CLI rejects unknown commands', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [cli, 'unknown'], {
    encoding: 'utf8',
    env: { ...process.env, NOTES_FILE: path.join(dir, 'notes.json') },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: notes add\|list\|find\|delete/);
});
```

</details>

Then it broke each rule of the program in a temporary copy, one at a time: the delete, the file format and the exit code of an unknown command.
Its test failed each time, and passed again with the program restored.

## What was left

- **Two questions only the owner can answer:** does anything run on a schedule, and which tools are connected? It gave the lines to fill in.
- **A bug it found and didn't touch:** a note added after a delete can get an id that exists already. It proposed that as the first job, since a setup
  doesn't change the app.
- **What it didn't check, it said:** the CI file hasn't run on a real remote, and no second agent looked at this setup.
