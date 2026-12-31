// Which AI works for each role of a factory: the person's own choice, in their home folder and never in the project. Each choice is a new small file,
// and the newest one for a role counts.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './read.mjs';
import { keep, kept } from './run.mjs';

const real = (dir) => { try { return fs.realpathSync.native(path.resolve(dir)); } catch { return path.resolve(dir); } };
/** The project a folder belongs to, so every part of it has the same choice. */
const topOf = (folder) => { try { const r = git(folder, ['rev-parse', '--show-toplevel']); return real(r.status === 0 ? r.stdout.trim() : folder); } catch { return real(folder); } };

/** Who was chosen: `{ builder: 'claude', reviewer: 'codex' }`, without the roles nobody chose for. */
export function chosenFor(folder) {
  const all = {};
  const made = kept('roles');
  const top = made.length ? topOf(folder) : null;
  for (const c of made) if (c.folder === top && typeof c.role === 'string') all[c.role] = typeof c.worker === 'string' ? c.worker : null;
  return Object.fromEntries(Object.entries(all).filter(([, w]) => w));
}

/** Who does each role of a new task: the one named for it now, else the one chosen for the role, else one that is here. Whoever reads is another
 *  one than whoever builds where there is one, unless the person named one for everything. `roles` are `{ id, reads }`. The command and the form
 *  on the screen both go by this. */
export function assign(roles, { names, who, reader, chosen = {} }) {
  const reads = roles.filter((r) => r.reads).map((r) => reader ?? chosen[r.id]);
  const first = who ?? roles.map((r) => !r.reads && chosen[r.id]).find(Boolean) ?? names.find((n) => !reads.includes(n)) ?? names[0];
  const other = who ?? names.find((n) => n !== first) ?? first;
  return Object.fromEntries(roles.map((r) => [r.id, r.reads ? reader ?? chosen[r.id] ?? other : who ?? chosen[r.id] ?? first]));
}

/** Who does one step of a task that may have begun: the one named for it now, then who did this same kind of work in it, then who was settled at
 *  its start. A builder that only looked did another kind of work, so whoever did that doesn't build because of it. `given` and `workers` are
 *  what older versions kept. */
export function whoDoes({ by, reads, flowing, who, reader, did = [], does = {}, given = [], workers = [] }) {
  did = did.map((s) => (s.stands ? { ...s, worker: s.stands.for } : s)); // whoever stood in did so for that step only
  return (reads && flowing ? reader : who) ?? did.findLast((s) => s.role === by && (!flowing || s.reads === undefined || s.reads === reads))?.worker ?? does[by] ?? given[Number(reads)]
    ?? (flowing ? did.findLast((s) => s.reads === reads)?.worker : undefined) ?? workers[Number(reads)] ?? who;
}

/** Why a worker has no room: behind the name of the one it is said of, and alone. */
export const NO_ROOM = { full: ['whose plan is used up', 'plan used up'], limit: ['which broke off at its limit', 'broke off at its limit'], out: ['which is not signed in', 'not signed in'], gone: ['which is not installed', 'not installed'], away: ['which is not here any more', 'not here any more'],
  same: ['which did the work that is read here'], push: ['', 'may not push, and this place may'], role: ['', 'does not do this kind of step'] };
/** Who did a step, and for whom: "claude-work for claude, whose plan is used up". */
export const doneBy = (s) => (s.stands ? `${s.worker} for ${s.stands.for}, ${NO_ROOM[s.stands.why]?.[0] || 'which had no room'}` : s.worker);
/** Two names can stand for one account: a preset of it, or a second folder with the same sign-in. */
export const sameAccount = (a, b) => a.account === b.account || (!!a.sign && a.sign === b.sign);
/** Who stands in, of those that are allowed: one with room. Whoever only reads is first another AI than `by`, who changed the files last, then at least
 *  another account. Among equals it is the one with the most room, and one that does not say how much comes last. */
export function standIn(all, { reads, by } = {}) {
  const near = (c) => (!reads || !by || c.agent !== by.agent ? 0 : sameAccount(c, by) ? 2 : 1);
  return all.filter((c) => !c.why).sort((a, b) => near(a) - near(b) || (b.left ?? -1) - (a.left ?? -1))[0];
}

/** Keeps a choice. Without a worker the role is open again. */
export const choose = (folder, role, worker) => keep('roles', { folder: topOf(folder), role, worker: worker ?? null });
