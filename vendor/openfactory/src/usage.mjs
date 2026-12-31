// What each account used, day by day, by model and by project. Claude Code writes the count of every answer into its own records on this computer, and
// only those counts are taken from there, never a word that was said. Codex says it itself. Nothing is sent, and no plan is used up by asking.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENTS } from './agents.mjs';
import { accounts } from './accounts.mjs';
import { clean } from './keys.mjs';
import { projectOf } from './live.mjs';
import { discard, home, keepNew } from './run.mjs';

export const SPAN = 60; // days: thirty, and the thirty before them
const FORM = 4; // of the counts we keep. Those of another form are left alone and never added to these
const DAY = 86_400_000;
const LONG_MS = 20_000; // for one pass. What is left is counted at the next one
const LONG_LINE = 1 << 25;
const ANSWER = Buffer.from('"type":"assistant"');
const COUNT = Buffer.from('"usage":{');
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** The last `n` days, the newest last. */
export const lastDays = (n, now = Date.now()) => Array.from({ length: n }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - (n - 1 - i)); return dayOf(d); });

function files(dir, since, deep = 0) {
  let all = [];
  try { all = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return all.flatMap((f) => {
    const at = path.join(dir, f.name);
    if (f.isDirectory()) return deep < 5 ? files(at, since, deep + 1) : [];
    if (!f.isFile() || !f.name.endsWith('.jsonl')) return [];
    try { const s = fs.statSync(at); return s.mtimeMs >= since ? [{ at, size: s.size, time: s.mtimeMs }] : []; } catch { return []; }
  });
}
const PART = 1 << 21;
let room = Buffer.alloc(0); // one for all records, so a long history needs no more memory than a short one
/** Adds the answers in one record from `from` on. Answers where the next pass begins: after the last whole line. */
function read(file, from, add, until) {
  const fd = fs.openSync(file, 'r');
  try {
    let at = from; // where the kept part of the room stands in the file
    let rest = 0; // how much of an unfinished line is in it
    let over = false; // inside a line far too long to be an answer
    for (;;) {
      if (room.length < rest + PART) { const more = Buffer.alloc(rest + PART * 2); room.copy(more, 0, 0, rest); room = more; }
      const n = fs.readSync(fd, room, rest, PART, at + rest);
      if (!n) return at;
      const all = room.subarray(0, rest + n);
      let i = 0;
      if (over) { const end = all.indexOf(10); if (end < 0) { at += all.length; rest = 0; continue; } i = end + 1; over = false; }
      // Few lines are answers, and only those are looked at.
      for (let j = all.indexOf(10, i); j >= 0; j = all.indexOf(10, i)) {
        const line = all.subarray(i, j);
        i = j + 1;
        if (line.includes(COUNT) && line.includes(ANSWER)) try { add(JSON.parse(line)); } catch { /* not a line of its kind */ }
      }
      at += i;
      rest = all.length - i;
      if (rest > LONG_LINE) { at += rest; rest = 0; over = true; } else if (i) room.copyWithin(0, i, i + rest);
      if (!over && Date.now() > until) return at;
    }
  } finally { fs.closeSync(fd); if (room.length > PART * 4) room = Buffer.alloc(0); }
}

const place = (...p) => path.join(home(), 'counts', ...p);
const all = () => { try { return fs.readdirSync(place()); } catch { return []; } };
const kept = (name) => all().filter((f) => f.startsWith(`${name}.v${FORM}.`) && /^\d+$/.test(f.slice(name.length + 4))).sort();
const num = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
const json = (...p) => { try { return JSON.parse(fs.readFileSync(place(...p), 'utf8')); } catch { return null; } };

// Every answer that was counted, as two numbers: a mark made from its name, and its day with how much was written. Of a long history there are
// hundreds of thousands, so no words are kept for them.
const WRITTEN = 2 ** 24;
function markOf(id) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < id.length; i += 1) { const c = id.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** The folder names of projects, each only once: two of the same name get the folder above them too. */
export function named(roots) {
  const last = (r, n) => r.split(/[\\/]/).filter(Boolean).slice(-n).join('/') || r;
  const times = new Map();
  for (const r of roots) times.set(last(r, 1), (times.get(last(r, 1)) ?? 0) + 1);
  return new Map(roots.map((r) => [r, last(r, times.get(last(r, 1)) > 1 ? 2 : 1)]));
}

// A project or a model can be called anything, also what every object has already, like "constructor".
const empty = () => Object.create(null);

// What the pages need, by day. `days` holds [new, from the cache, written, answers] for each project and model.
function told(days, hours = {}) {
  const names = named([...new Set(Object.values(days).flatMap((d) => Object.keys(d)))]);
  return Object.entries(days).sort(([x], [y]) => x.localeCompare(y)).map(([day, by]) => {
    const d = { day, tokens: 0, written: 0, models: empty(), split: empty(), folders: empty(), ...(hours[day] ? { hours: hours[day] } : {}) };
    for (const [root, models] of Object.entries(by)) for (const [m, [fresh, again, written]] of Object.entries(models)) {
      d.tokens += fresh + again + written; d.written += written;
      d.models[m] = (d.models[m] ?? 0) + fresh + again + written;
      for (const [o, k] of [[d.split, m], [d.folders, names.get(root)]]) { const x = (o[k] ??= [0, 0]); x[0] += fresh + written; x[1] += again; }
    }
    return d;
  });
}

/** Counts the records of one sign-in. What an earlier pass counted is kept, so only new lines are read. */
export function count(name, dir, { now = Date.now(), ms = LONG_MS } = {}) {
  const span = lastDays(SPAN, now);
  const first = span[0];
  const old = kept(name);
  let was = null;
  let read_ = -1; // another window may be writing the newest one now
  for (let i = old.length - 1; i >= 0 && !was; i -= 1) { was = json(old[i], 'counts.json'); read_ = i; }
  if (was?.dir !== dir || was.version !== FORM) was = { files: empty(), days: empty(), hours: empty(), seen: empty() };
  const days = Object.assign(empty(), Object.fromEntries(Object.entries(was.days).filter(([d]) => d >= first).map(([d, by]) => [d, Object.assign(empty(), Object.fromEntries(Object.entries(by).map(([root, m]) => [root, Object.assign(empty(), m)])))])));
  const hours = Object.assign(empty(), Object.fromEntries(Object.entries(was.hours).filter(([d]) => d >= first).map(([d, l]) => [d, [...l]])));
  const seen = new Map();
  const nth = new Map(span.map((d, i) => [d, i]));
  for (const [d, marks] of Object.entries(was.seen)) if (nth.has(d)) for (const x of marks.split(',')) { const [k, w] = x.split(':'); seen.set(parseInt(k, 36), nth.get(d) * WRITTEN + parseInt(w, 36)); }
  was.seen = null;
  const roots = new Map();
  const rootOf = (cwd) => { if (typeof cwd !== 'string' || !cwd) return ''; if (!roots.has(cwd)) roots.set(cwd, projectOf(cwd)?.root ?? cwd); return roots.get(cwd); };
  const add = (d) => {
    const u = d.message?.usage; const id = d.message?.id; const model = typeof d.message?.model === 'string' ? clean(d.message.model) : 'not said';
    const when = Date.parse(d.timestamp); const day = dayOf(when); const hour = new Date(when).getHours();
    // One answer stands on several lines, and a session that goes on elsewhere repeats what came before.
    if (!u || typeof id !== 'string' || model.startsWith('<') || !nth.has(day)) return;
    const key = markOf(id);
    const had = seen.get(key);
    const written = Math.min(num(u.output_tokens), WRITTEN - 1);
    const root = rootOf(d.cwd);
    // A later line of the same answer can say that more was written.
    if (had !== undefined) { const more = written - (had % WRITTEN); const then = span[Math.floor(had / WRITTEN)]; const m = days[then]?.[root]?.[model]; if (more > 0 && m) { m[2] += more; if (hours[then]) hours[then][then === day ? hour : 23] += more; seen.set(key, had + more); } return; }
    seen.set(key, nth.get(day) * WRITTEN + written);
    const m = (((days[day] ??= empty())[root] ??= empty())[model] ??= [0, 0, 0, 0]);
    m[0] += num(u.input_tokens) + num(u.cache_creation_input_tokens); m[1] += num(u.cache_read_input_tokens); m[2] += written; m[3] += 1;
    (hours[day] ??= Array(24).fill(0))[hour] += num(u.input_tokens) + num(u.cache_creation_input_tokens) + written;
  };
  const done = empty();
  let partial = false;
  const found = files(dir, new Date(`${first}T00:00:00`).getTime()).sort((a, b) => b.time - a.time);
  const until = Date.now() + ms; // from here on, so finding the files never eats all of it
  // The newest records first, so today is right even when the first pass is cut short.
  for (const f of found) {
    const from = was.files[f.at] <= f.size ? was.files[f.at] : 0;
    if (Date.now() > until) { if (from < f.size) partial = true; if (was.files[f.at] !== undefined) done[f.at] = was.files[f.at]; continue; }
    try { done[f.at] = from < f.size ? read(f.at, from, add, until) : from; } catch { continue; }
  }
  partial ||= Date.now() > until;
  const stamp = String(Math.max(now, Number(old.at(-1)?.slice(name.length + 4) ?? 0) + 1));
  const by = told(days, hours);
  try {
    const to = place(`${name}.v${FORM}.${stamp}`);
    const marks = span.map(() => []);
    for (const [k, v] of seen) marks[Math.floor(v / WRITTEN)].push(`${k.toString(36)}:${(v % WRITTEN).toString(36)}`);
    keepNew(to, 'counts.json', JSON.stringify({ version: FORM, dir, files: done, days, hours, seen: Object.fromEntries(span.flatMap((d, i) => (marks[i].length ? [[d, marks[i].join(',')]] : []))) }));
    // The little of it that a page needs, so it opens at once the next time.
    keepNew(to, 'days.json', JSON.stringify({ version: FORM, at: now, partial, days: by }));
    for (const [i, f] of old.entries()) if (i <= read_ || now - Number(f.slice(name.length + 4)) > DAY) discard('counts', f);
    // Counts of the form before this one, once no older copy of this program renews them.
    for (const f of all()) { const old = f.startsWith(`${name}.`) && /^(?:v(\d+)\.)?(\d+)$/.exec(f.slice(name.length + 1)); if (old && Number(old[1] ?? 0) < FORM && now - Number(old[2]) > 7 * DAY) discard('counts', f); }
  } catch { /* another window keeps the same counts */ }
  return { days, by, partial };
}
/** What was counted last, without counting anything. */
export function countedBefore(name) {
  for (const f of kept(name).reverse()) { const d = json(f, 'days.json'); if (d?.version === FORM && Array.isArray(d.days)) return { name, partial: !!d.partial, at: d.at, days: d.days }; }
  return null;
}

// A custom worker may publish a small, complete snapshot of its own counts in OpenFactory's home.
// The file is data, never a command or a path supplied by a project. Read only regular files.
const WORKER_NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;
const SNAPSHOT = 1 << 20;
const label = (v) => typeof v === 'string' && v.length <= 100 && /^[A-Za-z0-9][A-Za-z0-9 ._:/+@-]*$/.test(v) && clean(v) === v;
const tokens = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1e10;
export function workerUsage(name, now = Date.now()) {
  if (!WORKER_NAME.test(name)) return null;
  const dir = path.join(home(), 'usage');
  const file = path.join(dir, name + '.json');
  let fd;
  try {
    if (!fs.lstatSync(dir).isDirectory()) return null;
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.nlink !== 1 || st.size > SNAPSHOT) return null;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== st.dev || opened.ino !== st.ino || opened.size > SNAPSHOT) return null;
    const buf = Buffer.alloc(SNAPSHOT + 1);
    let n = 0;
    for (let got; n < buf.length && (got = fs.readSync(fd, buf, n, buf.length - n, null)) > 0;) n += got;
    if (n > SNAPSHOT) return null;
    const snap = JSON.parse(buf.subarray(0, n).toString('utf8'));
    if (snap?.version !== 1 || !Array.isArray(snap.days) || snap.days.length > 10000 ||
        (snap.incomplete !== undefined && typeof snap.incomplete !== 'boolean')) return null;
    const span = new Set(lastDays(SPAN, now));
    const today = dayOf(now);
    const days = empty();
    const seen = new Set();
    for (const row of snap.days) {
      if (!row || typeof row.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
          !label(row.model) || !label(row.project) || ![row.input, row.cached, row.output].every(tokens)) return null;
      const date = new Date(row.day + 'T12:00:00Z');
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== row.day || row.day > today) return null;
      const key = JSON.stringify([row.day, row.project, row.model]);
      if (seen.has(key)) return null;
      seen.add(key);
      if (!span.has(row.day)) continue;
      ((days[row.day] ??= empty())[row.project] ??= empty())[row.model] = [row.input, row.cached, row.output, 0];
    }
    return { name, source: 'worker', incomplete: !!snap.incomplete, days: told(days) };
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

const agentOf = (id) => AGENTS.find((a) => a.id === id);
/** The counts of every account whose agent keeps them on this computer. */
export function usage({ now = Date.now(), ms = LONG_MS } = {}) {
  const until = Date.now() + ms;
  const had = new Set(); // two workers can share one sign-in, and it is counted once
  return clean(accounts().flatMap((a) => {
    const how = agentOf(a.agent)?.account;
    // A custom worker has no built-in account reader. An empty result clears a removed snapshot.
    if (!a.agent) return [workerUsage(a.name, now) ?? { name: a.name, days: [] }];
    if (!how?.counts) return [];
    const at = path.resolve(a.env[how.home] ?? process.env[how.home] ?? path.join(os.homedir(), how.usual), how.counts);
    if (!fs.existsSync(at) || had.has(fs.realpathSync.native(at))) return [];
    had.add(fs.realpathSync.native(at));
    const { by, partial } = count(a.name, at, { now, ms: Math.max(1000, until - Date.now()) });
    return [{ name: a.name, partial, days: by }];
  }));
}

/** What an account used over the last `n` days, and in the `n` before them. Where its agent tells them apart, `fresh` is what was sent for the first
 *  time and what the model wrote, and `again` what it read once more from its cache. Where not, `split` is false and only `tokens` counts. */
export function sumOf(used, n = 7, now = Date.now()) {
  if (!used?.days?.length) return null;
  const by = new Map(used.days.map((d) => [d.day, d]));
  const days = lastDays(n * 2, now).map((d) => by.get(d) ?? { tokens: 0, written: 0 });
  const total = (l, f) => l.reduce((x, d) => x + (f(d) ?? 0), 0);
  const [before, last] = [days.slice(0, n), days.slice(n)];
  const part = (i) => (d) => Object.values(d.split ?? {}).reduce((x, v) => x + v[i], 0);
  const most = (key) => { const o = empty(); for (const d of last) for (const [k, v] of Object.entries(d[key] ?? {})) { const x = (o[k] ??= [0, 0]); x[0] += v[0]; x[1] += v[1]; } return Object.entries(o).sort((a, b) => b[1][0] - a[1][0]); };
  const split = used.days.some((d) => d.split);
  return { split, hours: last.map((d) => d.hours ?? null), days: last.map(split ? part(0) : (d) => d.tokens), tokens: total(last, (d) => d.tokens), before: total(before, split ? part(0) : (d) => d.tokens), today: split ? part(0)(last.at(-1)) : last.at(-1).tokens,
    fresh: total(last, part(0)), again: total(last, part(1)), written: total(last, (d) => d.written), models: most('split'), folders: most('folders'), partial: !!used.partial };
}
export const many = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(Math.round(n)));
