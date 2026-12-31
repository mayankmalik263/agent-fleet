// Places: processes that keep running and have the steps of one role done, each step by a fresh agent. Started, looked at, stopped and started again by
// name. Everything is in files under ~/.openfactory/agents/ and with the tasks, so the command and a screen can both ask here.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardOn, cardLine, heard, wayOf } from './board.mjs';
import { ago } from './doing.mjs';
import { answerOf } from './events.mjs';
import { advise, doStep, factoryOf, reading, whereTo } from './flow.mjs';
import { cut, whole } from './draw.mjs';
import { clean, cleanLines, seen } from './keys.mjs';
import { taker } from './list.mjs';
import { claim, home, installed, keepNew, lastNumber, list, lives, load, own, part, self, stepsIn, stopRun, under, wokeAt, written } from './run.mjs';
import { doneBy } from './roles.mjs';
import { git } from './read.mjs';
import { lastOf, pulseOf, quietFor } from './pulse.mjs';
import { allowed, ASK, brokeAtLimit, roomOf, whoHasRoom } from './standin.mjs';
import { calledOf, KINDS, OVER } from './tasks.mjs';
import { atOnce, settings } from './who.mjs';

const CLI = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const RECENT = 200_000; // of a report: what "look" begins with
const MOST = 8_000_000;
const PAUSES = [1, 5, 15, 30]; // minutes, after a worker broke off once, twice and so on
const clock = () => performance.now(); // nobody can set this one back
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

const read = (name) => { const at = path.join(home(), 'agents', name); const about = json(path.join(at, 'agent.json')); return about && { ...about, name, at, last: lastNumber(at), steps: stepsIn(at) }; };
const names = () => { const at = path.join(home(), 'agents'); return fs.existsSync(at) ? fs.readdirSync(at).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : []; };
const placeOf = (name) => { const p = names().includes(name) && read(name); if (!p) throw new Error(`No place called ${name}. "openfactory agents" lists them`); return p; };
const isStopped = (p) => fs.existsSync(path.join(p.at, `${p.last}.stop`));
/** One place by its name, all of a role, or all there are. */
export function meant(word) {
  const all = names().map(read).filter(Boolean);
  const some = all.some((p) => p.name === word) ? all.filter((p) => p.name === word) : all.filter((p) => word === 'all' || p.role === word);
  if (!some.length) throw new Error(word === 'all' ? 'No place was started yet' : `No place and no role called ${word} here. "openfactory agents" lists them`);
  return some;
}
/** The step a place has in work, or that an agent it left behind still works on. */
const workOf = (name, runs) => { const run = runs.find((r) => { const s = r.steps.at(-1); return s?.running && s.place === name; }); return run && { run, s: run.steps.at(-1) }; };

/** The role of the factory here a place can be started for. */
export function roleOf(dir, id) {
  const { roles } = factoryOf(dir);
  const does = (r) => r.edits || r.reviews;
  const can = [...roles.values()].filter((r) => does(r) || r.hands.length);
  const role = roles.get(id);
  if (!role) throw new Error(`No role called ${id}. There are: ${can.map((r) => r.id).join(', ')}`);
  if (!can.includes(role)) throw new Error(`The steps of ${id} are for a person: that role neither edits nor reviews, and hands on to nobody. A place can work as: ${can.map((r) => r.id).join(', ')}`);
  if (id === 'all' || id.length > 36) throw new Error(`A place can't be named after the role ${id}: give it another name, of at most 36 letters, and not "all"`);
  return does(role) ? { id, reads: !role.edits } : { id, leads: true };
}

/** Whether this computer has more to do than it can: its processors worked for more than 95% of the last 3 seconds. Its load isn't asked, and
 *  neither is how long they had nothing to do: both can count waiting for a disk as work. */
async function overloaded() {
  const worked = () => os.cpus().reduce((n, { times: { user, nice, sys, irq } }) => n + user + nice + sys + irq, 0);
  const [before, at] = [worked(), clock()];
  await wait(3000);
  return (worked() - before) / ((clock() - at) * os.cpus().length) > 0.95;
}

/** The process of a place. `openfactory start` starts it, and nobody else calls it. It ends only when it is told to, or when its own folder is gone:
 *  whatever else goes wrong is said, and tried again. */
export async function stay(name, workers) {
  const p = placeOf(name);
  const n = p.last + 1;
  claim(path.join(p.at, `${n}.start`), JSON.stringify({ n, ...self() }));
  let [working, ending, busy] = [false, false, false];
  // During a step its agent is ended first, and that is written down.
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => { ending = true; if (!working) process.exit(0); });
  const isHere = () => fs.existsSync(path.join(p.at, 'agent.json'));
  setInterval(() => { if (!isHere()) process.kill(process.pid, 'SIGTERM'); }, 20_000); // during a step and a pause too
  let [said, k] = ['', 0];
  const tell = (why, ms) => {
    if (why === said && !ms) return;
    try { keepNew(p.at, `${n}-says-${String(k).padStart(6, '0')}.json`, JSON.stringify({ why, ...(ms ? { until: new Date(Date.now() + ms).toISOString() } : {}) })); k += 1; said = why; } catch { /* a full disk can't be told either */ }
  };
  const work = taker(p);
  const owed = []; // what could not be written yet, like on a full disk
  let [limit, limitAt, sound] = [3, -Infinity, ''];
  const broke = new Map(); // how often in a row each worker broke off here
  let [after, rest] = [0, null]; // when its own worker broke off last, and how long it would rest if nobody else were allowed
  const low = new Map(); // workflows whose time came while the plan had too little left, and when that was
  let faulty = null; // the pages of a commit that have a mistake

  /** Whether the next step of a task only reads, and what was done before it. */
  const kindOf = (id) => { const run = load(id); const { at } = whereTo(run); return { steps: run.steps, reads: !!at && !!run.flow.roles[p.role] && reading(run.flow, at, p.role) }; };

  /** Does one thing, and says for how long to wait then. */
  async function round() {
    while (owed.length) { owed[0](); owed.shift(); }
    if (!fs.existsSync(p.project)) throw new Error(`The folder of the project is not here: ${p.project}`);
    if (clock() - limitAt > 5000) [limit, limitAt] = [atOnce(), clock()];
    const due = () => work.due(limit, (id) => !(Math.abs(Date.now() - low.get(id)) < 60_000));
    const find = () => (p.leads ? work.stuck() : work.next(limit) ?? due());
    const t0 = find();
    if (!t0) { tell(''); return 1500; }
    if (await overloaded()) { tell('this computer is overloaded, so no new step starts. Its processors have no pause'); return 5000; }
    const spare = allowed().some((n) => n !== p.worker);
    const pause = (why, ms) => { if (t0.due) work.noRoom(t0, why); else if (!p.leads) work.leave(t0.id); tell(why, ms); return ms; };
    if (!spare && rest && clock() < rest.at) return pause(rest.why, rest.at - clock());
    const { worker, stands, none, until } = await whoHasRoom({ name: p.worker, all: workers(p.project), project: p.project, after, ...(!spare ? {} : t0.due ? { reads: t0.due.reads } : kindOf(t0.id)) });
    if (none) return pause(none, Math.max(60_000, Math.min(ASK, until - Date.now())));
    if (stands && !allowed().includes(worker.name)) return 0; // taken back while the others were asked
    if (t0.due) {
      const { left } = await roomOf(worker);
      if (left < t0.due.time.leaves && typeof left === 'number') { work.noRoom(t0, `${worker.name} had ${Math.round(left)}% of its plan left, and it takes ${t0.due.time.leaves}%`); low.set(t0.due.id, Date.now()); return 1500; }
    }
    const next = find(); // only now: other places took work in the seconds that passed
    if (!next || ((spare || t0.due || next.due) && (next.id !== t0.id || next.last !== t0.last))) return 200;
    // Work that was begun goes its way. Something new starts from the pages of now, so they have to be right.
    const head = next.begins ? git(p.project, ['rev-parse', '-q', '--verify', 'HEAD']).stdout.trim() : sound;
    if (next.begins && (!head || head !== sound)) {
      if (faulty?.head === head && clock() - faulty.at < 60_000) throw faulty.e;
      try { factoryOf(p.project); [sound, faulty] = [head, null]; } catch (e) { faulty = { head, e, at: clock() }; throw e; }
    }
    let [s, id] = [null, next.id];
    try {
      busy = true;
      const t = p.leads ? work.stuck(next.id) : await work.take(limit, spare ? next.id : undefined, next.due);
      if (!t) return 200;
      id = t.run.id;
      tell('');
      working = true;
      const more = { place: name, spare, ...(stands ? { stands } : {}) };
      s = await (p.leads ? advise(t.run, t.look, p.role, worker, more) : doStep(t.run, t.at, worker, more));
    } catch (e) {
      if (e.taken) return 0;
      if (e.owed) owed.push(e.owed);
      [s, id] = [{ fault: true, why: clean(e.message) }, e.id ?? id];
    } finally { [working, busy] = [false, false]; if (ending) process.exit(0); }
    if (!s.fault) { if (s.ok) broke.delete(worker.name); return 0; }
    if (work.damaged(id)) return 0;
    const times = broke.get(worker.name) ?? 0;
    const ms = PAUSES[Math.min(times, PAUSES.length - 1)] * 60_000;
    const why = `${worker.name} broke off: ${clean(s.why)}`;
    broke.set(worker.name, times + 1);
    if (worker.name === p.worker) after = Date.now();
    // At a limit another account does the step again at once.
    if (s.passes) { rest = worker.name === p.worker ? { why, at: clock() + ms } : null; brokeAtLimit(worker, Math.max(ASK, ms)); return 0; }
    work.blame(id, worker.name);
    tell(why, ms);
    return ms;
  }
  let passed = ''; // what was looked through already, and held no card for this role
  /** What has to do with the board. It goes on beside the steps, so a board that doesn't answer holds up none. */
  async function cards() {
    if (!boardOn(p.project)) return;
    await work.tell();
    const most = atOnce();
    const idle = () => !busy && work.hasRoom(most) && !work.next(most);
    if (!idle()) return;
    const now = await heard(p.project);
    const board = boardOn(p.project); // it may be off by now
    const key = `${now?.at} ${work.count()}`;
    if (!now?.cards.length || key === passed || !board || !idle()) return;
    if (!now.cards.some((c) => { const way = work.isFree(c.id) ? wayOf(p.project, board, c) : {}; return way.flow && (way.role ?? p.role) === p.role && work.add(c, way.flow, most); })) passed = key;
  }
  if (!p.leads) (async () => { for (; ; await wait(1500)) for (const does of [work.leaveOut, cards]) try { await does(); } catch { /* the work goes on, and this is tried again */ } })();
  while (isHere()) {
    let ms = 5000;
    try { ms = await round(); } catch (e) { tell(clean(e.message)); }
    await wait(ms);
  }
  process.exit(0);
}

async function launch(name) {
  const before = placeOf(name).last;
  // On its own, so it is still there when this terminal closes, and no part of the chat it may be started from.
  const child = spawn(process.execPath, [CLI, 'start', '--stay', name], { cwd: home(), detached: true, stdio: 'ignore', env: { ...process.env, OPENFACTORY_LEAD: undefined, OPENFACTORY_ROLE: undefined } });
  let gone = false;
  for (const e of ['error', 'exit']) child.on(e, () => { gone = true; });
  child.unref();
  for (const since = clock(); ; await wait(50)) {
    const over = gone;
    const p = placeOf(name);
    if (p.last > before && !over) return p;
    if (over || clock() - since > 30_000) throw new Error(`${name} did not start. Try again: openfactory restart ${name}`);
  }
}

/** Starts places for a role. `began` hears of each one, so those that run are known when a later one fails. */
export async function startPlaces(dir, role, { count = 1, worker, began = () => {} }) {
  if (process.platform === 'win32') throw new Error('Places that keep running work on macOS and Linux only so far. On Windows, "openfactory run" gives an agent one task');
  installed(worker, [dir]);
  for (let i = 0; i < count; i += 1) {
    for (let n = 1; ; n += 1) {
      const name = `${role.id}-${n}`;
      try { keepNew(path.join(own('agents'), name), 'agent.json', JSON.stringify({ role: role.id, ...(role.leads ? { leads: true } : {}), worker: worker.name, project: dir })); } catch (e) { if (e.code !== 'EEXIST') throw e; continue; }
      began(await launch(name));
      break;
    }
  }
}

/** Ends a place and the step it has in work, with everything that started. `ended` is true once nothing of it is left, and null when there was nothing to
 *  end. `noted` says whether it is written down that the person wants it so. With `again` that is not written, because it starts at once. */
export async function stopPlace(name, { again = false } = {}) {
  const p = placeOf(name);
  const s = p.steps.at(-1);
  const at = workOf(name, list());
  // Said also of one that is down, so that "restart all" leaves it alone.
  let noted = true;
  if (!again) try { claim(path.join(p.at, `${p.last}.stop`), ''); } catch (e) { noted = e.code === 'EEXIST'; }
  if (!s?.running && !at) return { ended: null, noted };
  const ends = [...(s?.running ? [[s.pid, s.born]] : []), ...(at && at.s.pid !== s?.pid ? [[at.s.pid, at.s.born]] : [])];
  const all = ends.flatMap(([pid, born]) => [{ pid: Math.abs(pid), ...born }, ...under(Math.abs(pid))]);
  for (const [pid, born] of ends) try { stopRun(Math.abs(pid), { ...born, group: pid < 0 }); } catch { /* it just ended */ }
  const first = all.filter((x) => ends.some(([pid]) => Math.abs(pid) === x.pid));
  const left = (some) => some.filter((x) => lives(x.pid, x));
  for (const since = clock(); left(first).length && clock() - since < 15_000;) await wait(100);
  // What an agent started in a group of its own hears nothing of all that.
  for (const [signal, ms] of [['SIGTERM', 3000], ['SIGKILL', 1000]]) {
    for (const x of left(all)) try { process.kill(x.pid, signal); } catch { /* it just ended */ }
    for (const since = clock(); left(all).length && clock() - since < ms;) await wait(100);
  }
  return { ended: !left(all).length, noted };
}

/** The same place once more, with its worker. */
export async function restartPlace(name, workers) {
  const p = placeOf(name);
  const worker = workers(p.project).find((w) => w.name === p.worker);
  if (!worker) throw new Error(`No worker ${p.worker} any more, and ${name} works with it`);
  installed(worker, [p.project]);
  if ((await stopPlace(name, { again: true })).ended === false) throw new Error(`${name} could not be stopped, so it was not started again`);
  return launch(name);
}
/** What "restart" does with each place a word means. With a role or "all" only those that went down by themselves start: what runs goes on, and what the
 *  person stopped stays stopped. */
export const toRestart = (word) => meant(word).map((p) => ({ name: p.name, worker: p.worker, leave: p.name === word ? null : p.steps.at(-1)?.running ? 'runs, and was left alone' : isStopped(p) ? 'stays stopped' : null }));

// Why a place that runs does nothing, and until when, as it last said.
const saysOf = (p) => { const s = p.steps.at(-1); return (s?.running && json(path.join(p.at, fs.readdirSync(p.at).filter((f) => f.startsWith(`${s.n}-says-`)).sort().at(-1) ?? ''))) || {}; };

/** Every place: working, quiet, waiting for work or for what is in its way, stopped by the person, or lost, when something outside ended it. */
export function states({ now = Date.now(), set = settings(), awake = wokeAt() } = {}) {
  const runs = list();
  return names().map(read).filter(Boolean).map((p) => {
    const s = p.steps.at(-1);
    const at = workOf(p.name, runs);
    const { sign, last = '' } = at ? pulseOf(at.run) : {};
    const says = at ? {} : saysOf(p);
    const stop = path.join(p.at, `${p.last}.stop`);
    const [state, since] = s?.running ? (!at ? ['waiting', null] : quietFor(sign, { now, set, awake }) ? ['quiet', sign] : ['working', Date.parse(at.s.began)])
      : isStopped(p) ? ['stopped', written(stop).mtimeMs] : ['lost', null];
    return { name: p.name, role: p.role, worker: p.worker, project: p.project, state, since: since && new Date(since).toISOString(), ...(at?.s.stands ? { stands: at.s.stands, by: doneBy(at.s) } : {}), ...(at ? { task: at.run.id, words: at.run.task, step: calledOf(at.run, at.s) } : {}), why: says.why ?? '', ...(says.until ? { until: says.until } : {}), last };
  });
}

const SAYS = { working: 'working, began', quiet: 'quiet, last sign', waiting: 'waiting for work', stopped: 'stopped', lost: 'lost: cut off from outside' };
const soon = (iso) => { const m = Math.ceil((Date.parse(iso) - Date.now()) / 60_000); return m > 1 ? `in ${m} min` : 'within a minute'; };
const reason = (s) => `${short(s.why, 300).replace(/[.]$/, '')}${s.until ? `. Tries again ${soon(s.until)}` : ''}`;
const BACK = 'To start it again: openfactory restart all';
const short = (t, n) => { const l = seen(clean(t.split('\n')[0])); return l.length > n ? `${l.slice(0, n - 1)}…` : l; };
const when = (s) => (s.since ? ago({ at: Date.parse(s.since) }, Date.now()) : '');
const table = (rows) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length))); return rows.map((r) => `  ${r.map((x, i) => (i < r.length - 1 ? x.padEnd(w[i]) : x)).join('  ')}`.trimEnd()).join('\n'); };
const byProject = (all, lines) => [...new Set(all.map((x) => x.project))].map((p) => `${p}\n${lines(all.filter((x) => x.project === p))}`).join('\n\n');
export const toPlaces = (all) => byProject(all, (some) => table(some.map((s) => [s.name, s.by ?? s.worker, s.state === 'waiting' && s.why ? 'waiting' : `${SAYS[s.state]} ${when(s)}`.trimEnd(), s.task ? `${s.step}: "${short(s.words, 40)}"${s.last ? `  ${short(s.last, 60)}` : ''}` : s.why ? reason(s) : s.state === 'lost' ? BACK : ''])));
const placesFor = (t, places) => places.filter((p) => p.role === t.role && p.project === t.project && ['working', 'quiet', 'waiting'].includes(p.state));
/** Whether a place will do the next step of a task by itself, and nothing is in its way. */
export const goesOn = (t, places) => t.state === 'next' && placesFor(t, places).some((p) => !p.why);
// Words that are not ours stand behind a line of their own and end before the edge of the window, so none can pass for a row or a command of ours.
const behind = (words) => whole(seen(clean(words)), process.stdout.isTTY ? Math.max(20, process.stdout.columns - 16) : Infinity).map((l) => `│ ${l}`);
/** What a task waits for, in words, with the command that goes on. `places` says whether anybody is there for the next step. `brief` is one row of only our
 *  own words, for the middle of a sentence. */
export function waitsFor(t, places, { brief = false } = {}) {
  const rows = (...all) => (brief ? all[0].replace(/(\. \S+)?:$/, '') : all.join(`\n${' '.repeat(13)}`));
  if (t.state === 'working') return `${t.step}, ${t.place ?? t.worker ?? 'somebody'}${t.by ? ` (${t.by})` : ''}, began ${when(t)}`;
  if (t.state === 'needs you') return rows(KINDS[t.kind], ...behind(t.why), ...(t.repair ? [`To get it back: ${t.repair}`, `To drop it: openfactory task --back ${t.short}`] : [`Then: openfactory ${t.go}`]));
  if (['done', OVER].includes(t.state)) return `${t.state}, on the branch ${t.branch}`;
  if (t.state === 'taken back') return 'taken off the list by you';
  const there = placesFor(t, places);
  const is = `${t.step ?? 'a person'} ${t.state === 'next' ? 'is next' : 'comes first'}`;
  const still = there.length > 0 && there.every((p) => p.why);
  const nobody = t.role && !there.length ? `o ${t.role} is running: openfactory start ${t.role}` : '';
  if (!t.tries && !still) return `${is}${nobody && `, and n${nobody}`}`;
  return rows(...(t.tries ? [`${is}. Broke off ${t.tries === 1 ? 'once' : `${t.tries} times`}:`, ...behind(t.why), ...(nobody ? [`N${nobody}`] : [])] : []),
    ...(still ? [`${t.tries ? '' : `${is}. `}No ${t.role} goes on now. ${there[0].name}:`, ...behind(reason(there[0]))] : []));
}
/** The list of tasks as text. What is done is only counted. */
export function toTasks(all, places) {
  const some = all.filter((t) => !['taken back', 'done', OVER].includes(t.state) || t.owed);
  const [done, over] = ['done', OVER].map((state) => all.filter((t) => t.state === state).length);
  const most = process.stdout.isTTY ? Math.max(20, Math.min(70, process.stdout.columns - 14)) : 70;
  return [byProject(some, (its) => its.map((t) => `  ${t.state.padEnd(9)}  ${cut(short(t.task, 70), most)}\n${' '.repeat(13)}${t.short}: ${waitsFor(t, places)}${(t.led ?? []).map((x) => [`${x.says}:`, ...behind(x.words)].map((l) => `\n${' '.repeat(13)}${l}`).join('')).join('')}${t.card ? `\n${behind(`${cardLine(t)}`).map((l) => `${' '.repeat(13)}${l}`).join('\n')}` : ''}`).join('\n')), done || over ? `${[...(done ? [`Done: ${done}`] : []), ...(over ? [`Out of time: ${over}`] : [])].join('. ')}. "openfactory tasks --json" has them too` : ''].filter(Boolean).join('\n\n');
}

// What the agent of a step says, in words and in whole lines, each thing once. `over` when nothing comes after it.
function hears({ run, s }) {
  const files = [s.speaks ? 'out' : 'md', 'log'].map((end) => { const file = path.join(run.at, `${s.n}.${end}`); const size = fs.existsSync(file) ? written(file).size : 0; return { file, speaks: end === 'out' ? s.speaks : undefined, from: Math.max(0, size - RECENT), cut: size > RECENT, had: new Set() }; });
  const news = (f, over) => {
    let bytes;
    try { bytes = part(f.file, f.from, MOST); } catch { return []; }
    const end = over || bytes.length === MOST ? bytes.length : bytes.lastIndexOf(10) + 1;
    if (!end) return [];
    let text = bytes.subarray(0, end).toString('utf8').replace(/\n$/, '');
    if (f.cut) text = text.slice(text.indexOf('\n') + 1);
    const heard = f.speaks ? answerOf(f.speaks, text, run.work) : null;
    if (heard?.live && !over) return []; // words that still come in pieces
    f.from += end; f.cut = false;
    if (!heard) return cleanLines(text).split('\n');
    const items = heard.items.filter((i) => !i.id || !f.had.has(i.id));
    for (const i of items) f.had.add(i.id);
    return [...items.map((i) => (i.kind === 'text' ? i.text : lastOf({ items: [i] }))), ...(heard.live ? [heard.live] : []), ...(heard.error ? [`Error: ${heard.error}`] : [])].flatMap((t) => t.split('\n'));
  };
  return (over) => files.flatMap((f) => news(f, over));
}
/** Tells what the agents of a place say, step after step, until the place ends. */
export async function look(name, tell) {
  let [on, hear, idle] = [null, null, ''];
  for (let first = true; ; first = false) {
    const p = placeOf(name);
    const there = p.steps.at(-1)?.running; // asked before reading, so the last words are not missed
    const at = workOf(name, list());
    const id = at && `${at.run.id} ${at.s.n}`;
    if (hear && id !== on) { for (const l of hear(true)) tell(l); hear = null; }
    if (at && id !== on) { hear = hears(at); tell(`--- ${at.s.step}: ${short(at.run.task, 70)} (${at.run.id})`); }
    if (hear) for (const l of first ? hear(false).slice(-40) : hear(false)) tell(l);
    const { why, until } = at || !there ? {} : saysOf(p);
    const now = at ? '' : why ? `--- waiting: ${reason({ why, until })}` : '--- waiting for work';
    if (there && now && (why ? `${why} ${until}` : now) !== idle) tell(now);
    [on, idle] = [id, why ? `${why} ${until}` : now];
    if (!there && !at) return states().find((s) => s.name === name);
    await wait(700);
  }
}
export const inWords = (s) => `${SAYS[s.state]} ${when(s)}`.trimEnd() + (s.why ? `: ${s.why}` : s.state === 'lost' ? `. ${BACK}` : '');
