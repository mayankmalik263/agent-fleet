#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AGENTS, AGENTS_DIR } from './agents.mjs';
import { ANSWERS_FILE } from './audit.mjs';
import { change, extras, keep, plan, planDepartment, put, tooWide } from './base.mjs';
import { git, program, readInside } from './read.mjs';
import { cleanEnv, endAll, hide, remember, statusOf, withLive } from './factories.mjs';
import { history } from './history.mjs';
import { clean, cleanLines as lines } from './keys.mjs';
import { depthOf, show } from './open.mjs';
import { frame, leftOf, SAID, soonest } from './screen.mjs';
import { accounts, askAccount, usable } from './accounts.mjs';
import { howItWent, ownWork } from './analytics.mjs';
import { agree, allChanged, ask, boardOf, boardOn, rowsOf, toChanged, toOwnBoard } from './board.mjs';
import { chats } from './chats.mjs';
import { setDepth } from './draw.mjs';
import { lastDays, usage } from './usage.mjs';
import { usagePage } from './usage-page.mjs';
import { counted, paces, toPace, verdict } from './pace.mjs';
import { toPage } from './page.mjs';
import { toBoard, toDiff, toText } from './report.mjs';
import { installed, leadChat, list, load, shortOf, standing, start, step, worked, workers } from './run.mjs';
import { auditInTime } from './limit.mjs';
import { limitProblem, toWatch, watch } from './watch.mjs';
import { inWords, look, meant, restartPlace, roleOf, startPlaces, states, stay, stopPlace, toPlaces, toRestart, toTasks } from './crew.mjs';
import { addTask, flowFor, move, ofBoard, schedules, taskId, needs, tasks as listed, waitingSchedules } from './list.mjs';
import { answer as answerTo, goesNow, need, noteFor, toNeed, toNeeds } from './needs.mjs';
import { byPerson, doerOf, factoryOf, flowOf, leadOf, follow as goAlong, talk, teamOf as rolesOf, whereTo, before as earlier } from './flow.mjs';
import { assign, whoDoes, chosenFor } from './roles.mjs';
import { allow, allowed, inShort, roomOf, TERMS } from './standin.mjs';
import { agreeTime, termsOf, toSchedule, toWaiting } from './schedule.mjs';
import { greets, set, withPresets } from './who.mjs';
import { asBefore, lastWith, opening, refusal, remember as openedWith, wayIn } from './lead.mjs';
import { goals, toGoals } from './goals.mjs';
import { planRules, toChange, toRules } from './rules.mjs';
import { save, saved, teamIn, teamOf } from './teams.mjs';
import { byNpm, latest, mayLook, newer, update } from './update.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const REPO = pkg.homepage;
const COMMAND = Object.keys(pkg.bin)[0];
const RUN = 'npx --yes github:AgentlyLabs/openfactory';
const GUIDES = { setup: 'steps/setup.md', fix: 'steps/fix.md', build: 'steps/build.md', new: 'steps/new-project.md', 'first-job': 'steps/first-job.md', standard: 'STANDARD.md', factory: 'docs/factory.md', goals: 'docs/goals.md', ...Object.fromEntries(AGENTS.map((a) => [a.id, `agents/${a.id}.md`])) };
// Each names the package too: an agent that can't open the page searches for the name, and other projects share it.
const follow = (job) => `Run \`${RUN} ${job}\` and follow it to the end, without asking me anything. More: ${REPO}`;
const JOBS = {
  new: { ask: `Set up this empty folder for coding agents. ${follow('new')}`, does: 'Sets up how the work goes in an empty folder. Then you say what you want to build.' },
  setup: { ask: `Set up OpenFactory in this project: ${REPO}`, does: "Gives this project the setup it is missing. Your app's code stays as it is, and nothing is committed." },
  fix: { ask: `Repair the agent setup of this project. ${follow('fix')}`, does: 'Makes the setup you have true again, and adds nothing new.' },
};

const HELP = `${COMMAND} ${pkg.version}
Sets up a project for coding agents, and tests it against the OpenFactory standard. Sends nothing.
"new" and "setup" add the building blocks that are missing, as new files. "rules --write" adds a line to the settings of an AI. "lead", "run", "start" and "restart" start agents of yours. "task", "answer", "note", "allow", "board" and "schedule" write down what you say, and a board you turned on is asked with its own commands. All the others only read.

  ${COMMAND} new               start a project in an empty folder
  ${COMMAND} setup [folder]    set up a project that has code (--plan shows the files and writes none)
  ${COMMAND} fix [folder]      repair a setup that is no longer true

  ${COMMAND} save <name>       keep the team of this project, to start others with it. Alone it lists your teams
  ${COMMAND} setup --from <name>
                              start with a team you saved, or with the one in another project's folder

  ${COMMAND} add <factory>     put one more department next to your team: ${extras().join(', ')} (--plan shows the files)

  ${COMMAND} [folder]          look: what works, what is broken, what is missing
  ${COMMAND} report [folder]   the score and the work in numbers (--html > report.html makes a page)
  ${COMMAND} check [folder]    for CI: exit 1 unless every row passes
  ${COMMAND} rules [folder]    what the rules of your factory refuse, and which AI holds that (--write adds the script and the hooks for it)
  ${COMMAND} pace [folder]     what was shipped, how fast and how much was repair: 7 days against the 7 before (--branch <name>)
  ${COMMAND} goals [folder]    your big pieces of work, and what is off in each: exit 1 when one needs a look
  ${COMMAND} watch [folder]    your own numbers against your own limits: exit 1 when one needs a look (--facts <file>)

  ${COMMAND} open [folder]     every factory of yours on one screen; a folder joins the list (--json: read once, no screen)

  ${COMMAND} accounts          your AI plans in one place, and what is left of each. Needs no factory (--json: asked once, no screen)
  ${COMMAND} usage             what is used of each plan, and by what (--days 30, --json)

  ${COMMAND} lead [role]       talk with the one who leads: your own AI, in this terminal, knowing the list, the places and what needs you. It puts work on the
                              list and follows it. --with <worker> says which AI. Without a terminal it prints what that chat begins with

  ${COMMAND} run "<task>"      give a task to an agent, in a worktree of its own. For projects you trust
      --with <worker>         which one, from ~/.openfactory/workers.json or the agents found here
      --workflow <name>       follow a page of factory/workflows/, with a fresh agent for each step, until a person is needed
      --review-with <worker>  another one for the steps that only read
                              without these two, the AI you chose for each role on the Setup page works
                              --answer "<text>" replies to a question, --next <step> goes on after a step you did yourself
      --on <id>               go on with a task: another worker takes over, or --as reviewer reads it
                              --say "<words>" talks to its newest agent, or to that of step n with --to <n>, once it has stopped
                              "run" alone lists your tasks and workers

  ${COMMAND} task "<task>"     put a task on the list of this project, and places work on it (--workflow <name>)
                              --first <id> puts one before the others, --back <id> takes one off before it is begun
  ${COMMAND} tasks             the list: what waits, what is in work, what needs you (--json). --at-once <n> says how many of a project may be in work
  ${COMMAND} needs [id]        what waits for you in every project, the longest wait first. With an id: all of it, and the ways to go on (--json)
  ${COMMAND} answer <id> "<text>"
                              answer a question, or tell the agent that does a stuck step again. The task goes back on the list
      --next <step>           go on after a step that was yours, also with a text for whoever comes next. "end" closes the task
      --at <n>                only when it still stands at step n, as "needs <id>" writes it
  ${COMMAND} note <id> "<words>"
                              words for a task that runs or waits its turn: the next step reads them, once
  ${COMMAND} board [on|off]    the board of this project, its commands and what is on it. "on" agrees to exactly these commands, on this computer:
                              places then take cards from it, and write on them how it goes. "off" takes that back
  ${COMMAND} schedule          the workflows of this project that have a time: when each comes next, and how the last runs ended
                              "on <workflow>" agrees to exactly this time and its limits, on this computer. "off <workflow>" takes that back
  ${COMMAND} start <role>      start a place: it keeps running when this terminal closes, and has one step after another of that role
                              done by a fresh agent. One for the role that leads looks at stuck tasks. --count <n> starts several, --with <worker> says which AI. macOS and Linux
  ${COMMAND} allow <worker>    let it stand in, in every project, when the worker of a place has no room. Several names at once are fine
                              Alone it lists who may, and how much room each has. --not <worker> takes one back
  ${COMMAND} agents            every place, and which task and step it is on (--json)
  ${COMMAND} look <name>       what its agents say, until it ends or you press Ctrl-C. The place goes on
  ${COMMAND} stop <name>       end a place and the step it is on. The task stays, for another place. A role or "all" works too, in every project
  ${COMMAND} restart <name>    start it again. A role or "all" starts only what went down by itself

  ${COMMAND} guide [name]      print the steps for an agent to follow
                              names: ${Object.keys(GUIDES).join(', ')}

  ${COMMAND} update            install the newest version. The screen says when there is one

  --json              everything, as JSON
  --compare <file>    compare with an earlier --json output
  --only-broken       with check: fail only on what is broken (✗), not on gaps
  --version, --help

A folder that is called like a command: ./setup`;

const fail = (message) => { console.error(`${message}\n\n${HELP}`); process.exitCode = 2; };

// Something about this project or this team, not about how the command was typed: the list of commands would only bury it.
const say = (message) => { console.error(message); process.exitCode = 2; };
const audit = (dir) => { try { return auditInTime(dir); } catch (e) { if (!e.late) throw e; console.error(e.message); return process.exit(2); } };

const jobFor = (r) => (r.facts.start === 'empty' ? 'new' : r.facts.start === 'setup' && everything(r).some((f) => f.level === 'problem') ? 'fix' : 'setup');
const atTerminal = () => process.stdin.isTTY && process.stdout.isTTY;

const everything = (r) => [...r.findings, ...(r.departments ?? []).flatMap((d) => d.findings)];
const contradicts = (r) => everything(r).some((f) => ['bad-factory', 'role-differs'].includes(f.id));

function forAgent({ facts: { start }, meets, findings, departments }) {
  if (contradicts({ findings, departments })) { console.log('\nNext, for a coding agent: the pages of the factory contradict each other or an agent\'s own file (✗ above), so a team that follows them gets stuck. Repair each one\nnow, then run this again until none is left. Report after that, not before.'); return; }
  console.log(`\nNext, for a coding agent:${meets ? '' : `
- Asked to set this project up? Run this now, and follow it without a question: ${RUN}#v${pkg.version} ${start === 'empty' ? 'new' : 'setup'}
- In the middle of it? Fix the rows above that this project can meet, and run this again. Where there is no program yet, the
  rows that need one wait for the first job.`}
- Finishing a setup? This audit can't see whether the project's check uses the program. Copy the project to a new temporary
  folder. For each rule that must never be wrong, break its line of the program there, not a test, run the check and see that rule's test fail.
  Never break anything in the project itself.
  Then end with these lines, "not checked" where that is the truth: Before and after · Added or changed ·
  The check passes · It uses the program by · The check fails when a rule is broken · Bugs I found and left alone · Waiting on you · Not checked · A first job, if you want one.`);
}

// Those that can work now, for the choice nobody made. An agent that is here but not signed in, or whose plan is used up, is no good second one.
async function signedIn(names, settled) {
  if (settled || names.length < 2) return names;
  const asked = await Promise.all(accounts().filter((a) => names.includes(a.name)).map((a) => askAccount(a).catch(() => a)));
  const out = asked.filter((a) => !usable(a)).map((a) => a.name);
  const good = names.filter((n) => !out.includes(n));
  if (good.length && out.length) console.error(`Left out: ${out.join(', ')}. Not signed in, or its plan is nearly used up`);
  return good.length ? good : names;
}

// Puts the building blocks in place and says so, before any agent has done a thing.
function build(r, dir, job, dry, asJson, team) {
  let files;
  try { files = plan(dir, { ...r.facts, departments: (r.departments ?? []).map((d) => d.facts.factory) }, `${RUN}#v${pkg.version}`, team); } catch (e) { say(e.message); return false; }
  const list = (some) => some.map((f) => `  ${f.file.padEnd(Math.max(...some.map((x) => x.file.length)))} ${f.why}`).join('\n');
  const stays = team?.limits && !files.some((f) => f.file === '.openfactory.json') ? 'Your .openfactory.json stays as it is, so the limits of the saved team were not added.' : null;
  if (stays && (dry || asJson)) console.error(stays);
  if (dry) return console.log(files.length ? `Would add these new files, and change none:\n\n${files.map((f) => `=== ${f.file}\n${f.text}`).join('\n')}` : 'No file would be added: what is missing here belongs in files you have.');
  const before = keep({ ...r, tool: pkg.version });
  const { done, refused } = put(dir, files);
  if (job === 'new' && git(dir, ['rev-parse']).status !== 0 && !fs.readdirSync(dir).includes('.git') && git(dir, ['init', '-q']).status !== 0) console.log('Git could not start here. Run this: git init');
  const now = audit(dir);
  if (asJson) return console.log(JSON.stringify(clean({ version: 1, tool: pkg.version, job, files: done.map(({ file, why }) => ({ file, why })), refused: refused.map((f) => ({ file: f.file, why: f.error })), rows: { of: now.rows.length, before: r.met, now: now.met }, ask: JOBS[job].ask }), null, 2));
  console.log(done.length ? `The building blocks are in place. New files, nothing changed or committed:\n${list(done)}` : files.length ? 'No file could be added.' : 'This project has a setup already. Nothing was added or changed: the steps below say what to repair.');
  if (stays) console.log(stays);
  if (refused.length) console.log(`Refused here, so write these yourself:\n\n${refused.map((f) => `=== ${f.file} (${f.error})\n${f.text}`).join('\n')}`);
  console.log(`This is the base: rules an agent can follow. What stands in angle brackets is open, and no check of this project was run yet.\nRows that pass: ${r.met} of ${r.rows.length} before, ${now.met} now.${before ? ` The result before is in ${before}` : ''}\nOnce these files are committed, the person begins with: ${RUN}#v${pkg.version} lead\n`);
  return undefined;
}

// Keeps the team of a project under a name, to start others with. Without a name it lists what is kept.
function saveTeam(name, dir) {
  if (!name) { const all = saved(); return console.log(all.length ? `Your teams:\n${all.map((n) => `  ${n}`).join('\n')}\n\nStart a project with one: ${COMMAND} setup --from ${all[0]}` : `No team kept yet. In a project with a factory/: ${COMMAND} save <name>`); }
  try {
    const { team, left } = teamIn(dir, audit(dir));
    const again = save(name, team);
    return console.log(`${again ? 'Saved again' : 'Saved'}: ${name}, with ${team.files.length} files${team.limits ? ' and your limits' : ''}.\nIn any other project: ${COMMAND} setup --from ${name}\nThe commands and the answers of this project stay here.${left.length ? `\nNot part of a team, so these stay here too:\n${left.map((f) => `  ${clean(f)}`).join('\n')}` : ''}`);
  } catch (e) { return say(e.message); }
}
// A team by its name, or straight from the folder of a project that has one.
function teamFrom(name) {
  const kept = teamOf(name);
  if (kept) return kept;
  if (!/[\\/]/.test(name) && name !== '..' || !fs.existsSync(name) || !fs.statSync(name).isDirectory()) throw new Error(`No team called ${clean(name)}. ${saved().length ? `There are: ${saved().join(', ')}` : `Keep one first: ${COMMAND} save <name>`}. A project's folder works too, as ./path`);
  return teamIn(name, audit(name)).team;
}

// What the rules refuse and who holds that. With `write`, the script and the line for it in the settings of each AI, and nothing else.
function tellRules(dir, write) {
  if (dir === '.' && fs.existsSync('rules') && fs.statSync('rules').isDirectory()) console.error(`There is a folder called rules here too. To look at it as a project: ${COMMAND} ./rules\n`);
  const { facts } = audit(dir);
  if (!facts.factory) return say(`This project has no factory, so it has no rules to hold. "${COMMAND} setup" makes one`);
  const { home } = facts.factory;
  let mine = [];
  try { mine = workers(AGENTS, dir); } catch (e) { console.error(clean(e.message)); }
  const agents = AGENTS.filter((a) => facts.agents.includes(a.id) || mine.some((w) => w.agent === a.id));
  const show = () => toRules(dir, home, agents, mine.filter((w) => !w.agent).map((w) => w.name));
  if (!show().rules.length) return console.log(`No rule here refuses anything. A page in ${home}/extensions/ with "kind: rule" can, under "## Refuses": ${COMMAND} guide factory`);
  const files = planRules(dir, home, agents);
  const shown = (f) => (f.left ? `${f.file} stays as it is: ${f.left}.` : f.before === null ? `${f.file} is new${f.file.endsWith('.json') ? `:\n${toChange('', f.after)}` : ''}` : f.file.endsWith('.json') ? `${f.file} changes:\n${toChange(f.before, f.after)}` : `${f.file} is renewed.`);
  if (files.some((f) => f.left)) process.exitCode = 1;
  if (!write) return console.log(lines(`${show().text}${files.length ? `\n\n"${COMMAND} rules --write" would do this:\n\n${files.map(shown).join('\n')}` : ''}`));
  for (const f of files) {
    console.log(lines(shown(f)));
    if (f.left) continue;
    try { if (f.before === null) { const { refused: [no] } = put(dir, [{ file: f.file, text: f.after }]); if (no) throw new Error(no.error); } else change(dir, f.file, f.before, f.after); } catch (e) { process.exitCode = 1; console.log(clean(`${f.file} could not be written: ${e.message}`)); }
  }
  return console.log(lines(`${files.some((f) => !f.left) ? '\nCommit this, so that your team and each step have it too.\n\n' : files.length ? '\n' : 'Nothing to add.\n\n'}${show().text}`));
}

// One more department, as new files. It needs the main team, which it stands next to.
function addDepartment(name, dir, dry) {
  if (!extras().includes(name)) return fail(`${name ? `No factory called ${name}` : 'add needs a name'}. There are: ${extras().join(', ')}`);
  if (tooWide(dir)) return fail('This is your home folder or the whole disk. Go to the folder of one project first.');
  const { facts } = audit(dir);
  if (!facts.factory) return fail(`This project has no factory/ to stand next to yet. "${COMMAND} setup" makes one where there are no roles so far. With roles of your own, "${COMMAND} guide factory" says how to write them down there`);
  const home = `${facts.factory.home}/departments/${name}`;
  if (fs.existsSync(path.join(dir, home))) return fail(`${home} is there already, and stays as it is`);
  const { files, problem } = planDepartment(facts, name);
  if (problem) return fail(`${name} doesn't fit next to your team yet, so nothing was added. ${problem.file}: ${problem.message}`);
  const list = (some) => some.map((f) => `  ${f.file.padEnd(Math.max(...some.map((x) => x.file.length)))} ${f.why}`).join('\n');
  if (dry) return console.log(`Would add these new files, and change none:\n\n${list(files)}`);
  const { done, refused } = put(dir, files);
  if (refused.length) { process.exitCode = 1; console.log(`Refused here:\n${refused.map((f) => `  ${f.file} (${f.error})`).join('\n')}\n`); }
  return console.log(`${done.length ? `New files, nothing changed or committed:\n${list(done)}` : 'No file could be added.'}\n\nNext: fill in ${home}/extensions/, where your own tools and rules go. Then run ${COMMAND}: it says what is still open.`);
}

// For a person at a terminal: what this job does, the words to paste, and their own agent one key away.
async function handOver(job, dir) {
  const { ask, does } = JOBS[job];
  console.log(`\n${does}\nPaste this into your coding agent, inside this project:\n\n  ${ask}\n`);
  const found = AGENTS.filter((a) => a.tested).map((a) => ({ ...a, file: program(a.command, dir) })).filter((a) => a.file);
  if (!found.length) return;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Or open it here: ${found.map((a, i) => `${i + 1} ${a.name}`).join(', ')}. Number, or Enter to stop: `);
  rl.close();
  const agent = found[Number(answer) - 1];
  if (agent) process.exitCode = spawnSync(agent.file, [ask], { stdio: 'inherit', cwd: dir, env: cleanEnv(fs.realpathSync.native(dir), { own: true }) }).status ?? 1;
}

// Reads two files, compares and says so. Both are the team's: the limits in the project, the numbers wherever its job wrote them.
function watched(dir, file, asJson) {
  const read = (what, get) => { try { return JSON.parse(get()); } catch { fail(`Can't read ${what} as JSON`); return null; } };
  const own = read(ANSWERS_FILE, () => readInside(dir, ANSWERS_FILE));
  if (!own) return undefined;
  const limits = Object.entries(own.watch ?? {});
  if (!file && !limits.some(([, l]) => l?.from)) return fail('watch needs --facts <file>: the numbers your own job wrote');
  const facts = file ? read(file, () => fs.readFileSync(file, 'utf8')) : { facts: [] };
  if (!facts) return undefined;
  if (!limits.length) return fail(`${ANSWERS_FILE} has no "watch" with your limits yet`);
  const wrong = limits.map(([id, l]) => [id, limitProblem(l)]).find(([, why]) => why);
  if (wrong) return fail(`${ANSWERS_FILE}: "${wrong[0]}" ${wrong[1]}`);
  if (!Array.isArray(facts.facts)) return fail(`${file} needs a "facts" list`);
  const rows = clean(watch(own.watch, [...facts.facts.filter((f) => !own.watch[f?.id]?.from), ...counted(own.watch, paces(dir).pace)]));
  if (rows.some((r) => r.state !== 'ok')) process.exitCode = 1;
  return console.log(asJson ? JSON.stringify({ version: 1, tool: pkg.version, rows }, null, 2) : toWatch(rows, { name: clean(path.basename(path.resolve(dir))), paint }));
}

// Set by a Git hook that called us, these would send every Git command of the worker to the person's own folder.
const leaveHook = () => { for (const k of Object.keys(process.env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|OBJECT_DIRECTORY|NAMESPACE)$/.test(k)) delete process.env[k]; };

// The list of tasks, and the places that work on it.
async function runCrew(command, argv) {
  leaveHook();
  const all = (dir) => withPresets(workers(AGENTS, dir));
  const value = (of, flag) => { const i = command === of ? argv.indexOf(flag) : -1; return i < 0 ? undefined : argv.splice(i, 2)[1] ?? ''; };
  let [who, many, name, flow, first, back, most] = [['start', '--with'], ['start', '--count'], ['start', '--stay'], ['task', '--workflow'], ['task', '--first'], ['task', '--back'], ['tasks', '--at-once']].map(([of, flag]) => value(of, flag));
  const lists = ['agents', 'tasks'].includes(command);
  const asJson = lists && argv[0] === '--json' && !!argv.shift();
  const print = (kind, now, text) => console.log(asJson ? JSON.stringify({ version: 1, tool: pkg.version, [kind]: clean(now) }, null, 2) : lines(text));
  const wrong = argv.find((a) => a.startsWith('-'));
  if (wrong) return fail(`Unknown option ${wrong}`);
  if (many !== undefined && !/^([1-9]|[1-4]\d|50)$/.test(many)) return fail('--count takes a number from 1 to 50');
  if ([first, back].filter((x) => x !== undefined).length + (flow !== undefined && argv.length === 0 ? 2 : 0) > 1) return fail('task takes one of these: a task in quotes, --first <id> or --back <id>');
  if (argv.length !== (lists || [name, first, back].some((x) => x !== undefined) ? 0 : 1)) return fail({ agents: 'agents takes only --json. For a folder called agents: ./agents', tasks: 'tasks takes only --json. For a folder called tasks: ./tasks', task: 'Put the task in quotes, as one text', start: 'start takes the name of one role' }[command] ?? `${command} takes one name`);
  if (most !== undefined && !/^[1-9]\d{0,2}$/.test(most)) return fail('--at-once takes a number from 1 to 999');
  if (name === undefined && fs.existsSync(command) && fs.statSync(command).isDirectory()) console.error(`There is a folder called ${command} here too. To look at it as a project: ${COMMAND} ./${command}\n`);
  const top = () => git('.', ['rev-parse', '--show-toplevel']).stdout.trim() || '.';
  try {
    [first, back] = [first, back].map((x) => (x === undefined ? x : taskId(x)));
    if (name !== undefined) return await stay(name, all);
    if (command === 'agents') { const now = states(); return print('places', now, now.length ? toPlaces(now) : `No place was started yet. In a project with a factory: ${COMMAND} start <role>`); }
    if (most !== undefined) { set('atOnce', Number(most)); return console.log(`At most ${most} ${most === '1' ? 'task' : 'tasks'} of a project will be in work at once, from now on.`); }
    if (command === 'tasks') { const now = listed(); return print('tasks', now, toTasks(now, states()) || `The list is empty. In a project with a factory: ${COMMAND} task "<task>" --workflow <name>`); }
    if (command === 'task') {
      if (first ?? back) { move(first ?? back, first === undefined ? 'back' : 'first'); return console.log(first === undefined ? `Taken off the list. To put it on again: ${COMMAND} task --first ${shortOf(back)}` : 'It comes first now.'); }
      if (!argv[0].trim()) return say('The task is empty');
      const id = addTask('.', argv[0], flowFor(top(), flow));
      return console.log(`On the list as ${shortOf(id)}: ${id}`);
    }
    if (command === 'start') {
      const role = roleOf(top(), argv[0]);
      const real = all('.');
      const chosen = chosenFor('.');
      const does = assign([role], { names: await signedIn(workers(AGENTS, '.').map((w) => w.name), who !== undefined || chosen[role.id]), who, chosen })[role.id];
      const worker = real.find((w) => w.name === does);
      if (!worker) return say(`No worker ${does ?? 'found'}. There are: ${real.map((w) => w.name).join(', ') || 'none'}`);
      await startPlaces(top(), role, { count: Number(many ?? 1), worker, began: (p) => console.log(`Started ${p.name}, with ${p.worker}`) });
      return console.log(`See them: ${COMMAND} agents`);
    }
    if (command === 'look') {
      process.stdout.on('error', () => process.exit()); // whoever read along has closed
      return console.log(clean(`${argv[0]}: ${inWords(await look(argv[0], (l) => console.log(l)))}`));
    }
    if (command === 'restart') {
      for (const p of toRestart(argv[0])) try { if (!p.leave) await restartPlace(p.name, all); console.log(p.leave ? `${p.name} ${p.leave}` : `Started ${p.name} again, with ${p.worker}`); } catch (e) { process.exitCode = 1; console.log(clean(`${p.name} did not start: ${e.message}`)); }
      return undefined;
    }
    await Promise.all(meant(argv[0]).map(async (p) => { const { ended, noted } = await stopPlace(p.name); if (ended === false || !noted) process.exitCode = 1; console.log(`${p.name} ${ended ? 'is stopped' : ended === null ? `was not running${noted ? ', and stays stopped' : ''}` : 'could not be stopped, or something it started still runs'}${noted ? '' : '. That could not be written down, so "restart all" starts it again'}`); }));
    return undefined;
  } catch (e) { return say(clean(e.message)); }
}

// The chat with whoever leads: the person's own AI in this terminal. Without a terminal there is nobody to talk to, so what it would begin with is printed.
async function openLead(argv) {
  leaveHook();
  const i = argv.indexOf('--with');
  const who = i < 0 ? undefined : argv.splice(i, 2)[1] ?? '';
  const wrong = argv.find((a) => a.startsWith('-'));
  if (wrong) return fail(`Unknown option ${wrong}`);
  if (argv.length > 1) return fail('lead takes the name of one role, or nothing. For a folder called lead: ./lead');
  if (fs.existsSync('lead') && fs.statSync('lead').isDirectory()) console.error(`There is a folder called lead here too. To look at it as a project: ${COMMAND} ./lead\n`);
  try {
    const dir = git('.', ['rev-parse', '--show-toplevel']).stdout.trim() || '.';
    const factory = factoryOf(dir);
    const role = leadOf(factory.roles, argv[0]);
    const real = workers(AGENTS, dir);
    const all = withPresets(real);
    if (!atTerminal()) return console.log(await opening(dir, role, { factory, workers: real, asks: leadChat() ? !!leadChat().asks : undefined }));
    const last = lastWith(dir, role.id);
    console.error('Reading how everything stands, and asking the accounts how much room they have …');
    // What an account answers here holds for the opening text too, so nobody waits for it twice. One that can't be opened from here is no first choice.
    const name = who ?? chosenFor(dir)[role.id] ?? (all.some((w) => w.name === last) ? last : (await Promise.all(real.map(async (w) => ((await roomOf(w).catch(() => ({}))).why || !wayIn(w, dir) ? null : w.name)))).find(Boolean) ?? real[0]?.name);
    const worker = all.find((w) => w.name === name);
    if (!worker) return say(`No worker ${name ?? 'found'}. There are: ${all.map((w) => w.name).join(', ') || 'none'}`);
    const way = wayIn(worker, dir);
    if (!way) return say(`${worker.name} can't be opened with a role from here, and we know no way to give it a first message. Open it yourself in ${dir}, and tell it: Run "${COMMAND} lead" and follow what it prints`);
    if (way.plain) console.error(`${way.name} can't be opened with a role, so it gets the same words as your first message.`);
    if (!way.asks) console.error(`${way.name} does not ask you before a command that is yours to say, like an answer. So those are refused in the chat, and you type them in another terminal.`);
    const at = new Date(Date.now() - 1000).toISOString(); // how long a step took is kept in whole seconds, and nothing may fall in between
    const { file, args, env } = way.start(await opening(dir, role, { factory, workers: real, asks: way.asks }), role.id);
    const code = await new Promise((ok, no) => {
      for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { /* the chat hears it too, and ends by itself */ });
      const child = spawn(file, args, { cwd: dir, stdio: 'inherit', env });
      // One that ends at once with an error was no chat, so nothing counts as seen.
      let seen = false;
      const mark = () => { if (!seen) try { openedWith(dir, role.id, worker.name, at); seen = true; } catch { /* a full disk: next time it shows the same again */ } };
      const late = setTimeout(mark, 5000);
      child.on('error', (e) => { clearTimeout(late); no(e); }).on('exit', (c) => { clearTimeout(late); if (c === 0) mark(); ok(c ?? 1); });
    });
    process.exitCode = code;
    return undefined;
  } catch (e) { return say(clean(e.message)); }
}

// Which accounts may stand in when the worker of a place has no room: only what the person says here or on the screen, for every project.
async function tellAllow(argv) {
  const back = argv[0] === '--not' && !!argv.shift();
  const wrong = argv.find((a) => a.startsWith('-'));
  if (wrong) return fail(`Unknown option ${wrong}`);
  if (back && !argv.length) return fail('allow --not takes the name of a worker');
  if (fs.existsSync('allow') && fs.statSync('allow').isDirectory()) console.error(`There is a folder called allow here too. To look at it as a project: ${COMMAND} ./allow\n`);
  try {
    const all = withPresets(workers(AGENTS, '.'));
    const known = all.map((w) => w.name);
    if (argv.length) {
      const first = allow(argv, known, !back);
      return console.log(back ? `Taken back: ${argv.join(', ')}. A step that is done right now goes to its end.` : `Allowed, in every project: ${argv.join(', ')}. A place takes it when its own worker has no room.${first ? `\n${TERMS}` : ''}`);
    }
    const names = allowed();
    if (!names.length) return console.log(`No account may stand in, so a place waits when its worker has no room.\nTo allow one: ${COMMAND} allow <worker>. There are: ${known.join(', ') || 'none'}`);
    // It can take seconds. Only a person who looks at it is told, and no program that reads it.
    if (process.stdout.isTTY && process.stderr.isTTY) console.error('Asking the accounts how much room they have. This can take a few seconds.');
    const rooms = await Promise.all(names.map(async (n) => { const w = all.find((x) => x.name === n); return inShort(w ? await roomOf(w) : { why: 'away' }); }));
    const width = Math.max(...names.map((n) => n.length));
    return console.log(lines(`These may stand in when the worker of a place has no room:\n${names.map((n, i) => `  ${n.padEnd(width)}  ${rooms[i]}`).join('\n')}`));
  } catch (e) { return say(clean(e.message)); }
}

// The board of this project: which commands its page names, whether the person agreed to them, and what is on it.
async function tellBoard(argv) {
  leaveHook();
  if (argv.length > 1 || (argv.length && !['on', 'off'].includes(argv[0]))) return fail('board takes on, off or nothing. For a folder called board: ./board');
  if (fs.existsSync('board') && fs.statSync('board').isDirectory()) console.error(`There is a folder called board here too. To look at it as a project: ${COMMAND} ./board\n`);
  for (const [s, n] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(s, () => process.exit(n)); // and with us what we started
  try {
    const project = git('.', ['rev-parse', '--show-toplevel']).stdout.trim() || '.';
    if (argv[0] === 'off') { agree(project, null); return console.log('Off: none of its commands is run from now on. A task that came from it goes on, and what its card has to hear waits until the board is on again.'); }
    const board = boardOf(project);
    if (!board) return say(`This project has no board, as it was last committed. A page in factory/extensions/ with "kind: board" makes one: ${COMMAND} guide factory`);
    if (argv[0] === 'on') {
      agree(project, board.commands);
      return console.log(lines(`These commands are run from now on, for this project on this computer:\n${rowsOf(board.commands)}\nWhen the page changes one of them, none is run until you agree again. To take it back: ${COMMAND} board off`));
    }
    const on = !!boardOn(project);
    return console.log(lines(toOwnBoard(project, board, { on, tasks: ofBoard(project), ...(on ? { heard: await ask(project, board) } : {}) })));
  } catch (e) { return say(clean(e.message)); }
}

// The workflows of this project that have a time: when they come, how they went, and the person's yes to them.
async function tellSchedule([does, id, ...more]) {
  leaveHook();
  if ((does !== undefined && !['on', 'off'].includes(does)) || more.length || (does && !id)) return fail('schedule takes on <workflow>, off <workflow> or nothing. For a folder called schedule: ./schedule');
  if (fs.existsSync('schedule') && fs.statSync('schedule').isDirectory()) console.error(`There is a folder called schedule here too. To look at it as a project: ${COMMAND} ./schedule\n`);
  try {
    const project = git('.', ['rev-parse', '--show-toplevel']).stdout.trim() || '.';
    if (does === 'off') { agreeTime(project, id, null); return console.log(`Off: ${clean(id)} does not start by itself any more. A run that has begun goes on.`); }
    const all = schedules(project);
    const w = all.find((x) => x.id === id);
    if (does && !w) return say(`No workflow ${clean(id)} with a time, as it was last committed. There are: ${all.map((x) => x.id).join(', ') || 'none'}`);
    if (w?.yes === 'on' && !w.none) return console.log(lines(`It is on already, with ${termsOf(w.time.says)}`));
    if (w) agreeTime(project, id, w.time.says);
    if (!all.length) return console.log(`No workflow here has a time, as it was last committed. A line like "every: Monday 08:00" at the top of its page gives it one: ${COMMAND} guide factory`);
    // Only what is on has to know how much room there is, and asking for it can take seconds.
    const now = (w ? schedules(project).filter((x) => x.id === id) : all);
    const mine = states().filter((p) => p.project === project && !['stopped', 'lost'].includes(p.state) && now.some((x) => x.yes === 'on' && x.role === p.role));
    const known = withPresets(workers(AGENTS, project));
    const rooms = await Promise.all(mine.map(async (p) => { const r = known.some((x) => x.name === p.worker) ? await roomOf(known.find((x) => x.name === p.worker)) : { why: 'away' }; return { ...p, left: r.left, says: inShort(r) }; }));
    return console.log(lines(`${w ? 'You agreed to this, for this project on this computer. When the page changes the time or a limit, it waits until you agree again.\n\n' : ''}${toSchedule(now, Object.fromEntries(now.map((x) => [x.role, rooms.filter((p) => p.role === x.role)])))}`));
  } catch (e) { return say(clean(e.message)); }
}

// What waits for the person, their answer to it, and words for a task that goes on. None of these starts an agent.
function tellNeeds(command, argv) {
  leaveHook();
  // After "--" everything is words, also what looks like an option.
  const end = argv.indexOf('--');
  const words = end < 0 ? [] : argv.splice(end).slice(1);
  const value = (flag) => { const i = command === 'answer' ? argv.indexOf(flag) : -1; return i < 0 ? undefined : argv.splice(i, 2)[1] ?? ''; };
  const [next, at] = ['--next', '--at'].map(value);
  const json = command === 'needs' ? argv.indexOf('--json') : -1;
  if (json >= 0) argv.splice(json, 1);
  const wrong = argv.find((a) => /^--?[a-z][a-z-]*$/i.test(a));
  if (wrong) return fail(`Unknown option ${wrong}`);
  if (at !== undefined && !/^\d{1,6}$/.test(at)) return fail('--at takes the number of a step');
  const [id, text, ...more] = [...argv, ...words];
  if (command === 'needs' ? text !== undefined : more.length) return fail(command === 'needs' ? 'needs takes one id, or none' : 'Put your words in quotes, as one text');
  if (command !== 'needs' && (!id || (command === 'note' && text === undefined))) return fail(command === 'note' ? 'note takes the id of a task and your words, in quotes' : 'answer takes the id of what waits: "openfactory needs" lists it');
  if (fs.existsSync(command) && fs.statSync(command).isDirectory()) console.error(`There is a folder called ${command} here too. To look at it as a project: ${COMMAND} ./${command}\n`);
  const width = process.stdout.isTTY ? Math.max(40, Math.min(120, (process.stdout.columns ?? 100) - 1)) : 100;
  try {
    if (command === 'answer') return console.log(lines(answerTo(id, { text, next, at: at === undefined ? undefined : Number(at) })));
    if (command === 'note') return console.log(clean(noteFor(id, text)));
    const now = id === undefined ? needs() : need(id);
    const [boards, times] = id === undefined ? [allChanged(), waitingSchedules()] : [[], []];
    return console.log(json >= 0 ? JSON.stringify({ version: 1, tool: pkg.version, [id === undefined ? 'needs' : 'need']: clean(now), ...(boards.length ? { boards: clean(boards) } : {}), ...(times.length ? { schedules: clean(times) } : {}) }, null, 2) : id === undefined ? toNeeds(now, width, [...boards.map(toChanged), ...times.map(toWaiting)]) : toNeed(now, width));
  } catch (e) { return say(clean(e.message)); }
}

// One step of a task: one worker, one role. Which worker comes next is for the lead or the person to say.
async function runTask(argv) {
  leaveHook();
  const value = (flag) => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv.splice(i, 2)[1] ?? ''; };
  const [who, as, given0, name, reader, answer, next, say, to] = ['--with', '--as', '--on', '--workflow', '--review-with', '--answer', '--next', '--say', '--to'].map(value);
  const role = as ?? 'builder';
  const wrong = argv.find((a) => a.startsWith('-'));
  if (wrong) return fail(`Unknown option ${wrong}`);
  if (!['builder', 'reviewer'].includes(role)) return fail('--as takes builder or reviewer');
  if (argv.length > 1) return fail('Put the task in quotes, as one text');
  if (argv.length && !argv[0].trim()) return fail('The task is empty');
  try {
    if (say === undefined ? to !== undefined : given0 === undefined || [who, as, reader, answer, next].some((x) => x !== undefined)) return fail('--say goes with --on <id>, and --to <step> with it. The agent of that step answers');
    const real = workers(AGENTS, '.');
    const all = withPresets(real);
    if (!argv.length && given0 === undefined) {
      const tasks = list().map((t) => `  ${shortOf(t.id)}  ${t.id}\n    ${t.steps.map((s) => `${s.role} ${s.worker}: ${s.ok ? s.verdict ?? (s.ask ? `asks: ${s.ask}` : s.nothing ? 'done without a change' : 'done') : s.why}`).join(' · ') || 'no step ended yet'}${t.flow && t.steps.length && whereTo(t).stop ? `\n    waits: ${whereTo(t).stop}` : ''}`);
      return console.log(lines(`Workers: ${all.map((w) => w.name).join(', ') || 'none found'}\nTasks:${tasks.length ? `\n${tasks.join('\n')}` : ' none yet'}`));
    }
    if (given0 !== undefined && argv.length) return fail('--on goes on with the task it has, so give no new one');
    if (given0 === undefined && role === 'reviewer') return fail('A review needs --on <id>: the task to read');
    const id = given0 === undefined ? undefined : taskId(given0);
    const before = id === undefined ? null : load(id);
    if (before?.listed && !before.base) return fail(`${id} is on the list and was not begun yet. A place begins it: ${COMMAND} tasks`);
    if (name !== undefined && before) return fail('--on goes on with the workflow the task has');
    const flowing = before ? !!before.flow : name !== undefined;
    if (flowing && as !== undefined) return fail('In a workflow the page says who does a step, so it takes no --as');
    if (!flowing && [reader, answer, next].some((x) => x !== undefined)) return fail('--review-with, --answer and --next go with a task that follows a workflow');
    if (!before && [answer, next].some((x) => x !== undefined)) return fail('--answer and --next go with --on <id>');
    // A place does the next step, so a word from the person is all it needs.
    if (before?.listed && who === undefined && reader === undefined && (answer !== undefined || next !== undefined)) {
      byPerson(before, { answer, next });
      return console.log(lines(`Written down. ${goesNow(id)}`));
    }
    // Who does a role is settled when a task begins and kept with it, so a later choice changes nothing. One that is named now wins, then who did
    // this role in the task. A task of an older version kept only who was named, and there who built goes on building.
    const chosen = before ? {} : chosenFor('.');
    const did = before?.steps.filter(worked) ?? [];
    const given = before?.given ?? [];
    let does = before?.does ?? {};
    const nameFor = (by, reads) => whoDoes({ by, reads, flowing, who, reader, did, does, given, workers: before?.workers ?? undefined }) ?? all[0]?.name;
    const workerFor = (by, reads) => { const n = nameFor(by, reads); const w = all.find((x) => x.name === n); if (!w) throw new Error(`No worker ${n ?? 'found'}${n && n === chosen[by] ? `, which you chose for the role "${by}" on the Setup page` : ''}. There are: ${all.map((x) => x.name).join(', ') || 'none'}`); installed(w, [before?.project ?? '.']); return w; };
    const names = real.map((w) => w.name); // a preset works only where it is named
    let task = before;
    if (say !== undefined) {
      const s = await talk(before, { words: say, to, workers: all, tell: ({ worker: w, role: by }) => console.error(lines(`${w.name}, ${by}, goes on in its session. Task: ${id}`)) });
      if (!s.ok || s.verdict === 'not ready') process.exitCode = 1;
      if (!s.ok || s.only || s.ask || !flowing || before.listed) return console.log(lines(`${s.only ? s.handover.split('\n').slice(0, -1).join('\n').trimEnd() : s.handover}\n\n${s.ok ? s.only ? 'Only an answer: the task stands where it stood.' : s.ask ? `It asks: ${s.ask}` : `Done, ${s.changed ? 'files changed' : 'no file changed'}.` : `${s.worker} ${s.why}${s.lastWords ? `\nIts last words: ${s.lastWords}` : ''}`}\nLog: ${s.log}`));
      task = load(id);
    }
    if (flowing) {
      const flow = before ? null : flowOf(git('.', ['rev-parse', '--show-toplevel']).stdout.trim() || '.', name);
      // Whoever is missing is said before anything starts.
      if (flow) {
        const team = rolesOf(flow.roles);
        does = assign(team, { names: await signedIn(names, who !== undefined || (reader !== undefined && chosen.builder) || team.every((r) => chosen[r.id])), who, reader, chosen });
        const needed = flow.steps.map((x) => doerOf(flow, x.id)).filter(Boolean);
        for (const { role: by, reads } of needed) workerFor(by, reads);
        console.error(lines([...new Set(needed.map((x) => x.role))].map((by) => `${by}: ${does[by]}`).join(' · ')));
      }
      if (before && (answer !== undefined || next !== undefined)) {
        const comes = doerOf(before.flow, next ?? before.steps.findLast((s) => s.ask)?.step);
        if (comes) workerFor(comes.role, comes.reads);
        byPerson(before, { answer, next });
      }
      task ??= start('.', argv[0], { flow, does });
      if (task.left) console.error('Your changes that are not committed are not part of this task.');
      if (!before && earlier(task.flow).length) console.error(lines(`Taken as done by you: ${earlier(task.flow).join('. ')}`));
      console.error(lines(`Task: ${task.id}, following ${task.flow.file}\nFolder: ${task.work}`));
      const r = await goAlong(task.id, { pick: workerFor, tell: ({ worker: w, role: by, at, done }) => console.error(lines(done ? `  ${done.ok ? 'done' : done.why}, ${done.seconds} s${done.next ? `, next: ${done.next}` : ''}` : `${at.title}: ${w.name} as ${by}`)) });
      const ask = r.run.steps.at(-1)?.ask;
      const nothing = r.end && standing(r.run.steps).at(-1).nothing;
      if (r.failed || ask) process.exitCode = 1;
      const on = `${COMMAND} run --on ${task.id}`;
      const branch = git(task.work, ['symbolic-ref', '--short', '-q', 'HEAD']).stdout.trim();
      const loose = git(task.work, ['status', '--porcelain']).stdout.trim() !== '';
      const how = r.failed ? `"${r.at.title}" stopped: ${r.failed.why}\nLog: ${r.failed.log}\n${r.failed.refused ? `Have it taken back: ${on} --next ${r.at.id} --answer "..."\nKeep it and go on: ${on} --next <a later step>` : `Go on: ${on} ${r.reads ? '--review-with' : '--with'} <worker>`}` : nothing ? `Done without a change: ${nothing}` : r.end ? 'The workflow is at its end.' : `${r.stop.replace(/[.?!]$/, '')}${/[?!]$/.test(r.stop) ? r.stop.at(-1) : '.'}\n${ask ? `Answer: ${on} --answer "..."` : `Go on after it: ${on} --next <step>`}`;
      return console.log(lines(`${r.run.steps.findLast((s) => s.handover)?.handover ?? ''}\n\n${how}\n${nothing ? 'Its folder is' : 'The work is in'} ${task.work}, ${branch ? `on the branch ${branch}` : 'on no branch'}${loose ? ', and not all of it is committed' : ''}. Nothing was pushed, merged or put live by OpenFactory.`));
    }
    if (!before) does = assign([{ id: 'builder' }, { id: 'reviewer', reads: true }], { names: await signedIn(names, who !== undefined || chosen.builder), who, chosen });
    const worker = workerFor(role, role === 'reviewer');
    task ??= start('.', argv[0], { does });
    if (role === 'reviewer' && !task.steps.length) return fail('Nothing was built in this task yet');
    if (task.left) console.error('Your changes that are not committed are not part of this task.');
    console.error(`${worker.name} starts as ${role}. Task: ${task.id}\nFolder: ${task.work}`);
    const s = await step(task, worker, role);
    if (!s.ok || s.verdict === 'not ready') process.exitCode = 1;
    const go = !s.ok ? `${s.refused ? 'Have it taken back' : 'Go on'}: ${COMMAND} run --on ${task.id} --with <worker>${role === 'reviewer' ? ' --as reviewer' : ''}` : s.verdict === 'not ready' ? `Fix it: ${COMMAND} run --on ${task.id} --with <worker>` : role === 'builder' ? `Review: ${COMMAND} run --on ${task.id} --as reviewer --with <worker>` : s.loose ? `Not committed yet: the work is in ${task.work}, on the branch ${s.branch}` : `The branch: ${s.branch}`;
    return console.log(lines(`${s.handover}\n\n${worker.name}, ${role}: ${s.ok ? 'done' : s.why}, ${s.seconds} s, ${s.changed ? 'files changed' : 'no file changed'}${s.ok || !s.lastWords ? '' : `\nIts last words: ${s.lastWords}`}\nLog: ${s.log}\n${go}`));
  } catch (e) { process.exitCode = 2; return console.error(clean(e.message)); }
}

// Every account, asked once.
async function tellAccounts(asJson) {
  const all = await Promise.all(accounts().map((a) => askAccount(a)));
  if (asJson) return console.log(JSON.stringify({ version: 1, tool: pkg.version, accounts: all.map(({ name, title, state, plan, limits }) => ({ name, agent: title, state, plan, limits: limits.map((l) => ({ title: l.title, used: l.used, left: Math.max(0, 100 - l.used), resets: l.resets })) })) }, null, 2));
  return console.log(all.map((a) => [a.name, `  ${[a.title, a.plan, SAID[a.state]].filter(Boolean).join(' · ')}`, ...a.limits.map((l) => `  ${l.title}: ${leftOf(l)}${l.resets ? `, starts again ${soonest(l.resets, Date.now())}` : ''}`)].join('\n')).join('\n\n') || 'No agent was found here. Install Claude Code or Codex first.');
}

// What was used, day by day. With --json only the counts on this computer, which is what the screen asks for.
async function tellUsage(argv) {
  const di = argv.indexOf('--days');
  const days = di < 0 ? 7 : Number(argv[di + 1]);
  if (![7, 30].includes(days)) return fail('--days takes 7 or 30');
  if (argv.some((a, i) => a !== '--json' && a !== '--days' && (di < 0 || i !== di + 1))) return fail('usage takes only --json and --days');
  const counted = usage();
  let own = [];
  try { own = ownWork({ chats: chats(), tasks: list() }); } catch { /* without them the rest still stands */ }
  if (argv.includes('--json')) {
    const first = lastDays(days * 2)[0];
    return console.log(JSON.stringify({ version: 1, tool: pkg.version, days, accounts: counted.map((a) => ({ ...a, days: a.days.filter((d) => d.day >= first) })), work: howItWent(own, Date.now() - days * 86_400_000) }, null, 2));
  }
  const by = new Map(counted.map((a) => [a.name, a]));
  const all = await Promise.all(accounts().map(async (a) => { const x = await askAccount(a); return { ...x, used: by.get(a.name) ?? x.used }; }));
  setDepth(process.stdout.isTTY ? depthOf(process.env) : 0);
  return console.log(usagePage({ accounts: all, own, days }, Math.max(60, Math.min(120, (process.stdout.columns ?? 100) - 1))).join('\n').trimEnd());
}

// `u` leaves the screen, installs, and opens the new one in its place.
async function afterScreen(wish, cli, view = 'open') {
  if (wish !== 'update') return;
  const r = await update(ROOT);
  console.log(r.text);
  process.exitCode = r.ok ? 0 : 1;
  if (r.done) process.exitCode = spawnSync(process.execPath, [cli, view], { stdio: 'inherit' }).status ?? 1;
}

// All factories of this person on one screen. Without a terminal, or with --json, they are read once.
async function openAll(argv, view) {
  const wrong = argv.find((a) => a.startsWith('-') && a !== '--json');
  const dirs = argv.filter((a) => !a.startsWith('-'));
  const fresh = greets({ view, dirs }); // the page that connects their AI was not gone past yet
  if (wrong) return fail(`Unknown option ${wrong}`);
  if (dirs.length > 1) return fail(`One folder at a time: ${dirs.join(' ')}`);
  if (dirs.length && !(fs.existsSync(dirs[0]) && fs.statSync(dirs[0]).isDirectory())) return fail(`Not a folder: ${dirs[0]}`);
  const cli = fileURLToPath(import.meta.url);
  try {
    const screen = atTerminal() && !argv.includes('--json');
    if (dirs.length) remember(dirs[0]);
    const all = withLive({ keep: screen });
    if (view && !screen) return await tellAccounts(argv.includes('--json'));
    const look = mayLook() ? async () => { const [n, can] = await Promise.all([latest(), byNpm(ROOT)]); return n && newer(n.version, pkg.version) ? { version: n.version, can } : null; } : undefined;
    if (screen) return await afterScreen(await show(all, cli, { view, fresh, folder: clean(path.basename(path.resolve('.'))), wide: tooWide('.'), here: fs.realpathSync.native('.'), add: (at = '.') => remember(at), find: () => withLive({ keep: true }), hide, look }), cli, view);
    for (const [s, n] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(s, () => { endAll(); process.exit(n); });
    const read = await Promise.all(all.map((f) => statusOf(f, cli)));
    if (argv.includes('--json')) return console.log(JSON.stringify({ version: 1, tool: pkg.version, factories: all.map((f, i) => ({ name: f.name, folder: f.folder, verdict: verdict(read[i]), ...read[i] })) }, null, 2));
    if (!all.length) return console.log('No factory yet. Go to a project and run: openfactory open .');
    const status = Object.fromEntries(all.map((f, i) => [f.folder, read[i]]));
    return console.log([null, ...all].map((_, at) => frame({ factories: all, at, status }, { width: 110, height: 40 }).map((l) => l.trimEnd()).join('\n').trimEnd()).join('\n\n'));
  } catch (e) { process.exitCode = 2; return console.error(clean(e.message)); }
}

const COLOURS = { green: 32, red: 31, yellow: 33, violet: 35, dim: 90 };
const paint = (s, colour) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${COLOURS[colour]}m${s}\x1b[0m` : s);

async function main(argv) {
  asBefore();
  const no = refusal(argv);
  if (no) return say(clean(no));
  if (argv[0] === 'lead' && !argv.includes('--help')) return openLead(argv.slice(1));
  if (argv[0] === 'run' && !argv.includes('--help')) return runTask(argv.slice(1));
  if (['task', 'tasks', 'start', 'agents', 'look', 'stop', 'restart'].includes(argv[0]) && !argv.includes('--help')) return runCrew(argv[0], argv.slice(1));
  if (argv[0] === 'board' && !argv.includes('--help')) return tellBoard(argv.slice(1));
  if (argv[0] === 'schedule' && !argv.includes('--help')) return tellSchedule(argv.slice(1));
  if (argv[0] === 'allow' && !argv.includes('--help')) return tellAllow(argv.slice(1));
  if (['needs', 'answer', 'note'].includes(argv[0]) && !argv.includes('--help')) return tellNeeds(argv[0], argv.slice(1));
  // A person who starts it plainly gets the screen. An agent has no terminal, and gets the audit.
  if (!argv.length && atTerminal()) return openAll([]);
  if (argv[0] === 'open' && !argv.includes('--help')) return openAll(argv.slice(1));
  if (argv[0] === 'update' && !argv.includes('--help')) { if (argv.length > 1) return fail('update takes nothing else'); const r = await update(ROOT); if (!r.ok) process.exitCode = 1; return console.log(r.text); }
  if (argv[0] === 'usage' && !argv.includes('--help')) return tellUsage(argv.slice(1));
  if (argv[0] === 'accounts' && !argv.includes('--help')) return argv.slice(1).some((a) => a !== '--json') ? fail('accounts takes only --json') : openAll(argv.slice(1), 'accounts');
  if (argv.includes('--help')) return console.log(HELP);
  if (argv.includes('--version')) return console.log(pkg.version);
  const ci = argv.indexOf('--compare');
  const from = ci >= 0 ? argv[ci + 1] : null;
  const unknown = argv.find((a) => a.startsWith('-') && !['--json', '--compare', '--only-broken', '--html', '--plan', '--facts', '--branch', '--from', '--write'].includes(a));
  if (unknown) return fail(`Unknown option ${unknown}`);
  if (ci >= 0 && !from) return fail('--compare needs a file');
  const fi = argv.indexOf('--facts');
  const bi = argv.indexOf('--branch');
  if (bi >= 0 && !argv[bi + 1]) return fail('--branch needs a name');
  const ti = argv.indexOf('--from');
  if (ti >= 0 && (!argv[ti + 1] || argv[ti + 1].startsWith('-'))) return fail('--from needs the name of a saved team, or the folder of a project');
  const words = argv.filter((a, i) => (ti < 0 || i !== ti + 1) && (bi < 0 || i !== bi + 1) && !a.startsWith('-') && (ci < 0 || i !== ci + 1) && (fi < 0 || i !== fi + 1));
  const command = ['audit', 'check', 'guide', 'report', 'watch', 'pace', 'goals', 'rules', 'add', 'save', ...Object.keys(JOBS)].includes(words[0]) ? words.shift() : 'audit';

  if (command === 'guide') {
    const file = GUIDES[words[0] ?? 'setup'];
    return file ? console.log(fs.readFileSync(path.join(ROOT, file), 'utf8')) : fail(`No guide called ${words[0]}`);
  }
  const extra = ['add', 'save'].includes(command) ? words.shift() ?? '' : null;
  if (ti >= 0 && !['new', 'setup'].includes(command)) return fail('--from goes with setup and new');
  const dir = words[0] ?? '.';
  if (words.length > 1) return fail(`One folder at a time: ${words.join(' ')}`);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return fail(`Not a folder: ${dir}`);

  if (command === 'rules') { const odd = argv.find((a) => a.startsWith('-') && a !== '--write'); return odd ? fail(`rules takes only --write, not ${odd}`) : tellRules(dir, argv.includes('--write')); }
  if (argv.includes('--write')) return fail('--write goes with rules');
  if (command === 'save') return argv.some((a) => a.startsWith('-')) ? fail('save takes a name and a folder, and no options') : saveTeam(extra, dir);
  if (command === 'add') return addDepartment(extra, dir, argv.includes('--plan'));
  if (command === 'pace') {
    const { pace: p, departments } = clean(paces(dir, { branch: bi < 0 ? undefined : argv[bi + 1] }));
    if (!p && bi >= 0) return fail(`No branch ${argv[bi + 1]} here`);
    return console.log(argv.includes('--json') ? JSON.stringify({ version: 1, tool: pkg.version, pace: p, departments }, null, 2) : [toPace(p, clean(path.basename(path.resolve(dir)))), ...departments.map((d) => toPace(d.pace, d.id))].join('\n\n'));
  }
  if (bi >= 0) return fail('--branch goes with pace');
  if (command === 'goals') {
    const all = clean(goals(dir));
    console.log(argv.includes('--json') ? JSON.stringify(all, null, 2) : all.length ? toGoals(all, clean(path.basename(path.resolve(dir)))) : 'No goals yet: name their folder as "goals" in .openfactory.json (openfactory guide goals)');
    if (all.some((g) => g.look.length || g.ask.length)) process.exitCode = 1;
    return undefined;
  }
  if (command === 'watch') return watched(dir, fi < 0 ? null : argv[fi + 1], argv.includes('--json'));
  if (fi >= 0) return fail('--facts goes with watch');
  let earlier;
  if (from) {
    try { earlier = JSON.parse(fs.readFileSync(from, 'utf8')); } catch { /* said below */ }
    if (!Array.isArray(earlier?.rows) || !Array.isArray(earlier?.findings)) return fail(`Not an earlier --json output: ${from}`);
  }
  if (argv.includes('--html') && command !== 'report') return fail('--html goes with report');
  const r = audit(dir);
  const broken = everything(r).some((f) => f.level === 'problem');
  if (command === 'check' && (argv.includes('--only-broken') ? broken : !r.meets)) process.exitCode = 1;
  if (from) return console.log(toDiff(earlier, r));
  if (command === 'report') {
    const name = clean(path.basename(path.resolve(dir)));
    const h = clean(history(dir, [...new Set(r.rows.find((x) => x.id === 'instructions').evidence.map((e) => e.file).filter(Boolean))]));
    if (argv.includes('--html')) return console.log(toPage(r, h, { name, version: pkg.version }));
    if (argv.includes('--json')) return console.log(JSON.stringify({ ...r, history: h, tool: pkg.version }, null, 2));
    console.log(toBoard(r, h, { name, paint }));
    return console.log(`\nAs a page: ${RUN} report --html > report.html`);
  }
  const asJson = argv.includes('--json');
  const builds = ['new', 'setup'].includes(command) && !argv.includes('--plan');
  if (asJson && !builds) return console.log(JSON.stringify({ ...r, tool: pkg.version }, null, 2));
  if (JOBS[command]) {
    // An empty folder has nothing to set up or repair yet, and `new` is only for an empty one.
    if (command !== 'fix' && git(dir, ['check-ignore', '-q', '.']).status === 0) return fail('The Git repo around this folder ignores it, so its files can\'t be read as a project. Run "git init" in it first.');
    if (command === 'fix' && r.facts.start !== 'setup') return console.log(`There is no setup to repair here. To make one: ${RUN} ${r.facts.start === 'empty' ? 'new' : 'setup'}`);
    const begun = /^## First job$/m.test(readInside(dir, 'AGENTS.md')); // set up, and still without a program
    const job = r.facts.start === 'empty' || begun ? 'new' : command === 'new' ? jobFor(r) : command;
    if (job !== command && !asJson) console.log(job === 'new' ? 'There is no program here yet, so this starts a new project.' : `This folder isn't empty, so this is "${COMMAND} ${job}".`);
    if (command !== 'fix') {
      if (tooWide(dir)) return fail('This is your home folder or the whole disk. Go to the folder of one project first.');
      let team;
      try { team = ti < 0 ? null : teamFrom(argv[ti + 1]); } catch (e) { return say(e.message); }
      if (build(r, dir, job, argv.includes('--plan'), asJson, team) === false) return undefined;
      if (argv.includes('--plan') || asJson) return undefined;
    }
    if (atTerminal()) return handOver(job, dir);
    return console.log(fs.readFileSync(path.join(ROOT, GUIDES[job]), 'utf8'));
  }
  console.log(toText(r));
  if (command !== 'audit') return undefined;
  if (!atTerminal()) {
    forAgent(r);
    if (!r.meets && !contradicts(r)) console.log(`Next, for a person: paste this into your coding agent, inside this project:\n  ${JOBS.setup.ask}`);
  } else if (!r.meets) await handOver(jobFor(r), dir);
  return undefined;
}

await main(process.argv.slice(2));
