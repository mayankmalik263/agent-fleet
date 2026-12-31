// When an agent last gave a sign, and what it did last. A chat and a step of a task both ask here, and so does everything that says "no activity".
import fs from 'node:fs';
import path from 'node:path';
import { answerOf } from './events.mjs';
import { clean, seen } from './keys.mjs';
import { keepNew, tail, written } from './run.mjs';
import { chosenOf } from './who.mjs';

/** When something was last written into the files of one answer or step, never earlier than when it began. */
export const signOf = (dir, n, began) => Math.round(Math.max(Date.parse(began) || 0, ...['out', 'err', 'log'].map((end) => { try { return written(path.join(dir, `${n}.${end}`)).mtimeMs; } catch { return 0; } })));
const line = (text) => clean(text.split('\n').find((l) => l.trim()) ?? '').trim().slice(0, 200);
/** What it did last, in a few words: what it still runs comes before what it finished meanwhile. */
export function lastOf({ items = [], live = '' }) {
  const i = items.findLast((x) => x.state === 'running') ?? (live.trim() ? { kind: 'text', text: live } : items.at(-1));
  return !i ? '' : i.kind === 'diff' ? `Changed ${i.file}` : line(i.kind === 'text' ? i.text : i.what);
}

const had = new Map(); // what stood in a report is worked out again only when the report grew
/** The newest of what an agent reported into a file. One line alone can be longer than the end that is read, and then more is read. */
export function newestOf(file, agent, folder) {
  let now;
  try { const s = written(file); now = `${s.size}:${s.mtimeMs}`; } catch { return { items: [], live: '', some: false }; } // it has just begun
  if (had.get(file)?.now === now) return had.get(file).of;
  let of = { items: [], live: '', some: false };
  for (const most of [400_000, 4_000_000, 32_000_000]) {
    let text = '';
    try { text = tail(file, most); } catch { /* it is gone again */ }
    const { items, live } = answerOf(agent, text, folder);
    of = { items: items.slice(-20), live, some: text.length > 0 };
    if (items.length || Buffer.byteLength(text) < most) break;
  }
  had.delete(file); had.set(file, { now, of });
  if (had.size > 50) had.delete(had.keys().next().value);
  return of;
}
/** The same for the running step of a task. Nothing for a worker that says what it did only at its end: nobody can tell whether that one is quiet. */
export function pulseOf(t) {
  const s = t.steps.at(-1);
  return !s?.running || !s.speaks || !t.at ? {} : { sign: signOf(t.at, s.n, s.began), last: lastOf(newestOf(path.join(t.at, `${s.n}.out`), s.speaks, t.work)) };
}

/** For how many minutes a running agent gave no sign, once that is longer than the person set, or 0. What passed while this computer slept, or its clock
 *  was moved, does not count: `awake` is when the screen went on after that. */
export function quietFor(sign, { now, set, awake = 0 }) {
  const most = chosenOf(set, 'quiet');
  const m = sign ? Math.floor((now - Math.max(sign, awake)) / 60_000) : 0;
  return most && m >= most ? m : 0;
}
export const quietWords = (min, last) => `No activity for ${min < 120 ? `${min} min` : `${Math.round(min / 60)} h`}. ${last ? `Last: ${last}` : 'It has reported nothing yet'}`;

/** True for the first screen that tells of something, and only once. The mark stands beside the chat or the task it is about. */
export function firstToTell(dir, name) { try { if (!fs.existsSync(dir)) return false; keepNew(dir, name, ''); return true; } catch { return false; } }
/** What makes a terminal call the person: its bell, and its own notification where it is known to have one. A name can bring no code along. */
export function callOf(words, env) {
  const said = seen(clean(words)).slice(0, 160);
  const own = env.TMUX || env.STY || env.TERM === 'dumb' ? '' : env.TERM_PROGRAM === 'iTerm.app' ? `\x1b]9;OpenFactory: ${said}\x07` : ['ghostty', 'WezTerm'].includes(env.TERM_PROGRAM) || env.KITTY_WINDOW_ID ? `\x1b]777;notify;OpenFactory;${said}\x07` : '';
  return `\x07${own}`;
}
