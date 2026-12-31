# Good to know

What is worth knowing before you rely on it, and what the README leaves out.

- Other projects are called OpenFactory too. This one is `AgentlyLabs/openfactory` on GitHub. Codex could not open the
  GitHub page on its first day and searched its way to another one, so the message to paste carries the whole command.
- The commands run from this repository and need Git. npm has it too, without Git and sometimes a version behind: `npx @agentlylabs/openfactory`.
- Its own tests pass on Linux, macOS and Windows, with Node 18 and 22. Whole setups with an agent were tried on a Mac only.
- You need Node 18 or newer. Without it, the agent does the same tests by reading.
- The audit can't see what lives in an account, like schedules. It asks, and you can
  [answer in a file](../STANDARD.md#answering-for-what-the-repo-cant-show). The report marks that as your word, and it expires.
- It finds evidence by names, headings and **English** wording, so it can be wrong both ways. Instructions in another language or in unusual words can fail a row
  that is really there: use the headings it names, or answer the row. [Tell us](https://github.com/AgentlyLabs/openfactory/issues)
  when it is.
- A row you skip with a reason counts as passed, and the report says so.
- A pass means the setup is there and nothing found in it is broken. It doesn't mean your tests are good, or that
  your program runs.
- In Claude Code there is also a plugin: `/plugin marketplace add AgentlyLabs/openfactory`, then
  `/plugin install openfactory@agentlylabs`, then `/openfactory:openfactory`.

## A badge

With [this workflow](../templates/openfactory.yml) in `.github/workflows/`, CI runs the check on every pull request and every push to `main`:

```markdown
[![OpenFactory](https://github.com/OWNER/REPO/actions/workflows/openfactory.yml/badge.svg)](https://github.com/AgentlyLabs/openfactory)
```

For programs there is `--json` ([schema](../schemas/report.schema.json)), and `--compare <file>` shows what changed since an earlier one.

## Safe to run, in full

- The audit only reads. `new` and `setup` add new files, and never change, replace or delete one. None of these runs your code or makes network
  calls. [`run`](run.md) starts an agent of yours, which does what you let it. (`npx` itself downloads the
  package, and npm follows a project's own `.npmrc`. In a project you don't trust, run it from another folder and name the project.)
- No dependencies and no install scripts. It hides the keys it recognises from everything it prints.
- The steps tell your agent to write only the setup's own files, to leave your app's code alone and to commit nothing, so `git status` and
  `git diff` together show all of it. Schedules, connected tools and your personal settings each need your own yes. **Nothing enforces this, and an agent can
  slip:** read `git status` and `git diff` before you commit.
- A committed setup file that disappears fails the audit, and so does a committed permission rule of Claude Code or Codex, until you
  commit that as meant.

[What holds each promise, and the test behind it](how-it-works.md#why-it-is-safe-to-run).

## How it compares

| | What it is for | Together with this |
|---|---|---|
| [AGENTS.md](https://agents.md) | One file with instructions that many agents read | OpenFactory tests whether the scripts, files and settings it names exist, and whether your agents read it |
| [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec), by Warp | Describes a factory as code: its agents, machines, workflows and scoring | It says who does the work. This one gets the project ready for them. Not related to us, in spite of the names |
| Linters and tests | Whether the code is right | Whether the instructions tell an agent how to run them, and don't tell it to skip them |

## Watch your own numbers

You decide what to measure and what is too much. Put the limits in `.openfactory.json`:

```json
{
  "watch": {
    "check-time": { "title": "The check on a change takes", "max": 15, "unit": "min", "why": "agents wait instead of building" }
  }
}
```

Your own job writes what it measured to a file, here `facts.json`:

```json
{ "facts": [{ "id": "check-time", "value": 22, "at": "2026-12-24T09:00:00Z", "note": "8 checks today" }] }
```

`openfactory watch --facts facts.json` compares the two and exits 1 when a number needs a look. A number older than 24 hours counts as not
measured; `hours` changes that. It runs nothing and sends nothing.

**Three numbers need no job of yours.** With `"from"`, a limit is counted from Git: `to-land` (hours from the first commit to landed, typical),
`repairs` (percent of the changes that repaired something) and `taken-back`, each over 7 days. A new setup starts with a limit for the last two. They
are a first guess, so change them to what you expect. `to-land` needs merge commits, because a squashed or direct commit doesn't say when its work
began. From fewer than five changes nobody can judge, and it says so. In a repository with several projects, they count all of it.

## Count work that isn't in Git

A team that writes pages or answers customers keeps a list: `finished.jsonl` in its own folder, like `factory/departments/seo/finished.jsonl`. One
line for each finished piece:

```json
{"what": "Page about meeting notes", "started": "2026-12-01", "done": "2026-12-20"}
```

`done` is needed. `started` gives the time it took, `"repair": true` marks a repair, and `"undone": true` one that was taken back. `openfactory pace`
and the screen count it like changes in Git. A main team that ships no code can keep one in `factory/`, and is then counted from it instead of
Git. A line that can't be read is said, never skipped in silence.

## Keep a big piece of work honest

A file for each feature that takes days says when it was last tried, what changed in the plan and what is held back, and the screen shows what is
off. [How](goals.md)

## Everything from one screen

Type `openfactory`. The first time, it shows the AI agents on this computer and whether each is signed in. What is signed in needs nothing from you. `Enter` signs in
one that is not, in its own way, or installs one that is missing: it shows the line from that company's own docs, and runs it in your terminal when you press `Enter` once more. `a` adds one more account of the same AI, if your plan allows it. OpenFactory installs nothing without that `Enter`. `Continue` is always there.

Then you are in the box: **say what you want, press `Enter`, and one of your accounts does it** in the folder you are in. The account and the model stand in the box. `tab` takes
the next one, `ctrl o` lists the models, and `/folder` and a path choose another folder. In your whole home folder a chat starts only after a second `Enter`.
`Esc` leaves the box, and what you wrote stays there. So does `↓` in an empty box. Then letters are keys:

| Key | What it does |
|---|---|
| `←` `→` | **Move.** Left goes out to the menu, right goes in. `↑` `↓` choose |
| `a` | **Accounts.** Every sign-in in one list: the plan, how much is used, when it starts again. Ones that are on this computer already are offered below, and Enter adds them. `n` adds one more, Enter opens one to sign in again or take it away. `y` lets one [stand in](run.md#when-a-plan-runs-out) |
| `s` | **Usage.** How much of every plan is used, and where the tokens went: by day, account, model and project. `d` switches between 7 and 30 days |
| `c` | **Chats.** All of them, the newest first |
| `w`, or `ctrl t` in a box or a chat | **Who is doing what.** Every agent in your chats and factories: who needs you, who has gone quiet, who works and who finished in the last day, each with what it did last. Enter opens it, `g` hands a chat over, `x` twice stops a chat or a task. [What works where](#when-an-agent-goes-quiet) |
| `t` | **New chat.** Say what you want, choose the account, with `tab` the model and the folder, press Enter. It goes on when you close the screen |
| `?` | **Help.** All keys of where you are. In a box, `/help` shows them |
| `,` | **Settings.** The account, model and folder new chats start with, your presets, the opening, the look for a new version, when an agent counts as quiet, and when the terminal calls you |
| `/` in a chat | **Everything by name.** Another model or account, hand over, stop, all steps, your usage, your other chats. A few letters narrow the list. Any other text with a `/` goes to the agent as it is |
| `ctrl o`, `ctrl s`, `ctrl x` | **In a chat:** another model, another account, stop the answer. Letters are words there |
| `ctrl b` in a chat | **Menu.** Shows or folds the chats, accounts and factories on the left |
| `ctrl g` in a chat | **Hand over.** Another account goes on, the one with the most room first. [More](#when-an-agent-goes-quiet) |
| `Enter` while it answers | **Write ahead.** The message waits with the account, the model and the permission that stand beside it, and is sent when the answer ends well. After an error, a stop, a request for permission, or a question mark anywhere near the end of the answer it stays. `Enter` then sends the first one, exactly as its card says. With nothing else written, `ctrl s`, `ctrl o` and `shift tab` change that message. One that could not be sent stays first and says why. `↑` takes back the last |
| `↑` in an empty box | **Your messages before.** `PgUp` and `PgDn`, or `ctrl r` and `ctrl f`, scroll |
| `y` | **In a chat with Claude Code:** allow exactly what it asks for, in this chat only |
| `shift tab` | **In a chat: let it work by itself,** and take that back with the same key. It switches on the agent's own auto mode: in Claude Code, Codex, Grok Build and Antigravity the agent's maker has each risky step checked first, and what isn't approved doesn't run. **OpenCode has no such check:** there it approves everything your own settings don't refuse, and the screen says so |
| `ctrl k` | **Find.** A few letters of any chat, factory, task or account, or of what you want to do, like "new chat with" or "settings". What waits for you stands first |
| `x` twice | **Take away.** Deletes the chosen chat for good (`ctrl d` twice inside one), or takes the chosen factory off the screen. The project stays |
| `n` on the page of all factories (`f`) | **New factory.** In any folder. One that is not there yet is made |
| `n` in a factory | **Give work.** Say what should be done, choose the workflow, who builds and who reviews. It runs by itself, also when you close the screen |
| `Enter` on a task | **Follow it.** Each step, who did it, how long it took, what was handed over, where a review sent it back, and which files changed. While Claude Code or Codex works, you see what it reads, runs and changes |
| `t` on a task | **Talk to its agent**, once that has stopped. It goes on in its own session. A question gets an answer and moves nothing, a change goes on along the workflow |
| `d` on a task | **See the change,** line by line |
| `Enter` on a role, on Setup | **Choose which AI works for it.** It is suggested whenever you give work |
| `c` on an open line | **Hand it to a chat.** The words for your agent stand on the page first, and you choose the account |
| `a`, `g`, `s` | **Decide.** Answer a question, send the work on or back, stop it |

**A preset is an account and a model by one name,** like `plan` or `quick`. You make them under Settings. `tab` picks one in a new chat, `/use plan` in any chat, and it stands
beside your accounts when you give work. When its account is gone, it says so, and nothing takes its place by itself.

Settings, presets and the names you give accounts are plain files under `~/.openfactory/`. A change makes a new file, and the newest counts.

In a project without a factory, the Setup page starts with "Set up a factory here". It adds the missing files and shows them. Then `c` has one of your accounts fit them to the project, in a chat on the screen.

**Merging stays with you.** At that step one page shows the way so far, the files, and what the review said is open. `Enter` goes on one screen at a time. At the end, once you have read the words your agent gets, a new press has it do the step. The files are read again every few seconds, and when they change you start at the top. `d` shows the change, new files too. `b` sends the work back. OpenFactory itself never merges or pushes, and doesn't say that tests pass: what was run stands in the words of the agents.

**About accounts**

- They need no factory. `openfactory accounts` opens this page in any folder, and `openfactory accounts --json` gives the same numbers to a script.
- The page also lists the agents that are not on this computer, with the line from their own docs that installs them.
- What an account said last stands until it answers, with its age. Claude Code can take half a minute to say what is used.
- Each agent signs in by itself, in a folder of its own under `~/.openfactory/accounts/`. OpenFactory never reads a password or a key.
- Claude Code and Codex are asked for their usage every five minutes while the screen is open, which costs nothing of your plan.
- What each account used is on [the Usage page](#what-you-used).
- Grok Build and Antigravity CLI say how much of a limit is used, but not the tokens of each day. OpenCode and Gemini CLI don't. Grok Build and Gemini CLI can hold several sign-ins, OpenCode and Antigravity one
  on each computer. All four build and review only as [workers you describe](run.md#your-workers). We follow their docs. OpenCode was tried with a stand-in model, the others not yet.
- An account you add starts without the keys in your shell, because a key would win over its sign-in.
- You choose who does the work. An account with 95% used is not suggested first, and nothing moves to another one by itself, except the steps of a place, to [accounts you allowed](run.md#when-a-plan-runs-out). From there on a chat asks before each message, and `1` or `2` moves it to one with more room.
- Check what your plans allow before you use several accounts of one kind.
- Sign-ins of Claude Code and Codex are found in folders beside the usual one, like `~/.claude-work` or `~/.claude-accounts/work`. OpenFactory looks only for the names of their files, and asks the agent whether somebody is signed in. How long a sign-in holds is up to each company.
- To take one away, open it and choose that. Its own agent signs it out first, and the folder stays. One that was found stays signed in: other tools may use it. The sign-ins you had before OpenFactory can't be taken away here.

## When an agent goes quiet

An agent that writes nothing for 5 minutes gets a yellow line: "No activity for 6 min. Last: npm test". It says no more than that, because a long test run is quiet too.
**OpenFactory never stops or restarts one by itself.** You can look, stop it, or hand a chat over.

- **What counts as a sign:** anything the agent writes into its report. The time this computer slept doesn't count. While OpenFactory was closed only a Mac says when it slept; on Linux and Windows a sleep counts
  only as such while OpenFactory is open. Under Settings (`,`) you choose 3, 5, 10 or 20 minutes, or never.
- **Not every agent can be judged.** A worker that says what it did only at its end is never called quiet. Neither is Claude Code in another tab, because its
  file says only whether it works, and since when.
- **Hand over a chat** with `ctrl g` in it, or `g` in the list. You see each account with the model and the permission it would go on with, and the words it gets, and exactly that is sent. What
  you had written in the field goes along in place of those words. If the answer still runs, a second `Enter` stops it first, and the next account starts once all it had started is gone, or after 15 seconds,
  and then the chat says that something may still run. The same holds for any message after a stop or an error. One hand over goes on at a time.
  If it ends well by itself before that, nothing is handed over, and your words are in the field again.
- **What the next account is told:** everything you said, and as much of the answers and steps as fits, the newest first. Where something was left out, it says so.
- **On Windows** an agent can only be stopped when Windows says that the process is that agent. When it can't tell, the agent goes on, and you close it in the Task Manager.
- **Messages that wait** stay in the chat after a hand over. No answer of the new account sends them. `Enter` in an empty field does.
- **A task** can't be handed over with one key: `g` in the list does nothing on it. Open it and stop it with `s`. Then `g` has the same agent or another one go on in the same copy.
- **Claude Code in another tab** can be neither stopped nor handed over from here. `Enter` leads to its factory.
- **For you**, at the top, counts a chat that asks you something until you answer it, and one that broke off until you have seen it. A chat from before version 1.18 counts for a day.
- **The terminal calls you** when an agent of a chat or a task needs you or goes quiet and its page is not on the screen: with its bell, and with a notification in iTerm2, Ghostty, WezTerm and kitty. It
  does so once for each event, also with two screens open. Under Settings it can also call when one has finished, or never. Inside tmux only the bell comes through. Agents in other tabs never call. The notification holds the title of the chat or task.

## What you used

Press `s`, or type `openfactory usage`. `--days 30` shows a month and the one before, `--json` gives the numbers to a script.

- **Limits now:** what each agent says of its plan, when it starts again, and how old the number is. What needs a look stands first. When a limit will be used up
  before it starts again, the page says when, as an estimate from the readings of this computer. With fewer than three readings, or only minutes between them, it says nothing.
- **Tokens:** for Claude Code they are counted from the records it keeps on this computer, so work on another computer is not in them. **New** is what was sent for
  the first time and what the model wrote. **From the cache** is what it read once more, and that is most of it: a long chat reads all of itself again with every
  answer. Codex says one number for each day, with the cache in it, so it stands apart. An answer counts on the day it began.
- **By project** shows only the name of the folder. A worktree counts for its project. One that was deleted before it was counted stands under its own name.
- **Your chats and tasks:** which ones used most, and how often each account and model came to its end without an error. That is not the same as good work. With
  fewer than ten cases it says so and gives no verdict.
- **No money.** A plan is not billed by tokens, so the page never turns them into a price.
- **All of it stays on this computer,** in `~/.openfactory/counts/` and `~/.openfactory/limits/`. Only counts are kept, with the names of the records and folders, never
  what was said. The first count of a long history takes a minute or two, and the page fills while it runs.

## Open a line and hand it on

On the screen, `↑` and `↓` choose a line and `Enter` opens it: what it is, why it matters, and what you can do. `Esc` leads back.

- **An open point of the setup** has "Fix it", **a number past its limit** "Look into it", and **something that waits for you** "Talk it through".
- You see the words first. At their end, press the number beside it, and your own agent opens in the same terminal with exactly those. It works by its usual rules, so it asks
  you what it always asks. When you leave it, you are back on the page.
- Claude Code and Codex start this way when they are on your computer. With another agent, give it the words yourself.

## Your own numbers and agents on the screen

**Live factories find their own way onto the screen.** When Claude Code is open in a Git project on this computer, the project joins the list, with
each agent and its branch. It stands under "Not running now" when no agent is open there, or none has worked for half an hour. Two
factories in one repository both show an agent that is open in it. For this, the screen reads the small
files Claude Code keeps for its open sessions, in `~/.claude/sessions` and in the same place of your other accounts: the folder, the name and the
state, never what was said. Other agents show up when you start them with `openfactory run`, or through a command of yours, below.

Press `x` twice to hide a factory. Its project stays as it is, and deleting its file in `~/.openfactory/hidden/` brings it back.

`openfactory` keeps one small file for each factory in `~/.openfactory/factories/`. Two lines are yours to add:

```json
{
  "name": "notes-app",
  "folder": "/Users/you/notes-app",
  "branch": "origin/main",
  "status": ["node", "/Users/you/notes-status.mjs"]
}
```

- `branch`: where finished work lands, when that isn't the main branch.
- `status`: a command of yours that only reads and prints JSON. The screen runs it once a minute, in that folder. It is never read from the
  project, so a project can't start a program this way.

What it prints, each part optional:

```json
{
  "facts": [{ "id": "check-time", "value": 8, "at": "2026-12-25T12:00:00Z", "trend": [12, 9, 8], "over": "3 days" }],
  "working": [{ "who": "builder", "what": "add search", "since": "2026-12-25T11:48:00Z" }],
  "needs": [{ "who": "lead", "what": "Which name?", "why": "Two are free", "link": "https://example.com/42", "since": "2026-12-25T11:30:00Z" }]
}
```

`why` and `link` stand there when the line is opened. `"closed": true` says that only you can read the question where it was asked, so no agent is
offered. The limits for `facts` are the ones under `watch`, above. A fact with `"enough": false` rests on too few cases: it is shown, and never counts
as fine. Agents under `working` take the place of the ones the screen finds, so nobody is counted twice.
