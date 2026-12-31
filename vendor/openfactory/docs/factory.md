# The factory in your project

`factory/` says how your team is set up: who does what, how work moves, and where a person decides. It is plain text, for people and for every
agent. The default is a lead, a builder and a reviewer. **All of it is yours to change.**

```text
factory/
  factory.json      "openfactory": 1, the name, and a model for every role if you want one
  roles/            one page for each role
  workflows/        one page for each kind of work
  extensions/       one page for each service, rule or check they build on, if you have any
```

A project that has a folder called `factory` for something else gets `.factory/` instead.

## Change it

Tell your agent what you want, like *"Add a security reviewer. It reads every change to payments, after the first reviewer."* It then:

1. changes a page, or adds one,
2. runs `openfactory setup`, which adds the files a new role needs in an agent that has role files, like `.claude/agents/` in Claude Code.
   It changes no file that is there,
3. runs `openfactory`, which says where the pages contradict each other or the agent's own files, and repairs that.

`"openfactory": 1` in `factory.json` is what tells this folder from any other called `factory`: without it, nothing here is read.

Whoever wants no reviewer can take it out. Nothing stops that, and the row `second-review` then says that nobody else reads the changes, unless
an agent reviews them in CI.

## A role

`factory/roles/security-reviewer.md`:

```markdown
---
name: Security reviewer
does: reads each change to payments, and reports what opens a door
never: edits, commits or merges
edits: no
reviews: yes
---
# Security reviewer

Look for a way to see, change or pay for something that isn't yours. Give each finding its line and the steps that show it.
```

| At the top | Means |
|---|---|
| `name`, `does` | Who it is, in one line each. Both are needed |
| `never` | What it leaves to others |
| `use` | When to start it. It goes into the agent's own file, where the lead looks for it |
| `edits` | `yes` when it changes files. Without it: no. In Claude Code, a role that edits nothing gets no editing tools. It keeps the shell, so there it is a rule |
| `reviews` | `yes` when it reads what others made |
| `hands-to` | The roles it gives work to, like `builder, reviewer`. So a lead can have leads under it. A role with this line that neither edits nor reviews is one that leads: [`openfactory lead`](run.md#talk-with-the-one-who-leads) opens your AI as it |
| `reaches` | The [extensions](#an-extension) it may use, like `site, brand-voice` |
| `at-once` | How many of it may work at the same time. For the lead to keep: nothing enforces it |
| `model` | The model it runs on, as Claude Code calls it. Without it, `"model"` in `factory.json`, or the agent's own default |

The file's name is the role's name for workflows, with dashes: `security-reviewer`. Each fact is one line of 300 letters at most. Anything else at the top is a mistake, unless it starts with `x-`. Below it, write
whatever the role has to know.

## A workflow

`factory/workflows/payment.md`:

```markdown
---
name: Change a payment
does: from a wish to a payment that is safe
starts: something about paying has to change
done: both reviewers found nothing open, and it is merged
---
# Change a payment

## Build
- By: builder

## Review
- By: reviewer
- Next: build, when a finding breaks something
- Next: security, when nothing is open

## Security
- By: security-reviewer
- Next: build, when a finding opens a door
- Next: merge, when nothing is open

## Merge
- By: lead
- Asks: the person, before it goes live
- Next: end
```

Each heading of the second level is a step, and the first one is where it starts. Up to 50 fit on a page. Under it, each of these is one line that
starts at the edge of the page, like `- By: builder`:

| Line | Means |
|---|---|
| `By` | Who does it: one role, several with commas, or `person` |
| `Next` | Where it goes, and when. Without it: to the step below, or to the end after the last. `end` is the end |
| `Uses` | The [extensions](#an-extension) this step works with. Whoever does the step has to reach them |
| `Asks` | A person decides something here, and what |
| `Changes: nothing` | A role that edits only reads in this step |

Everything else under the heading is text for whoever does it: only a line that starts with one of these words and a colon is read, and none in a
code block or a comment. Numbers in front of a step's name and capital letters don't
matter.

## A workflow with a time

These lines at the top of a workflow let it start by itself, [once you said yes to them](run.md#work-that-starts-at-its-time) with `openfactory schedule on <workflow>`. An `upkeep` could have:

```text
every: Monday 08:00
until: 18:00
at most: 90 minutes
leaves: 50 percent
```

| At the top | Means |
|---|---|
| `every` | When it comes, in the time of the computer: a day of the week, `day` or `weekday` (Monday to Friday) with a time like `07:30`, or `6 hours` |
| `until` | After this time that day's run isn't begun any more. One before the time of `every` means the next morning. Not with hours |
| `at most` | How many minutes agents may work on one run, all its steps and rounds together |
| `leaves` | How much of the plan has to be left to begin. Without it: 30 percent |

It has to have a way to its end without a person for when nothing needs doing: a first step that looks, with `- Next: end, when nothing needs doing`, or a step that may change something, which can say that nothing has to. A department's workflow can't have a time.

## An extension

Roles and workflows are the same for any kind of work. What differs is what they build on: a team that ships code has a host, one that writes
has a website and a voice. Each of those is a page of its own, so you can add, swap or drop it without touching the rest.

`factory/extensions/site.md`:

```markdown
---
name: Our website
does: shows an article to everyone
kind: service
secrets: SITE_TOKEN
asks: yes
---
# Our website

Save as a draft first. Look at the draft on a phone before you publish it.
```

| At the top | Means |
|---|---|
| `name`, `does` | What it is, in one line each. Both are needed |
| `kind` | `service` for something outside, `rule` for what has to be kept, `check` for what says yes or no, `board` for [where your cards are](#a-board). Needed |
| `secrets` | The **names** of the secrets it needs, in capitals with `_` between the words, like `SITE_TOKEN`. Never a value: that stays where you keep your secrets, and one found here fails the check |
| `asks` | `yes` when a person decides before it is used. Every step that uses it then needs an `Asks` line, unless only a person does that step |

A rule can also say [what it refuses](#a-rule-that-holds-by-itself), and then it is held.

OpenFactory connects to nothing and reads no secret. The page tells people and agents what there is, and the check holds the roles and
workflows to it. Only the commands of a board are ever run, and only after your yes.

## A rule that holds by itself

A rule is a page that agents are asked to read, and one that forgets it is stopped by nothing. So a page with `kind: rule` can say what it refuses, once, for every AI you use.
`factory/extensions/database.md`:

```markdown
---
name: Our database
does: keeps the data of our customers
kind: rule
---
# Our database

A migration that ran can't be taken back. Write down the change you need, and the lead adds it.

## Refuses
- Command: prisma migrate reset*
- Command: git push --force*, git push -f
- Edit: migrations/**, except migrations/README.md   Roles: builder, cleaner
- Decides: node scripts/may-edit.mjs
```

Then run `openfactory rules --write`, and commit what it adds: one small script, `factory/hold.mjs`, and a line for it in the hook settings of each AI in use here that has hooks: one whose files are in the project, or one of [your workers](run.md#your-workers). It shows each change, takes no line of yours
away, and doing it twice changes nothing. The script needs Node on the computer and nothing else. It reads the pages each time, so a changed rule holds at once. Whoever is refused hears the first sentence under the title and the name of the page.

| Line | Refuses |
|---|---|
| `Command` | A shell command. It is compared as a whole, and `*` stands for anything: `npm test` is only that, `npm test*` is also `npm test -- one.js` |
| `Edit` | A change to a file, by its path from the top folder of the project. `*` stands for anything here too, so `src/*` is everything under `src/`, and so is `src`. `**/` may also stand for no folder: `**/.env` is each `.env`, at the top too |
| `Decides` | What a program of yours says no to, for what a pattern can't say |

A line can name several, with a comma and a space between them. A command that has a comma and a space in it goes in backticks. `, except ...` takes something out of a `Command` or an `Edit`. For a command it has to cover the whole of it: with `rm -rf *, except rm -rf dist`,
`rm -rf dist src` is refused, and so is `rm -rf dist` with one more option. `Roles:` at the end of a line says for whom it holds: without it, for everyone. An AI has a role in a step that OpenFactory starts, and in Claude Code also as the agent of that name.

**How a command is read.** As text, the way a shell would take it apart. `a && b`, `a; b`, `a | b` and `$(a)` are read one by one. Quoted words, the text of a heredoc and comments are no commands, but what `bash -c` is given is one. A path before the
program's name counts like the name, and `sudo`, `timeout 60`, `npx --yes` or `git -C <folder>` change nothing. A variable that is set is compared only with a pattern that has an `=` in its own first word: `SKIP_CHECKS=*` refuses `SKIP_CHECKS=1 git push`, `export SKIP_CHECKS=1` and `env SKIP_CHECKS=1 git push`, while `node*` lets `node_version=$(cat .nvmrc)` through. `command -v docker` only asks where `docker` is, so it doesn't count as running it. An option in a rule may stand anywhere behind the program, with other words around it: `git push --force*` also refuses
`git push origin main --force-with-lease`. Short ones may be joined: `rm -rf *` also refuses `rm -r -f build`. The long and the short form of an option are two, so name both.
Some words are taken for a command though they are none: those of a `case`, of `[[ ]]` and of a list in brackets. `docker*` also refuses `tools=(docker node)`.

**A program that decides** is started without a shell, in the top folder. It gets one JSON on its input, the same for every AI: `{"what":"command","command":"npm run seed","role":"builder","folder":"/home/me/shop"}`, or for files
`{"what":"edit","paths":["src/a.js"],...}`. `role` is left out when there is none. Exit code 0 lets it happen, and 2 refuses with what it printed as the reason. Any other end lets it happen and says so on the error output of the hook, and so does
one that takes longer than 5 seconds.

**Who holds it.** `openfactory rules` says it for each AI in use here:

| | Before it happens | After a step that OpenFactory started |
|---|---|---|
| `Edit` | In an AI with hooks | In every AI: a file the role may not change makes the step fail, with the rule and the file. Nothing is undone |
| `Command`, `Decides` | In an AI with hooks | Not looked at. No program that decides is asked then, about files neither |

- **It catches mistakes, and no one who wants to get around it.** A script can do what the command may not, and a command can write a file without the edit being seen before. What must never happen needs a lock at the place where it happens: a protected
  branch, a database user without that right.
- **Some AIs wait for your yes** before they run a project's hook, and `openfactory rules` says what to do. Codex passes a hook over until you allowed it, and always in a step that OpenFactory starts.
- **On Windows, Codex and Antigravity CLI hold no rule before it happens,** as far as we know: nobody could try their hook there. The look at the files after a step is the same.
- **A fault stops nobody.** A page the script can't read refuses nothing, and `openfactory check` finds it. After a step only files are compared that Git doesn't ignore, and none in a repo inside this one.
- **A project in a folder of a bigger repo:** its rules hold for the files in that folder, and the rules at the top of the repo hold too. A step works at the top of the repo, where an AI doesn't see the hook settings of a folder below. So there `Command` and `Decides`
  aren't held, and `Edit` is found after a step that you started from that folder.
- A rule of a department holds in the whole project too, unless it names roles.

## A board

Your team keeps its work somewhere already: issues, tickets, cards. An extension with `kind: board` names the commands that reach it. You write what they
do, and OpenFactory knows no board. [Places](run.md#work-from-your-board) then take the next card by themselves. A factory can have one board, and its departments have none of their own.

| At the top | What the command does | Exit code 0 means |
|---|---|---|
| `list` | Prints the cards that may be taken now, the best first, as JSON: a list with an `id` and a `title` for each, and `text`, `workflow` and `link` where there are any | It printed them |
| `take` | Takes the card `{id}` | The card is ours now. With any other code somebody else has it |
| `note` | Writes `{text}` on the card `{id}` | It is written |
| `close` | Closes the card `{id}`, with the last handover as `{text}` | It is closed |
| `workflow` | No command: the way a card goes that names none | |

`list` and `take` are needed.

- **A command is started without a shell,** word by word as it stands there. Quotes, `|` and `$(...)` mean nothing in it. What needs them goes into a script.
- **`{id}` and `{text}` are a word of their own,** never the first one, and each becomes one argument. Never have a shell read them: they hold what others wrote.
- **`take`, `note` and `close` may run twice for one card,** after a place was cut off. `take` has to say 0 again for whoever has the card already: it runs in the
  folder of the task, on its branch, and is the same both times. The others run in your project's folder. A `take` that can't reach its board and ends with an error gives the card up:
  only one that runs into its time limit is tried again.
- **Each has a minute,** and `list` may print 1 MB. The first 100 cards are read, a title up to 200 letters and a text up to 20,000. An `id` begins with a letter or a digit and has no spaces.

This one keeps its cards in the folder `~/cards`, each a file like `12.md` with its title in the first line. The page is `factory/extensions/cards.md`:

```markdown
---
name: Our cards
does: holds what we want done
kind: board
list: node factory/board.mjs list
take: node factory/board.mjs take {id}
note: node factory/board.mjs note {id} {text}
close: node factory/board.mjs close {id} {text}
workflow: feature
---
# Our cards

Who wants something writes a card. The oldest number comes first.
```

And `factory/board.mjs`, on macOS and Linux:

```js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cards = process.env.CARDS ?? path.join(os.homedir(), 'cards');
const [does, id, text] = process.argv.slice(2);
const at = (name) => path.join(cards, name);
const [open, taken, done] = ['md', 'taken', 'done.md'].map((end) => at(`${id}.${end}`));
if (does !== 'list' && !/^\d+$/.test(id)) process.exit(1);

if (does === 'list') {
  const free = fs.readdirSync(cards).filter((f) => /^\d+\.md$/.test(f) && !isLink(at(f.replace('.md', '.taken'))));
  console.log(JSON.stringify(free.sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).map((f) => {
    const [title, ...rest] = fs.readFileSync(at(f), 'utf8').split('\n');
    return { id: f.replace('.md', ''), title, text: rest.join('\n').trim() };
  })));
}
if (does === 'take') {
  if (!fs.existsSync(open)) process.exit(1);
  // A link is there whole or not at all, so one gets the card. It says which folder has it, and that one gets it again.
  try { fs.symlinkSync(process.cwd(), taken); } catch { if (!isLink(taken) || fs.readlinkSync(taken) !== process.cwd()) process.exit(1); }
}
if (does === 'note' || does === 'close') {
  const card = fs.existsSync(done) ? done : open;
  if (!fs.readFileSync(card, 'utf8').includes(text)) fs.appendFileSync(card, `\n---\n${text}\n`);
  if (does === 'close' && card === open) fs.renameSync(open, done);
}
function isLink(file) { try { return fs.lstatSync(file).isSymbolicLink(); } catch { return false; } }
```

For GitHub issues it could look like this. **We have not tried this one.** Two people who take the same issue at once both get it here, because `gh` can't tell who
was first. With more than one computer, put `take` into a script that can:

```markdown
---
name: Our issues
does: holds what we want done
kind: board
list: gh issue list --label ready --search no:assignee --json number,title,body,url --jq [.[]|{id:.number,title,text:.body,link:.url}]
take: gh issue edit {id} --add-assignee @me
note: gh issue comment {id} --body {text}
close: gh issue close {id} --comment {text}
workflow: feature
---
```

## A standard of its own

Without more, a factory is held to the [nine rows](../STANDARD.md) of OpenFactory, which look at a project that ships code. A team that makes
something else brings its own in `factory.json`:

```text
"standard": [
  "instructions",
  { "id": "second-review", "title": "Someone else reads every article" },
  { "id": "sources", "station": "check", "title": "Every fact has a source",
    "why": "A wrong fact costs readers.", "file": "guide.md", "says": "link each fact" },
  { "id": "readers", "station": "find", "title": "We know what readers ask", "why": "Else we guess." }
]
```

- **A row of ours** is named by its id, and is tested the way we test it. It can have a title of its own.
- **A row of yours** needs a `station` (find, build, check or ship), a `title` and a `why`. With a `file`, the check looks whether it is there, and
  holds the words in `says`. Without one, a person [answers it](../STANDARD.md).
- `instructions` always stays: that row is where a broken setup shows.

Two things keep a short list honest. Every report says how many rows of ours are left out, and `openfactory` names them. And what is broken
is still found and still fails, under `instructions`: a key in a file, an open door in the settings, a file nothing can read.

## The same team in every project

```bash
openfactory save ours           # in the project that has the team
openfactory setup --from ours   # in any other one
```

`save` keeps the roles, workflows, extensions and departments, and from `.openfactory.json` the limits you watch and what you expect, in `~/.openfactory/teams/`.
It names the files next to them that stay behind, like a script. For rules that refuse something, run `openfactory rules --write` in the new project. The commands and the answers of the project
stay behind, because the next one has its own. `openfactory save` alone lists your teams, and saving under the same name again renews it for the next project:
those that started with it keep what they have. A project that has a `factory/` already is left alone, and one
with an `.openfactory.json` of its own keeps that file.

To share a team, share its project: `openfactory setup --from ../their-project` takes it straight from the folder. Files with a key in them are refused.

## Departments

One project can hold several teams. Each stands in `factory/departments/<name>/` and has the form of a factory: its `factory.json`, roles,
workflows, extensions and standard. SEO next to software looks like this:

```text
factory/
  factory.json  roles/  workflows/  extensions/     the main one
  departments/
    seo/
      factory.json  roles/  workflows/  extensions/
```

`openfactory add seo` puts a first version of that one in place: a lead, a researcher, a writer and an editor, two workflows, and what they
build on. It is new and has not run on real pages yet, so read it as a start. It adds files and changes none.

- A department can use the extensions of the main factory, like a brand voice, and has more of its own, under other names. What the main
  factory asks a person first, a department asks too.
- Every role needs a name nobody else has, like `seo-writer`: an agent knows a role by its name alone.
- Its answers and expectations go into a `.openfactory.json` in its own folder.
- `openfactory` shows each department with its own rows, and `check` passes when all of them do. What is broken in the project as a
  whole, like a key in a file, is said once, by the main factory. What is broken in a department's own pages always fails there.

## What the check finds

| It says | Row |
|---|---|
| A step, a role or a page that is named and isn't there, a step nobody reaches or leaves, a field it doesn't know | `instructions` fails |
| An agent's own file that lets a role do what its page says it doesn't, or the other way round | `instructions` fails |
| A line under `## Refuses` it doesn't know, a role there that doesn't exist, a rule that an AI in use here isn't told about, and a hook for it that points to nothing | `instructions` fails |
| A script for the rules that is older than this version's, or was changed by hand | worth a look |
| A time nobody can read, a limit that isn't one, and a workflow with a time that can't end without a person when nothing needs doing | `instructions` fails |
| A board without `list` or `take`, a placeholder we don't fill in or as the first word, a sign nobody can see in a command, or a second board | `instructions` fails |
| A step that uses what its role doesn't reach, or that should ask a person and doesn't, and a secret that isn't just a name | `instructions` fails |
| A way through a workflow on which nobody else reads what a role made, and which way that is | `second-review` fails |
| A role with no file in an agent that could have one | worth a look |

It reads the pages. It can't see whether an agent followed them: that takes the project's own check, the review and
[your own numbers](good-to-know.md#watch-your-own-numbers). [`openfactory run`](run.md#follow-a-whole-workflow) takes a
task along a workflow, until a person is needed.
