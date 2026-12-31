// Who does a piece of work, on which model, what it may do and where. The first page, a chat, a task and a role all ask here, so none of them
// has a rule of its own. A preset is a name for an account and a model, like "plan" or "quick".
import { AGENTS } from './agents.mjs';
import { isNew, keep, kept, nameHeld } from './run.mjs';

const chatOfAgent = (id) => AGENTS.find((a) => a.id === id)?.chat;
const NAME = /^[a-z0-9][a-z0-9-]{0,30}$/;

/** What the person set once for everything. */
const KNOWN = { account: 'string', model: 'string', folder: 'string', opening: 'boolean', update: 'boolean', met: 'boolean', atOnce: 'number', quiet: 'number', nudge: 'string' };
/** Settings with a few choices: after how many minutes without a sign an agent counts as quiet, and what the terminal calls the person for. */
export const CHOICES = { quiet: [3, 5, 10, 20, 0], nudge: ['off', 'needs', 'all'] };
const USUAL = { quiet: 5, nudge: 'needs' };
export const chosenOf = (set, key) => (CHOICES[key].includes(set?.[key]) ? set[key] : USUAL[key]);
export const turnedOn = (set, key) => CHOICES[key][(CHOICES[key].indexOf(chosenOf(set, key)) + 1) % CHOICES[key].length];
export function settings() {
  const all = Object.assign({}, ...kept('settings'));
  return Object.fromEntries(Object.entries(all).filter(([k, v]) => typeof v === KNOWN[k] && v !== ''));
}
/** How many tasks of a project may be in work at once. How many agents fit depends on this computer and the plan, so it is the person's. */
export const atOnce = () => { const n = settings().atOnce; return Number.isInteger(n) && n > 0 && n < 1000 ? n : 3; };
/** Whether a start without anything named shows the page that connects their AI: only in a home that began with it, until it was gone past. */
export const greets = ({ view, dirs = [] } = {}) => !view && !dirs.length && isNew() && !settings().met;
/** Keeps one setting. Null puts it back to how it is without one. */
export const set = (key, value) => keep('settings', { [key]: value });

/** The presets, by name. */
export function presets() {
  const by = new Map();
  for (const p of kept('presets')) if (NAME.test(p.name ?? '')) { by.delete(p.name); if (typeof p.account === 'string') by.set(p.name, { name: p.name, account: p.account, model: typeof p.model === 'string' && !p.model.startsWith('-') ? p.model : '' }); }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export function keepPreset({ name, account, model = '' }, { taken = [], was } = {}) {
  const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  if (!id) throw new Error('It needs a name with letters or digits');
  if (AGENTS.some((a) => a.id === id)) throw new Error(`${id} is the name of an agent itself`);
  if (taken.includes(id) || nameHeld(id).open) throw new Error(`An account is called ${id} already`);
  if (id !== was && presets().some((p) => p.name === id)) throw new Error(`There is a preset called ${id} already`);
  if (model.startsWith('-')) throw new Error('A model has a name, not an option');
  keep('presets', { name: id, account, model });
  if (was && was !== id) dropPreset(was); // the new one first, so nothing that breaks in between loses it
  return id;
}
export const dropPreset = (name) => keep('presets', { name, account: null });
/** The preset of that name with its account. One whose account is gone says so, and nothing takes its place. */
export function presetFor(name, accounts, all = presets()) {
  const p = all.find((x) => x.name === name);
  if (!p) throw new Error(`There is no preset called ${name}${all.length ? `. You have: ${all.map((x) => x.name).join(', ')}` : ' yet. Make one under Settings'}`);
  const account = accounts.find((a) => a.name === p.account);
  if (!account || account.state === 'gone') throw new Error(`The preset ${name} works with ${p.account}, and that account is not here any more`);
  return { ...p, of: account };
}
/** The workers with the presets among them, so work can be given to one by its name. `of` is the account behind it. */
export const withPresets = (workers) => [...workers, ...presets().flatMap((p) => {
  const w = workers.find((x) => x.name === p.account);
  const flag = chatOfAgent(w?.agent)?.model;
  if (!w || workers.some((x) => x.name === p.name) || (p.model && !flag)) return [];
  const on = (r) => (r ? Object.fromEntries(Object.entries(r).map(([k, args]) => [k, [...args, ...(p.model ? [flag, p.model] : [])]])) : r);
  const { events, resume, ...ways } = w.run;
  return [{ ...w, name: p.name, of: w.name, model: p.model, run: { ...on(ways), ...(events ? { events } : {}), ...(resume ? { resume: on(resume) } : {}) } }];
})];

/** What an agent may do in here, in the words every card uses. Only one with `allow` can ask on this screen. `says` is for one that works by itself without anything checking what it does. */
export function mayWords(id, alone) {
  const how = chatOfAgent(id)?.ask;
  return !how ? '' : alone && how.alone ? how.alone.says ?? 'works by itself' : how.allow ? 'asks first' : how.first.includes('--sandbox') ? "in its sandbox, can't ask" : "by its own rules, can't ask";
}
/** What holds for the next message of a chat: the model and the rights last used with this account, until the person says otherwise. An empty
 *  model is the account's own choice again. */
export function goesOn(chat, account, { model, allow = [], alone } = {}) {
  const how = chatOfAgent(account?.agent)?.ask;
  const mine = (chat?.turns ?? []).filter((t) => t.account === account?.name);
  const use = model ?? mine.at(-1)?.model ?? '';
  if (use.startsWith('-')) throw new Error('A model has a name, not an option');
  return { model: use, allow: how?.allow ? [...new Set([...mine.flatMap((t) => t.allow ?? []), ...allow])] : [], alone: !!how?.alone && (alone ?? mine.at(-1)?.alone ?? false) };
}
/** Who a new chat goes to: what was chosen for it now, then what is set, then the first account with room. `free` says who has room. */
export function startsWith(chosen, accounts, { set: base = settings(), free = () => true } = {}) {
  const at = (n) => accounts.find((a) => a.name === n);
  const account = at(chosen.account) ?? (chosen.account ? undefined : at(base.account) ?? accounts.find((a) => free(a) && !['out', 'unknown'].includes(a.state)) ?? accounts.find(free) ?? accounts[0]);
  return { account, model: chosen.model ?? (account && account.name === base.account ? base.model : undefined) ?? '', preset: chosen.preset };
}
