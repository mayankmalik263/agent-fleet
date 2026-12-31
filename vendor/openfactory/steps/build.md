# Building each row

Read only the rows you are changing. How your agent does each is in its own guide.

## A first setup, whole

`openfactory setup` made one `AGENTS.md` that can hold six rows. Fill every line in angle brackets from the project and leave none. Keep the
headings, since people and the audit look for them. "How we work" and "Ask first" hold as they are: add this project's own examples, and change
a line only where the project already works another way.

The other rows are a CI job that runs the tests (`fresh-copy`), and `upkeep` and `tools`, which a person can answer:

```json
{
  "answers": {
    "upkeep": { "skip": "<their reason>", "on": "<today, like 2026-12-24>" },
    "tools": { "skip": "<their reason>", "on": "<today>" }
  }
}
```

That goes in `.openfactory.json` in the top folder. Use `yes` instead of `skip` for something that really runs elsewhere, and say
where.

Only the person's own words, or a place in the project that says it, make an answer. The docs and history may name schedules and tools. Point to the place
that already lists them and give facts with a date ("it opened a change on 20 December"). Never write "the only one" or "is
switched on": nobody updates that line when it stops being true.

## upkeep

Only after the check passes in a fresh copy, and only once the person said yes to it. In a setup, put it under "Waiting on you": **one** job, picked
from what the audit found:

| Job | Prompt |
|---|---|
| Flaky tests | Find our flaky tests from recent CI runs and fix the root causes. Never skip or delete a test. |
| Dead code | Find code nothing uses, prove it is unused, and remove it. |
| Old docs | Compare the docs and AGENTS.md with what changed this week, and fix what is no longer true. |
| Slow checks | Find the slowest part of CI and make it faster without running fewer checks. |
| Crashes | Try unusual inputs on the main flows, and fix what breaks. |

End each with: *Check your work the way AGENTS.md says. Open one pull request with what you found, what you changed and how
you checked it. If nothing needs doing, change nothing.*

It runs on the person's own plan and under their name. Say so, and get a yes to this exact job.

## tools

Where are the answers when something breaks: errors, logs, data, chat, documents? Name one or two worth connecting, read-only where the
tool allows it, under "Waiting on you". A shared connection goes in the repo with a variable in place of any key. Something that runs nowhere, like a
library, needs none: say what shows that, and give them the `skip` from above.

## principles

Three short pages, or three headings in `AGENTS.md` for a small project, only where nothing says it yet:

- **Product:** who it is for, what it must do well, what it won't do.
- **Design:** how it should look, read and behave. For a library, that is its interface.
- **Security:** what needs protecting, from whom, and which risks are accepted. Say what is *not* a concern too.

Draft from the README and the code, and mark every guess *(guess)*. Name those lines in your report, so the person can correct them. Say in `AGENTS.md`
when to read each page: a page no agent is told about may as well not exist.

## instructions

- Fix what is false before adding anything. When something points to a file that isn't there, remove the pointer unless you know
  what the file should do. Never add an empty file so the audit passes, and never delete a settings file
  because some of its lines are wrong. A wrong command costs more than a missing one.
- What every agent needs goes in `AGENTS.md`. An agent that reads another file imports it, for example a `CLAUDE.md` with the
  one line `@AGENTS.md`. When a project already keeps everything in `CLAUDE.md`, leave it there.
- It holds what the code can't show: commands, traps, decisions. Leave out folder listings and dependency lists. Aim for under
  200 lines, and put what one part of the code needs next to that part.
- Turn recipes into the result wanted: "Find the cause, fix it, add a test that failed before".
- Add this line, so the setup stays true:

> When a person corrects you, a review finds a real problem, or a check fails for a reason you should have known, add the
> missing fact to the file it belongs in, in the same pull request.

## safety

Two lists. **Goes without asking:** reading, tests, builds, edits inside the project. **Ask first:** deleting data, sending
messages, spending money, touching production, changing who has access. Write the second as an "Ask first" heading in
`AGENTS.md`, with this project's own examples, and put what must never happen in the agent's own rules, which can refuse.
Test each such rule by causing it. Never suggest turning permissions off. A rule that lets
more run without a click is theirs to add: give them the text.

## fresh-copy

Clone the project to a temporary folder, follow the README and run the check. What was missing is the work: a setup step, a
variable, a file that is only on one machine. Add the lockfile if there is none (the commit is theirs), and have CI run the tests.

The CI job for a first setup runs the one check command and nothing else. To keep the standard in CI too, name
`openfactory check` in your report as its own job, once every row passes: before that it fails on every change. The file to copy is
https://github.com/AgentlyLabs/openfactory/blob/v1.33.0/templates/openfactory.yml. The badge is that job's own, so it is only
green when the check is:

```markdown
[![OpenFactory](https://github.com/<owner>/<repo>/actions/workflows/openfactory.yml/badge.svg)](https://github.com/AgentlyLabs/openfactory)
```

## self-check

An agent must be able to tell by itself whether a change works, in the real thing. Add this to `AGENTS.md`, or to a page or
skill it names when it is long:

```markdown
## Check your work
`<the one command>` checks everything. It runs the tests, starts the real program with throwaway data, uses it and stops it. Working
means: <what it prints>.

- What you add or fix gets its own step in that check, through the running program. For a file it makes: open the file and read it back.
- It holds these rules: <each rule that must never be wrong>.

When it fails, fix the cause and run it again. Never skip, delete or loosen a check to make it pass.
```

**One command, because an agent runs a command far more reliably than it follows a list.** So using the program belongs inside it, as a
test or a small script that:

1. starts the real program the way a person does, on a free port, with its data in a new temporary folder;
2. waits until it answers, uses the main flow, and sees what comes back, one thing that must be refused included;
3. stops what it started, also when a step failed.

No server? Then there is no port, no waiting and no stopping: run the built command, or call the library from a script, and change the words
above to match.

**Never the real data.** If the program can't be told where its data goes, read where it saves. Beside its own code: run a copy. In a
home folder, a database or a service: give it a temporary `HOME` or a test address, and never load the project's real `.env`. If that
can't be done, don't run it: write "not checked" and tell the person.

Use the command people already type, like `npm test`, when it can hold this. In a project that has tests already, add a new file, and leave the
existing ones as they are.

**Each rule that must never be wrong gets a test that goes through the program's own code or the running program,** at its edge: the
last case that is allowed and the first that isn't. A test that compares two values of its own never touches the program and can't fail.

What using it means:

| Project | See it work with |
|---|---|
| Web app, pages made on the server | Requests for the page and what its form sends |
| Web app, pages made by JavaScript | The project's own browser tests, or a browser a script drives. Without one, requests to its API, and "not checked" for the page |
| API or service | Requests to a local copy, including one that must be refused |
| Command line tool | The built command on a small sample: the output and the exit code |
| Library | A short script that uses it the way a user would |
| Mobile app | The simulator, with a screenshot |
| Data or machine learning | The pipeline on a small fixed sample, with the expected numbers |

## second-review

Say in `AGENTS.md` that a second agent, in a fresh session that didn't write the change, reviews it before it merges, a small fix
included. Say too how the last message ends, so a missing review is seen: "Reviewed by: ..." or "Not reviewed". Use your
agent's own review when it has one. Add three to six things most worth catching in this project, and what not to report.

## merge

Two or three lines in `AGENTS.md`:

- What the agent does after it opens a change: read failed checks and comments, fix the cause, and go on until it is through.
- Who decides the merge. The agent does, once one check uses the real program and is green, and a second agent finds nothing open. A person
  decides what stands under "Ask first", and everything as long as there is no such check. Say this in your report: it is theirs to change.

A server-side rule, like required reviews on the main branch, holds even when an agent forgets. The person switches it on.
