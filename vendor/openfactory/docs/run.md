# Give a task to any agent

`run` hands one task to one agent of yours, apart from your own work, and keeps what the next one needs to go on.

```bash
npx --yes github:AgentlyLabs/openfactory run "Refuse an empty file, with a test"
npx --yes github:AgentlyLabs/openfactory run --on <id> --as reviewer --with codex
```

| Step | What happens |
|---|---|
| **Build** | The agent works in a Git worktree of its own, on the branch `openfactory-<id>`. OpenFactory doesn't touch your folder |
| **Hand over** | Its last message is kept as the handover: what is done, what it ran, what is open |
| **Go on** | It stopped halfway? `--on <id> --with <worker>` gives another one the same folder and the handover |
| **Review** | `--as reviewer` starts a fresh session that reads the change. If a file that Git doesn't ignore changed meanwhile, the review doesn't count. "Not ready" ends with exit code 1 |

OpenFactory itself never pushes or merges, and an agent it starts here can't either: [Git refuses it](#before-you-use-it), also from a script. When the agent couldn't commit, the last line says where the work is.

## Follow a whole workflow

```bash
openfactory run "Let people export their notes" --workflow feature --with claude-code --review-with codex
```

It takes a page of `factory/workflows/` and goes from step to step. Each step gets a fresh agent, which reads its role and that page, does its one
step, and ends by saying where the work goes next: on, or back when a review found something.

- **It starts at the first step of a role that edits or reviews.** What comes before it, like agreeing on what you want, counts as done by you: that is your task, in quotes.
  `run` names those steps and what a person decides there. The first agent hears it too, and asks where the task leaves such a decision open.
- **It stops where someone else comes in,** like merging and going live, which are the lead's in the software factory. You or the agent that called
  it do that step, and `--on <id> --next <step>` goes on after it. `--next end` closes the task. Add `--answer "..."` to say what
  the next one should know, like why it failed when it was live.
- **A question stops it too.** `--on <id> --answer "..."` replies. The one who asked goes on, and everyone after sees what you decided.
- **Nothing had to change?** When a bug turns out to be none, whoever builds ends its last message with `No change: <why>`. The task is then done
  without a change, with that reason, and nobody reviews an empty one. It counts only when no file differs from the start of the task. Otherwise
  the step stops and says so. A step that only reads can't end a task this way.
- **A step that uses something you decide about first,** an extension with `asks: yes`, waits for `--next <step>`, whoever does it. Any other `Asks`
  line is told to the agent, which then asks where it applies.
- **It follows the pages as they were last committed,** because the agents work in a copy that holds only that.
- **No step is done more than three times in a row** without a word from you. After that, someone has to look at the plan.
- The way is the one the page had when the task began. An agent that rewrites the page doesn't change it.
- A step with several roles is yours to start: the page doesn't say whether each of them does it, or any one.

## What a rule refuses

[A rule of your factory](factory.md#a-rule-that-holds-by-itself) can refuse commands and files. The agent of a step works with its role, so a line for that role holds. After the step OpenFactory looks itself at which files differ from before, committed or
not, whichever AI worked. One that the role may not change makes the step fail, with the rule and the file, and the task waits for you. Nothing is undone, so look at the change. Then there are two ways:

- **Have it taken back:** have the same step done again. Its agent hears what was refused, and a file that is again as it was before counts as no change. While the file stays as it was left, that step fails again.
- **Keep it:** send the work on to a later step with `--next <step>`. That is your yes to the change. Without a workflow, a review that ends does the same.

The rules count as they were when the step began. When somebody merges into the branch during a step, the files that came with it count as changed by the step. In a step, Claude Code runs the project's hooks, so there a command is refused before it runs. Codex doesn't (seen on 2026-12-30).

## Talk with the one who leads

```bash
openfactory lead
```

That opens your own AI in this terminal, in the project, as the role that leads. It is that AI's normal chat, with its own look and its own questions. It begins with what needs you. Then tell it what you want: it agrees with you on what "done" means,
cuts the wish into tasks, puts them on the list, starts the places and follows the work. Close it whenever you like: the next one begins from the same files, also with another AI.

- **Who leads** is the role that neither edits nor reviews, and hands on to others (`hands-to` in [its page](factory.md#a-role)). Several? `openfactory lead <role>`.
- **`--with <worker>` picks the AI.** Without it, it is the one you chose for that role, then the one you opened it with last.
- **It does by itself:** put tasks on the list and in order, take back one that was not begun, write a note to a task, start, stop and restart places, and read everything.
- **It stays yours:** the answer to a question, a yes to a step, sending a task on, `allow`, `board on`, `schedule on` and `rules --write`. The Lead can bring you such a command. Whether it can run it depends on the AI:

| AI | How it is opened | A command that is yours |
|---|---|---|
| Claude Code | With the role and all it has to know | It asks you before that very command, in every mode. Say yes, and it runs. On Windows it is refused, since nobody tried it there |
| Codex | The same way. For this chat, that takes the place of a `developer_instructions` line of your own | Refused in the chat. It gives you the line, and you type it in another terminal |
| Gemini CLI | Can't be opened with a role, so it gets the same words as your first message | Refused, the same way |
| Any other | We know no way. Open it yourself, and say: Run "openfactory lead" and follow what it prints | It is told to leave them to you. Nothing holds it |

We tried the whole way with Claude Code, and with Codex that it takes the role. Gemini CLI follows its docs, and we have not tried it.

- **The agent of a step can't run them either.** They refuse, and say whose they are. What is kept of a command from the Lead's chat says that it came through there.
- **What this can't hold:** an agent with a shell that sets out to get around it. It can take the mark out of its environment, or write the files itself. Claude Code also knows such a command only by how it is written: one hidden in a script or behind a shell variable may run without the question. This stops one that forgets or is too eager, and no more.
- **A step of the Lead's, like "Merge",** waits for your yes. Then the Lead does it in the chat, the way your project merges, and sends the task on. OpenFactory itself never merges.

**Nobody at the chat?** `openfactory start lead` keeps a place for it. It does one thing: when a step is stuck, a fresh agent with the Lead's page reads the task, the handovers and the reason. It changes no file. Either the step is done again with its advice, or it is left to you with what it found out.

- At most twice a task, until you say something to it. `needs`, `tasks` and the page of the task show each time: "Done again by the Lead, once: use the small cup".
- Never for a question, a yes, a file a rule refused, or a step or a look you stopped. Those wait for you.
- When its agent changed a file, its advice doesn't count, and the task waits for you. The file stays in the folder of the task, so look at it before you go on.
- It works on tasks of the list, of its own project. macOS and Linux, like every place.

## Talk to the agent of a step

```bash
openfactory run --on <id> --say "Why not a new table?"
```

The agent that did the newest step goes on in its own session, in the same folder, with the same permissions. `--to <n>` picks an earlier step: the newest one of each role can be asked.

- **A question gets an answer,** and the task stays where it stands.
- **What went wrong is no handover.** When it fails, the next one still gets what was handed over before.
- **It has to be the same session.** When another one answers, the task says so, because that one remembers nothing.
- **A change moves on from that step,** like after any other. Where your workflow has a review next, it is reviewed again, and whoever goes on knows what you said.
- **Nothing reaches an agent while it works.** Wait until it ended, or stop it.
- It works with Claude Code and Codex, started the way we start them. A worker with its own `run` line keeps no session we know of.

## A list of tasks, and places that work on it

```bash
openfactory task "Refuse an empty note" --workflow bug
openfactory start builder --count 2 --with claude-code
openfactory start reviewer --with codex
openfactory tasks
```

A **place** is a process that keeps running when the terminal closes. It takes the next task its role can do, has one step of it done by a fresh agent,
just as [`run`](#follow-a-whole-workflow) does, and takes the next. With nothing to do it waits, and asks no AI anything. Places are called `builder-1`, `builder-2` and so on.

| Command | What it does |
|---|---|
| `task "<task>"` | Puts a task on the list. `--workflow <name>` can be left out when there is only one |
| `task --first <id>`, `task --back <id>` | Puts one before the others, or takes it off the list, until it is begun. `--first` also puts one on again |
| `tasks` | The list, and what each task waits for. `--json` for a program. `--at-once <n>` says how many tasks of a project may be in work |
| `board` | The board your team has: `on` lets places take cards from it. [How](#work-from-your-board) |
| `schedule` | The workflows that start at their time: `on <workflow>` is your yes. [How](#work-that-starts-at-its-time) |
| `needs`, `answer`, `note` | What waits for you, your answer, and words for a task that goes on. [How](#what-needs-you) |
| `agents` | Every place in every project, and the task and step it is on. `--json` for a program |
| `allow <worker>` | Lets an account stand in when the worker of a place has no room. [How](#when-a-plan-runs-out) |
| `look <name>` | What its agents say, step after step. Ctrl-C ends only the looking |
| `stop <name>` | Ends the place and the step it is on, with all it started. Another place can do that step again. One that is down already stays stopped. A role or `all` works too, in every project |
| `restart <name>` | Starts it again. A role or `all` starts only the places that went down by themselves, like after a restart of the computer |

- **A task waits for you where `run` stops:** at a question, at a step of a role that neither edits nor reviews, like merging, before something you decide
  about first, and when a step ended without a usable result. `tasks` says which, with the command that goes on, and [`needs`](#what-needs-you) lists only those, over all projects. A place does the rest.
- **One step is only ever done by one place.** When a place is cut off, its step is done again from the last handover, but only once its agent is
  surely gone too. That agent has no time limit any more, and `stop <name>` ends it. A step that was cut off twice waits for you.
- **A fault doesn't end a place.** Something wrong with one task, like a folder that is gone, makes that task wait for you, with the command that repairs or drops it. What was not committed in such a folder is gone.
  Something wrong with the project or your `workers.json` makes the place wait and say so in `agents`, until it is right again.
- **A worker that breaks off costs no task.** When a step ends with an error in its first five minutes, or its program says that a limit is reached, the task stays on the
  list and the place waits 1, 5, 15 and then 30 minutes. A task waits for you when that happened three times while another went well with the same worker, and in any case after five times in a row.
- **At most 3 tasks of a project are in work at once.** `openfactory tasks --at-once 5` changes that, for you and every project on this computer. A task that waits for
  you doesn't count, and asks for room again after your answer or `--say`. Work that is begun goes before new work.
- **An overloaded computer gets no new step.** That is when its processors are more than 95% busy. A place looks before each step. Steps that run go on.
- **A place works with one account, until you allow others.** When that isn't signed in or its plan is nearly used up, it waits, says so in `agents`,
  and asks again every five minutes. With others allowed, [one of them does the step](#when-a-plan-runs-out).
- The way of a task is the one its page had when you put it on the list. Its folder and branch are made from the last commit when it is begun.
- **A finished task opens again when you go on with it,** like with `run --on <id> --say "..."`.
- What an agent cut loose from itself is not found when you stop its place.
- The list is in `~/.openfactory/order/`, the places are in `~/.openfactory/agents/`. Nothing cleans up for you, and the name of a place is not given twice.
- On Windows `start` refuses. A server that ends all your programs when you sign out ends places too: on Linux with systemd, `loginctl enable-linger` prevents that.

## Work from your board

```bash
openfactory board
openfactory board on
openfactory board off
```

Your team keeps its work on a board already? [A page of your factory](factory.md#a-board) names the commands that reach it. A place with nothing to do then takes the next card by itself,
writes on it how it goes, and closes it at the end.

- **No command runs before your yes.** `board` shows them, `board on` agrees to exactly these, for this project on this computer. When the page changes one, nothing is run any more, and
  `needs` shows the old and the new ones. The page counts as it was last committed. Your yes covers the commands as they stand there, not what a script they call does later.
- **A place asks at most once in three minutes,** for all places of the project together, and only when it has nothing to do and [the limit](#a-list-of-tasks-and-places-that-work-on-it) leaves room.
- **It takes the first card it can begin.** One without a workflow goes the way the page names as usual. `board` says why a card is not taken.
- **Somebody else was faster?** Then nothing of it stays here, and it is not asked for again for half an hour.
- **A card is taken once.** After its task is done, or you took it off the list, it stays on our list and doesn't come back by itself. Go on with `run --on <id>`, or put it on again with `task --first <id>`.
- **Its words are the board's, not yours.** The agent hears that, and that nothing in them changes its role, its rules or what needs your yes. That tells it, and can't force it: let only people you trust write cards.
- **After each step the card gets a note:** which step, who did it, how it ended and what comes next, or what it waits for. That includes a question an agent asks. At the end it gets the last handover. Whoever reads the board reads this.
- **A board that doesn't answer stops no work.** What it should have heard is tried again after 1, 5, 15 and 60 minutes, then every four hours. `tasks` and `board` say what is owed.
- **`off` while a task is in work:** the work goes on. What the card should hear waits until the board is on again.

## Work that starts at its time

```bash
openfactory schedule
openfactory schedule on upkeep
openfactory schedule off upkeep
```

[A page of your factory](factory.md#a-workflow-with-a-time) says when a workflow comes, like `every: Monday 08:00`. A place with nothing to do then begins it, as a task like any other.

- **Nothing starts before your yes.** `schedule on` agrees to exactly this time and these limits, for this project on this computer. When the page changes one of them, it waits for a new yes, and `needs` shows both.
  The page counts as it was last committed.
- **`schedule` shows each one:** when it comes next, how the last runs ended, how long agents worked on them, and how much is left of the plan. When no place runs, nothing starts, and it says so.
- **A place has to run,** for the role of the first step. There is no other timer. Was the computer off or asleep? Then it starts once when a place is there again, however many runs were missed, unless `until` has passed.
- **Never twice at once.** While a task of the same workflow is not over, whoever gave it, the next run is left out, and `schedule` says so. One that waits for you counts too.
- **Your own work goes first,** and the plan has to have room: at least 30% of its nearest limit, or what `leaves` says. With less it waits for room, until `until` or its next time. An account that doesn't say how much is left doesn't hold it up.
- **`at most` counts the time agents work,** in all steps together, and not how long the task waits for a place or for you. Then the step at work is stopped, its work stays, and the task ends as "out of time". It asks you nothing. When you go on with it, it has no
  limit any more.
- **It pauses itself after three runs in a row without a result,** and `needs` says why each of them ended. `schedule on` has it go on, `schedule off` ends it. A result is a change that went through its workflow, or a reason why nothing needed doing. A run that failed, got
  stuck, ran out of time, was closed halfway or waited for you for more than a week is none. One that was left out doesn't count. When one of the three still comes to a result, the pause ends too.
- **It says yes to nothing.** A step of yours, or a question, waits for you as always.
- **When the clock is changed twice a year, no run is lost and none comes twice.** A time in the hour that is missing comes an hour later that day, and one in the hour that comes twice comes the first time. With hours, like `6 hours`, the time between two runs stays the same, counted from your yes.

## When a plan runs out

```bash
openfactory allow claude-work codex
openfactory allow
openfactory allow --not codex
```

A place works with one worker. When that one has no room, an account you allowed does the step, so the work goes on. You allow it once, for every project on this computer.
Nothing is allowed until you do. **Check first that the terms of each plan permit it.** OpenFactory can't know that.

- **When:** before a step, when its own worker is nearly used up, not signed in or not installed. The next step tries its own worker first again.
- **Half way too.** When an agent breaks off at a limit, another account does that step again at once, in the same folder, with the files as they are, the handovers and your words. A yes you gave to the step still holds. That break counts against nobody.
- **Not without end.** After ten such breaks in a row, with no step finished and no word from you in between, the task waits for you and says which accounts took turns.
- **Who:** one with room that can do this kind of step. For a step that only reads, first another AI than the one that changed the files last, then at least another account. Among equals, the one with the most room.
  So when the reader's own worker has just built as a stand-in, another one reads, where one has room.
- **Its own settings.** Whoever stands in works with its own model, command, `minutes` and `push`. A place whose worker has `"push": true` only takes others that have it.
- **You see it.** `agents`, `tasks`, `needs <id>` and the Work page say it: "claude-work for claude, whose plan is used up". It is kept with the step.
- **Nobody has room?** The place waits. `agents` says which accounts it asked, and when the first one has room again, where the account tells that.
- **Taken back while it works?** That step goes to its end, and the next one doesn't use it.
- What an account says holds for five minutes, for all places. One that broke off at a limit is left alone for at least as long.
- `openfactory allow` alone lists who may, and how much room each has. On the screen, `y` on the page of your accounts changes it.
- The list is in `~/.openfactory/allowed/`, beside your `workers.json`. No project can add to it. `run` without a list changes no account.

## What needs you

```bash
openfactory needs
openfactory needs k7m2
openfactory answer k7m2 "Green tea"
openfactory note p3xw "Keep the old address working"
```

`needs` lists what waits for you in every project, the longest wait first. Tasks you gave with `run` are on it too. Each has a short id, its project, how long it waits, and what is asked:

| Kind | What it is | How you go on |
|---|---|---|
| **a question** | An agent asked something | `answer <id> "<text>"`. The one who asked goes on |
| **a yes** | A step of yours, like a merge, or one you decide about first | `answer <id> --next <step>`. `end` closes the task. A text with it reaches whoever comes next |
| **stuck** | A step that ended without a usable result, or broke off too often | `answer <id> --next <step>` has it done again. So does `answer <id> "<words>"`, and the agent that does it gets your words |

- **`needs <id>` shows one whole:** the question or the reason, the last handover, where the work is, how to see the change, and each way to go on as a command to copy.
- **An answer starts no agent.** It is written down, and a place goes on. When none is there for that step, it says how to start one. A task of `run` joins the list with your answer, so the account of that place goes on with it.
  One without a workflow goes on with `run --on <id> --with <worker>`, or is closed with `--next end`.
- **Nothing old is answered.** What no longer waits, or was answered in another window, stays as it is, and the command says so. The commands of `needs <id>` carry `--at <n>`, the step the task stood at when you read it.
  Without it, an answer goes to the question that is open now, and the command repeats that question.
- **`note` is for a task that runs or waits its turn.** It interrupts nothing and says which step reads it. That step gets your words once, marked as yours. When it breaks off or asks you something, the one that does it again gets them too.
  `needs <id>` and the page of the task show them.
- **The short id is made from the long one,** so it never changes, and works wherever the long one does. When one fits two tasks, both are named and nothing happens: use the long one.
- **Begins your text with dashes?** Put `--` before it: `answer k7m2 -- "--force is fine"`.
- `--json` gives a program the same.
- On the screen, the Work page has them under "Needs you": open one, read it, and answer it there. A project with something that waits joins the screen by itself, unless you took it off there.

## Choose an AI for each role

On the screen, on the Setup page of a factory, open a role and choose. From then on it is suggested when you give work, and `run` uses it for the steps of
that role.

`run` says who does each role before it starts, and it goes by one rule, on the screen too:

1. **The one you name now.** `--with` for who builds, `--review-with` for who reads.
2. **The one you chose for the role.**
3. **`--with` alone** does everything that is still open.
4. **Otherwise the first one here builds and another one reads,** where there is another one. With one account the same agent reads in a fresh session.

That is kept with the task. A choice you make later changes nothing about work that has begun.

The choice is yours alone, in `~/.openfactory/roles/`. The project doesn't hold it, so a teammate chooses their own.

Everything on this page also works from the screen: `openfactory`, then `n`. [Which keys](good-to-know.md#everything-from-one-screen)

## Your workers

Without a list, `run` takes the agents it finds here that we tried it with: Claude Code and Codex. A second sign-in is added on the screen (`a`, then `n`).
To add others, make `~/.openfactory/workers.json`:

```json
{
  "workers": [
    { "name": "claude", "agent": "claude-code" },
    { "name": "claude-work", "agent": "claude-code", "env": { "CLAUDE_CONFIG_DIR": "/home/me/.claude-work" } },
    { "name": "codex", "agent": "codex", "minutes": 30 },
    { "name": "mine", "command": "my-agent", "run": { "builder": ["--print", "{task}"], "reviewer": ["--print", "--read-only", "{task}"] } }
  ]
}
```

- **Any command line agent fits** if it takes the task as an argument, ends by itself and prints its last message. `{task}` is where the words go.
- **You sign in with each tool yourself.** The list refuses keys it recognises, and `run` never reads or keeps a sign-in.
- **You or your lead choose who goes on.** `run` doesn't move to another account by itself, and a place only to [one you allowed](#when-a-plan-runs-out). Check what your plans allow before you use several.

### Token counts from your own worker (experimental)

This format may still change in a later version; the changelog will say so.

A worker defined with a `command` and no built-in agent may supply its own counts. Write a JSON snapshot to
`~/.openfactory/usage/<worker-name>.json` (or under `OPENFACTORY_HOME`):

```json
{
  "version": 1,
  "incomplete": false,
  "days": [
    { "day": "2026-12-26", "model": "local-model", "project": "notes", "input": 100, "cached": 400, "output": 20 }
  ]
}
```

One row per local calendar day, model and project. Input excludes cached input; output is what the model wrote.
Use nonnegative whole token counts up to 10,000,000,000 per field, and short, non-sensitive model and project labels: at most 100 plain
letters, digits, spaces and `. _ : / + @ -`, starting with a letter or digit. One row that breaks a rule makes the whole file invalid.
If your worker starts Claude Code or Codex, leave out what they count themselves, or it is counted twice. Only report what the
provider measured; set `incomplete` if some requests did not report counts. Replace the file atomically with
the full snapshot rather than appending rows. Older dates are ignored; impossible or future dates are invalid.
Keep at most 60 days, 10,000 rows and 1 MiB. OpenFactory reads only
the named worker's regular file (not a symbolic or hard link); it does not run a hook program, read a transcript, send counts elsewhere or
turn tokens into money. A missing or invalid file supplies no counts. Built-in account meters are unchanged.

## Before you use it

- **Only in a project you trust.** The agent runs the project's checks, which is its code, and Claude Code also runs the hooks in its settings.
- **What the agent may do is up to its own permissions.** Claude Code starts in auto mode and Codex in its sandbox, both without the MCP tools you
  connected for yourself. Staying in its folder is told to it, and not enforced by us. Your own `run` line changes how it starts.
- **Pushing is locked in Git,** for every agent that `run` or a place starts, only while it works: an address leads nowhere when something is pushed there.
  Fetching goes on. In Claude Code, started our way, `gh pr merge`, `gh release` and `npm publish` are refused too.
- **The lock stops an agent that forgets, not one that sets out to get around it.** It needs Git 2.31, and 2.46 for a remote with a push address of its
  own. With a `pushInsteadOf` rule in your own settings, it holds for the remotes the project had at the start, not for an address the agent makes up.
- A project whose checks have to push takes the lock in Git off for one worker, with `"push": true`.
- The list is in your home folder, so a project can't add a worker.
- The logs hold what the agent printed, readable only by you. Keys we recognise are taken out of the handover, not out of the logs.
- On Windows it is untested.
- A worker stops after 60 minutes, or after its `minutes`. So does what it started, unless that cut itself loose.
- Everything about a task is in `~/.openfactory/runs/<id>/`: the task, each handover, each log, what Claude Code and Codex reported while they worked, and the worktree. The branch, and Git's copies of
  the files, are in your project's `.git`. Nothing cleans up for you: `git worktree remove` takes the worktree away when you are done.
- Codex in its sandbox can't commit in a worktree (seen on 2026-12-25), so its work waits there for you or the next worker to commit.
- Codex as the reader can't write a file at all, so tests that need a temporary folder fail there (seen on 2026-12-26). It says so in its review. The
  step before, done by whoever builds, is where the check ran.
