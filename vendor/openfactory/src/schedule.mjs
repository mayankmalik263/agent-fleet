// Workflows that start at their time. A page only says when: nothing starts before the person said yes to exactly that time and its limits, on this computer.
// Here is when a time comes, that yes, and how both read. The runs are tasks of the list, and the places that wait for work look at the time.
import { pagesOf } from './board.mjs';
import { doerOf, flowOf } from './flow.mjs';
import { seen } from './keys.mjs';
import { home, homeIsIn, keep, kept } from './run.mjs';
import { took } from './tasks.mjs';

const HOUR = 3_600_000;
export const WEEK = 168 * HOUR; // so long a run may wait for its person before it counts as one without a result
export const TIMES = 3; // runs in a row without a result, and then it pauses
const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

// Every time near `now`, the oldest first. Its `day` is its name, so when the clock is changed no day has two. An hour that a day doesn't have is taken as
// the one after it, and of an hour that comes twice the first one counts: that is how a date is made from a day and minutes.
function near(time, now, since) {
  if (time.hours) { const n = Math.max(0, Math.floor((now - since) / (time.hours * HOUR))); return [n, n + 1].filter((k) => k > 0).map((k) => { const at = since + k * time.hours * HOUR; return { day: new Date(at).toISOString(), at }; }); }
  const [y, m, d] = [new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()];
  return Array.from({ length: 17 }, (_, i) => d - 8 + i).filter((n) => time.on.includes(new Date(y, m, n, 12).getDay())).map((n) => {
    const at = new Date(y, m, n, 0, time.at).getTime();
    if (time.until === undefined) return { day: dayOf(new Date(y, m, n, 12)), at };
    const long = (time.until - time.at + 1440) % 1440;
    const end = new Date(y, m, n, 0, time.at + long).getTime();
    return { day: dayOf(new Date(y, m, n, 12)), at, end: end > at ? end : at + long * 60_000 };
  });
}
/** The run that is due: only the newest time that came since the yes, however many were missed. `had` are the days that had theirs. */
export function dueNow(time, { now, since, had = [] }) {
  const last = near(time, now, since).findLast((s) => s.at <= now);
  const today = time.hours ? new Date(now).toISOString() : dayOf(new Date(now));
  return !last || last.at <= since || now >= last.end || had.some((day) => day >= last.day && day <= today) ? null : last;
}
/** When it comes next. */
export const nextOf = (time, { now, since }) => near(time, now, since).find((s) => s.at > now);

const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const yesTo = (project, id) => kept('schedules').findLast((v) => v.project === project && v.workflow === id);
/** Every workflow of a project that has a time. `yes` says whether the person agreed: on, off, or changed when the page says something else by now. */
export function timedOf(project) {
  const said = homeIsIn(project) ? () => undefined : (id) => yesTo(project, id);
  return pagesOf(project).timed.map((w) => { const v = said(w.id); return { id: w.id, name: w.name, does: w.does, file: w.file, project, time: w.time, yes: !v?.says ? 'off' : same(v.says, w.time.says) ? 'on' : 'changed', was: v?.says ?? null, since: Date.parse(v?.at) || 0 }; });
}
const agreed = (project) => kept('schedules').some((v) => v.project === project && v.says);
/** Those a place may start, with the role that begins each. Without a yes no page is read. */
export const onTime = (project) => (agreed(project) ? timedOf(project).filter((w) => w.yes === 'on') : []);
export const beginsWith = (w) => { const flow = flowOf(w.project, w.id); return { flow, ...doerOf(flow, flow.steps[0].id) }; };
export const projectsAgreed = () => [...new Set(kept('schedules').map((v) => v.project))].filter((p) => typeof p === 'string');
/** Keeps the yes to a time with its limits, or takes it back. */
export function agreeTime(project, workflow, says) {
  if (homeIsIn(project)) throw new Error(`${home()} is inside the project, and no project may hold your yes. Set OPENFACTORY_HOME to a folder outside it`);
  if (!says && !yesTo(project, workflow)?.says) throw new Error(`${workflow} is not on, so there is nothing to take back`);
  keep('schedules', { project, workflow, says, at: new Date().toISOString() });
}

const when = (t) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
export const termsOf = (says) => Object.entries(says).map(([k, v]) => `${k}: ${seen(v)}`).join(' · ');
const agree = (w) => `openfactory schedule on ${w.id}`;
const whys = (w) => w.none.map((r) => `  ${when(r.began)}  ${r.short}: ${r.why}`).join('\n');
const isChanged = (w) => `The page has another time or other limits than the ones you agreed to, so it does not start.\nYou agreed to: ${termsOf(w.was)}\nNow it says: ${termsOf(w.time.says)}\nTo agree to that: ${agree(w)}`;
const isPaused = (w) => `It paused itself, because the last ${TIMES} runs brought nothing:\n${whys(w)}\nTo have it go on: ${agree(w)}\nTo turn it off: openfactory schedule off ${w.id}`;
/** What `needs` says of a schedule that waits for the person. */
export const toWaiting = (w) => `The schedule of "${seen(w.name)}" waits for you.\nProject, where these commands are run: ${seen(w.project)}\n${w.none ? isPaused(w) : isChanged(w)}`;
/** The page of `openfactory schedule`. `rooms` says for each role which places run, and how much is left of the plan of each. */
export function toSchedule(all, rooms) {
  return all.map((w) => {
    const there = rooms[w.role] ?? [];
    const state = w.yes === 'off' ? `It is off: you did not say yes. To agree to this time and these limits, on this computer: ${agree(w)}` : w.yes === 'changed' ? isChanged(w) : w.none ? isPaused(w)
      : [`It is on. ${w.due ? `Its time came ${when(w.due.at)}, and it starts when a place has nothing else to do. After that` : 'Next'}: ${when(w.next.at)}`,
        ...(there.length ? there.map((p) => `${p.name}, with ${p.worker}: ${p.left === null ? 'nobody knows how much of its plan is left, so it begins anyway' : `${p.says}. It takes ${w.time.leaves}% to begin`}`) : [`No place for ${w.role} runs, so nothing will start: openfactory start ${w.role}`])].join('\n');
    const runs = w.runs.slice(-5).reverse().map((r) => `  ${when(r.began)}  ${r.short ? `${r.short}: ` : ''}${r.why}${r.seconds ? `, worked ${took(r.seconds)}` : ''}`);
    return `${seen(w.name)} (${w.id}), from ${w.file}\n${termsOf(w.time.says)}\n${state}${runs.length ? `\nThe last ones:\n${runs.join('\n')}` : '\nNo run yet.'}`;
  }).join('\n\n');
}
