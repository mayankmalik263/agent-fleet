// Who is doing what: every agent of a chat, a task or another tab in one list, those that need the person first. The first page shows its beginning, and the
// line at the top counts from it.
import { wantsYou } from './chats.mjs';
import { beside, bold, cut, dim, ends, ink, pick, pill, size, spinner, whole } from './draw.mjs';
import { idOf } from './lines.mjs';
import { quietFor, quietWords } from './pulse.mjs';
import { called, mark, named } from './talk.mjs';

const DAY = 86_400_000; // what ended longer ago is on the page of the chats, or of its factory
const DONE = 8;
const KINDS = { needs: ['Needs you', 'warn'], quiet: ['Gone quiet', 'warn'], work: ['At work', 'dim'], done: ['Finished lately', 'dim'] };
const ORDER = Object.keys(KINDS);
const time = (t) => Date.parse(t ?? '') || 0;
const chatRow = (c, accounts, on) => {
  const t = c.turns.at(-1);
  if (!t) return [];
  const e = { id: `chat:${c.id}`, chat: c.id, n: t.n, agent: t.agent, who: accounts.find((a) => a.name === t.account) ?? { agent: t.agent, name: t.account }, what: c.title, place: c.folder?.split(/[\\/]/).at(-1) ?? '', hand: c.id };
  if (t.running) { const min = quietFor(t.sign, on); return [{ ...e, kind: min ? 'quiet' : 'work', min, last: t.last ?? '', at: t.sign ?? time(t.began), from: time(t.began), stop: { chat: c.id, n: t.n } }]; }
  const at = t.sign ?? time(t.began);
  const wants = wantsYou(c);
  const broke = !!t.error || !t.done;
  // A question stays until it is answered, and what broke off until the person has seen it. An answer of a version before this one, only for a day.
  const needs = !!wants && !(broke && t.seen) && (t.tracked || on.now - at < DAY);
  return needs || on.now - at < DAY ? [{ ...e, kind: needs ? 'needs' : 'done', stopped: !!t.stopped, broke, last: wants ?? (t.stopped ? 'You stopped it' : 'Its answer is there'), at, from: at }] : [];
};
/** Every agent, each once. `kind` says how it stands: needs, quiet, work or done. */
export function doing({ chats = [], factories = [], status = {}, accounts = [], set, awake, now = Date.now() }) {
  const on = { now, set, awake };
  const all = new Map();
  const add = (e) => { if (!all.has(e.id)) all.set(e.id, e); };
  for (const c of chats) chatRow(c, accounts ?? [], on).forEach(add);
  factories.forEach((f, i) => {
    const s = status[f.folder];
    if (!s) return;
    const tasks = new Map((s.tasks ?? []).map((t) => [t.id, t]));
    const row = (kind) => (x) => {
      const t = tasks.get(x.task);
      const id = t ? `task:${t.id}` : x.id ? `tab:${x.id}` : `${f.folder} ${idOf(kind === 'needs' ? 'need' : 'work', x)}`;
      const e = { id, place: f.name, go: { view: undefined, at: i + 1, tab: 2, ...(t ? { open: { id, live: true, parts: [], title: '' } } : kind === 'done' ? { line: -1 } : { to: idOf(kind === 'needs' ? 'need' : 'work', x) }) } };
      if (!t) return add({ ...e, kind, agent: x.agent, who: { name: x.who || x.short }, what: x.what, last: x.why ?? '', at: time(x.since), from: time(x.since) });
      const step = t.steps.findLast((y) => y.role !== 'person') ?? t.steps.at(-1);
      const min = kind === 'work' ? quietFor(t.sign, on) : 0;
      const at = kind === 'work' ? t.sign ?? time(t.since) : time(t.ended);
      return add({ ...e, task: t.id, n: t.steps.length, kind: min ? 'quiet' : kind, min, agent: step?.agent, who: { agent: step?.agent, name: step?.worker ?? t.flow, label: accounts.find((a) => a.name === step?.worker)?.label }, instead: step?.instead, what: t.task, at, from: kind === 'work' ? time(t.since) : at, stopped: t.why === 'was stopped by you',
        last: kind === 'work' ? t.last ?? (t.sign ? '' : 'Says what it did only when it is done') : kind === 'done' ? (t.nothing ? 'Done without a change' : 'Done') : t.why === 'was stopped by you' ? 'You stopped it. It can go on from here' : t.why ? `It stopped: ${t.why}` : t.ask ? `It asks: ${t.ask}` : `Your yes is next${t.at ? `: ${t.at.title}` : ''}`, ...(kind === 'work' ? { stop: { task: t.id, n: t.steps.at(-1)?.n } } : {}) });
    };
    (s.needs ?? []).forEach(row('needs')); (s.working ?? []).forEach(row('work')); (s.apart?.rests ?? []).forEach(row('done'));
    for (const t of tasks.values()) if (['end', 'done'].includes(t.state) && now - time(t.since) < DAY) row('done')({ task: t.id });
  });
  const list = [...all.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.kind === 'quiet' ? b.min - a.min : b.from - a.from));
  const done = list.findIndex((e) => e.kind === 'done');
  return done < 0 ? list : list.slice(0, done + DONE);
}
/** How many stand how. */
export const countOf = (list) => list.reduce((n, e) => ({ ...n, [e.kind]: n[e.kind] + 1 }), { needs: 0, quiet: 0, work: 0, done: 0 });
export const ago = (e, now) => { const m = Math.max(0, Math.floor((now - e.at) / 60_000)); return !e.at ? '' : m < 1 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const signOf = (e, tick) => ({ needs: ink('!', 'warn'), quiet: ink('○', 'warn'), done: e.stopped ? dim('·') : e.broke ? dim('!') : ink('✓', 'good') })[e.kind] ?? spinner(tick);
const says = (e) => (e.kind === 'quiet' ? quietWords(e.min, e.last) : e.last);
const lineOf = (e, id = e.id) => ({ id, of: e, title: e.what, parts: [], acts: [], ...(e.chat ? { chat: e.chat } : { go: e.go }), stop: e.stop, hand: e.hand });
/** The lines of its page. */
export const doingLines = (s) => doing(s).map((e) => lineOf(e));
/** Those the first page has room for. What only finished stands under "Go on with" there. */
export const nowLines = (s, most) => doing(s).filter((e) => e.kind !== 'done').slice(0, most).map((e) => lineOf(e, `now:${e.id}`));
const nameOf = (e, w) => { const own = called(e.who).filter(Boolean).join(' '); return size(own) + 2 > w || !e.who.agent ? `${mark(e.agent)} ${cut(own || 'an agent', w - 2)}` : named(e.who); };
/** One agent in one row, for the first page. */
export const nowRow = (e, w, tick) => { const end = e.kind === 'quiet' ? ink(`quiet ${e.min < 120 ? `${e.min} min` : `${Math.round(e.min / 60)} h`}`, 'warn') : e.kind === 'needs' ? ink('needs you', 'warn') : dim(cut(e.last || 'at work', Math.max(8, Math.floor(w * 0.35)))); return ends(`${signOf(e, tick)} ${mark(e.agent)} ${cut(e.what, w - size(end) - 6)}`, end, w); };
/** The whole list: each agent with what it works on, what it did last and when. */
export function doingPage(s, { width, line, tick }) {
  const all = doing(s);
  const row = (e, w) => { const names = Math.min(22, Math.floor(w * 0.3)); const name = nameOf(e, names); const end = ago(e, s.now);
    return [pick(all[line] === e, ends(`${signOf(e, tick)} ${name}${' '.repeat(Math.max(1, names + 1 - size(name)))}${bold(cut(e.what, Math.max(6, w - names - size(end) - 5)))}`, dim(end), w)), ends(`    ${(e.kind === 'quiet' ? (l) => ink(l, 'warn') : dim)(cut(says(e), w - 6 - Math.min(20, size(e.place))))}`, dim(cut(e.place, 20)), w), ...(e.instead ? whole(e.instead, w - 4).map((l) => dim(`    ${l}`)) : [])]; };
  if (!all.length) return beside(width, { title: '', lines: () => ['', bold('Nobody works right now'), dim('Every agent stands here while it works, in a chat or for a factory.'), '', `${pill('t', 'pink')}  start a chat`, ''] });
  return ORDER.flatMap((k) => { const some = all.filter((e) => e.kind === k); return !some.length ? [] : beside(width, { title: `${KINDS[k][0]}, ${some.length}`, tone: KINDS[k][1], lines: (w) => some.flatMap((e) => row(e, w)) }); });
}
