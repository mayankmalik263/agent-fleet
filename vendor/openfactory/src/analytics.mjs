// What the numbers of an account mean for its person: when a limit is used up, where the tokens went, and how the work ended. All of it comes from
// what is on this computer, and stays there.
import path from 'node:path';
import fs from 'node:fs';
import { clean } from './keys.mjs';
import { home, tail } from './run.mjs';

const HOUR = 3_600_000;
/** Fewer cases than this say nothing about an account or a model. */
export const ENOUGH = 10;
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The limits of a reading that still hold: what began again since then nobody knows now. */
export const stillTrue = (reading, now) => reading.limits.filter((l) => { const t = moment(l.resets, reading.at); return t !== null && t > now; });
/** The moment in what an agent says of when a limit starts again: a date as computers write it, or "3:59pm", "Jan 2 at 3am", "Jan 2, 2027 at 3am"
 *  in the time of this computer. Null for anything else. */
export function moment(words, now = Date.now()) {
  if (typeof words !== 'string') return null;
  if (/^\d{4}-\d\d-\d\dT/.test(words)) return Date.parse(words) || null;
  const m = /^(?:([A-Za-z]{3})[a-z]* (\d{1,2})(?:, (\d{4}))?(?:,| at)? )?(\d{1,2})(?::(\d\d))? ?(am|pm)$/i.exec(words.trim());
  const month = m?.[1] ? MONTHS.indexOf(m[1].toLowerCase()) : null;
  if (!m || month === -1 || m[4] > 12 || m[4] < 1) return null;
  const hour = (Number(m[4]) % 12) + (/pm/i.test(m[6]) ? 12 : 0);
  const today = new Date(now);
  const at = month === null ? new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, Number(m[5] ?? 0)) : new Date(Number(m[3] ?? today.getFullYear()), month, Number(m[2]), hour, Number(m[5] ?? 0));
  // Without a day it is the next time the clock says so, and without a year the next time that day comes.
  if (month === null && at <= now) at.setDate(at.getDate() + 1);
  if (month !== null && !m[3] && at < now - 24 * HOUR) at.setFullYear(at.getFullYear() + 1);
  return at.getTime();
}
const longOf = (title) => (/^Now/.test(title) ? 5 : /^Today/.test(title) ? 24 : /^This week/.test(title) ? 168 : /^This month/.test(title) ? 720 : null);

/** When a limit is used up if it goes on as in the last part of its time: `{ at }`, or `{ lasts: true }` when it starts again before that. Null
 *  when there are too few readings to say. */
export function runsOut({ limit, readings = [], at, now = Date.now() }) {
  const long = longOf(limit.title);
  const end = moment(limit.resets, at ?? now);
  if (!long || !end || end <= now || limit.used >= 100) return null;
  const from = Math.max(end - long * HOUR, now - long * HOUR * 0.4);
  const all = [...readings.filter((r) => r.at < (at ?? now)).map((r) => ({ t: r.at, used: r.limits.find((l) => l.title === limit.title)?.used })), { t: at ?? now, used: limit.used }].filter((p) => p.t >= from && Number.isFinite(p.used));
  // Where the number fell, the limit had started again, or the account became another one.
  const fell = all.findLastIndex((p, i) => i && p.used < all[i - 1].used);
  const known = all.slice(Math.max(0, fell));
  const over = known.length ? known.at(-1).t - known[0].t : 0;
  if (known.length < 3 || over < Math.max(0.75, long * 0.07) * HOUR) return null;
  const pace = (known.at(-1).used - known[0].used) / over;
  const out = known.at(-1).t + (100 - limit.used) / pace;
  return pace <= 0 || out >= end ? { lasts: true } : { at: Math.max(now, out) };
}

// The counts at the end of what an agent reported of one answer. Of its words nothing is taken.
const COUNTS = {
  'claude-code'(d) {
    if (d.type !== 'result' || !d.usage) return null;
    const u = d.usage;
    const model = Object.entries(d.modelUsage ?? {}).sort(([, a], [, b]) => (b.outputTokens ?? 0) - (a.outputTokens ?? 0))[0]?.[0];
    return { model: model && clean(model), fresh: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0), again: u.cache_read_input_tokens ?? 0 };
  },
  codex: (d) => (d.type === 'turn.completed' && d.usage ? { fresh: Math.max(0, (d.usage.input_tokens ?? 0) - (d.usage.cached_input_tokens ?? 0)) + (d.usage.output_tokens ?? 0), again: d.usage.cached_input_tokens ?? 0 } : null),
};
const read = new Map(); // a finished answer never changes
function countsIn(file, agent) {
  if (!COUNTS[agent]) return {};
  let s;
  try { s = fs.statSync(file); } catch { return {}; }
  const had = read.get(file);
  if (had?.size === s.size) return had.is;
  let is = {};
  try { for (const l of tail(file, 300_000).split('\n').reverse()) { const d = l && json(l); const c = d && COUNTS[agent](d); if (c) { is = c; break; } } } catch { /* it counts nothing */ }
  is = { ...is, ended: s.mtimeMs };
  read.set(file, { size: s.size, is });
  return is;
}

/** Every answer and every step that ended, from OpenFactory's own records. What the person stopped tells nothing about an agent. */
export function ownWork({ chats = [], tasks = [] }) {
  return [
    ...chats.flatMap((c) => c.turns.filter((t) => !t.running && !t.stopped && t.began).map((t) => {
      const n = countsIn(path.join(home(), 'chats', c.id, `${t.n}.out`), t.agent);
      return { kind: 'chat', id: c.id, title: c.title, account: t.account, agent: t.agent, model: n.model ?? t.model ?? null, ok: !t.error, seconds: n.ended ? Math.max(0, Math.round((n.ended - Date.parse(t.began)) / 1000)) : null, fresh: n.fresh ?? null, again: n.again ?? 0, at: Date.parse(t.began) };
    })),
    ...tasks.flatMap((t) => t.steps.filter((s) => s.role !== 'person' && !s.running && !/^was stopped by you/.test(s.why ?? '')).map((s) => {
      const n = countsIn(path.join(t.at, `${s.n}.out`), s.agent);
      return { kind: 'task', id: t.id, title: clean(t.task.split('\n')[0]), account: s.worker, agent: s.agent ?? null, model: n.model ?? null, ok: !!s.ok, seconds: s.seconds ?? null, fresh: n.fresh ?? null, again: n.again ?? 0, at: Date.parse(s.began) };
    })),
  ].filter((x) => x.account && Number.isFinite(x.at));
}
const middleOf = (list) => { const l = [...list].sort((a, b) => a - b); const i = l.length >> 1; return !l.length ? null : l.length % 2 ? l[i] : Math.round((l[i - 1] + l[i]) / 2); };
/** How it went for each account and model since a moment, the most used first. A chat answers in minutes and a task works for longer, so they stand apart. */
export function howItWent(work, since) {
  const by = new Map();
  for (const w of work) if (w.at >= since) { const k = JSON.stringify([w.kind, w.account, w.model]); (by.get(k) ?? by.set(k, []).get(k)).push(w); }
  return [...by.values()].map((l) => ({ kind: l[0].kind, account: l[0].account, agent: l[0].agent, model: l[0].model, cases: l.length, well: l.filter((x) => x.ok).length, typical: middleOf(l.filter((x) => x.ok && x.seconds !== null).map((x) => x.seconds)), enough: l.length >= ENOUGH }))
    .sort((a, b) => b.cases - a.cases);
}
/** The chats and tasks that used most since a moment. */
export function mostUsed(work, since, most = 5) {
  const by = new Map();
  for (const w of work) if (w.at >= since && w.fresh !== null) { const x = by.get(w.id) ?? { kind: w.kind, title: w.title, fresh: 0, again: 0 }; x.fresh += w.fresh; x.again += w.again; by.set(w.id, x); }
  return [...by.values()].sort((a, b) => b.fresh - a.fresh).slice(0, most);
}
