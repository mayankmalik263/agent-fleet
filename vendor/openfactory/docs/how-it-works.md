# How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/how-it-works-dark.webp">
  <img src="../assets/how-it-works-light.webp" width="100%" alt="The audit lists the files of your project with git, reads them as text, judges nine rows and reports. It never runs your code, never uses the network and never writes.">
</picture>

OpenFactory has two parts, and it matters which one does what:

| | The audit | The setup |
|---|---|---|
| **Who does it** | A small program, `openfactory` | Your own coding agent, following [the steps](../steps/setup.md) |
| **What it can know** | What stands in files: a command exists, a setting is ignored, a rule is gone | Whether it is any good: it runs the app, breaks a rule, asks you |
| **May it change things** | Never | Told to, only after your yes, and only the files it named |
| **Same input, same result** | Yes, on the same day and git state | No, it is an agent |

Keeping them apart is the main decision here. Facts come from a program that can be tested. Judgment comes from an agent that has to show what it saw.

## The audit

1. **List.** `git ls-files` gives the files, so ignored and generated ones are left out. A link that leads out of the project is never followed, and is named when it is a setup file.
2. **Read.** Files are read as text, up to 2 MB each. Known forms of keys are hidden before anything is printed.
3. **Judge.** Nine rows turn what was read into findings. Each has a level, a stable `id` and the file and line where there is one.
4. **Report.** Text for people and agents, JSON for programs, an exit code for CI.

### What each agent reads is data

Agents differ: one reads `CLAUDE.md`, another `AGENTS.md`; one ignores a setting that another needs. All of that lives in
[one file per agent](../agents/) with a JSON block that the audit loads. **A new agent is a new file, and hardly ever new code.** So the rows stay the same for every
agent, and nobody has to read the program to correct a fact.

### What a verdict means

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/verdicts-dark.webp">
  <img src="../assets/verdicts-light.webp" width="100%" alt="How a row gets its verdict: broken things fail and no answer hides them; proved things pass; answered things pass or skip on the team's word; the rest fails or asks.">
</picture>

Some of a good setup doesn't live in the repo, such as a schedule in someone's account. The audit could ignore that or believe everything. Instead it asks,
writes down what was said and when, and **counts it apart**: "8 of 9 rows pass, 3 of them on the team's word". After 180 days the answer no longer counts.

### Why false alarms come first

One untrue warning costs more trust than ten true ones earn. So the audit calls something **broken** only when it read the broken thing, and only warns when it isn't sure. Something it can't find
counts as **missing** and fails the row, also when it is there in unusual words or in another language than English: use the headings it looks for, or answer the row. Each false alarm we find becomes a
test with the smallest project that shows it. When a reader is wrong a second time, we change how it reads and add no exception.

## The setup

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/setup-dark.webp">
  <img src="../assets/setup-light.webp" width="100%" alt="You paste one message. Your agent audits, builds the setup, breaks each rule in a copy to see the check fail, audits again and reports. Then you say what to build.">
</picture>

**The step that matters most is the breaking.** A check that always passes looks exactly like a check that works. So the agent copies the project, changes one line of the
*program* so that it gets a rule wrong, and looks whether the check goes red. If it stays green, no test holds that rule.

These are instructions to an agent, and agents don't always follow them. [What we measured](measurements.md) says where they didn't.

## Why it is safe to run

You run this because of a link, on a project you care about. What holds each promise:

| Promise | How | Test |
|---|---|---|
| Runs none of your code | Apart from `lead`, `run`, `start`, `restart`, an agent, a chat or a sign-in you start from the screen, the agents that say how much of your plan is used, and a status command you wrote down in your home folder for `open`, and the commands of [a board](run.md#work-from-your-board) once you agreed to exactly them, it starts one program, `git` (and for `open` and the places you started also `ps`, to see which are alive and what they started, on a Mac `sysctl` once, to know when it last woke up, on Windows PowerShell when you stop an agent, to be sure that it is that one, and `git` and `npm` to look for a newer version, from outside every project), found outside your project, with the hooks, helper programs and remotes from your git settings switched off | `nothing is fetched, and no program of the project is started` |
| Sends nothing | There is no network code in the source. The screen asks `git` and `npm` for the public list of versions, and says nothing about you; `OPENFACTORY_NO_UPDATE_CHECK=1` turns that off | `the package runs nothing on install and depends on nothing` |
| The audit writes nothing | Only `new`, `setup` and `rules --write` make files in a project. `run`, `task`, `answer`, `note`, `board`, `start` and `open` keep their notes in your home folder, and the work of a task is in a worktree there. No code renames anything. Deleted are only a chat or the note of a hidden project, when a person asks, old counts, what a board said before, a task that never began because somebody else has its card, with its empty branch and worktree, and the first name of a note that has its real one | `the package runs nothing on install and depends on nothing` |
| A setup changes no file of yours | It opens each file as a new one, which fails when one is there, and follows no link out of the project | `the building blocks never replace a file or leave the project` |
| Only `rules --write` changes a file | It adds one entry to the hook settings of an AI, shows it, and leaves a file alone that it can't read. It renews its own script unless somebody changed it | `"rules --write" adds the script and one line for each AI in use, beside what the team has, and twice changes nothing` |
| Stays in the folder | Every path is resolved before it is read | `nothing outside the project is read, and nothing endless` |
| Shows no keys it recognises | Values are hidden in every output, JSON too | `a key is never printed, wherever it stands` |
| Can't trick your terminal | Control codes are taken out | `no terminal codes reach the screen` |
| Installs an AI only on your `Enter` | It shows the line from that company's own docs first, and runs exactly that line in your terminal. The installer is theirs, not ours | `an AI that is missing is installed with the line of its maker, only on Enter, and one that fails says so` |
| Brings nothing along | No dependencies, no install scripts | `the package runs nothing on install and depends on nothing` |

In a terminal, an audit that fails offers to open your coding agent, and so do `new`, `setup` and `fix`. That happens only when you pick one.
[`run`](run.md) starts the agent you name, and says what it may do. [`lead`](run.md#talk-with-the-one-who-leads) opens it for a chat, which can start places. [`start`](run.md#a-list-of-tasks-and-places-that-work-on-it) keeps a place running, which starts your agent for one step after another of the tasks you put on the list, and of [the workflows whose time you agreed to](run.md#work-that-starts-at-its-time). [`answer` and `note`](run.md#what-needs-you) only write down what you say, and start no agent. The screen starts one only when you open a line and press its number: your
own agent, in this terminal, with the words you see there and by its usual rules.

One thing is outside its reach: `npx` itself follows a project's `.npmrc`. In a project you don't trust, run it from another folder and add the path.

## The source

Under 10,350 lines of plain JavaScript, with no build step.

| File | Holds |
|---|---|
| [`src/cli.mjs`](../src/cli.mjs) | The commands and exit codes |
| [`src/audit.mjs`](../src/audit.mjs) | The rows: what counts as evidence and as a finding |
| [`src/read.mjs`](../src/read.mjs) | Files and git, and everything that keeps reading safe |
| [`src/ci.mjs`](../src/ci.mjs) | What a CI job really runs |
| [`src/limit.mjs`](../src/limit.mjs) | Gives the audit at most a minute |
| [`src/keys.mjs`](../src/keys.mjs) | Finding and hiding keys |
| [`src/report.mjs`](../src/report.mjs) | The report as text, and before against after |
| [`src/history.mjs`](../src/history.mjs) | Counts from the Git history, for `report` |
| [`src/page.mjs`](../src/page.mjs) | The report as one HTML page |
| [`src/factories.mjs`](../src/factories.mjs) | The list of your factories, and how each one is doing |
| [`src/crew.mjs`](../src/crew.mjs) | Places, which keep running and have the steps of one role done: start, list, look, stop and restart |
| [`src/lead.mjs`](../src/lead.mjs) | The chat with whoever leads: what it begins with, how your AI is opened with it, and which commands stay yours |
| [`src/board.mjs`](../src/board.mjs) | The board of your team: your yes to its commands, how they are run, and what a card still has to hear |
| [`src/schedule.mjs`](../src/schedule.mjs) | Workflows that start at their time: when that is, your yes to it, and how both read |
| [`src/standin.mjs`](../src/standin.mjs) | Which accounts you allowed to stand in, how much room each has, and who does the next step |
| [`src/list.mjs`](../src/list.mjs) | The list of tasks: what comes next, who has it, and how many are in work at once |
| [`src/flow.mjs`](../src/flow.mjs) | Takes a task along the steps of a workflow, until a person is needed |
| [`src/needs.mjs`](../src/needs.mjs) | What waits for you in every project, your answer to it, and words for a task that goes on |
| [`src/events.mjs`](../src/events.mjs) | What an agent reports while it works, in one form for all of them |
| [`src/roles.mjs`](../src/roles.mjs) | Which AI you chose for each role, and the one rule for who does each |
| [`src/change.mjs`](../src/change.mjs) | What a task changed: the files and every line, from one reading |
| [`src/pace.mjs`](../src/pace.mjs) | What was shipped and how fast, this week against the one before, and the verdict on a factory |
| [`src/goals.mjs`](../src/goals.mjs) | Big pieces of work, and what is off in each |
| [`src/open.mjs`](../src/open.mjs) | The keys and the loop of `open` |
| [`src/screen.mjs`](../src/screen.mjs) | Its screens |
| [`src/keymap.mjs`](../src/keymap.mjs) | Every key once: what it does, what the bottom line calls it, what the help says |
| [`src/home.mjs`](../src/home.mjs) | The first page with its box, the settings and the help |
| [`src/connect.mjs`](../src/connect.mjs) | "Connect your AI": which agents are here, signed in or not, and how to get one |
| [`src/who.mjs`](../src/who.mjs) | Who does a piece of work: account, model and permission. Also your presets and settings |
| [`src/commands.mjs`](../src/commands.mjs) | What a `/` can do in a box |
| [`src/edit.mjs`](../src/edit.mjs) | Writing in a box |
| [`src/tasks.mjs`](../src/tasks.mjs) | A task as the screen shows it: where it stands, its way so far, and what you can do |
| [`src/find.mjs`](../src/find.mjs) | `ctrl k`: everything on the screen by its name |
| [`src/form.mjs`](../src/form.mjs) | What you fill in on the screen, and the command it becomes |
| [`src/chats.mjs`](../src/chats.mjs) | Chats inside the screen: what you say, and what the agent reports back |
| [`src/pulse.mjs`](../src/pulse.mjs) | When an agent last gave a sign, what it did last, when it counts as quiet, and how the terminal calls you |
| [`src/doing.mjs`](../src/doing.mjs) | "Who is doing what": every agent in one list |
| [`src/talk.mjs`](../src/talk.mjs) | How a chat looks |
| [`src/prose.mjs`](../src/prose.mjs) | An answer as text: headings, lists and code instead of their marks |
| [`src/accounts.mjs`](../src/accounts.mjs) | Your accounts: what each has left, and one more sign-in |
| [`src/usage.mjs`](../src/usage.mjs) | What each account used, by day, by model and by project |
| [`src/analytics.mjs`](../src/analytics.mjs) | When a limit is used up at this pace, and how the work of each account ended |
| [`src/usage-page.mjs`](../src/usage-page.mjs) | The Usage page |
| [`src/account-cards.mjs`](../src/account-cards.mjs) | The accounts as cards |
| [`src/teams.mjs`](../src/teams.mjs) | Keeps a team under a name, and gives it to another project |
| [`src/update.mjs`](../src/update.mjs) | Says when a newer version is out, and installs it when you ask |
| [`src/lines.mjs`](../src/lines.mjs) | The lines of a page that open: why each matters, and the words an agent gets |
| [`src/draw.mjs`](../src/draw.mjs) | Colours, panels, charts and small pictures for a terminal |
| [`src/agents.mjs`](../src/agents.mjs) | Loads `agents/*.md` |
| [`factories/software/`](../factories/software/factory.json) | The pillars set up for software: its roles, workflows, their texts and the nine rows, held to [STANDARD.md](../STANDARD.md) by a test. The default |
| [`src/factory.mjs`](../src/factory.mjs) | Reads a factory, yours or the default, and finds what contradicts itself in it |
| [`src/hold.mjs`](../src/hold.mjs) | What a rule refuses. The same file goes into a project, where the hooks of each AI start it |
| [`src/rules.mjs`](../src/rules.mjs) | Who holds the rules: the hook settings of each AI, and the look at the files after a step |
| [`src/standard.mjs`](../src/standard.mjs) | Loads the default factory |

The exact rules are in [the specification](../SPEC.md).
