// The sign-ins of a person that can do work: what each has left, who is busy, and one more when they want it. Every agent signs in by itself,
// in a folder of its own. We never open that folder's keys, and never move work to an account the person did not name or allow for it.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { AGENTS } from './agents.mjs';
import { stillTrue } from './analytics.mjs';
import { cleanEnv, factories } from './factories.mjs';
import { clean } from './keys.mjs';
import { projectOf } from './live.mjs';
import { within } from './read.mjs';
import { called } from './talk.mjs';
import { added, apart, discard, find, home, keep, keepNew, kept, lives, nameHeld, own, signInOf, tail, whereIs, workers } from './run.mjs';
import { presets } from './who.mjs';
import os from 'node:os';

const DAY = 86_400_000;
export const FULL = 95; // percent: from here on an account is no good first choice
const agentOf = (id) => AGENTS.find((a) => a.id === id);
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
const envOf = (a) => ({ ...apart(cleanEnv(own('.'), { own: true })), ...a.env });
const place = () => own('accounts');
// No project has a say in which program that is: not one on the list, and not the one the person is in.
const projects = () => [own('.'), projectOf(process.cwd())?.root, ...factories().map((f) => f.folder)].filter((d) => d && d !== os.homedir() && fs.existsSync(d)).map((d) => fs.realpathSync.native(d));
function where(command) {
  const all = projects();
  return all.map((d) => find(command, d)).find((f) => f && !all.some((d) => within(d, path.resolve(f)) || within(d, fs.realpathSync.native(f)))) ?? null;
}
// What still answers when the person leaves is ended, and nothing more is asked.
const open = new Set();
let left = false;
export function startAsking() { left = false; }
export function endAsking() { left = true; for (const c of open) c.kill(); }
const tell = (file, args, env, ms = 60_000, words) => new Promise((resolve) => { if (left) { resolve({ ok: false, out: '' }); return; } const child = execFile(file, args, { cwd: place(), env, timeout: ms, killSignal: 'SIGKILL', maxBuffer: 1 << 22, windowsHide: true }, (e, out) => { open.delete(child); resolve({ ok: !e, late: !!e?.killed, out: out ?? '' }); }); open.add(child); child.stdin?.on('error', () => {}); child.stdin?.end(words); });

const PLANS = { max_20x: 'Max 20x', max_5x: 'Max 5x' };
const word = (t) => (typeof t === 'string' && t && t !== 'other' ? PLANS[t] ?? t[0].toUpperCase() + t.slice(1) : null);
const windowOf = (m) => (m <= 300 ? 'Now, 5 hours' : m <= 1440 ? 'Today' : m <= 10_080 ? 'This week' : 'This month');
/** The limits in what `claude -p /usage` prints: percent and when they start again. */
export const fromUsage = (text) => [...text.matchAll(/^Current (session|week)(?: \(([^)]+)\))?: (\d+(?:\.\d+)?)% used(?:.*?resets ([^\n(]+))?/gm)].map(([, kind, of, used, resets]) => ({ title: kind === 'session' ? 'Now, 5 hours' : of && !/^all/.test(of) ? `This week, ${of}` : 'This week', used: Number(used), resets: resets?.trim() ?? null, main: kind === 'session' || !of || /^all/.test(of) }));
/** The limits in the last lines of a Codex session. One that has started again since says nothing about now. */
export function fromLog(text, now) {
  const line = text.split('\n').findLast((l) => l.includes('"rate_limits":{'));
  const find = (o) => (o && typeof o === 'object' ? o.rate_limits ?? Object.values(o).map(find).find(Boolean) : undefined);
  const r = line && find(json(line));
  return !r ? null : { plan: word(r.plan_type), limits: [r.primary, r.secondary].filter((w) => w && Number.isFinite(w.used_percent) && !(w.resets_at * 1000 < now)).map((w) => ({ title: windowOf(w.window_minutes), used: w.used_percent, resets: w.resets_at ? new Date(w.resets_at * 1000).toISOString() : null, main: true })) };
}
/** The limits in `agy usage --json`: groups of models that share a limit for five hours and one for the week. The first group is the plan's own. */
export const fromGroups = (said) => (said?.command?.data?.groups ?? []).flatMap((g, i) => (g.buckets ?? []).filter((b) => Number.isFinite(b.remaining_fraction) && ['5h', 'weekly'].includes(b.window)).map((b) => ({
  title: `${b.window === '5h' ? 'Now, 5 hours' : 'This week'}${i ? `, ${g.name ?? 'other models'}` : ''}`, used: Math.round((1 - b.remaining_fraction) * 100), resets: Date.parse(b.reset_time) > 0 ? new Date(b.reset_time).toISOString() : null, main: !i })));
/** The limit in what Grok Build says of its plan. */
export function fromBilling(b) {
  const c = b?.config; const p = c?.currentPeriod;
  const [from, to] = [p?.start ?? c?.billingPeriodStart, p?.end ?? c?.billingPeriodEnd].map((t) => Date.parse(t));
  return { plan: word(b?.subscription_tier), limits: Number.isFinite(c?.creditUsagePercent) ? [{ title: windowOf(from && to ? (to - from) / 60_000 : Infinity), used: Math.round(c.creditUsagePercent), resets: to ? new Date(to).toISOString() : null, main: true }] : [] };
}
/** What Codex says of itself: its limits as they are now, and what was used on each day. Null when it can't be asked that way. */
export function fromServer({ rate, days, now = Date.now() }) {
  const r = rate?.rateLimits;
  const limits = [r?.primary, r?.secondary].filter((w) => w && Number.isFinite(w.usedPercent) && !(w.resetsAt && w.resetsAt * 1000 < now)).map((w) => ({ title: windowOf(w.windowDurationMins), used: w.usedPercent, resets: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null, main: true }));
  const used = (Array.isArray(days?.dailyUsageBuckets) ? days.dailyUsageBuckets : []).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d?.startDate) && Number.isFinite(d.tokens)).slice(-60).map((d) => ({ day: d.startDate, tokens: d.tokens }));
  return r ? { plan: word(r.planType), limits, used: used.length ? { days: used } : null } : null;
}
function askServer(file, args, env, onlyWho = false) {
  return new Promise((resolve) => {
    if (left) { resolve(null); return; }
    const got = {};
    const child = execFile(file, args, { cwd: place(), env, timeout: 15_000, maxBuffer: 1 << 24, windowsHide: true }, () => { open.delete(child); resolve(got.rate || onlyWho ? got : null); });
    open.add(child);
    let rest = '';
    const say = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
    child.stdin.on('error', () => {});
    child.stdout.on('data', (t) => {
      const lines = `${rest}${t}`.split('\n'); rest = lines.pop();
      for (const d of lines.map(json)) {
        if (d?.id === 1 && d.result) { say({ method: 'initialized' }); if (!onlyWho) { say({ id: 2, method: 'account/rateLimits/read' }); say({ id: 3, method: 'account/usage/read' }); } say({ id: 4, method: 'account/read', params: {} }); }
        if (d?.id === 2) got.rate = d.result ?? {};
        if (d?.id === 3) got.days = d.result ?? {}; // an older one does not know this question
        if (d?.id === 4) got.who = d.result ?? {};
        if (got.who && (onlyWho || (got.rate && got.days))) child.kill();
      }
    });
    say({ id: 1, method: 'initialize', params: { clientInfo: { name: 'openfactory', title: 'OpenFactory', version: '1' } } });
  });
}
// What the agent says of whoever is signed in. `same` tells two folders of one account apart from two accounts.
const whoIn = (d) => ({ plan: word(d?.planTier) ?? word(d?.subscriptionType), who: typeof d?.email === 'string' ? clean(d.email).slice(0, 80) : null, until: Number.isNaN(Date.parse(d?.loginExpiresAt)) ? null : d.loginExpiresAt, same: d?.email || d?.orgId ? `${d.email ?? ''} ${d.orgId ?? ''}` : null });
// The same from Codex, which says it over its own protocol.
const whoOver = (live) => whoIn({ email: live?.who?.account?.email, orgId: live?.who?.workspaceRouting?.chatgptAccountId, planTier: live?.who?.account?.planType });
// An agent that does not say it this time leaves what is known: only a sign-out clears it.
const named = (a, { who, same, until }) => (same ? { ...a, who, same, until } : a);
const folders = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { return []; } };
/** Sign-ins that folders beside the usual one hold already, like `~/.claude-work` or `~/.claude-accounts/work`. Only names of files are looked at. */
export function heldElsewhere(all = accounts(), top = process.env.HOME ?? process.env.USERPROFILE ?? os.homedir()) {
  const real = (d) => { try { return fs.realpathSync.native(d); } catch { return d; } };
  return AGENTS.filter((a) => a.account?.signs && whereIs(programOf(a), own('.'))).flatMap((agent) => {
    const how = agent.account;
    const has = new Set([real(path.join(top, how.usual)), ...all.filter((x) => x.agent === agent.id).map((x) => real(homeOf(x, how)))]);
    const holds = (d) => fs.existsSync(path.join(d, how.signs));
    return folders(top).filter((n) => n.startsWith(how.usual)).map((n) => path.join(top, n)).flatMap((d) => (holds(d) ? [d] : folders(d).map((n) => path.join(d, n)).filter(holds)))
      .filter((d) => !has.has(real(d))).slice(0, 20).map((d) => ({ agent: agent.id, home: d, name: clean(path.basename(d).replace(how.usual, '').replace(/^[-._]+/, '')).trim() || 'other' }));
  });
}
/** The ones of those where somebody is signed in, as the agent itself says. An account that stands in two folders is offered once. */
export async function askHeld(all = heldElsewhere()) {
  place();
  const said = await Promise.all(all.map(async (f) => {
    const agent = agentOf(f.agent); const a = signInOf(agent, f.name, f.home); const file = where(programOf(agent).command);
    const r = file ? await tell(file, agent.account.state, envOf(a), 15_000) : null;
    if (!r?.ok) return [];
    const server = agent.account.server;
    return [{ ...f, ...(server ? whoOver(await askServer(file, server, envOf(a), true)) : whoIn(json(r.out))) }];
  }));
  return said.flat().filter((f, i, l) => !f.same || l.findIndex((x) => x.agent === f.agent && x.same === f.same) === i);
}
/** Makes such a sign-in one of the person's accounts. Nobody signs in again, and its folder stays where it is. */
export function addHeld(f) {
  const how = agentOf(f.agent).account;
  const had = accounts().find((a) => a.agent === f.agent && a.env?.[how.home] === f.home);
  if (had) return had.name;
  const base = f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'other';
  let name = base; for (let n = 2; refused(name); n += 1) name = `${base}-${n}`;
  if (!once(path.join(place(), name), 'account.json', JSON.stringify({ name, agent: f.agent, home: f.home }, null, 2))) throw new Error(`There is an account called ${name} already`);
  return name;
}
/** Asks an agent over its own protocol, one JSON line for each question: is anybody signed in, and what does the plan say. Null when nobody is. */
function askLines(file, args, env, question) {
  return new Promise((resolve) => {
    if (left) { resolve(null); return; }
    const child = execFile(file, args, { cwd: place(), env, timeout: 20_000, maxBuffer: 1 << 22, windowsHide: true }, () => { open.delete(child); resolve(said); });
    open.add(child);
    let said; let rest = '';
    const ask = (id, method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    child.stdin.on('error', () => {});
    child.stdout.on('data', (t) => {
      const lines = `${rest}${t}`.split('\n'); rest = lines.pop();
      for (const d of lines.map(json)) {
        if (d?.id === 1) { if (d.result?.authMethods?.some((m) => m.id === 'cached_token')) ask(2, 'authenticate', { methodId: 'cached_token', _meta: { headless: true } }); else { said = null; child.kill(); } }
        if (d?.id === 2) { if (d.error) { said = null; child.kill(); } else { said = {}; ask(3, question, {}); } }
        if (d?.id === 3) { said = d.result ?? {}; child.kill(); }
      }
    });
    ask(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} });
  });
}
const names = (dir) => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
function newestLog(at) {
  for (const y of names(at).slice(0, 2)) for (const m of names(path.join(at, y)).slice(0, 3)) for (const d of names(path.join(at, y, m)).slice(0, 8)) for (const f of names(path.join(at, y, m, d)).slice(0, 6)) {
    try { const t = tail(path.join(at, y, m, d, f), 400_000); if (t.includes('"rate_limits":{')) return t; } catch { /* the next one */ }
  }
  return '';
}

const programOf = (agent) => (agent.account?.command ? { ...agent, command: agent.account.command } : agent);
/** Every account here, before anybody asked it a thing: those that do work, and those that so far only chat. */
export function accounts() {
  const here = own('.');
  const work = workers(AGENTS, here);
  const has = (name) => work.some((w) => w.name === name);
  const talk = [...AGENTS.filter((a) => a.chat && !a.run && whereIs(programOf(a), here)).map((a) => ({ name: a.id, agent: a.id, env: {} })), ...added(AGENTS).filter((w) => !w.run)].filter((w) => !has(w.name)).map((w) => ({ ...w, talks: true, command: programOf(agentOf(w.agent)).command }));
  const mine = new Set(added(AGENTS).map((w) => w.name));
  const says = labels();
  return [...work, ...talk].map((w) => ({ ...rowOf(w, mine.has(w.name)), ...(says[w.name] ? { label: says[w.name] } : {}) }));
}
// What the person calls an account, the newest word last. Its name stays what it is, since chats, counts and projects go by that.
const labels = () => Object.fromEntries(kept('labels').filter((v) => typeof v.account === 'string').map((v) => [v.account, typeof v.label === 'string' ? clean(v.label).slice(0, LABEL) : '']));
const LABEL = 30;
/** Gives an account another name on the screen, or with an empty one the name it had. */
export function callIt(name, words, all = accounts()) {
  const a = all.find((x) => x.name === name);
  if (!a) throw new Error('That account is not here any more');
  const typed = clean(words).replace(/\s+/g, ' ').trim();
  const [whose, own] = called({ ...a, label: typed });
  const label = typed && (own.trim() || (whose === typed ? typed : '')); // "Claude work" is work: whose AI it is stands there already
  if (label.length > LABEL) throw new Error(`A name has at most ${LABEL} letters`);
  const as = (x) => called(x).join(' ').toLowerCase();
  if (all.some((x) => x.name !== name && as(x) === as({ ...a, label }))) throw new Error('Another account is called that already');
  keep('labels', { account: name, label });
}
const rowOf = (w, isMine) => ({ name: w.name, agent: w.agent ?? null, title: agentOf(w.agent)?.name ?? w.command, command: w.command, env: w.env, state: 'asking', plan: null, limits: [], can: !!agentOf(w.agent)?.account, chats: !!agentOf(w.agent)?.chat, talks: !!w.talks, added: isMine, held: isMine && !!agentOf(w.agent)?.account?.home && w.env?.[agentOf(w.agent).account.home] !== path.join(place(), w.name, 'home'), ...before(w.name) });
// What it said the last time stands until it answers, with its age. A limit that began again since is left out.
function before(name, now = Date.now()) { const readings = readingsOf(name, now); const last = readings.at(-1); return !last ? {} : clean({ readings, plan: last.plan ?? null, limits: stillTrue(last, now), at: last.at, past: pastOf(name) }); }
/** The agents we know that are not on this computer, with how their own docs say to install them. */
export function missing() {
  const here = own('.');
  const there = new Set(workers(AGENTS, here).map((w) => w.agent));
  return AGENTS.filter((a) => a.chat && !there.has(a.id) && !whereIs(programOf(a), here)).map((a) => ({ agent: a.id, title: a.name, docs: a.docs, install: a.install?.[process.platform === 'win32' ? 'windows' : 'unix'] ?? null }))
    // What npm puts down on Windows is no program that can be started without a shell, so there it is only said.
    .map((m) => { const npm = /^npm /.test(m.install ?? ''); return { ...m, lacks: npm && process.platform !== 'win32' && !where('npm') ? 'npm' : null, byHand: npm && process.platform === 'win32' }; });
}
/** Runs the line the maker's docs give, in the person's terminal, after they pressed Enter on it. When it fails, its words stay until they are read.
 *  No project has a say in it: its folders are not on the PATH, and what npx took over from its npm settings is left out. */
export function installWith({ title, install }) {
  const wait = 'That did not work. Press Enter to go back to OpenFactory.';
  const [file, args] = process.platform === 'win32' ? ['powershell.exe', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; try { ${install} } catch { Write-Host $_; Read-Host '${wait}'; exit 1 }`]]
    : [/^npm /.test(install) ? 'sh' : 'bash', ['-c', `${/^npm /.test(install) ? '' : 'set -o pipefail; '}${install} || { s=$?; printf '\\n${wait} '; [ -t 0 ] && read -r _; exit $s; }`]];
  const all = projects(); const inside = (d) => { try { return all.some((p) => within(p, path.resolve(d)) || within(p, fs.realpathSync.native(d))); } catch { return false; } };
  const env = Object.fromEntries(Object.keys(process.env).filter((k) => /^npm_|^INIT_CWD$/.test(k)).map((k) => [k, undefined]));
  const name = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH'); const clear = cleanEnv(own('.'), { own: true });
  if (name) env[name] = clear[name].split(path.delimiter).filter((d) => !inside(d)).join(path.delimiter);
  return { name: `The installer of ${title}`, file, args, folder: home(), env };
}
const HOURS = 24;
/** What was used at each hour this computer looked, the newest last. */
const pastOf = (name) => { const at = path.join(home(), 'usage', name); return names(at).slice(0, HOURS).reverse().map((f) => Number(tail(path.join(at, f), 20))).filter(Number.isFinite); };
/** What an account said of its limits before, the newest last: one reading for each hour somebody looked, for the last twelve days. */
export function readingsOf(name, now = Date.now()) {
  const at = path.join(home(), 'limits', name);
  const first = new Date(now - 12 * DAY).toISOString();
  return names(at).filter((f) => f >= first).reverse().map((f) => json(tail(path.join(at, f), 20_000))).filter((r) => Number.isFinite(r?.at) && r.at <= now && Array.isArray(r.limits));
}
/** Takes an account a person added off the list, after its agent signed it out. One whose sign-in was here before stays signed in: others may use it. The folder stays, and is only passed over. */
export async function takeOff(a) {
  const how = agentOf(a.agent)?.account;
  if (!a.added) throw new Error('Only an account you added here can be removed here');
  const file = where(a.command);
  if (!a.held && how.signOut && file && !['out', 'gone'].includes(a.state) && !(await tell(file, how.signOut, envOf(a))).ok) throw new Error(`${a.title} could not sign it out, so it stays`);
  keepNew(path.join(place(), a.name), 'removed', new Date().toISOString());
}

const homeOf = (a, how) => a.env?.[how.home] ?? process.env[how.home] ?? path.join(process.env.HOME ?? process.env.USERPROFILE ?? '', how.usual);
/** The model a session of Codex ran on, from its own record, since what it reports leaves that out. `day` is when the session began. */
export function modelIn(a, session, day) {
  const how = agentOf(a.agent)?.account;
  if (how?.log !== 'sessions' || !/^[\w-]{8,}$/.test(session ?? '')) return null;
  const top = path.join(homeOf(a, how), how.log);
  for (const n of [0, -1, 1]) {
    const d = new Date(Date.parse(day) + n * 86_400_000); if (Number.isNaN(d.getTime())) return null;
    const dir = path.join(top, `${d.getFullYear()}`, `${d.getMonth() + 1}`.padStart(2, '0'), `${d.getDate()}`.padStart(2, '0'));
    let file; try { file = fs.readdirSync(dir).find((f) => f.endsWith(`${session}.jsonl`)); } catch { /* nothing that day */ }
    if (file) return [2_000_000, 60_000_000].reduce((had, most) => had ?? tail(path.join(dir, file), most).split('\n').filter((l) => l.includes('"turn_context"')).map((l) => json(l)?.payload?.model).findLast((m) => typeof m === 'string'), undefined)?.replace(/[^\w .:/-]/g, '').slice(0, 80) || null;
  }
  return null;
}
/** The names in what an agent prints as its models: a line for each, or a list as JSON. */
export function modelsIn(out) {
  const list = json(out)?.models;
  // Claude Code answers in one of several lines, with the exact name behind each short one.
  const said = out.split('\n').filter((l) => l.includes('"models"')).map((l) => json(l)?.response?.response?.models).find(Array.isArray);
  if (said) return [...new Set(said.map((m) => m.resolvedModel ?? m.value).filter((m) => typeof m === 'string' && /\d/.test(m)).map(clean))];
  if (Array.isArray(list)) return list.filter((m) => m.slug && m.visibility !== 'hide').map((m) => clean(m.slug));
  return [...new Set(out.split('\n').flatMap((l) => /^\s*(?:[-*•✓]\s+)?([a-z][\w.:/@#-]*[-/][\w.:/@#-]+)(?:\s|$)/i.exec(clean(l))?.[1] ?? []))];
}
/** The models an account can chat with: the exact ones the agent itself lists, then the names we know. `sure` says that it answered. */
export async function modelsOf(a) {
  const chat = agentOf(a.agent)?.chat;
  const file = chat?.list && where(a.command);
  const said = file ? await tell(file, chat.list, envOf(a), 60_000, chat.say && `${chat.say}\n`) : null;
  const own = said?.ok ? modelsIn(said.out) : [];
  return { sure: !chat?.list || own.length > 0, all: [...new Set([...own, ...(chat?.models ?? [])])] };
}

/** What an account says about itself. No tokens are spent, and who it is stays on the page of the accounts. Whether it is signed in is known long before
 *  what is used, so `first` hears that at once. */
export async function askAccount(a, now = Date.now(), first = () => {}) {
  const how = agentOf(a.agent)?.account;
  const file = where(a.command);
  if (!file) return { ...a, state: 'gone' };
  if (!how?.state && !how?.asks) return { ...a, state: 'unknown' };
  const env = envOf(a);
  let plan = null;
  let limits = [];
  let its = {};
  if (how.asks) {
    const b = await askLines(file, how.asks.with, env, how.asks.plan);
    if (!b) return { ...a, state: b === null ? 'out' : 'unknown' };
    ({ plan, limits } = fromBilling(b));
  } else {
    const said = await tell(file, how.state, env, 10_000);
    if (said.late) return { ...a, state: 'late' };
    if (!said.ok) return { ...a, state: 'out', plan: null, limits: [], who: null, same: null, until: null };
    its = whoIn(json(said.out));
    plan = its.plan;
    a = named({ ...a, plan: plan ?? a.plan }, its);
  }
  first(clean({ ...a, state: 'in', plan: plan ?? a.plan, counting: true }));
  if (how.usage) { const u = json((await tell(file, how.usage, env)).out); limits = u?.command ? fromGroups(u) : fromUsage(u?.result ?? ''); }
  const live = how.server ? await askServer(file, how.server, env) : null;
  const told = live && fromServer({ ...live, now });
  if (live) a = named(a, whoOver(live));
  if (told) { plan ??= told.plan; limits = told.limits; a = { ...a, used: told.used }; } else if (how.log) { const r = fromLog(newestLog(path.join(homeOf(a, how), how.log)), now); if (r) { plan ??= r.plan; limits = r.limits; } }
  // Asked, and no answer about its limits this time: what it said before still stands, with its age.
  if (!limits.length && a.limits.length) return clean({ ...a, state: 'in', plan: plan ?? a.plan, counting: false });
  const main = limits.find((l) => l.main);
  if (main) try { keepNew(path.join(own('usage'), a.name), `${new Date(now).toISOString().slice(0, 13)}.json`, String(main.used)); } catch { /* this hour has one */ }
  if (limits.length) try { keepNew(path.join(own('limits'), a.name), `${new Date(now).toISOString().slice(0, 13)}.json`, JSON.stringify({ at: now, plan, limits: clean(limits) })); } catch { /* this hour has one */ }
  return clean({ ...a, state: 'in', plan, limits, past: pastOf(a.name), readings: readingsOf(a.name, now), at: now, counting: false });
}

const TOLD = { five_hour: 'Now, 5 hours', seven_day: 'This week' };
/** An account with the limits its newest answer reported, where that is newer than what the account itself said. Asking takes long, an answer has it at once. */
export function toldBy(a, turns = [], now = Date.now()) {
  const t = turns.findLast((x) => x.account === a?.name && Object.keys(TOLD).some((k) => x.limits?.[k]));
  // It said so while it worked, so the last sign of it counts, not when it began.
  if (!t || Math.max(Date.parse(t.began), t.sign ?? 0) <= (a.at ?? 0)) return a;
  const its = Object.entries(TOLD).filter(([k]) => t.limits[k]).map(([k, title]) => ({ title, ...t.limits[k], main: true }));
  // One that has begun again since says nothing about now, and neither does what was known before it.
  return { ...a, limits: [...its.filter((l) => !(Date.parse(l.resets) <= now)), ...a.limits.filter((l) => !its.some((i) => i.title === l.title))].sort((x, y) => (y.title === TOLD.five_hour) - (x.title === TOLD.five_hour)) };
}
export const worst = (a) => Math.max(-1, ...a.limits.filter((l) => l.main).map((l) => l.used));
export const usable = (a) => !['out', 'gone'].includes(a.state) && worst(a) < FULL;
/** What each account did through `openfactory run`: who is busy, and the last seven days. */
export function workOf(tasks, now = Date.now(), presets = []) {
  const by = {};
  for (const t of tasks) for (const s of t.steps) if (s.role !== 'person') {
    const w = (by[presets.find((p) => p.name === s.worker)?.account ?? s.worker] ??= { busy: 0, steps: 0, seconds: 0 });
    if (s.running) w.busy += 1;
    else if (now - Date.parse(s.began) < 7 * DAY) { w.steps += 1; w.seconds += s.seconds ?? 0; }
  }
  return by;
}

/** Why an account can't have this name, or null when it can. */
const slug = (words) => words.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const refused = (id, all = accounts()) => {
  const held = nameHeld(id);
  return AGENTS.some((a) => a.id === id) ? `${id} is the name of an agent itself` : held.open ? `A sign-in for ${id} is going on already` : held.kept || all.some((a) => a.name === id || (slug(a.label ?? '') && [id, slug(called({ agent: a.agent, name: id })[1])].includes(slug(a.label)))) ? `There is an account called ${id} already` : presets().some((p) => p.name === id) ? `A preset is called ${id} already` : null;
};
/** A name for one more sign-in of an agent, so nobody has to think of one. */
export function readyName(agent, brand, all = accounts()) {
  const base = brand.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  let n = 2;
  while (refused(`${base}-${n}`, all)) n += 1;
  return refused('work', all) ? `${base}-${n}` : 'work';
}
/** The agents one more account can be made for. */
export const kinds = () => AGENTS.filter((a) => a.account?.home && whereIs(programOf(a), own('.'))).map((a) => ({ value: a.id, label: a.name }));
/** One more sign-in, with a folder of its own. The agent itself does the signing in. The name is taken from here on. With `later` it counts as an
 *  account only once `keepAccount` was called, and `leaveAccount` gives the name back. */
export function newAccount(agent, name, { later = false } = {}) {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-$/, '');
  if (!id) throw new Error('It needs a name with letters or digits');
  const why = refused(id);
  if (why) throw new Error(why);
  const n = nameHeld(id).n + 1;
  if (!once(path.join(place(), id), `begun-${n}.json`, JSON.stringify({ agent, pid: process.pid, at: new Date().toISOString() }))) throw new Error(`A sign-in for ${id} is going on already`);
  once(path.join(place(), id, 'home'), '.openfactory', 'The sign-in of an account you added to OpenFactory. Your agent keeps it here.\n');
  const a = { ...rowOf(signInOf(agentOf(agent), id), true), begun: n };
  if (later) return a;
  keepAccount(a);
  return accounts().find((x) => x.name === id);
}
// False when that file is there already.
const once = (at, name, text) => { try { keepNew(at, name, text); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; } };
/** From here on it is one of the person's accounts. */
export const keepAccount = (a) => { once(path.join(place(), a.name), 'account.json', JSON.stringify({ name: a.name, agent: a.agent }, null, 2)); };
/** Nothing came of this sign-in, so its name is free again. */
export const leaveAccount = (a) => { once(path.join(place(), a.name), `left-${a.begun}`, ''); };
/** Sign-ins whose screen ended before it knew what came of them. Whoever finds one asks the agent, and keeps or leaves it. */
export function unsettled() {
  return fs.readdirSync(place()).flatMap((name) => {
    const { open, by, n } = nameHeld(name);
    if (!open || (by && lives(by.pid, { began: by.at }))) return [];
    const agent = agentOf(by?.agent);
    if (agent?.account?.home) return [{ ...rowOf(signInOf(agent, name), true), begun: n }];
    leaveAccount({ name, begun: n }); // it broke off before it said whose sign-in it is, so there is none
    return [];
  });
}
/** What runs in the person's terminal: the agent's own sign-in, or a chat with this account, on the model they chose. */
export function openWith(a, { signIn, model, words } = {}) {
  const { account, chat } = agentOf(a.agent) ?? {};
  const file = where(a.command);
  if (!file) throw new Error(`${a.title} is not installed here, or only inside a project`);
  // One word alone could be the name of a command, like "logout". With a space after it, it is only a word.
  const said = words && chat?.words ? [/\s/.test(words) ? words : `${words} `] : [];
  return { name: a.title, file, args: signIn ? account.signIn : [...(model && chat?.model ? [chat.model, model] : []), ...said], env: a.env };
}
/** What a chat with each account can be told as it opens: the model, and the first words. */
export const chatsOf = (all) => Object.fromEntries(all.map((a) => [a.name, agentOf(a.agent)?.chat ?? {}]));
