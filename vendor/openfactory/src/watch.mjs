// Is the work flowing? The team writes down its numbers and their limits, its own job measures them, and this compares.
// It runs nothing and measures nothing, so a number nobody brought, or an old one, counts as open and never as fine.
const text = (x) => typeof x === 'string' && x.trim() !== '';
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const table = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const HOUR = 3_600_000;

/** What OpenFactory counts by itself, from Git or a team's own list. */
export const COUNTED = ['to-land', 'repairs', 'taken-back'];

/** What keeps a limit from being read, or null. */
export function limitProblem(l) {
  if (!text(table(l).title)) return 'needs a "title" that says what is measured';
  if (num(l.max) === num(l.min)) return 'needs a "max" or a "min", one of the two, as a number';
  if (!text(l.why)) return 'needs a "why": the harm it stands for';
  if (l.from !== undefined && !COUNTED.includes(l.from)) return `has a "from" that is none of ${COUNTED.join(', ')}`;
  if (l.hours !== undefined && !(num(l.hours) && l.hours > 0)) return 'has "hours" that is no number above 0';
  return null;
}

/** Each limit with its state: ok, over, old, few or none. `facts` is what the team's job wrote: [{ id, value, at, note, enough }]. */
export function watch(limits, facts, now = Date.now()) {
  const newest = new Map();
  for (const f of facts) {
    const at = Date.parse(f?.at);
    if (num(f?.value) && at <= now + HOUR && !(newest.get(f.id)?.time >= at)) newest.set(f.id, { ...f, time: at });
  }
  return Object.entries(limits).map(([id, l]) => {
    const f = newest.get(id);
    const base = { id, title: l.title, ...(num(l.max) ? { max: l.max } : { min: l.min }), unit: l.unit ?? '', why: l.why };
    if (!f) return { ...base, state: 'none' };
    const state = now - f.time > (l.hours ?? 24) * HOUR ? 'old' : f.enough !== undefined && f.enough !== true ? 'few' : (num(l.max) ? f.value > l.max : f.value < l.min) ? 'over' : 'ok';
    return { ...base, state, value: f.value, at: f.at, ...(text(f.note) ? { note: f.note } : {}), ...(Array.isArray(f.trend) && f.trend.every((v) => v === null || num(v)) && f.trend.filter(num).length > 1 ? { trend: f.trend, over: text(f.over) ? f.over : '' } : {}) };
  });
}

const WORD = { over: ['✗', 'red'], old: ['?', 'yellow'], few: ['?', 'yellow'], none: ['?', 'yellow'], ok: ['✓', 'green'] };
export const withUnit = (n, unit) => `${Math.round(n * 10) / 10}${unit === '%' ? '%' : unit && ` ${unit}`}`;

export function toWatch(rows, { name, paint = (s) => s }) {
  const order = Object.keys(WORD);
  const off = rows.filter((r) => r.state !== 'ok').length;
  const out = [`${name}: ${off ? `${off} of ${rows.length} numbers need a look` : `all ${rows.length} numbers are within their limits`}`, ''];
  for (const r of [...rows].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))) {
    const limit = `${r.max === undefined ? 'at least' : 'at most'} ${withUnit(r.max ?? r.min, r.unit)}`;
    out.push(`  ${paint(...WORD[r.state])} ${r.title}: ${r.state === 'none' ? 'nobody measured it' : withUnit(r.value, r.unit)}  (${limit})${r.state === 'old' ? `, measured ${r.at}, too long ago to count` : r.state === 'few' ? ', from too few cases to count' : ''}`);
    if (r.note) out.push(`      ${r.note}`);
    if (r.state !== 'ok') out.push(`      Why it matters: ${r.why}`);
  }
  return out.join('\n');
}
