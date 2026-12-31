// How the work flows, from Git, or from a team's own list where the work isn't in Git: what reached the main branch, how long it took, and how much of it repaired something.
// This week against the week before. Counts only: no names, no messages.
import fs from 'node:fs';
import path from 'node:path';
import { bars } from './draw.mjs';
import { HOMES, isFactory } from './factory.mjs';
import { git, place, readInside } from './read.mjs';
import { withUnit } from './watch.mjs';

const DAY = 86_400_000;
export const DAYS = 14;
const MOST = 40_000;
const REPAIR = /^(merge )?(branch |pull request #\d+ from \S+?\/)?['"]?(hot|bug)?fix(es|ed)?\b|^revert\b/i;
const middle = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };

const week = (list) => ({ shipped: list.length, timed: list.filter((c) => c.took !== null).length, hours: middle(list.map((c) => c.took).filter((t) => t !== null)), repairs: list.filter((c) => c.repair).length, undone: list.filter((c) => c.undone).length });
// `changes`: how many days ago each was finished, the hours it took or null, and whether it was a repair or taken back.
const twoWeeks = (changes) => {
  const days = Array(DAYS).fill(0);
  for (const c of changes) days[DAYS - 1 - Math.floor(c.ago)] += 1;
  return { days, now: week(changes.filter((c) => c.ago < 7)), before: week(changes.filter((c) => c.ago >= 7)) };
};

export const FINISHED = 'finished.jsonl';
const DATE = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d))?$/;
// A day that doesn't exist is no date: 31 November would be read as 1 December.
const real = (v) => new Date(`${v.slice(0, 10)}T00:00:00Z`).toISOString().startsWith(v.slice(0, 10));
const when = (v) => { try { return typeof v === 'string' && DATE.test(v) && real(v) ? Date.parse(v) : NaN; } catch { return NaN; } };

/** The same counts from a list: one line of JSON for each finished piece. A line that can't be read makes the count partial. */
export function paceOfList(text, file, now = Date.now(), whole = true) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const read = lines.map((l) => {
    let x;
    try { x = JSON.parse(l); } catch { return null; }
    const days = [x?.started, x?.done].filter((v) => v?.length === 10).length; // how many of the two are a day alone
    const done = when(x?.done);
    const began = x?.started === undefined ? null : when(x.started);
    if (Number.isNaN(done) || Number.isNaN(began) || done > now + DAY || (began !== null && began >= done + (days ? DAY : 1))) return null;
    // Two days or two times say how long it took. One of each doesn't, and neither does the same day twice.
    return { done, ago: Math.max(0, (now - done) / DAY), took: began === null || days === 1 || (days && began >= done) ? null : (done - began) / 3_600_000, repair: x.repair === true, undone: x.undone === true };
  });
  const good = read.filter(Boolean);
  return { branch: file, ...twoWeeks(good.filter((c) => c.ago < DAYS)), last: good.length ? new Date(Math.max(...good.map((c) => c.done))).toISOString() : null, partial: !whole || good.length < lines.length };
}

/** A project's teams: the main one from its own list, else from Git, and each department that keeps a list. */
export function paces(root, options = {}) {
  const home = HOMES.find((h) => isFactory(readInside(root, `${h}/factory.json`)));
  const own = (at) => {
    const file = `${at}/${FINISHED}`;
    if (place(root, file) !== 'inside') return null;
    const text = readInside(root, file); // empty when it is too large or not ours to open
    return paceOfList(text, file, options.now, text !== '' || fs.statSync(path.join(root, file)).size === 0);
  };
  let ids = [];
  if (home && place(root, `${home}/departments`) === 'inside') try { ids = fs.readdirSync(path.join(root, home, 'departments')).sort(); } catch { /* the check says so */ }
  const departments = ids.map((id) => ({ id, pace: own(`${home}/departments/${id}`) })).filter((d) => d.pace);
  return { pace: (options.branch === undefined && home && own(home)) || pace(root, options), departments };
}

function mainBranch(root, asked) {
  const is = (ref) => git(root, ['rev-parse', '--verify', '-q', '--end-of-options', `${ref}^{commit}`]).status === 0;
  if (asked !== undefined) return is(asked) ? asked : null;
  return ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master', 'HEAD'].find(is) ?? null;
}

/** Null when Git can't say, as in a folder without a commit. */
export function pace(root, { branch, now = Date.now() } = {}) {
  const ref = mainBranch(root, branch);
  if (!ref) return null;
  // Work that started long before it landed still has its first commit in sight.
  const r = git(root, ['log', '--no-show-signature', '-z', '-n', String(MOST), `--since=${new Date(now - 60 * DAY).toISOString()}`, '--format=%H%x1f%P%x1f%ct%x1f%at%x1f%s', '--end-of-options', ref], { maxBuffer: 1 << 28 });
  if (r.status !== 0) return null;
  const order = r.stdout.split('\0').filter(Boolean).map((l) => { const [id, parents, ct, at, subject] = l.split('\x1f'); return { id, parents: parents.split(' ').filter(Boolean), landed: ct * 1000, made: at * 1000, subject }; });
  const all = new Map(order.map((c) => [c.id, c]));
  const line = [];
  for (let c = order[0]; c; c = all.get(c.parents[0])) line.push(c);
  // Oldest first: what an earlier change brought in belongs to it, and to no later one.
  const seen = new Set();
  const bring = (from) => {
    let first = Infinity;
    const todo = [from];
    while (todo.length) {
      const c = all.get(todo.pop());
      if (!c || seen.has(c.id)) continue;
      seen.add(c.id);
      if (c.parents.length < 2) first = Math.min(first, c.made);
      todo.push(...c.parents);
    }
    return first;
  };
  const changes = [];
  for (const c of line.reverse()) {
    seen.add(c.id);
    const firsts = c.parents.slice(1).map(bring);
    if (now - c.landed < DAYS * DAY) changes.push({ ago: Math.max(0, (now - c.landed) / DAY), took: firsts.length && Number.isFinite(Math.min(...firsts)) ? Math.max(0, c.landed - Math.min(...firsts)) / 3_600_000 : null, repair: REPAIR.test(c.subject), undone: /^revert\b/i.test(c.subject) });
  }
  return { branch: ref, ...twoWeeks(changes), last: line.at(-1) ? new Date(line.at(-1).landed).toISOString() : null, partial: order.length >= MOST || git(root, ['rev-parse', '--is-shallow-repository']).stdout.trim() === 'true' };
}

/** The numbers a limit can take from here with "from". From fewer than five changes, or a part of the history, nobody can judge. */
export function counted(limits, p, now = Date.now()) {
  if (!p) return [];
  const { shipped, timed, hours, repairs, undone } = p.now;
  const values = { 'to-land': hours, repairs: shipped ? (repairs / shipped) * 100 : null, 'taken-back': undone };
  return Object.entries(limits).filter(([, l]) => (values[l?.from] ?? null) !== null).map(([id, l]) => ({ id, value: Math.round(values[l.from] * 10) / 10, at: new Date(now).toISOString(), enough: (l.from === 'to-land' ? timed : shipped) >= 5 && !p.partial, note: `from ${l.from === 'to-land' ? `${timed} with a known start, of ` : ''}${shipped} ${shipped === 1 ? 'change' : 'changes'} in 7 days` }));
}

/** How well a factory runs, with every reason. What could not be read is never called good. */
export function verdict(s) {
  if (s.error) return { state: 'unknown', why: [s.error] };
  const over = s.numbers.filter((n) => n.state === 'over').map((n) => `${n.title} is over its limit`);
  const p = s.pace;
  const slower = p && !p.partial && p.before.shipped >= 5 && p.now.shipped < p.before.shipped * 0.6 ? [`It ships less: ${p.now.shipped} changes in 7 days, ${p.before.shipped} the week before`] : [];
  const longer = p && p.now.hours !== null && p.before.hours !== null && p.now.shipped >= 5 && p.before.shipped >= 5 && p.now.hours > p.before.hours * 1.5 && p.now.hours - p.before.hours >= 2 ? ['A change takes longer to land than the week before'] : [];
  const broken = s.findings.filter((f) => f.level === 'problem').length;
  const faults = (n) => `has ${n} ${n === 1 ? 'fault' : 'faults'}`;
  const teams = (s.departments ?? []).filter((d) => d.broken).map((d) => `${d.title}: its setup ${faults(d.broken)}`);
  const big = (s.goals ?? []).flatMap((g) => g.look.map((x) => `${g.title}: ${x}`));
  const look = [...s.problems, ...big, ...(s.needs.length ? [`${s.needs.length} ${s.needs.length === 1 ? 'thing waits' : 'things wait'} for you`] : []), ...over, ...slower, ...longer, ...(broken ? [`The setup ${faults(broken)}`] : []), ...teams];
  if (look.length) return { state: 'look', why: look };
  const unread = s.numbers.filter((n) => n.state !== 'ok' && n.state !== 'over').length;
  if (unread) return { state: 'unknown', why: [`${unread} of ${s.numbers.length} numbers can't be judged: not measured lately, or from too few cases`] };
  if (!s.numbers.length && !p?.now.shipped && !p?.before.shipped) return { state: 'unknown', why: ['Nothing was shipped in 14 days, and there are no limits yet'] };
  return { state: 'good', why: [] };
}

const time = (h) => (h === null ? '–' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round(h / 24)} days`);
const part = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '–');
const moved = (a, b) => (a === null || !b ? '' : Math.round((a / b - 1) * 100) === 0 ? '=' : `${a > b ? '↑' : '↓'} ${Math.abs(Math.round((a / b - 1) * 100))}%`);

/** The lines of this week against the one before: [title, now, before, change]. */
export const table = ({ now, before }) => [
  ['Changes shipped', String(now.shipped), String(before.shipped), moved(now.shipped, before.shipped)],
  ['First commit to landed, typical', time(now.hours), time(before.hours), moved(now.hours, before.hours)],
  ['Share that were repairs', part(now.repairs, now.shipped), part(before.repairs, before.shipped), ''],
  ['Taken back', String(now.undone), String(before.undone), ''],
];
export const typical = (p) => (p ? time(p.now.hours) : '–');

export function toPace(p, name) {
  if (!p) return `${name}: Git has no history to read here`;
  const listed = p.branch.endsWith(FINISHED);
  return [`${name}, ${listed ? 'from' : 'on'} ${p.branch}: the last 7 days and the 7 before`, '', ...table(p).map(([t, a, b, m]) => `  ${(listed ? t.replace('Changes shipped', 'Pieces finished').replace('First commit to landed', 'Start to finished') : t).padEnd(33)}${a.padStart(8)}${b.padStart(10)}  ${m}`), '', `  ${bars(p.days)}  shipped on each of ${DAYS} days, ${Math.min(...p.days)} to ${Math.max(...p.days)}`, ...(p.partial ? ['', listed ? '  Some lines, or the whole file, can\'t be read, so the numbers are too low. Each line needs "done" as a date, like {"what": "…", "started": "2026-12-01", "done": "2026-12-20"}.' : '  Only a part of the history is here, so the numbers are too low.'] : [])].join('\n');
}

/** A number of the team's own over time. */
export const trendLine = (n) => (n.trend ? `${bars(n.trend)}  ${n.over ? `${n.over}, ` : ''}${withUnit(Math.min(...n.trend.filter((v) => v !== null)), n.unit)} to ${withUnit(Math.max(...n.trend), n.unit)}` : null);
