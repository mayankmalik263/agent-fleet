// The board a team already has: a page of the factory names four commands, and the team writes what they do. Here is all we know of it: whether the person
// agreed to exactly these commands, how one is started, which cards may be taken, and what a card still has to hear.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { factoryOf, flowOf, whereTo } from './flow.mjs';
import { clean, cleanLines, seen } from './keys.mjs';
import { git, program } from './read.mjs';
import { apart, bornOf, claim, discard, home, homeIsIn, keep, kept, lives, own, self, worked } from './run.mjs';
import { calledOf, plain, standsAt } from './tasks.mjs';

const EVERY = 180_000; // the board is asked once in this time, for all places of a project
const LONGEST = 60_000; // for one command
const PRINTS = 1_000_000; // bytes
const CARDS = 100;
export const PAUSES = [1, 5, 15, 60, 240]; // minutes until a command that failed is tried again
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const short = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

const pages = new Map(); // what the last commit of a project says, so Git is asked for it once
/** The pages of a project as they were last committed: its `board` or null, and in `timed` the workflows with a time. It throws when the factory has a fault. */
export function pagesOf(project) {
  const head = git(project, ['rev-parse', '-q', '--verify', 'HEAD']).stdout.trim();
  if (!head || pages.get(project)?.head !== head) {
    const is = { head, ways: new Map() };
    try { const f = factoryOf(project); const x = [...f.extensions.values()].find((e) => e.kind === 'board'); is.board = x ? { name: x.name, file: `${f.home}/${x.file}`, ...x.board } : null; is.timed = [...f.workTypes.values()].filter((w) => w.time).map((w) => ({ ...w, file: `${f.home}/${w.file}` })); } catch (e) { is.wrong = e; }
    pages.set(project, is);
  }
  if (pages.get(project).wrong) throw pages.get(project).wrong;
  return pages.get(project);
}
export const boardOf = (project) => pagesOf(project).board;

// The yes of the person: the newest one for this folder counts, and `commands` is null once it was taken back.
const saidOf = (project) => kept('boards').filter((v) => v.project === project);
const agreed = (project) => saidOf(project).at(-1)?.commands ?? null;
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
/** The board of a project, only when the person agreed to exactly the commands that stand on its page now. */
export function boardOn(project) {
  const yes = agreed(project);
  if (!yes || homeIsIn(project)) return null;
  let board = null;
  try { board = boardOf(project); } catch { /* whoever needs the pages says what is wrong with them */ }
  return board && same(board.commands, yes) ? board : null;
}
/** Keeps the yes to these commands, or takes it back. */
export function agree(project, commands) {
  if (homeIsIn(project)) throw new Error(`${home()} is inside the project, and no project may hold your yes. Set OPENFACTORY_HOME to a folder outside it`);
  keep('boards', { project, commands });
}
/** The commands the person agreed to, when the page has others by now. */
export function changed(project) {
  const was = agreed(project);
  let board = null;
  try { board = was && fs.existsSync(project) ? boardOf(project) : null; } catch { /* said elsewhere */ }
  return board && !same(board.commands, was) ? { project, name: board.name, was, now: board.commands } : null;
}
export const allChanged = () => [...new Set(kept('boards').map((v) => v.project))].filter((p) => typeof p === 'string').map(changed).filter(Boolean);

const running = new Set();
const end = (pid, signal) => { try { process.kill(process.platform === 'win32' ? pid : -pid, signal); } catch { /* it has ended */ } };
process.on('exit', () => { for (const pid of running) end(pid, 'SIGKILL'); });
/** Runs one command, word by word and without a shell. What comes from a card is one argument. `code` is missing when it gave no answer, and `why` says so. */
function run(command, { cwd, project, id, text }) {
  const ours = new Map([['{id}', id], ['{text}', text]]); // not an object: that also knows words like "constructor"
  const [first, ...args] = command.split(' ').map((w) => ours.get(w) ?? w);
  const file = /[\\/]/.test(first) ? path.resolve(cwd, first) : program(first, project);
  if (!file) return Promise.resolve({ out: '', why: `${first} is not installed` });
  return new Promise((ok) => {
    const child = spawn(file, args, { cwd, env: apart(process.env), stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
    const [out, err] = [[], []];
    let [size, why, hard] = [0, '', null];
    const stop = (reason) => { why ||= reason; end(child.pid, 'SIGTERM'); hard ??= setTimeout(() => end(child.pid, 'SIGKILL'), 2000); };
    const timer = setTimeout(() => stop('did not end within a minute'), LONGEST);
    const over = (code) => {
      clearTimeout(timer); clearTimeout(hard); running.delete(child.pid);
      const said = Buffer.concat(err).toString('utf8').trim().split('\n');
      const last = seen(clean(said.find((l) => /^\w*Error\b.*: /.test(l)) ?? said.at(-1))); // Node says its version last
      ok(why || code === null ? { out: '', why: why || 'was ended from outside' } : { code, out: Buffer.concat(out).toString('utf8'), why: code ? `ended with code ${code}${last ? `: ${short(last, 200)}` : ''}` : '' });
    };
    child.on('error', (e) => { why ||= clean(e.message); if (!child.pid) over(null); });
    if (!child.pid) return;
    running.add(child.pid);
    child.stdout.on('data', (d) => { size += d.length; if (size > PRINTS) stop('printed more than 1 MB'); else out.push(d); });
    child.stderr.on('data', (d) => { err.push(d); if (err.length > 20) err.shift(); });
    // What it started ends with it. One that cut itself loose may hold the pipe open, and nobody waits for that one.
    child.on('exit', (code) => { end(child.pid, 'SIGKILL'); const late = setTimeout(() => over(code), 1000); child.on('close', () => { clearTimeout(late); over(code); }); });
  });
}

const line = (v, most) => (typeof v === 'string' ? short(seen(clean(v)), most) : '');
const lines = (v) => short(cleanLines(v.split(/\r\n?|[\n\x85\u2028\u2029]/).join('\n')).split('\n').map((l) => /^[ \t]*/.exec(l)[0].slice(0, 40) + seen(l)).join('\n').trim(), 20_000);
/** The cards a board printed, cleaned and cut to size. One we can't take says why. */
export function cardsIn(text) {
  let all = null;
  try { all = JSON.parse(text); } catch { /* said below */ }
  if (!Array.isArray(all)) return { why: '"list" did not print a list as JSON', cards: [] };
  const had = new Set();
  return { cards: all.slice(0, CARDS).map((c) => {
    const id = ['string', 'number'].includes(typeof c?.id) ? String(c.id) : '';
    const title = line(c?.title, 200);
    const card = { id: line(id, 60), title };
    // It becomes an argument, so it can't look like an option, and what is shown has to be what is handed on.
    if (!/^[\p{L}\p{N}_#][^\s\p{C}]{0,199}$/u.test(id) || clean(id) !== id) return { ...card, why: 'its id has to begin with a letter or a digit, without spaces, and with 200 signs at most' };
    if (!title) return { ...card, why: 'it has no title' };
    if (had.has(id)) return { ...card, why: 'another card has the same id' };
    had.add(id);
    const link = typeof c.link === 'string' && /^https?:\/\/[^\s\p{C}]{1,500}$/u.test(c.link) ? clean(c.link) : '';
    return { id, title, ...(typeof c.text === 'string' && c.text.trim() ? { text: lines(c.text) } : {}), ...(line(c.workflow, 60) ? { workflow: line(c.workflow, 60) } : {}), ...(link ? { link } : {}) };
  }) };
}
/** Asks the board now which cards may be taken. */
export async function ask(project, board) {
  const r = await run(board.commands.list, { cwd: project, project });
  return r.code === 0 ? cardsIn(r.out) : { why: `"list" ${r.why}`, cards: [] };
}
/** The same for places: of all that want to know, one asks once in a few minutes, and the others use what it heard. Null while nobody knows. */
export async function heard(project) {
  const board = boardOn(project);
  if (!board) return null;
  const sign = createHash('sha256').update(JSON.stringify([project, board.commands])).digest('hex').slice(0, 16);
  const files = () => fs.readdirSync(own('asked')).filter((f) => f.startsWith(`${sign}.`));
  const file = (n, kind) => path.join(own('asked'), `${sign}.${n}.${kind}`);
  const n = Math.max(0, ...files().map((f) => Number(f.split('.')[1])));
  const at = json(file(n, 'ask'))?.at;
  if (Math.abs(Date.now() - at) < EVERY) return json(file(n, 'json'));
  const now = Date.now();
  try { claim(file(n + 1, 'ask'), JSON.stringify({ at: now })); } catch (e) { if (e.code === 'EEXIST') return null; throw e; }
  for (const f of files()) if (Number(f.split('.')[1]) <= n) try { discard('asked', f); } catch { /* another place was faster */ }
  const is = { at: now, ...await ask(project, board) };
  claim(file(n + 1, 'json'), JSON.stringify(is));
  return is;
}

/** The way a card goes, and the role that begins it, or `why` it can't be taken. */
export function wayOf(project, board, card) {
  if (card.why) return { why: card.why };
  const name = card.workflow || board.workflow;
  if (!name) return { why: 'it names no workflow, and the page of the board names none as usual' };
  const { ways } = pages.get(project);
  if (!ways.has(name)) {
    try { const flow = flowOf(project, name); const { at, stop } = whereTo({ flow, steps: [] }); ways.set(name, { flow, role: stop ? null : at.by[0] }); } catch (e) { ways.set(name, { why: clean(e.message) }); }
  }
  return ways.get(name);
}
/** Asks for the card of a task, in the folder the task has: `ours`, `theirs`, or `why` nobody knows. */
export async function takeCard(task, cwd) {
  const board = boardOn(task.project);
  if (!board) return { why: 'The board is off, or its page changed: openfactory board' };
  const r = await run(board.commands.take, { cwd, project: task.project, id: task.card.id });
  return r.code === 0 ? { ours: true } : r.code === undefined ? { why: `The board gave no answer: "take" ${r.why}` } : { theirs: true };
}

// What a card has to hear is what happened to its task, and that is written down already. So nothing is lost, whenever a place ends: a file says what was sent.
function events(task, entries) {
  const { steps } = task;
  const all = !task.base ? [] : steps.flatMap((s, i) => (s.running || s.only ? [] : [{ key: `step-${s.n}`, does: 'note', text: () => after({ ...task, steps: steps.slice(0, i + 1) }, s) }]));
  const last = steps.at(-1);
  if (task.base && !steps.length && standsAt(task).state === 'needs you') all.push({ key: 'step-0', does: 'note', text: () => `The task is on the list. ${next(task)}` });
  if (last && !last.running && standsAt(task).state === 'done') all.push({ key: `end-${last.n}`, does: 'close', text: () => done(task) });
  // Only a card that was asked for ever heard of us.
  for (const e of entries) if (e.does === 'back' && entries.some((o) => o.does === 'open' && o.n < e.n)) all.push({ key: `back-${e.n}`, does: 'note', text: () => 'The person took this off the list. Nobody works on it here now.' });
  return all;
}
const next = (task) => {
  const is = standsAt(task);
  return is.state === 'needs you' ? `Now it waits for the person: ${is.asked}` : is.state === 'done' ? 'With that the task is at its end.' : task.steps.at(-1)?.ok === false ? 'It is done again.' : `Next: "${is.step}", by ${is.role}.`;
};
const after = (task, s) => (s.leads ? `Whoever leads looked at why this is stuck. ${s.next ? `It is done again, with this advice: ${s.advice}` : s.ok ? `It is left to the person: ${s.leaves}` : 'That brought no result'}${/[.!?]$/.test(s.advice ?? s.leaves ?? '') ? '' : '.'} ${next(task)}` : s.role === 'person' ? `The person ${s.answer ? 'answered the question' : s.next === 'end' ? 'ended the task' : 'sent the work on'}. ${next(task)}`
  : `Step "${calledOf(task, s)}", by ${s.role} (${s.worker}): ${s.ok ? s.nothing ? `nothing had to change, ${s.nothing}` : s.ask ? 'it has a question' : 'done' : s.why}. ${next(task)}`);
const done = (task) => {
  const words = task.steps.findLast((s) => worked(s) && !s.only && s.handover)?.handover ?? '';
  return `Done, on the branch ${task.branch}.${words ? ` The last handover:\n\n${words.replace(/\n[*_`#\s]*(next|no change|ask):[^\n]*\s*$/i, '').trim()}` : ''}`;
};
const filesOf = (task) => fs.readdirSync(task.at).filter((f) => f.startsWith('card-'));
/** What a card has not heard yet, the oldest first. A board without `note` or `close` never has to hear that. */
export function owed(task, entries) {
  const commands = saidOf(task.project).findLast((v) => v.commands)?.commands ?? {};
  const files = filesOf(task);
  return events(task, entries).filter((e) => commands[e.does] && !files.includes(`card-${e.key}.sent`));
}
/** Tells one card the next thing it has to hear, when it is time for that. True when it was told. */
export async function tellCard(task, entries) {
  const files = filesOf(task);
  const e = events(task, entries).find((x) => !files.includes(`card-${x.key}.sent`));
  if (!e) return false;
  const at = (end) => path.join(task.at, `card-${e.key}.${end}`);
  const mark = (end, text) => { try { claim(at(end), text); return true; } catch (x) { if (x.code !== 'EEXIST') throw x; return false; } };
  const n = files.filter((f) => f.startsWith(`card-${e.key}.`) && f.endsWith('.try')).length;
  const [by, failed] = n ? [json(at(`${n}.try`)), json(at(`${n}.failed`))] : [];
  if (failed ? Date.now() < Date.parse(failed.at) + PAUSES[Math.min(n, PAUSES.length) - 1] * 60_000 : by && Date.now() - Date.parse(by.began) < 3 * LONGEST && lives(by.pid, bornOf(by))) return false;
  // Asked right before each command: the one before may have taken a minute, and the person can turn the board off meanwhile.
  const board = boardOn(task.project);
  if (!board) return false;
  if (!board.commands[e.does]) return mark('sent', '');
  if (!mark(`${n + 1}.try`, JSON.stringify(self()))) return false; // another place does it
  const r = await run(board.commands[e.does], { cwd: task.project, project: task.project, id: task.card.id, text: short(cleanLines(e.text()), e.does === 'note' ? 1000 : 2000) });
  if (r.code === 0) return mark('sent', '');
  mark(`${n + 1}.failed`, JSON.stringify({ at: new Date().toISOString(), why: r.why }));
  return false;
}
/** How often a card was not reached, and why the last time, in words. */
export function unheard(task, entries) {
  const all = owed(task, entries);
  const start = `card-${all[0]?.key}.`;
  // By number and not by count: a place that died during a try left no reason for it.
  const last = Math.max(0, ...filesOf(task).filter((f) => f.startsWith(start) && f.endsWith('.failed')).map((f) => parseInt(f.slice(start.length), 10)));
  const why = last ? json(path.join(task.at, `${start}${last}.failed`))?.why : '';
  return { owed: all.length, ...(why ? { unheard: why } : {}) };
}

/** The commands of a board, each in a row of its own, as they stand on the page. */
export const rowsOf = (commands) => Object.entries(commands).map(([k, v]) => `  ${k.padEnd(5)}  ${seen(v)}`).join('\n');
export const toChanged = (c) => `The page of the board "${seen(c.name)}" has other commands than the ones you agreed to, so nothing of it is run.\nProject: ${seen(c.project)}\nYou agreed to:\n${rowsOf(c.was)}\nNow it says:\n${rowsOf(c.now)}\nTo agree to these, in that folder: openfactory board on`;
export const cardLine = (t) => `card ${t.card.id} of the board${t.card.link ? `, ${t.card.link}` : ''}${t.owed ? `. ${t.owed === 1 ? 'One message to it is' : `${t.owed} messages to it are`} owed${t.unheard ? `, because the last try ${t.unheard}` : ''}` : ''}`;
/** The page of `openfactory board`. `tasks` are those of this project that came from a card, `heard` is what the board says now. */
export function toOwnBoard(project, board, { on, tasks = [], heard: now }) {
  const mine = new Map(tasks.map((t) => [t.card.id, t]));
  const state = on ? 'It is on: places take cards from it.' : changed(project) ? toChanged(changed(project)) : 'It is off, and none of these commands is run. To agree to them, for this project on this computer: openfactory board on';
  const cards = (now?.cards ?? []).map((c) => { const t = mine.get(c.id); const way = t ? null : wayOf(project, board, c); return `  ${c.id || '(no id)'}  "${short(c.title, 70)}"\n      ${t ? `on the list as ${t.short}: ${t.state}` : way.why ? `not taken: ${way.why}` : `can be taken, for the workflow ${plain(way.flow.id)}`}`; });
  const late = tasks.filter((t) => t.owed);
  return [`The board of this project: ${seen(board.name)}, from ${board.file}\n${rowsOf(board.commands)}${board.workflow ? `\nA card that names no workflow goes the way "${board.workflow}".` : ''}`, state,
    ...(!now ? [] : now.why ? [`What is on it can't be said: ${now.why}. A place asks again in a few minutes.`] : [cards.length ? `What may be taken now, in the words of the board:\n${cards.join('\n')}` : 'No card may be taken now.']),
    ...(late.length ? [`Owed to the board, and tried again by a place${on ? '' : ' once it is on'}:\n${late.map((t) => `  ${t.short}: ${cardLine(t)}`).join('\n')}`] : [])].join('\n\n');
}
