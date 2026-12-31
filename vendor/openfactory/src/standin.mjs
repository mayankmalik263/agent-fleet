// The accounts a person allowed to stand in, and how much room each has. A place asks here before each step. What an account said is kept for all places,
// so it is asked once and not by each of them.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { accounts, askAccount, FULL, usable, worst } from './accounts.mjs';
import { moment } from './analytics.mjs';
import { NO_ROOM, sameAccount, standIn } from './roles.mjs';
import { bornOf, claim, discard, find, home, keep, kept, lives, own, self } from './run.mjs';

export const ASK = 300_000; // what an account said about its plan holds for this long
const LATE = 120_000; // no account takes this long to answer, so whoever asked it is stuck
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

/** The names a person allowed, in the order they did. It holds for every project, and no project can add to it. */
export function allowed() {
  const all = new Set();
  for (const v of kept('allowed')) if (typeof v.worker === 'string') { if (v.may !== true) all.delete(v.worker); else all.add(v.worker); }
  return [...all];
}
export const TERMS = 'Before you rely on this, check that the terms of each plan permit it. OpenFactory can\'t know that.';
/** Allows workers, or takes them back. Nothing is written when one of the names is wrong. True the first time anything is allowed. */
export function allow(names, known, may = true) {
  const now = allowed();
  const wrong = names.find((n) => !(may ? known : now).includes(n));
  if (wrong !== undefined) throw new Error(`${may ? `No worker ${wrong}` : `${wrong} is not allowed, so there is nothing to take back`}. ${may ? 'There are' : 'Allowed'}: ${(may ? known : now).join(', ') || 'none'}`);
  const first = may && !kept('allowed').length;
  for (const worker of new Set(names)) if (now.includes(worker) !== may) keep('allowed', { worker, may });
  return first;
}

const HEARD = /^([a-z0-9-]+)\.(\d+)\.(?:ask|json)$/;
const files = () => fs.readdirSync(own('heard'));
/** The number of the last time an account was asked. */
const newest = (name) => Math.max(0, ...files().map((f) => HEARD.exec(f)).filter((m) => m?.[1] === name).map((m) => Number(m[2])));
const drop = (some) => { for (const f of some) try { discard('heard', f); } catch { /* another place was faster */ } };
const fresh = (r, after) => r && r.at >= after && Date.now() - r.at < ASK && r.at <= Date.now();
/** What an account says of its room, at most five minutes old and not from before `after`. Of several places that want to know, one asks and the others wait for
 *  its answer. Null for a worker that is no account. */
async function heard(name, after) {
  const file = (n, end) => path.join(own('heard'), `${name}.${n}.${end}`);
  for (;;) {
    const n = newest(name);
    const said = json(file(n, 'json'));
    if (fresh(said, after)) return said;
    const by = said ? null : json(file(n, 'ask'));
    if (by && Math.abs(Date.now() - Date.parse(by.began)) < LATE && lives(by.pid, bornOf(by))) { await wait(1000); continue; }
    const a = accounts().find((x) => x.name === name);
    if (!a) return null;
    try { claim(file(n + 1, 'ask'), JSON.stringify(self())); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
    const at = Date.now();
    const now = await askAccount(a).catch(() => ({ ...a, state: 'unknown' }));
    // Who is signed in is not kept, only a sign that is the same for two folders of one account.
    const is = { at, state: now.state, limits: now.limits, ...(now.same ? { sign: createHash('sha256').update(now.same).digest('hex').slice(0, 16) } : {}) };
    try { claim(file(n + 1, 'json'), JSON.stringify(is)); drop(files().filter((f) => { const m = HEARD.exec(f); return m?.[1] === name && Number(m[2]) <= n; })); } catch { /* a full disk: the others ask themselves */ }
    return is;
  }
}
/** The newest answer of an account, however old: whose sign-in it is does not change with its room. */
const signOf = (name) => { const n = newest(name); return [n, n - 1].map((x) => json(path.join(home(), 'heard', `${name}.${x}.json`))?.sign).find(Boolean); };

const accountOf = (w) => w.of ?? w.name;
const marks = () => files().filter((f) => /\.broke\.\d+\.json$/.test(f)).map((f) => json(path.join(home(), 'heard', f))).filter((m) => m?.at <= Date.now());
/** A worker broke off at a limit: no place takes it for so long, whatever its account says, and what that said before counts no more. */
export function brokeAtLimit(worker, ms) {
  const at = Date.now();
  const old = files().filter((f) => f.startsWith(`${worker.name}.broke.`));
  try { claim(path.join(own('heard'), `${worker.name}.broke.${at}.json`), JSON.stringify({ worker: worker.name, account: accountOf(worker), at, until: at + ms })); } catch (e) { if (e.code !== 'EEXIST') throw e; return; }
  drop(old);
}

/** Whether a worker has room: `left` in percent, where its account tells that, or `why` not, `back` when it has room again and `until` when to ask anew. */
export async function roomOf(worker, { after = 0, broke = true } = {}) {
  const all = broke ? marks() : [];
  const r = await heard(accountOf(worker), Math.max(after, ...all.filter((m) => m.account === accountOf(worker)).map((m) => m.at)));
  // A model can have a limit of its own.
  const its = (worker.model && r?.limits.filter((l) => l.title.toLowerCase().includes(worker.model.toLowerCase()))) || [];
  const full = r ? [...r.limits.filter((l) => l.main), ...its].filter((l) => l.used >= FULL) : [];
  const is = { sign: r?.sign, until: r ? r.at + ASK : Date.now() + ASK };
  if (r && (full.length || !usable(r))) {
    const why = ['out', 'gone'].includes(r.state) ? r.state : 'full';
    const back = full.map((l) => moment(l.resets, r.at));
    return { ...is, why, ...(why === 'full' && !back.includes(null) ? { back: Math.max(...back) } : {}) };
  }
  const mark = all.filter((m) => m.worker === worker.name && m.until > Date.now()).sort((a, b) => b.until - a.until)[0];
  if (mark) return { ...is, why: 'limit', until: mark.until };
  const used = Math.max(r ? worst(r) : -1, ...its.map((l) => l.used));
  return { ...is, left: used < 0 ? null : 100 - used };
}

const clock = (t) => new Intl.DateTimeFormat('en-GB', { ...(new Date(t).toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' }).format(new Date(t));
/** Room in a few words, for a list. */
export const inShort = (r) => (r.why ? `${NO_ROOM[r.why][1]}${r.back ? `, room again at ${clock(r.back)}` : ''}` : r.left === null ? 'does not say how much is left' : `${Math.round(r.left)}% left`);

/** Who does the next step of a task for a place whose worker is `name`: that one, another one that is allowed, with `stands` saying for whom and why, or nobody, with
 *  `none` saying why and `until` when to ask again. `after` is when its own worker broke off last. */
export async function whoHasRoom({ name, all, project, reads, steps = [], after }) {
  const mine = all.find((w) => w.name === name);
  const names = allowed().filter((n) => n !== name);
  if (!mine && !names.length) throw new Error(`The worker ${name} is not here any more`);
  const known = mine ? await roomOf(mine, { after, broke: names.length > 0 }) : { why: 'away' };
  if (!names.length) return !known.why ? { worker: mine } : { until: known.until, none: known.why === 'full' ? `the plan of ${name} is nearly used up` : `${name} is ${NO_ROOM[known.why][1]}` };
  const seat = (w, room) => ({ worker: w, name: w.name, agent: w.agent ?? w.command, account: accountOf(w), ...room });
  const last = steps.findLast((s) => s.role !== 'person' && !s.running && s.changed);
  const did = all.find((w) => w.name === last?.worker);
  const by = last && { agent: last.agent ?? did?.command, account: did ? accountOf(did) : last.worker, sign: signOf(did ? accountOf(did) : last.worker) };
  const own = mine && seat(mine, known);
  // Who reads was another one than who builds until somebody stood in. So that it stays so, this worker gives way too, where there is a choice.
  const clash = !known.why && reads && !!last?.stands && sameAccount(own, by);
  if (!known.why && !clash) return { worker: mine };
  const others = await Promise.all(names.map(async (n) => {
    const w = all.find((x) => x.name === n);
    const why = !w ? 'away' : mine?.push && !w.push ? 'push' : !w.run[reads ? 'reviewer' : 'builder']?.length ? 'role' : !find(w.command, project) ? 'gone' : null;
    return why ? { name: n, why } : seat(w, await roomOf(w));
  }));
  const one = standIn(others, { reads, by });
  if (clash && (!one || sameAccount(one, by))) return { worker: mine };
  if (one) return { worker: one.worker, stands: { for: name, why: clash ? 'same' : known.why } };
  const asked = [{ name, ...known }, ...others];
  const first = asked.filter((a) => a.back > Date.now()).sort((a, b) => a.back - b.back)[0];
  return { until: Math.min(...asked.map((a) => a.until ?? Infinity)), none: `No account has room. ${first ? `The first one that says when has room again at ${clock(first.back)}: ${first.name}. ` : ''}Asked: ${asked.map((a) => `${a.name} (${NO_ROOM[a.why][1]})`).join(', ')}` };
}
