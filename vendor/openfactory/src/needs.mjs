// What waits for the person, over all projects: one list, each with a short id, and the answer given by that id. Whether a task waits is said where the
// list of tasks says it, and an answer is written down where `run --on` writes it: here is only how both read, and that nothing old is answered.
import fs from 'node:fs';
import path from 'node:path';
import { cardLine } from './board.mjs';
import { goesOn, states, waitsFor } from './crew.mjs';
import { cut, whole, wrap } from './draw.mjs';
import { byPerson, doerOf, whereTo } from './flow.mjs';
import { clean, seen } from './keys.mjs';
import { alone, enlist, move, taskId, taskOnList } from './list.mjs';
import { doneBy } from './roles.mjs';
import { had, leave, load, worked } from './run.mjs';
import { since } from './screen.mjs';
import { calledOf, KINDS, OVER, plain, readerOf } from './tasks.mjs';

const ME = 'openfactory';
const statusOf = (id) => taskOnList(id) ?? alone(load(id));

// Words that are not ours, in rows that never reach the edge of the window, each behind a line of its own: none can pass for one of ours.
const one = (text) => seen(clean(text));
const quote = (text, width) => text.split('\n').flatMap((l) => { const c = clean(l); const by = /^ {0,12}/.exec(c)[0]; return whole(one(c), width - 4 - by.length).map((x) => `  │ ${by}${x}`.trimEnd()); });
const waits = (t) => `waits ${since(t.since, Date.now())}`;
const asks = (t) => (t.kind === 'question' ? 'What is asked' : t.kind === 'yes' ? 'What waits for your yes' : 'Why it is stuck');

/** The list as text, and after it `more` that waits: a board or a schedule whose page changed since the person agreed to it, or one that paused. */
export function toNeeds(all, width, more = []) {
  if (more.length) return [...(all.length ? [toNeeds(all, width)] : []), ...more].join('\n\n');
  if (!all.length) return 'Nothing waits for you.';
  // Two projects can have the same name, and then the whole folder says which one it is.
  const name = (t) => { const own = (x) => path.basename(x.project); return cut(one(all.some((x) => x.project !== t.project && own(x) === own(t)) ? t.project : own(t)), width - 34); };
  const kind = Math.max(...all.map((t) => KINDS[t.kind].length));
  const rows = all.map((t) => `${t.short}  ${KINDS[t.kind].padEnd(kind)}  ${waits(t)}, in ${name(t)}\n      "${cut(one(t.task), width - 10)}"\n${[t.asked, ...(t.led ?? []).map((x) => `${x.says}: ${x.words}`)].flatMap((x) => wrap(one(x), width - 10)).map((l) => `      │ ${l}`).join('\n')}`);
  return `${all.length === 1 ? 'One thing waits' : `${all.length} things wait`} for you${all.length === 1 ? '' : ', the longest wait first'}.\n\n${rows.join('\n\n')}\n\nRead one, with the ways to go on: ${ME} needs <id>\nAnswer a question: ${ME} answer <id> "<text>"`;
}

const quoted = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
/** The ways to go on with a task that waits, each as a command and what it does. */
function waysOf(t, run) {
  if (t.damaged) return [...(t.repair ? [[t.repair, 'get it back']] : []), [`${ME} task --back ${t.short}`, 'take it off the list']];
  if (!run.base) return [[`${ME} task --first ${t.short}`, 'have it tried again'], [`${ME} answer ${t.short} "<words>"`, 'the same, with words for the agent'], [`${ME} task --back ${t.short}`, 'take it off the list']];
  // With the step it stands at, a command that is used late can't answer something newer.
  const answer = `${ME} answer ${t.short} --at ${t.n}`;
  const close = [`${answer} --next end`, 'close the task as it is'];
  if (!run.flow) return [[`${ME} ${t.go}`, 'have it done again, by the agent you name'], close];
  if (t.kind === 'question') return [[`${answer} "<text>"`, 'answer it, and the one who asked goes on'], close];
  const title = (id) => plain(run.flow.steps.find((s) => s.id === id)?.title ?? id);
  if (t.kind === 'stuck') return [[`${answer} --next ${t.next}`, `have "${title(t.next)}" done again`], [`${answer} "<words>"`, 'the same, with words for the agent that does it'], ...(run.steps.findLast((s) => worked(s) && !s.only)?.refused ? whereTo(run).at.next.filter((n) => n.to !== t.next && n.to !== 'end').map((n) => [`${answer} --next ${n.to}`, `keep the refused change, and go on to "${title(n.to)}"`]) : []), close];
  const { at, yes: own } = whereTo(run); // `yes`: the step is an agent's, and only the word to begin is the person's
  const on = own ? [[t.next, `say yes, and "${t.step}" is done now`]] : at.next.map((n) => [n.to, `${n.to === 'end' ? `"${t.step}" is done, and with it the task` : `after "${t.step}", go on to "${title(n.to)}"`}${n.when ? ` (${n.when})` : ''}`]);
  const made = run.steps.findLast((s) => s.role !== 'person' && !s.reads)?.step;
  const all = [...on.map(([to, does]) => [`${answer} --next ${to}`, does]), ...(made && !on.some(([to]) => to === made) ? [[`${answer} --next ${made} "<what should change>"`, `send it back to "${title(made)}"`]] : [])];
  return on.some(([to]) => to === 'end') ? all : [...all, close];
}

/** One task whole: what is asked, the last handover, where the work is, and how to go on. */
export function need(word) {
  const id = taskId(word);
  const t = statusOf(id);
  let run = null;
  try { run = load(id); } catch { /* what is wrong with it is said already */ }
  const last = run?.steps.findLast((s) => worked(s) && !s.only && s.handover);
  const broke = run?.steps.findLast(worked);
  const there = run?.base && fs.existsSync(path.join(run.work, '.git'));
  return { ...t, reader: run && t.state !== 'taken back' ? readerOf(run) : null, ...(last ? { handover: { step: last.step, role: last.role, worker: last.worker, ...(last.stands ? { stands: last.stands } : {}), text: last.handover } } : {}), notes: (run?.notes ?? []).filter((x) => typeof x.n === 'number').map((x) => { const s = run.steps.findLast((y) => had(y, x)); return { words: x.words, ...(x.through ? { through: x.through } : {}), step: s ? calledOf(run, s) : null }; }),
    ...(t.state === 'needs you' && t.kind === 'stuck' && broke && !broke.ok && fs.existsSync(path.join(run.at, `${broke.n}.log`)) ? { log: path.join(run.at, `${broke.n}.log`) } : {}),
    see: !run?.base ? [] : there ? [`git -C ${quoted(run.work)} diff ${run.base.slice(0, 12)}`, `git -C ${quoted(run.work)} status --short`] : [`git -C ${quoted(run.project)} diff ${run.base.slice(0, 12)} ${run.branch}`],
    ways: t.state === 'needs you' ? waysOf(t, run).map(([command, does]) => ({ command, does })) : [] };
}
export function toNeed(t, width) {
  const part = (title, ...rows) => `${title}\n${rows.join('\n')}`;
  const mine = t.state === 'needs you';
  return [`${t.short}  ${mine ? `${KINDS[t.kind]}, ${waits(t)}` : 'does not wait for you'}\n  Project: ${one(t.project)}\n  Long id: ${t.id}`,
    part(t.card ? 'The task, in the words of the board' : 'The task', ...quote(t.task, width)), ...(t.card ? [part('Where it comes from', ...quote(cardLine(t), width))] : []),
    mine ? part(asks(t), ...quote(t.asked, width), ...(t.log ? [`  Log: ${t.log}`] : [])) : part('Where it stands', `  ${waitsFor(t, states())}`),
    ...(t.led?.length ? [part('What the Lead did', ...t.led.flatMap((x) => [`  ${x.says}:`, ...quote(x.words, width), ...(x.found ? ['  What it found out:', ...quote(x.found, width)] : [])]))] : []),
    ...(t.notes.length ? [part('Your words on the way', ...t.notes.flatMap((x) => [...quote(x.words, width), `    ${x.through ? 'from the Lead, ' : ''}${x.step ? `read by the step "${one(x.step)}"` : t.reader ? `nobody has read this yet: ${t.reader} will` : 'nobody read this, and no step comes any more'}`]))] : []),
    ...(t.handover ? [part(`The last handover, from ${one(t.handover.role)}, ${one(doneBy(t.handover))}`, ...quote(t.handover.text, width))] : []),
    ...(t.see.length ? [part('The work', `  Branch: ${t.branch}`, `  Folder: ${one(t.folder)}`, ...t.see.map((c, i) => `  ${i ? 'Files not committed yet' : 'See the change'}: ${clean(c)}`))] : []),
    ...(t.ways.length ? [part('Ways to go on', ...t.ways.flatMap((w) => [`  ${clean(w.command)}`, `      ${one(w.does)}`]))] : [])].join('\n\n');
}

/** What happens now, after a word of the person. */
export function goesNow(id) {
  const [t, places] = [statusOf(id), states()];
  return goesOn(t, places) ? `A place goes on with it: ${ME} tasks` : ['done', OVER].includes(t.state) ? `The task is ${t.state}.` : `${t.state === 'needs you' ? 'Now it waits for you: ' : ''}${waitsFor(t, places)}`;
}

const large = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const NOTHING = 'Nothing was changed';
/** Answers what waits, or sends it on. It throws, and has changed nothing, when it no longer waits or stands elsewhere by now. */
export function answer(word, { text, next, at }) {
  const id = taskId(word);
  // Read before anything is asked: whoever is faster takes the number of the next step, and then this fails.
  let run = null;
  try { run = load(id); } catch (e) { if (!taskOnList(id)) throw e; }
  const t = statusOf(id);
  if (t.state !== 'needs you') throw new Error(`${t.short} does not wait for you${t.n || run?.steps.length ? ' any more' : ''}. ${NOTHING}. Now: ${waitsFor(t, states(), { brief: true })}`);
  if (t.damaged) throw new Error(`${t.short} can't go on: ${t.why}. ${NOTHING}. The ways out: ${ME} needs ${t.short}`);
  if (at !== undefined && at !== (t.n ?? 0)) throw new Error(`${t.short} was answered or went on since you read it. ${NOTHING}. What waits now: ${ME} needs ${t.short}`);
  if (text !== undefined && !text.trim()) throw new Error('The answer is empty');
  if (text === undefined && next === undefined) throw new Error(`Say what you decide: ${ME} answer ${t.short} "<text>", or --next <step>. The ways to go on: ${ME} needs ${t.short}`);
  if (!run.base) {
    if (next !== undefined) throw new Error(`${t.short} was not begun yet, so it has no step to go to. ${NOTHING}. Have it tried again: ${ME} task --first ${t.short}`);
    leave(run, text, { answer: true });
    move(id, 'first');
    return `Written down for the first step. ${goesNow(id)}`;
  }
  if (!run.flow && next === undefined) throw new Error(`${t.short} follows no workflow, so you name who goes on. ${NOTHING}. Go on: ${ME} ${t.go}`);
  if (t.kind === 'yes' && next === undefined) throw new Error(`${t.short} waits for a yes, so say where it goes on, with --next <step>. ${NOTHING}. The ways to go on: ${ME} needs ${t.short}`);
  const reply = t.kind === 'question' && next === undefined;
  try { byPerson(run, { answer: text, next: reply ? undefined : next ?? t.next }); } catch (e) { throw e.taken ? new Error(`${t.short} was answered in another window a moment ago. ${NOTHING}`) : e; }
  if (!run.listed && run.flow && doerOf(run.flow, reply ? run.steps.findLast((s) => s.ask).step : next ?? t.next)) enlist(run);
  return `Written down${reply ? `, as the answer to "${cut(one(t.asked), 80)}"` : ''}. ${goesNow(id)}`;
}

/** Leaves words for the next step of a task that runs or waits its turn, and says which one reads them. */
export function noteFor(word, words) {
  if (!words.trim()) throw new Error('The note is empty');
  const id = taskId(word);
  const t = statusOf(id);
  if (t.state === 'needs you') throw new Error(`${t.short} waits for you, so answer it instead. ${NOTHING}. The ways to go on: ${ME} needs ${t.short}`);
  const between = (run) => !run.flow && readerOf(run); // built or reviewed without a workflow: it goes on when the person says so
  if (t.state === 'done' && between(load(id))) throw new Error(`Nobody is at work on ${t.short}, so no step comes by itself that could read this. ${NOTHING}. Give it to an agent first: ${ME} run --on ${t.short} --with <worker>`);
  if (!['working', 'next', 'waiting'].includes(t.state)) throw new Error(`${t.short} is ${t.state}, so no step comes that could read this. ${NOTHING}`);
  const n = leave(load(id), words);
  // Looked at only now: a step may have begun or ended meanwhile.
  const run = load(id);
  const [now, by] = [run.steps.at(-1), statusOf(id)];
  const kept = `Left for ${t.short}. `;
  if (by.state === 'needs you') return `${kept}It came to you a moment ago. Whoever goes on after your answer reads this: ${ME} needs ${t.short}`;
  if (by.state === 'done' && between(run)) return `${kept}The step ended a moment ago. ${large(readerOf(run))} reads this: ${ME} run --on ${t.short} --with <worker>`;
  if (by.state === 'done') return `${kept}But it ended a moment ago, so nobody reads this unless you go on with it: ${ME} run --on ${t.short} --next <step>`;
  if (!now?.running) return `${kept}${by.step ? `The step "${by.step}" comes next and reads this` : 'Its first step reads this'}.${by.alone ? ` Nobody goes on by itself: ${ME} run --on ${t.short}` : ''}`;
  if (now.notes?.includes(n)) return `${kept}The step "${by.step}" has just begun and reads this.`;
  if (now.leads) return `${kept}Whoever leads looks at why the task is stuck. When the step is done again, it reads this.`;
  const runs = `${kept}"${by.step}" is at work and is not interrupted. `;
  if (!run.flow) return `${runs}${large(readerOf(run))} reads this.`;
  const title = (to) => `"${plain(run.flow.steps.find((s) => s.id === to)?.title ?? to)}"`;
  const after = run.flow.steps.find((s) => s.id === now.step).next.map((x) => x.to);
  const agents = after.filter((to) => to !== 'end' && doerOf(run.flow, to)).map(title);
  const yours = after.filter((to) => !doerOf(run.flow, to)).map((to) => (to === 'end' ? 'the end' : title(to)));
  return `${runs}${agents.length ? `The step after it reads this: ${agents.join(' or ')}.` : ''}${yours.length ? `${agents.length ? ' If' : 'After'} ${yours.join(' or ')} comes ${agents.length ? 'next, no agent has read it yet, and it' : 'next, which no agent does. This'} waits for the next step an agent does.` : ''}`;
}
