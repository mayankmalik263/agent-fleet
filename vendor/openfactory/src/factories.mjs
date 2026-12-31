// The factories a person looks after, and how each one is doing. The list is under the person's home folder, like the workers: a project
// never says which command runs here. Everything only reads.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { clean } from './keys.mjs';
import { goals } from './goals.mjs';
import { agents, projectOf, running as live } from './live.mjs';
import { program, readInside, within } from './read.mjs';
import { chosenFor } from './roles.mjs';
import { needs, oddOnes } from './list.mjs';
import { discard, home, keepNew, list } from './run.mjs';
import { pulseOf } from './pulse.mjs';
import { taskOf } from './tasks.mjs';
import { counted } from './pace.mjs';
import { limitProblem, watch } from './watch.mjs';

const stop = (why) => { throw new Error(why); };
export const NOTHING = { rows: [], findings: [], numbers: [], working: [], needs: [], problems: [], goals: [], pace: null, live: false };
const text = (x) => typeof x === 'string' && x.trim() !== '';
const folderOf = () => path.join(home(), 'factories');
const hiddenOf = () => path.join(home(), 'hidden');
const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'factory';
function hidden() {
  if (!fs.existsSync(hiddenOf())) return [];
  return fs.readdirSync(hiddenOf()).filter((f) => f.endsWith('.json')).flatMap((name) => { const file = path.join(hiddenOf(), name); try { const { folder } = JSON.parse(fs.readFileSync(file, 'utf8')); return text(folder) ? [{ file, folder }] : []; } catch { return []; } });
}
function put(at, name, value) {
  let n = 1;
  const called = () => `${slugOf(name)}${n > 1 ? `-${n}` : ''}.json`;
  while (fs.existsSync(path.join(at, called()))) n += 1;
  keepNew(at, called(), `${JSON.stringify(value, null, 2)}\n`);
}

/** One file for each, so joining the list never touches a file that is there. A hidden one keeps its file and is left out. */
export function factories() {
  const away = new Set(hidden().map((h) => h.folder));
  return listed().filter((f) => !away.has(f.folder));
}
function listed() {
  const at = folderOf();
  if (!fs.existsSync(at)) return [];
  return fs.readdirSync(at).filter((f) => f.endsWith('.json')).sort().map((name) => {
    const file = path.join(at, name);
    let f;
    try { f = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { stop(`Can't read ${file} as JSON`); }
    if (!text(f?.name) || !path.isAbsolute(text(f.folder) ? f.folder : '')) stop(`${file} needs a "name" and a "folder" with its whole path`);
    if (f.branch !== undefined && !text(f.branch)) stop(`${file} has a "branch" that is no name`);
    if (f.status !== undefined && !(Array.isArray(f.status) && f.status.length && f.status.every(text))) stop(`${file} has a "status" that is no list of a command and its words`);
    return { ...f, name: clean(f.name).trim() || 'factory' };
  });
}

/** Puts a folder on the list, once. Answers the list. */
export function remember(dir) {
  const folder = fs.realpathSync.native(dir);
  const all = factories();
  if (all.some((f) => f.folder === folder)) return all;
  const away = hidden().find((h) => h.folder === folder);
  if (away) { discard('hidden', path.basename(away.file)); return remember(dir); } // the person wants it back
  if (listed().some((f) => f.folder === folder)) return all;
  const name = clean(path.basename(folder)).trim() || 'factory';
  put(folderOf(), name, { name, folder });
  return factories();
}

/** Leaves a factory out of the screen from now on. Its file and its project stay as they are. */
export function hide(factory) {
  if (!hidden().some((h) => h.folder === factory.folder)) put(hiddenOf(), factory.name, { folder: factory.folder });
  return factories();
}

// The projects with a task that waits for the person, so that none of those is missing on the screen. One that is on the list, or was hidden, is not named,
// and neither is another copy of a hidden one.
function waiting(all, away) {
  try {
    const known = [...all, ...away];
    const no = new Set(away.map((f) => projectOf(f.folder)?.root ?? f.folder));
    const runs = new Map(list().map((r) => [r.id, r]));
    const open = needs().filter((t) => !known.some((f) => isIn(runs.get(t.id) ?? { project: t.project }, f.folder)));
    return [...new Set(open.map((t) => path.resolve(t.project)))].filter((d) => fs.existsSync(d) && !no.has(projectOf(d)?.root));
  } catch { return []; } // the screen says why where it reads the tasks
}
/** The list, with every project where an agent works now or a task waits for the person. `keep` writes a new one down, so it stays on the list when the agent leaves. */
export function withLive({ keep = false, open = agents() } = {}) {
  const all = factories();
  const known = new Set([...all, ...hidden()].flatMap((f) => [f.folder, projectOf(f.folder)?.root]));
  const more = [...new Set([...live(open).filter((root) => !known.has(root)), ...waiting(all, hidden())])];
  if (keep && more.length) { more.forEach(remember); return factories(); }
  return [...all, ...more.map((folder) => ({ name: clean(path.basename(folder)).trim() || 'factory', folder }))];
}

/** The copy of a project that a folder is in: the nearest one up with Git. */
export function copyOf(folder) { for (let at = folder; ; at = path.dirname(at)) { if (fs.existsSync(path.join(at, '.git'))) return at; if (path.dirname(at) === at) return folder; } }
/** Whether a task was given in this folder. One given in a part of a project belongs to that part. */
export const isIn = (t, folder) => { const top = path.resolve(t.project); return t.project === folder || top === folder || (top === copyOf(folder) && path.resolve(top, t.folder ?? '') === folder); }; // Git writes / on Windows too

// Everything started here and not yet ended. Each has a group of its own, so what it started itself ends with it.
const running = new Set();
function end(child) {
  if (process.platform === 'win32') {
    spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* it has ended */ }
}
/** Ends all that is still being read, for when the person leaves. */
export function endAll() { for (const stopIt of [...running]) stopIt(); }

// The PATH without the programs of a project: npx puts the project's node_modules/.bin first on it. An agent a person starts is their `own`, and
// keeps what they put there themselves, like the project's Python.
export function cleanEnv(folder, { own = false } = {}) {
  const real = (d) => { try { return fs.realpathSync.native(d); } catch { return path.resolve(d); } };
  const npm = (d) => /(^|[\\/])node_modules([\\/]|$)/.test(d);
  const env = { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' };
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  if (key) env[key] = env[key].split(path.delimiter).filter((d) => path.isAbsolute(d) && !npm(d) && !npm(real(d)) && (own || !(within(folder, path.resolve(d)) || within(folder, real(d))))).join(path.delimiter);
  return env;
}

const MOST = 50_000_000;
// One command to its end, as JSON. Its own words when it fails, never a guess: `says` picks the line that holds them.
export const ask = (command, args, cwd, { ms = 60_000, says = (l) => l.at(-1), read = JSON.parse, from = cwd, env = {}, shell = false } = {}) => new Promise((resolve) => {
  const file = command === 'node' ? process.execPath : shell || path.isAbsolute(command) ? command : program(command, from);
  if (!file) return resolve({ error: `no program called ${command} outside the project; its whole path works too` });
  let out = '';
  let err = '';
  let child;
  // Some commands can't even be tried, such as a .cmd file on Windows.
  try { child = spawn(shell ? [file, ...args].join(' ') : file, shell ? [] : args, { cwd, env: { ...cleanEnv(fs.realpathSync.native(from)), ...env }, shell, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true }); } catch (e) { return resolve({ error: `${command} can't be started: ${e.message}` }); }
  let grace;
  const done = (answer) => {
    if (!running.delete(give)) return;
    clearTimeout(timer); clearTimeout(grace);
    child.stdout.destroy(); child.stderr.destroy(); child.unref();
    resolve(answer);
  };
  const give = (why = 'stopped') => { if (child.pid) end(child); done({ error: why }); };
  const timer = setTimeout(() => give(`no answer in ${ms / 1000} s`), ms);
  running.add(give);
  const finish = (code) => {
    try { done({ value: read(out) }); } catch { done({ error: says(err.trim().split('\n').filter(Boolean)) || `ended with code ${code} and no JSON` }); }
  };
  child.stdout.setEncoding('utf8').on('data', (d) => { out += d; if (out.length > MOST) give('an answer that is far too long'); });
  child.stderr.setEncoding('utf8').on('data', (d) => { if (err.length < 20_000) err += d; });
  child.on('error', (e) => done({ error: e.message }));
  child.on('close', finish);
  // What it left running may hold the pipe open for good. Its own answer is complete by then.
  child.on('exit', (code) => { grace = setTimeout(() => { if (running.has(give)) { end(child); finish(code); } }, 1000); });
});

const items = (v) => (Array.isArray(v) ? v : []).filter((x) => text(x?.what)).map((x) => ({ who: text(x.who) ? x.who : '', what: x.what, since: Number.isFinite(Date.parse(x.since)) ? x.since : null, ...(text(x.why) ? { why: x.why } : {}), ...(/^https:\/\/\S+$/.test(x.link ?? '') ? { link: x.link } : {}), ...(x.closed === true ? { closed: true } : {}) }));

/** What the tasks of `openfactory run` say about one folder: who is at work, what waits for a person, and what is through. */
export function fromTasks(tasks, folder, odd = []) {
  const mine = tasks.filter((t) => isIn(t, folder)).map((t) => ({ ...taskOf(t), ...pulseOf(t) }));
  return clean({
    tasks: mine,
    working: mine.filter((t) => t.state === 'running').map((t) => ({ task: t.id, who: `${t.steps.at(-1).role}, ${t.steps.at(-1).worker}`, what: t.task, since: t.since, instead: t.steps.at(-1).instead })),
    needs: [...odd.filter((t) => isIn({ project: t.project }, folder)).map((t) => ({ short: t.short, who: '', what: `${t.task}: ${t.why}`, since: t.since, closed: true, repair: t.repair, begins: !t.damaged })),
      ...mine.filter((t) => ['failed', 'asks', 'waits'].includes(t.state) && !odd.some((o) => o.id === t.id)).map((t) => ({ task: t.id, short: t.short, who: t.person ? t.flow : t.worker, what: `${t.task}: ${t.state === 'failed' ? t.why : t.stop}`, since: t.ended, instead: t.steps.at(-1)?.instead }))],
  });
}
// The longest wait first, like in `openfactory needs`. What doesn't say since when it waits comes after those.
const longest = (needs) => needs.map((x) => [Date.parse(x.since ?? '') || Infinity, x]).sort(([a], [b]) => (a === b ? 0 : a - b)).map(([, x]) => x);
/** A factory with its tasks as they are now. They are cheap to read, so the screen does it every few seconds. */
export const withTasks = (s, tasks, folder, odd) => { const own = fromTasks(tasks, folder, odd); return { ...s, tasks: own.tasks, working: [...s.apart.working, ...own.working], needs: longest([...s.apart.needs, ...own.needs]), live: s.apart.live || own.working.length > 0 }; };

/** How one factory is doing now. What could not be read says why, and never counts as fine. */
export async function statusOf(factory, cli, now = () => Date.now()) {
  if (!fs.existsSync(factory.folder)) return { ...NOTHING, at: now(), error: 'This folder is gone' };
  const [setup, told, flow] = await Promise.all([
    ask(process.execPath, [cli, factory.folder, '--json'], factory.folder, { says: (l) => l[0] }),
    factory.status ? ask(factory.status[0], factory.status.slice(1), factory.folder) : { value: {} },
    ask(process.execPath, [cli, 'pace', factory.folder, '--json', ...(factory.branch === undefined ? [] : ['--branch', factory.branch])], factory.folder, { says: (l) => l[0] }),
  ]);
  const problems = [];
  const unread = {}; // what a page rests on and nobody could read, so no page calls it fine
  const lost = (part, words) => { problems.push(words); unread[part] ??= words; };
  if (setup.error) lost('setup', `The setup could not be read: ${setup.error}`);
  if (told.error) lost('status', `Its own status command failed: ${told.error}`);
  if (flow.error) lost('history', `Its history could not be read: ${flow.error}`);
  const lists = new Map((flow.value?.departments ?? []).map((d) => [d.id, d.pace]));
  for (const [id, p] of lists) if (p.partial) lost('history', `Some lines of ${p.branch} can't be read, so what "${id}" finished is counted too low`);
  let [tasks, odd] = [[], []];
  try { [tasks, odd] = [list(), oddOnes()]; } catch (e) { lost('tasks', `The tasks could not be read: ${e.message}`); }
  let limits = {};
  try { limits = JSON.parse(readInside(factory.folder, '.openfactory.json')).watch ?? {}; } catch { if (fs.existsSync(path.join(factory.folder, '.openfactory.json'))) lost('limits', "Its .openfactory.json can't be read, so nobody knows its limits"); }
  const wrong = Object.entries(limits).filter(([, l]) => limitProblem(l));
  for (const [id, l] of wrong) lost('limits', `The limit "${id}" ${limitProblem(l)}`);
  const big = goals(factory.folder, now());
  const root = projectOf(factory.folder)?.root;
  const here = agents().filter((a) => a.root === root);
  const tab = ({ id, who, what, since }) => ({ id, agent: 'claude-code', who, what, since });
  // Its own command knows better who works on what, so it is not counted twice.
  const working = [...(Array.isArray(told.value?.working) ? items(told.value.working) : here.filter((a) => a.busy).map(tab))];
  const rests = Array.isArray(told.value?.working) ? [] : here.filter((a) => a.recent && !a.busy).map((a) => ({ ...tab(a), why: 'Its answer is there, in its own tab' }));
  const needs = [...big.flatMap((g) => g.ask.map((what) => ({ who: g.title, what, since: null }))), ...items(told.value?.needs)];
  const factoryOf = (d) => { const f = d.value?.facts?.factory; const flows = f?.workTypes ?? []; const all = flows.flatMap((w) => w.steps ?? []); return { home: !!f, start: d.value?.facts?.start ?? null,
    ...(f?.roles?.length ? { team: { roles: f.roles.map(({ id, name, edits, reviews, hands }) => ({ id, name: name ?? id, edits: !!edits, reviews: !!reviews, hands: hands ?? [] })), flows: flows.map((w) => w.name ?? w.id), asks: all.filter((x) => x.asks).length, checks: all.filter((x) => x.uses?.includes('check')).length, steps: all.length } } : {}) }; };
  return withTasks(clean({
    setup: factoryOf(setup), ai: chosenFor(factory.folder), apart: { working, needs, rests, live: working.length > 0 || here.some((a) => a.recent) },
    at: now(), pace: flow.value?.pace ?? null, rows: setup.value?.rows ?? [], findings: setup.value?.findings ?? [], met: setup.value?.met ?? 0, without: setup.value?.facts?.standard?.without ?? [],
    departments: (setup.value?.departments ?? []).map(({ id, title, met, rows, meets, findings }) => ({ pace: lists.get(id) ?? null, title, met, of: rows.length, meets, broken: findings.filter((x) => x.level === 'problem').length })),
    // Without a job that measures, the limits stand there unmeasured, which is what the person should see.
    numbers: watch(Object.fromEntries(Object.entries(limits).filter(([, l]) => !limitProblem(l))), [...(Array.isArray(told.value?.facts) ? told.value.facts : []).filter((f) => !limits[f?.id]?.from), ...counted(limits, flow.value?.pace, now())], now()),
    problems, unread, goals: big,
  }), tasks, factory.folder, odd);
}
