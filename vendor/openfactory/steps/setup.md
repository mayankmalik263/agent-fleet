# Set up a project

For the coding agent doing the setup. The goal: this project meets [the standard](../STANDARD.md), so an agent can **find**
work in it, **build** it, **check** it and **ship** it. If the person asked only for an audit, do steps 1 and 2,
report the verdicts, and change nothing.

`openfactory` below means `npx --yes github:AgentlyLabs/openfactory#v1.33.0`. `openfactory guide <name>` prints any other file named here.

**The building blocks come first, and the command puts them in place:** `openfactory setup` makes `AGENTS.md`, the file that points Claude Code to
it, `factory/` with a page for each role and each workflow (`openfactory guide factory` explains them), a file for each role in `.claude/agents/`,
`.gitignore` and a CI job that runs the tests. A project with instructions of its own keeps them, and gets the last two where none is, and the
roles where it has none: there your part is to repair and to add what is missing, and to make `factory/roles/` agree with its own rules and
point to it from its guide in one line. Did you come here through `openfactory guide`? Then run `openfactory
setup` now, or `openfactory setup --plan` when the person asked to see a plan first. **Your part is to make them fit this project:** fill
every line in angle brackets in `AGENTS.md`, build the check, and prove it.

**Ask nothing.** The message that brought you here is the go for the whole setup. The person sees one message from you, at the end. What
they want to build is a talk for afterwards, with you or whichever agent leads the work. Only when they asked to see a plan first: show
the files you would add or change, and wait.

## Done means

- Every row that this project can meet today **passes** in the last audit. Any other has the reason and the next step in your report.
- **One command checks the project,** and it uses the real program, not only its parts. You saw it pass. Then you broke the **program** in
  a temporary copy, once for each rule the check holds, and each time the test for that rule failed. No program yet? Then the
  first job brings this.

**Your first message to the person is the finished report.** Nobody is there to answer in between, and in many agents a message without a
next command ends the turn: "I haven't made changes yet" leaves them with nothing. Steps still to do? Do the next one.

**One blocked step stops only itself.** Call a step blocked only after you tried it and read the error: a typing mistake is
yours to fix, and "this may not be allowed" is not a refusal. When it really is refused, don't look for a way around it and don't
put the file somewhere else. List it as waiting, with the exact text or command for the person, and finish all the other steps.
That goes for a check too: if one can't run here, say "not checked" and still write the files.

## Rules

- **What you don't know, you don't ask and don't make up.** Take it from the code, the docs and the history, and mark what you
  concluded as *(guess)*. What nothing shows stays open, under "Waiting on you" in your report.
- **Every claim has evidence:** a file and line, or a command you ran and what it printed. If you couldn't check something,
  say "not checked". Never guess a command, a path or a number.
- **Everything can be undone.** Commit nothing, so `git diff` shows all you did. A file that `git status` shows as changed or new before you
  start isn't safe that way: before you touch it, copy it to a folder under `$TMPDIR` or `/tmp`, and name the copy in your report. All other
  files need no copy.
- **Keep what works.** A setup that differs from this one is not a gap. Never delete or replace a file: add to it, and take
  out only the lines that are broken. A rule that still works stays, like a command the person already allowed. The audit fails when
  one is gone: put back what you took out yourself, report one that was gone before you came, and never commit to make that pass.
- **Set up the project, not the product.** Never change the app's code or its tests. The check may need new files of its own.
  List the bugs you come across.
- **These wait for the person's own yes,** so do none of them and list each with its exact step: an account or a repo online,
  schedules, connected tools, settings in their home folder, a rule that lets more run without a click, anything that costs money.
- **Never print a secret** or put one in a file.
- **Fit the size.** A small project may need two files. Every file you add is one more to keep true.

## 1. Audit

Run `openfactory` in the project's top folder. The setup command said where it kept the result from before, for step 4.

It reads the repo and runs none of its code. Without Node 18 or newer, test each row of the standard by reading.

`facts.start` says which of three starting points it found:

| Found | What it means | What you do |
|---|---|---|
| `setup` | A setup exists | All the steps below. Fix what is broken before adding anything. |
| `code` | Code, but no agent setup | The same steps, for a whole first setup, sized to the project. |
| `empty` | An empty folder | Read `openfactory guide new` instead of the steps below. |

The script finds facts. You judge them:

1. **Confirm each ✗, + and ! yourself.** Look in hidden folders like `.claude/` too: many search tools skip them. Drop what is
   wrong here, and say so. Look at the evidence of the rows that pass too: a matching word is not always the real thing.
2. **Prove the check works, in a temporary copy of the project.** Leave `.env` files and other credentials out of the copy. Before you run
   anything, read what the tests and the program connect to and where they save: a home folder, a database or a server is still the real
   one, also from a copy. Then run the project's own tests, start the project the way its docs say, and use one main flow. Installing the project's own packages in the copy is fine. What needs
   a paid service or real data, you don't run: write "not checked". Stop what you started. **If no single command starts the program and uses it, the verdict for
   `self-check` is Fix,** even though the audit passes that row: it can't see this.
3. **Read the instructions** for what a script can't see: rules that contradict each other, recipes that spell out steps an
   agent can work out, a rule the code clearly doesn't follow.
4. **Settle the `?` rows from what is there.** One that names a file is yours to read. Which tools are connected and which schedules run
   may stand in the docs or the history. Nothing says? Then the row stays open, and the person answers it in their own time: put
   the exact lines for `.openfactory.json` in your report (`openfactory guide standard` shows how). Never answer for them.

## 2. Decide

Give each of the nine rows a verdict, for yourself: **Keep**, **Fix** (there, but broken or out of date), **Add** (missing, and worth it
here) or **Leave** (not worth it here, with the reason). Then name the files you will add or change, and the rules the check will hold:
the three to five that would hurt most if they were wrong, from the docs or the code.

## 3. Build

A working check comes first, because everything after it depends on it. Then true instructions, then the rest.

Read `openfactory guide build`, only for the rows you are changing, and the guide for the agent they use: `claude-code`,
`codex`, `grok-build`, `gemini-cli` or `opencode`. Add an agent's own files only for agents this project uses. If the
project's agent has no guide, use its current docs, and say so.

**The message asks for roles, steps or rules of their own?** Then build those too: `openfactory guide factory` says how each is written. An
AI is chosen when a role is started, so write who runs what in the guide file, and put the start commands in your report. For commands to
refuse, write the rule's page and run `openfactory rules --write`. Its own output says where a rule holds and what the person has to allow:
pass that on.

## 4. Prove it

1. Run the project's check command from start to finish. Then break its rules in a temporary copy of the project:
   - Install and build again in the copy, since a copied environment or build can still run the original's code. See the check pass there
     first. Give the copy's full path in every command that changes something, so a slip can't reach the project.
   - One rule at a time, change the line of the **program** that holds it, so that the program still runs but gets the rule wrong, like `<`
     to `<=`. Run the check, see the test for that rule fail, and put the line back. A changed test proves nothing, and neither does a
     crash, a missing package or a refused port.
   - The check still passes? Then no test holds that rule, or a second line holds it too. Break that line as well, or add a test to your
     own file. The project's existing tests stay as they are.
   - The program already breaks a rule before you touch it? Change neither: keep that
     test out of the command, list the bug under "Waiting on you", and make it the first job.
   - The command takes more than a few minutes? Run only the part that holds the rule, and say so.

2. Run the audit against the first result:

   ```bash
   openfactory --compare <the file the setup command named>
   ```

   No saved result? Then run it without `--compare`. That never holds up the rest.

## 5. Report

Look at the files (`git status`) first, so you report what is really there. Then one message. Start with one sentence on what held this
project back most, and what is different now. Then this, every line filled in. Write "not checked" and why where that is the truth:

   ```
   Before and after: <both scores from the audit>
   Added or changed: <each file, with a few words on why>
   The check passes: <the one command, and what it printed>
   It uses the program by: <how it starts it, and what it does there>
   The check fails when a rule is broken: <one line for each rule: the rule | the file and line you broke in the copy | what the check printed>
   Bugs I found and left alone: <at most three, with file and line>
   Who merges: the agent, once the check is green and a second agent finds nothing open. You decide the risky ones. One line in AGENTS.md changes that
   Waiting on you: <each open thing, with the exact text or command. None of it stops the work>
   Start each role with: <only if they asked who runs what: `openfactory start <role> --with <worker>`, one for each. It works once the new files are committed>
   Not checked: <what you did not try>
   A first job, if you want one: <one sentence>
   ```

   That first job gives the result wanted, not the steps, with a number in it where one fits, and is bigger than they would
   normally ask for. If you found a bug worth fixing, make it that.

End with: **"Tell me what you want to build or fix next. From then on, `openfactory lead` opens a chat with the one who leads."** Say too that the new files have to be committed before that, and write
the command out, as above, where `openfactory` isn't installed. Don't start on the first job yourself: it changes their program, and that is
theirs to begin.
