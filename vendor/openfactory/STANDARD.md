# The OpenFactory standard

Version 1. The standard of the [software factory](factories/software), the first of the [AI factories](README.md#what-an-ai-factory-is): a project in which any coding agent can find work, build it, check it and ship it, and people
decide what matters.

There are nine rows under four stations. Each says what the project has, and how to tell. A row **passes** when its test
passes, **fails** when something is missing or broken, and is **asked** when the answer lives outside the repo, like a
schedule in someone's account. A row says what must be true, never how, so your
tools, your process and your own rules go on top. No row names an agent: [one file per agent](agents/) says how that agent does it.

`npx github:AgentlyLabs/openfactory` tests exactly these rows. It shows the file behind every pass, so you can judge the evidence yourself.

## Find

### upkeep: Upkeep runs on a schedule and finds its own work
At least one job wakes an agent on a schedule to look for work: flaky tests, dead code, old docs, slow checks.

**Test:** a scheduled CI job starts an agent. A schedule kept elsewhere is asked for.

### tools: The agent sees what the team sees
When something breaks, the agent can read the errors, the data and the discussion, not only the code.

**Test:** the repo connects at least one tool for an agent, and no key it can recognise is written in the file. Tools connected in a
person's account are asked for.

## Build

### principles: Product, design and security principles are in the repo
Who it is for and what it won't do, how it should look and behave, what needs protecting. An agent can't guess these.

**Test:** each of the three has a page, or a heading in the instructions. When a topic doesn't apply, a line that says so
under its heading is enough. An empty heading is not.

### instructions: The instructions are true, and give goals
One `AGENTS.md` that every agent reads. It holds what the code can't show: commands, traps, decisions and the result
wanted, not the steps.

**Test:** the file exists, every agent the project uses reads it, and the imports, settings and npm, pnpm, yarn, bun, make and just
commands it names are real. Run any other command it names yourself.

### safety: Safe actions run without a click, risky ones stop
An agent that asks about everything gets a tired yes to anything.

**Test:** the repo says what must stop, in an agent's own rules or under a heading like "Ask first" in the instructions, and
no setting there is one the agent ignores. A setup file or permission rule that is gone since the last commit fails too, until a person
commits that.

### fresh-copy: A fresh copy installs and passes
Then work can run in the cloud with the laptop closed.

**Test:** the project is in git with a remote, its Node packages are locked, and CI runs the tests from a clean checkout.

## Check

### self-check: The agent can test its own work from end to end
Best as one command that runs the tests, starts the real thing, uses it and holds the rules that must never be wrong.

**Test:** there are tests, and a heading like "Check your work" in the instructions, or a skill or command called verify, tells an agent
how to run the project and see that a change works. The audit can't see whether that check really uses the program, and says so.

### second-review: A second agent reviews every change
The one that wrote it is the worst judge of it.

**Test:** CI, the instructions, an agent's review rules or the project's [factory](docs/factory.md) ask for a review by a second agent, and no
workflow in that factory has a way around it, unless an agent in CI reviews every change. One switched on elsewhere can be answered for.

## Ship

### merge: An agent follows a change to the end, and people's rules decide the merge
The agent handles failed checks and comments. Who may merge what is written down.

**Test:** the instructions say what the agent does until a change is through, and the repo says who decides the merge.

## Answering for what the repo can't show

A row that is asked, missing for a good reason or done elsewhere is answered in `.openfactory.json`. The report shows such an answer
as said by the team, with its day, apart from what the audit found itself. It counts for 180 days: then someone looks again.

```json
{
  "answers": {
    "upkeep": { "yes": "Weekly flaky test task, in the owner's scheduled tasks", "on": "2026-12-24" },
    "tools": { "skip": "A library with nothing running, so no errors or data to see", "on": "2026-12-24" }
  }
}
```

Write down only what someone looked at that day. If the answer is "partly", leave the row open. A broken thing stays broken: an
answer can't hide it.

## Expecting more than the standard

A team can hold itself to rules of its own. Each becomes a row of the check: the file must be there, and must hold the words.

```json
{
  "expects": {
    "claimed-first": {
      "station": "build", "title": "Work is claimed before it is edited", "why": "Two agents change the same file.",
      "file": ".claude/settings.json", "says": "edit-guard.mjs"
    }
  }
}
```

`says` can be left out, or be a list. It shows that the rule is still written down or wired in, not that everyone keeps to it: that is what
your own numbers in `watch` are for.

## Not scored

Some of it is habit, and no file can prove it: let one lead agent run a big job, give goals with a number in them, ask for an
explanation when you're lost, and ask for more than you think it can do. The setup ends with a first job that tries these.

## Where it comes from

The ideas are [Boris Cherny's](https://x.com/bcherny/status/2135821781680509089), from twelve tips on how he builds with
Claude Code. The translation to any agent and any model is ours. It is unofficial: neither he nor Anthropic wrote,
reviewed or endorsed it.
