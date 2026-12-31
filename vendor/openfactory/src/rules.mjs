// What the rules of a factory refuse, and who holds that: the script in the project before it happens, for an AI with hooks, and OpenFactory after a
// step. How an AI is told about the script stands in agents/<id>.md, under "holds".
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { HOMES, isFactory } from './factory.mjs';
import { inWords, refusedFile, rulesFrom, VERSION } from './hold.mjs';
import { clean } from './keys.mjs';
import { git, place, readInside } from './read.mjs';

export const SCRIPT = 'hold.mjs';
const homeOf = (root) => HOMES.find((h) => isFactory(readInside(root, `${h}/factory.json`)));
const list = (root, dir) => { try { return place(root, dir) === 'inside' ? fs.readdirSync(path.join(root, dir)).sort() : []; } catch { return []; } };
/** The folder of a factory and those of its departments. */
export const partsOf = (root, home) => (home ? [home, ...list(root, `${home}/departments`).map((d) => `${home}/departments/${d}`)] : []);
/** The rules of the project that refuse something, those of its departments too. */
export function rulesOf(root, home = homeOf(root)) {
  return rulesFrom(partsOf(root, home).flatMap((p) => list(root, `${p}/extensions`).filter((f) => f.endsWith('.md')).map((f) => `${p}/extensions/${f}`)), (f) => readInside(root, f));
}
/** The rules that hold for a step: those of the project in the `folder` of the repo it was started from, and of each one above it, up to the top. */
export function rulesFor(top, folder = '') {
  const names = folder.split('/').filter(Boolean);
  return [...names, ''].map((_, i) => names.slice(0, names.length - i).map((n) => `${n}/`).join('')).map((from) => ({ from, rules: rulesOf(path.join(top, from)) })).filter((x) => x.rules.length);
}
/** What a step changed and its role may not change: `why` in words, and its `files`, or null. `held` is from rulesFor. `changed` gives the files from the top,
 *  `undone` says whether one of them was only taken back, and `left` gives those that should have been. Null from them means that Git can't say. */
export function refusedAmong(held, role, { changed, undone, left }) {
  if (!held.some(({ rules }) => rules.some((r) => r.lines.some((l) => l.kind === 'edit' && (!l.roles.length || l.roles.includes(role)))))) return null;
  const [its, old] = [changed(), left()];
  if (!its || !old) return { why: 'Git could not compare the files, so nobody knows whether the rules were kept' };
  const among = (files) => files.flatMap((file) => held.map(({ from, rules }) => ({ from, ...(file.startsWith(from) ? refusedFile(rules, [file.slice(from.length)], role) : {}), file })).find((x) => x.rule) ?? []);
  const own = among(its).filter((x) => !undone(x.file));
  const no = own.length ? own : among(old);
  return no.length ? { files: own.map((x) => x.file), why: clean(`${own.length ? 'changed' : 'did not take back'} ${no[0].file}${no.length > 1 ? ` and ${no.length - 1} more` : ''}, which the rule "${no[0].rule.name}" (${no[0].from}${no[0].rule.file}) refuses: ${no[0].rule.why}`).replace(/[.\s]+$/, '') } : null;
}

const unix = (t) => t.replace(/\r\n/g, '\n');
const hash = (t) => createHash('sha256').update(t).digest('hex').slice(0, 12);
/** The script as it goes into a project. Its first line tells whether somebody changed it there. */
export const script = () => { const text = unix(fs.readFileSync(fileURLToPath(new URL(SCRIPT, import.meta.url)), 'utf8')); return `// From "openfactory rules --write", version ${VERSION}, ${hash(text)}. The same command renews it, unless somebody changes it here.\n${text}`; };
/** How the script in a project stands to ours: `ok`, `older`, `newer`, or `changed` by hand. */
export function scriptIs(text) {
  const [, n, its, rest] = /^\/\/ From "openfactory rules --write", version (\d+), (\w{12})\..*\n([^]*)$/.exec(unix(text)) ?? [];
  return !n || hash(rest) !== its ? 'changed' : unix(text) === script() ? 'ok' : Number(n) > VERSION ? 'newer' : 'older';
}

const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const at = (v, keys) => keys.reduce((o, k) => (object(o) && Object.hasOwn(o, k) ? o[k] : undefined), v);
const filled = (v, words) => JSON.parse(JSON.stringify(v).replace(/\{(\w+)\}/g, (all, k) => (k in words ? JSON.stringify(words[k]).slice(1, -1) : all)));
/** Whether a text names the script, as the settings of an AI do. */
export const namesIt = (text, home) => (text ?? '').split(`${home}/${SCRIPT}`).slice(0, -1).some((before) => !/[\w.-]$/.test(before));
/** Whether an AI is told about the script, by the text of its settings: `yes`, `no`, `off` when its hooks are switched off, or `fault`. */
export function wired({ holds }, home, text) {
  let all = {};
  try { if (text.trim()) all = JSON.parse(text); } catch { return 'fault'; }
  const its = at(all, holds.at);
  const ours = Array.isArray(its) && its.some((e) => namesIt(JSON.stringify(e), home) && [undefined, '', '*', holds.entry.matcher].includes(e.matcher));
  return holds.off && at(all, holds.off.at) === holds.off.is ? 'off' : ours ? 'yes' : 'no';
}

// Where the value under these keys stands in a text of JSON, or the last of them that is there: { deep, from, to }.
function spanOf(text, keys) {
  const t = [...text.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s{}[\]:,"]+/g)];
  let found = { deep: -1 };
  const value = (first, deep) => {
    let k = first + 1;
    const open = t[first][0];
    if (open === '{' || open === '[') {
      while (!'}]'.includes(t[k][0])) k = t[k][0] === ',' ? k + 1 : open === '[' ? value(k, -1) : value(k + 2, deep >= 0 && JSON.parse(t[k][0]) === keys[deep] ? deep + 1 : -1);
      k += 1;
    }
    if (deep >= found.deep && deep >= 0) found = { deep, from: t[first].index, to: t[k - 1].index + t[k - 1][0].length };
    return k;
  };
  value(0, 0);
  return found;
}
// Adds one entry to a list in a text of JSON and leaves every other sign as it is. Null when that can't be done without a doubt.
function added(text, keys, entry) {
  const want = JSON.parse(text);
  let into = want;
  for (const [i, k] of keys.entries()) { if (!object(into)) return null; into = Object.hasOwn(into, k) ? into[k] : (into[k] = i === keys.length - 1 ? [] : {}); }
  if (!Array.isArray(into)) return null;
  into.push(entry);
  const { deep, from, to } = spanOf(text, keys);
  const [key, ...rest] = keys.slice(deep);
  const inner = text.slice(from + 1, to - 1).trimEnd();
  const base = /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', from) + 1))[0];
  const unit = /^([ \t]+)\S/m.exec(text)?.[1] ?? '  ';
  const piece = key === undefined ? JSON.stringify(entry, null, unit) : `${JSON.stringify(key)}: ${JSON.stringify(rest.reduceRight((v, k) => ({ [k]: v }), [entry]), null, unit)}`;
  const out = `${text.slice(0, from + 1)}${inner}${inner ? ',' : ''}\n${piece.replace(/^/gm, base + unit)}\n${base}${text.slice(to - 1)}`;
  const same = /\r\n/.test(text) ? out.replace(/\r?\n/g, '\r\n') : out;
  return isDeepStrictEqual(JSON.parse(same), want) ? same : null;
}

// The folder of the repo this project sits in, or '' at its top.
const under = (root) => git(root, ['rev-parse', '--show-prefix']).stdout.trim();
/** What `--write` would do here: each file with its text `before`, or null where there is none, and `after`, or why it is left alone. */
export function planRules(root, home, agents) {
  const said = (file) => (place(root, file) === 'missing' ? null : place(root, file) === 'inside' && fs.statSync(path.join(root, file)).isFile() ? fs.readFileSync(path.join(root, file), 'utf8') : undefined);
  const [file, now] = [`${home}/${SCRIPT}`, said(`${home}/${SCRIPT}`)];
  const is = now === null ? 'gone' : now === undefined ? 'changed' : scriptIs(now);
  const plan = is === 'gone' || is === 'older' ? [{ file, before: now, after: script() }] : is === 'changed' ? [{ file, left: 'somebody changed it here, or it is another file. Without it, the same command makes ours' }] : [];
  const from = under(root);
  for (const a of agents.filter((x) => x.holds)) {
    const entry = filled(a.holds.entry, { script: file, from });
    const before = said(a.holds.file);
    const how = before === undefined ? 'out' : wired(a, home, before ?? '');
    if (how === 'yes') continue;
    let after = null;
    try { if (how === 'no') after = added(before?.trim() ? before : `${JSON.stringify(a.holds.first ?? {}, null, 2)}\n`, a.holds.at, entry); } catch { /* left alone below */ }
    plan.push(after ? { file: a.holds.file, before, after } : { file: a.holds.file, left: { out: 'it is no file inside the project', fault: `it isn't valid JSON, so ${a.name} can't use it either. Repair it, then run this again`, off: `it switches the hooks of ${a.name} off` }[how] ?? `"${a.holds.at.join('.')}" is no list there. Add this to it by hand: ${JSON.stringify(entry)}` });
  }
  return plan;
}
/** The lines that differ between two texts, as a person reads a change. */
export function toChange(before, after) {
  const [a, b] = [before, after].map((t) => unix(t).split('\n'));
  let [first, last] = [0, 0];
  while (first < a.length && a[first] === b[first]) first += 1;
  while (last < a.length - first && last < b.length - first && a.at(-1 - last) === b.at(-1 - last)) last += 1;
  return [...a.slice(first, a.length - last).map((l) => `  - ${l}`), ...b.slice(first, b.length - last).map((l) => `  + ${l}`)].join('\n');
}

/** Every rule with what it refuses, and for each AI what holds it. `agents` are those in use here, `others` names of workers that are none we know. */
export function toRules(root, home, agents, others, on = process.platform) {
  const rules = rulesOf(root, home);
  const [kinds, there] = [['command', 'edit', 'decides'].filter((k) => rules.some((r) => r.lines.some((l) => l.kind === k))), place(root, `${home}/${SCRIPT}`) === 'inside'];
  const deep = under(root) !== ''; // a step works at the top of the repo, where an AI doesn't see the settings of a folder below
  const AFTER = `found after a step that OpenFactory starts${deep ? ' from this folder' : ''}, else not held`;
  const holder = (a) => {
    const is = !a.holds ? 'none' : wired(a, home, readInside(root, a.holds.file));
    const untried = on === 'win32' && a.holds?.windows === false;
    const before = is === 'yes' && there && !untried;
    const no = `not held${is === 'none' || untried ? '' : is === 'off' ? `: ${a.holds.file} switches its hooks off` : is === 'fault' ? `: ${a.holds.file} isn't valid JSON` : ' yet'}`;
    const loose = before && !deep && a.holds.steps !== false && [`${home}/${SCRIPT}`, a.holds.file].find((f) => git(root, ['cat-file', '-e', `HEAD:./${f}`]).status !== 0); // a step works in a copy of the last commit
    const says = (k) => (!before ? k === 'edit' ? AFTER : no : `held before it happens${deep ? ' when it starts in this folder' : ''}${deep || loose || a.holds.steps === false ? `, but not in a step that OpenFactory starts${loose ? ` until ${loose} is committed` : ''}${k === 'edit' ? ': there it is found after it' : ''}` : k === 'edit' ? ', and looked at again after a step that OpenFactory starts' : ''}`);
    return `  ${a.name}\n${kinds.map((k) => `    ${`${k[0].toUpperCase()}${k.slice(1)}`.padEnd(8)} ${says(k)}`).join('\n')}${before && a.holds.person ? `\n    By hand: ${a.holds.person}` : ''}${untried ? '\n    Not held before it happens on Windows, since nobody could try its hook there.' : ''}`;
  };
  return { rules, text: `What the rules here refuse:\n${rules.map((r) => `\n  ${r.name} (${r.file})\n${r.lines.map((l) => `    ${inWords(l)}${l.roles.length ? `   Roles: ${l.roles.join(', ')}` : ''}`).join('\n')}`).join('\n')}\n\nWho holds that:\n\n${[...agents, ...others.map((name) => ({ name }))].map(holder).join('\n') || '  No AI is in use here.'}` };
}
