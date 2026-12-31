# What we measured

Small numbers, on small made-up projects, on one Mac. They show where the setup changed what agents do, and where it didn't. They don't show
that your project gets better. Did you try it on yours? [Tell us what happened](https://github.com/AgentlyLabs/openfactory/issues), the bad parts first.

## Does the setup itself work?

"Tried" in the README means an existing setup, code without one and an empty folder, each on a small sample project. With version 1.1.0, 24 December
2026: one pasted message, no answer from anyone, and the audit run by us afterwards.

| | Broken setup | Code, no setup | Empty folder | Time |
|---|---|---|---|---|
| Claude Code, on Sonnet 5.6 | 6 and 5 of 9 | 7 and 7 of 9 | 4 and 4 of 9 | 25 to 82 s |
| Codex, on `gpt-6-luna` with high effort | 7 of 9 | 7 of 9 | 4 of 9 | 48 to 216 s |
| Codex, on `gpt-5.6-terra` | 7 of 9 | 7 of 9, one of them on the team's word | 4 of 9 | 64 to 310 s |
| Codex, left on its defaults | 5 or more in 2 of 6 | 5 or more in 2 of 6 | 4 or 5 of 9 in 3 of 3 | 14 to 207 s |

- **What stays open is mostly the person's:** whether work runs on a schedule, and which tools are connected. An empty folder has no program yet, so
  the rows about checking one come with the first job.
- **Claude Code** left its settings file to the person in both broken setups, and once wrote no CI file.
- **Codex on its default** read the steps, then ended its turn with a plan or a question in 8 of 12 projects with code. We changed the wording between
  those runs, and it still happened. Once it reported files it had never written: look at `git status`, not only at the report.
- **Codex on `gpt-5.6-terra`** answered one row for the team, which the steps forbid.
- We read the reports of three of the four longer Codex runs. All three say that they broke rules in a copy and saw the check fail.

## Does later work go through the factory?

Measured with version 1.0.0, whose setup still showed a proposal first.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="diagrams/results-dark.svg">
  <img src="diagrams/results-light.svg" width="100%" alt="Twenty-four sessions, six in each column. The same numbers are in the table below.">
</picture>

With Claude Code it did in this test. **With Codex only partly.** Each set up an empty folder with a small web app. Then 24 fresh sessions got
one sentence each: a feature, a planted bug or an Excel download. Half of them worked on the same app without the instructions and without
the check the setup wrote. Claude Code's still had its unit tests then, Codex's had no tests.

| Out of 6 sessions each | Claude Code with | without | Codex with | without |
|---|---|---|---|---|
| Ran the app, with the check command or by hand | 6 | 4 | 5 | 0 |
| A second agent reviewed the change | 6 | 0 | **0** | 0 |
| Added a test for a new feature (of 4) | 4 | 4 | **0** | 0 |
| What was asked works | 6 | 6 | **4** | 5 |
| Time for all six | 571 s | 150 s | 261 s | 253 s |

- **Claude Code:** the setup added the review, and a test command that starts the app. It took almost four times as long, and all 12
  results worked, with the setup and without.
- **Codex:** it runs the one check command, and that is what the setup changed. It never tried a feature it had just built. Nobody reviewed its
  work, and it didn't say so: its setup had left out the line that asks for that.
- **4 against 5 is within chance.** Each side delivered one Excel file that doesn't open. With the setup the check stayed green on it. The
  other miss changed nothing and said so.
- **Planted faults:** both projects' checks caught both, but Codex's first check missed one, until we asked again for the proof. With that
  fault in, its check prints the error and then hangs. Its app also has a wrong date late in the evening, and its check doesn't see it.
- This is one small app and two sessions per case. Pull requests, CI and merging are not tested.

## Can an agent change the team?

Measured on builds of 1.8.0. In a small shop project, each agent got one sentence: add a security reviewer for payments, after the normal
reviewer, skipped for small text fixes, and a person approves payment changes.

- **Claude Code** did all of it in both tries, had the change reviewed, and left nothing for the check to find in the team.
- **Codex** did it in the last of four tries. In the first three, the new review led nowhere or in a circle. The check named the fault, and
  Codex mostly passed it on instead of repairing it. After each try we made the guide and the messages clearer. In the last one the route was right, but it
  wrote the agent file by hand with a wrong name and didn't mention it. Nobody reviewed its change.
- So after Codex changes the team, run the check yourself, and tell it to repair what it finds.
- This is one project and one request.

## What to know about each agent

- **Claude Code** needs your click before it changes `.claude/settings.json`. Without it, that one file stays as it was, and you get the
  text to put there yourself.
- **Give Codex time to think.** Start it with `codex -c model_reasoning_effort="high"`, or choose the effort with `/model`. On its default it often stops
  before it has written anything. Then say "go on".
- **Codex's sandbox** lets no program open a port while network access is off, which is the default. A check that starts a server fails there
  until you allow that command. Our tests ran with network access on.
- **Codex's sandbox can refuse `git init`** in an empty folder. Then that one command is yours.
- **Start with everything committed,** so Git can bring back any line. One earlier Codex run had a file deleted for a while.
- **The first job starts with questions.** After the setup, say what you want to build. The agent answers with its best guesses, and "yes" starts the work.
- Gemini CLI, Grok Build and OpenCode have a guide from their docs, and we have not run a whole setup with them yet. Other agents have no guide so far.
