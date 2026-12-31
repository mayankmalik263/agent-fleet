// The lines of a page a person can open: what each one is, why it matters and what to do about it. A line that an agent can take on has a
// task, in words the person reads before anything starts.
import { seen } from './keys.mjs';
import { taskLine } from './tasks.mjs';
import { withUnit } from './watch.mjs';

// Why each of the nine rows is asked for. A row a team added brings its own reason, or stands for itself.
const WHY = {
  upkeep: 'Without a schedule, small faults pile up until somebody stumbles over them.',
  tools: 'An agent that can\'t see the tickets, logs or designs has to guess, or asks you.',
  principles: 'Agents make small product decisions all day. Written down, they make them your way.',
  instructions: 'Agents follow them to the letter. A command that is gone, or a rule nobody reads, costs a round every time.',
  safety: 'When every step asks, you become the bottleneck. When none does, one slip can be costly.',
  'fresh-copy': 'If a new copy doesn\'t work by itself, no agent and no new teammate can start alone.',
  'self-check': 'An agent that can\'t try its own work hands the testing to you.',
  'second-review': 'Whoever wrote a change overlooks the same things twice.',
  merge: 'Without a rule for the end, finished work waits for you to notice it.',
};
const PLAIN = { over: 'Past its limit', ok: 'Within its limit', old: 'Measured too long ago to count', few: 'From too few cases to count', none: 'Nobody has measured it lately' };
export const isOpen = (r) => r.state !== 'pass' && r.state !== 'skip';
/** What was found on a row. The same fault in many files is said once, with its files. */
export function faults(s, r) {
  const all = new Map();
  for (const f of s.findings) if (f.row === r.id && ['problem', 'missing', 'ask'].includes(f.level)) all.set(f.message, [...(all.get(f.message) ?? []), ...(f.file ? [f.file] : [])]);
  return [...all].map(([message, files]) => ({ message, files: [...new Set(files)] }));
}
const large = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// Only what is put into a task is ever shortened, so what the agent may do always stands at its end.
const short = (t, most = 1600) => (t.length > most ? `${t.slice(0, most)} … (shortened)` : t);
const ended = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);

function row(s, r) {
  const found = faults(s, r).flatMap(({ message, files }) => [ended(message), ...(files.length ? [`In ${files.join(', ')}`] : [])]);
  return { id: `row:${r.id}`, of: r, title: r.title, state: isOpen(r) ? 'bad' : 'good', parts: [
    ['Now', [isOpen(r) ? 'This doesn\'t hold yet.' : 'This holds.']],
    ...(WHY[r.id] || r.why ? [['Why it matters', [r.why ?? WHY[r.id]]]] : []),
    ...(found.length ? [['What was found', found]] : []),
    ...(!isOpen(r) && r.evidence?.length ? [['Where it stands', [...new Set(r.evidence.map((e) => e.file).filter(Boolean))].slice(0, 6)]] : []),
    ...(isOpen(r) ? [] : [['What to do', ['Nothing. It is checked again each time the screen reads your project.']]]),
  ].filter(([, l]) => l.length),
  ...(isOpen(r) ? { verb: 'Fix it', task: `One point of this project's agent setup doesn't hold: "${short(r.title, 300)}". ${found.length ? `The check found: ${short(faults(s, r).slice(0, 8).map((f) => `${ended(f.message)}${f.files.length ? ` (${f.files.slice(0, 12).join(', ')})` : ''}`).join(' '), 2400)} ` : ''}Confirm it yourself, then fix the cause. Follow this project's own rules, change only what this point needs, and show me the change before you commit anything. To check it again: npx --yes github:AgentlyLabs/openfactory .` } : {}) };
}
const number = (n) => {
  const limit = `${n.max === undefined ? 'at least' : 'at most'} ${withUnit(n.max ?? n.min, n.unit)}`;
  const value = n.state === 'none' ? 'not measured' : withUnit(n.value, n.unit);
  return { id: `number:${n.id}`, of: n, title: n.title, state: n.state === 'ok' ? 'good' : n.state === 'over' ? 'bad' : 'warn', parts: [
    ['Now', [`${value}. The limit is ${limit}.`, `${PLAIN[n.state]}.`, ...(n.note ? [n.note] : [])]], ['Why it matters', [ended(large(n.why))]],
    ...(n.state === 'ok' ? [['What to do', ['Nothing.']]] : [])],
  ...(n.state === 'over' ? { verb: 'Look into it', task: `One of our numbers is past its limit: "${short(n.title, 300)}" is ${value}, and the limit is ${limit}. It matters because ${ended(short(n.why))} Find out what drives it. Show me the causes with numbers, the largest first, and the smallest fix for each. Change nothing before I say yes.` } : {}) };
};
/** The name of a line that is no task. */
export const idOf = (kind, x) => `${kind}:${x.short ? `${x.short} ` : ''}${x.who}|${x.what}`;
const need = (x) => ({ id: idOf('need', x), of: x, title: x.what, state: 'warn', since: x.since, parts: [
  ...(x.who ? [['Who asks', [x.who]]] : []), ...(x.why ? [['Behind it', [x.why]]] : []), ...(x.link ? [['Where to answer', [x.link]]] : []), ...(x.short ? [['Its short id', [x.short]]] : []), ...(x.repair ? [['To get it back, in a terminal', [x.repair]]] : [])],
...(x.short ? { acts: [...(x.begins ? [{ key: 'g', say: 'Try it again', run: ['task', '--first', x.short] }] : []), { key: 'o', say: 'Take it off the list', run: ['task', '--back', x.short] }] } : {}),
...(x.closed ? {} : { verb: 'Talk it through', task: `This waits for me: "${short(x.what)}".${x.who ? ` ${short(x.who, 100)} asks.` : ''}${x.why ? ` Behind it: ${ended(short(x.why))}` : ''} Find out what exactly I have to decide, or whether it still needs me at all. Then explain it in plain words, with the choices and your advice. Do nothing before I answer.` }) });
const work = (x) => ({ id: idOf('work', x), of: x, title: x.what, state: 'good', since: x.since, parts: [['Who works on it', [x.who || 'an agent']], ['What to do', ['Nothing. To talk to it, go to the window it runs in.']]] });
const goal = (g) => ({ id: `goal:${g.title}`, of: g, title: g.title, state: g.look.length || g.ask.length ? 'warn' : 'good', parts: [...(g.owner ? [['Who leads it', [g.owner]]] : []), ...(g.ask.length ? [['For you', g.ask]] : []), ...(g.look.length ? [['Needs a look', g.look]] : []), ...(g.alone.length ? [['Lands alone', g.alone]] : [])] });

const role = (s, r) => ({ id: `role:${r.id}`, of: r, title: r.name, live: true, acts: [{ key: 'g', say: s.ai?.[r.id] ? 'Choose another AI for it' : 'Choose which AI works for it', form: { kind: 'role', role: r.id, name: r.name } }], parts: [
  ['Works with', [s.ai?.[r.id] ?? 'The one you name when you give work, or else the first one found here.']],
  ['What that means', ['It is suggested when you give work, and used by "openfactory run". One you name there still wins. A task that has begun stays with who works on it.', 'This is your own choice, kept in your home folder. The project does not hold it.']]] });

/** The tasks nobody is at and nobody is asked about, the newest first. */
export const through = (s) => (s.tasks ?? []).filter((t) => ['end', 'done', 'over', 'paused', 'new'].includes(t.state)).slice(-6).reverse();
/** The way into a factory: the building blocks first, then the person's agent, which fits them to the project. */
export function begin(s) {
  if (s.built) return [{ id: 'setup', of: 'setup', title: 'The building blocks are in place', state: 'good', built: s.built, parts: [['Next', ['Your agent fits them to this project: it fills in what is open, tries the check, and tells you what it did.']]], verb: 'Fit them to this project', task: `${s.built.ask} When the check holds, commit these files, so that the first task can begin.` }];
  if (!s.setup || s.setup.home || !s.rows.length) return [];
  return [{ id: 'setup', of: 'setup', title: 'Set up a factory here', state: 'warn', acts: [{ key: 'g', say: 'Put the building blocks in place', setup: true }], parts: [
    ['What you get', ['A team with a lead, a builder and a reviewer. Workflows for a feature, a bug, a review and more. A place for your checks, your limits and your numbers.', 'Where this project has instructions or a team of its own, those stay, and only what goes with them is added.']],
    ['What it does', ['It adds the files that are missing. It changes none you have, commits nothing and sends nothing.']]] }];
}

/** What a reason on the Overview is about: the page to go to, and the line there. */
function leads(s, why) {
  const over = s.numbers.find((n) => why === `${n.title} is over its limit`);
  if (over) return { tab: 'Numbers', id: `number:${over.id}` };
  if (/^\d+ things? waits? for you$/.test(why)) return { tab: 'Work', id: s.needs[0].task ? `task:${s.needs[0].task}` : need(s.needs[0]).id };
  if (/^The setup has \d+ faults?$/.test(why)) return { tab: 'Setup', id: `row:${s.rows.find(isOpen)?.id}` };
  if (/^(It ships less|A change takes longer)/.test(why)) return { tab: 'Performance' };
  const big = (s.goals ?? []).find((g) => !g.done && why.startsWith(`${g.title}: `));
  return big ? { tab: 'Work', id: goal(big).id } : null;
}

// The same words can go to a chat on the screen, with any account of the person.
const here = (x) => { const task = seen(x.task); return { task, acts: [...(x.acts ?? []), { key: 'c', say: `${x.verb} in a chat, right here`, form: { kind: 'chat', words: task, ours: task.includes('npx --yes github:AgentlyLabs/openfactory') } }] }; };
/** Every line of a page that opens, in the order it stands there. Two that say the same get a number, so each has a name of its own. */
export function linesOf(...of) {
  const count = new Map();
  return list(...of).map((x) => { const n = (count.get(x.id) ?? 0) + 1; count.set(x.id, n); return { ...x, id: n > 1 ? `${x.id}#${n}` : x.id, ...(x.task ? here(x) : {}) }; });
}
function list(s, tab, { why = [], numbers = [] } = {}) {
  const task = (x) => { const t = x.task && s.tasks?.find((y) => y.id === x.task); return t ? taskLine(t, x) : null; };
  const needs = s.needs.map((x) => task(x) ?? need(x));
  const working = s.working.map((x) => task(x) ?? work(x));
  switch (tab) {
    case 'Overview': return [...why.slice(0, 6).map((w) => ({ id: `why:${w.replace(/\d+/g, '')}`, of: w, title: w, state: 'warn', parts: [['What happened', [w]]], to: leads(s, w) })), ...needs.slice(0, 5), ...working.slice(0, 5)];
    case 'Work': return [...(s.goals ?? []).filter((g) => !g.done).map(goal), ...needs, ...working, ...through(s).map((t) => taskLine(t))];
    case 'Numbers': return numbers.map(number);
    case 'Setup': return [...begin(s), ...(s.setup?.team?.roles ?? []).filter((r) => r.edits || r.reviews).map((r) => role(s, r)), ...[...s.rows.filter(isOpen), ...[...new Set(s.rows.map((r) => r.station))].flatMap((p) => s.rows.filter((r) => r.station === p && !isOpen(r)))].map((r) => row(s, r))];
    default: return [];
  }
}
