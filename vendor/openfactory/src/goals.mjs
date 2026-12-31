// Big pieces of work, each a file in the folder that "goals" in .openfactory.json names: what is live today, every real try, every
// change to the agreed plan, every hold and every date given. This says what is off by itself, so nobody has to remember to look.
import fs from 'node:fs';
import path from 'node:path';
import { git, place, readInside } from './read.mjs';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SETTINGS = '.openfactory.json';
const BRANCH = /^[A-Za-z0-9][\w./-]*$/;
const FOLDER = /^(?!.*\.\.)[\w-][\w./-]*$/;
const text = (v) => typeof v === 'string' && v.trim() !== '';
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BARE = /^\d{4}-\d\d-\d\d$/;
// A day of the calendar: 30 February is none, though Date.parse takes it for 2 March.
const realDay = (v) => { const t = Date.parse(v); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v; };
const isDate = (v) => text(v) && realDay(v.slice(0, 10)) && !Number.isNaN(Date.parse(v));
// A day without a time is that whole day, wherever its writer lives: it starts first at UTC+14 and ends last at UTC-12. A rule only fires when
// it holds for every moment of it.
const start = (v) => (isDate(v) ? Date.parse(v) - (BARE.test(v) ? 14 * HOUR : 0) : NaN);
const end = (v) => (isDate(v) ? Date.parse(v) + (BARE.test(v) ? DAY + 12 * HOUR - 1 : 0) : NaN);
const day = (v) => v.slice(0, 10);

// The dates each list needs. A wrong value is said in goalProblem, so it can't pass as a fine one in judge.
const LISTS = { tries: ['on'], changes: [], holds: [], dates: ['said', 'from', 'to'], alone: [] };

/** What makes a goal's file unreadable as one, or null. */
export function goalProblem(g, now = Date.now()) {
  if (!object(g)) return 'is not an object';
  const missing = ['title', 'owner', 'branch', 'plan'].filter((k) => !text(g[k]));
  if (missing.length) return `lacks ${missing.join(', ')}`;
  if (!isDate(g.started)) return 'needs "started" as a date';
  if (g.done !== undefined && typeof g.done !== 'boolean') return 'needs "done" as true or false';
  for (const k of ['live', 'cut']) if ((g[k] ?? null) !== null && !(text(g[k].what) && isDate(g[k].on))) return `needs "what" and a date as "on" in "${k}"`;
  for (const [k, fields] of Object.entries(LISTS)) {
    if (g[k] === undefined) continue;
    if (!Array.isArray(g[k]) || !g[k].every(object)) return `needs "${k}" as a list`;
    for (const f of fields) if (!g[k].every((x) => isDate(x[f]))) return `needs a date as "${f}" in each of its ${k}`;
  }
  if ((g.holds ?? []).some((h) => h.ended !== undefined && !isDate(h.ended))) return 'needs "ended" as the date a hold ended';
  const past = { started: [g.started], live: [g.live?.on], cut: [g.cut?.on], tries: (g.tries ?? []).map((t) => t.on), dates: (g.dates ?? []).map((d) => d.said), holds: (g.holds ?? []).map((h) => h.ended), changes: (g.changes ?? []).map((c) => (text(c.yes) ? c.yes.slice(0, 10) : undefined)) };
  const ahead = Object.keys(past).find((k) => past[k].some((v) => start(v) > now + HOUR));
  if (ahead) return `says in "${ahead}" that something happened on a day still to come`;
  return null;
}

/** What is off in one goal: `look` for its owner, `ask` for the person. Nothing here lifts a hold or changes a goal. */
export function judge(g, now = Date.now()) {
  const look = [];
  const ask = [];
  const by = (list, field) => [...(list ?? [])].sort((a, b) => start(a[field]) - start(b[field]));
  if (g.done) return { look, ask };
  const tries = by(g.tries, 'on');
  const last = end(tries.length ? tries.at(-1).on : g.started);
  if (!g.live && now - end(g.started) > DAY) look.push('what is live today was never measured');
  if (now - last > DAY) {
    const days = Math.floor((now - last) / DAY);
    look.push(tries.length ? `no real try for ${days} ${days === 1 ? 'day' : 'days'} or more` : 'nobody has tried the whole thing yet');
  }
  for (const t of tries) if (!text(t.guard)) look.push(`the try of ${day(t.on)} does not say what kept it safe`);
  // A yes names its day, so "not asked yet" is none.
  for (const c of g.changes ?? []) if (!text(c.yes) || !isDate(c.yes.slice(0, 10))) ask.push(`a change to the agreed plan needs your yes: ${text(c.what) ? c.what : 'not described'}`);
  for (const h of g.holds ?? []) {
    if (h.ended) continue;
    const name = text(h.what) ? h.what : 'a hold';
    if (!text(h.why) || !isDate(h.until)) look.push(`"${name}" is on hold without a reason and an end date`);
    else if (now > end(h.until)) look.push(`"${name}" is still on hold, past its end on ${day(h.until)}`);
  }
  const dates = by(g.dates, 'said');
  const whole = tries.find((t) => t.whole === true);
  if (dates.some((d) => !whole || end(d.said) < start(whole.on))) look.push('a date was given before the first try of the whole thing');
  if (dates.length && !(start(dates.at(-1).from) < start(dates.at(-1).to))) look.push('its date is one day, not a range');
  // The second time the latest day moves later, the person decides what to leave out. Their answer settles it until it moves again.
  const slips = dates.filter((d, i) => i && start(d.to) > start(dates[i - 1].to));
  if (slips.length >= 2 && !(end(g.cut?.on) >= start(slips.at(-1).said))) ask.push(`its date moved ${slips.length} times: decide what to leave out`);
  return { look, ask };
}

const parse = (raw) => { try { return JSON.parse(raw); } catch { return null; } };
const broken = (file, why) => ({ file, title: path.basename(file, '.json'), tries: 0, done: false, look: [`${file} ${why}`], ask: [], alone: [] });

// The newest of two versions: the one here, and the one on the goal's own branch at origin. What is written here and not committed yet is newer
// than both. After a squash merge the branch stays behind at origin, so the time of the last change decides, not whether it was merged.
function newest(root, file) {
  let here = null;
  let raw = '';
  try { raw = readInside(root, file); here = parse(raw); } catch { /* said by goalProblem: it is not an object */ }
  if (here?.done === true || !text(here?.branch) || !BRANCH.test(here.branch)) return here;
  const ref = `refs/remotes/origin/${here.branch}`;
  const at = (rev) => git(root, ['show', '--no-textconv', `${rev}:./${file}`]);
  const there = at(ref);
  if (there.status !== 0) return here;
  const same = (a, b) => a.replaceAll('\r\n', '\n').trimEnd() === b.replaceAll('\r\n', '\n').trimEnd();
  const committed = at('HEAD');
  if (committed.status === 0 && !same(committed.stdout, raw)) return here;
  const changed = (rev) => Number(git(root, ['log', '-1', '--format=%ct', rev, '--', `./${file}`]).stdout.trim() || 0);
  return changed('HEAD') >= changed(ref) ? here : parse(there.stdout);
}

/** Every goal of a project, and what is off in it. A project that names no folder for them has none. */
export function goals(root, now = Date.now()) {
  if (place(root, SETTINGS) === 'missing') return [];
  let settings = null;
  try { settings = parse(readInside(root, SETTINGS)); } catch { /* said below */ }
  if (!object(settings)) return [broken(SETTINGS, "can't be read, so nobody knows whether there are goals")];
  const folder = settings.goals;
  if (folder === undefined) return [];
  if (!text(folder) || !FOLDER.test(folder)) return [broken(SETTINGS, 'needs "goals" as a folder of this project')];
  if (place(root, folder) !== 'inside') return [broken(folder, "is no folder inside this project, so its goals can't be read")];
  let names;
  try { names = fs.readdirSync(path.join(root, folder)).filter((n) => n.endsWith('.json')).sort(); } catch { return [broken(folder, "can't be read, so nobody knows how its goals stand")]; }
  return names.map((name) => {
    const file = `${folder.replace(/\/+$/, '')}/${name}`;
    const goal = newest(root, file);
    const problem = goalProblem(goal, now);
    if (problem) return broken(file, problem);
    return { file, title: goal.title, owner: goal.owner, branch: goal.branch, started: goal.started, tries: (goal.tries ?? []).length, done: goal.done === true, alone: (goal.alone ?? []).map((a) => `${text(a.branch) ? a.branch : 'a part'} may land by itself: ${text(a.why) ? a.why : 'no reason given'}`), ...judge(goal, now) };
  });
}

export const toGoals = (list, name) => [`${name}: ${list.length} ${list.length === 1 ? 'goal' : 'goals'}`, ...list.flatMap((g) => [
  '', `${g.look.length || g.ask.length ? '✗' : '✓'} ${g.title}${g.done ? ', done' : g.owner ? `, ${g.owner} on ${g.branch}, tried ${g.tries} ${g.tries === 1 ? 'time' : 'times'}` : ''}`,
  ...g.ask.map((x) => `    for you: ${x}`), ...g.look.map((x) => `    ${x}`), ...(g.done ? [] : g.alone.map((x) => `    ${x}`)),
])].join('\n');
