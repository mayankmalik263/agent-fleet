// A whole team, kept to be used again: its roles, workflows, extensions and departments, and the limits you watch. `save` keeps it in the person's
// home folder, `setup --from` puts it into another project. What belongs to one project only, like its commands and its answers, stays behind.
import fs from 'node:fs';
import path from 'node:path';
import { clean } from './keys.mjs';
import { HOMES } from './factory.mjs';
import { place } from './read.mjs';
import { home, keepNew } from './run.mjs';

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FILE = /^(departments\/[\w-]+\/)?(factory\.json|(roles|workflows|extensions)\/[^./\\\x00-\x1f:*?"<>|][^/\\\x00-\x1f:*?"<>|]*\.md)$|^departments\/[\w-]+\/\.openfactory\.json$/;
const MOST = 2_000_000;
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
// A key, or a sign that steers a terminal, in a text that goes to other projects.
const MARK = /\[(key )?hidden\]/g;
// Without the marks that stand there already, so none can stand in front of a real one.
const unfit = (text) => /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text) || text.split('\n').some((l) => clean(l.replace(MARK, '')).search(MARK) >= 0);
const at = (...p) => path.join(home(), 'teams', ...p);
const versions = (name) => { try { return fs.readdirSync(at(name)).filter((d) => /^\d+$/.test(d) && fs.existsSync(at(name, d, 'team.json'))).sort(); } catch { return []; } };

// The settings of a team without what is about one project: what was answered for it, and where its big pieces of work stand.
function settings(dir, file) {
  if (place(dir, file) === 'missing') return null;
  const all = json(whole(dir, file));
  if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error(`${file} can't be read as JSON, so nothing was taken`);
  const { answers, goals, ...rest } = all;
  if (unfit(JSON.stringify(rest, null, 1))) throw new Error(`${file} holds what looks like a key. Take it out first: a team goes to other projects`);
  return Object.keys(rest).length ? rest : null;
}
// Not cut anywhere, as the audit does with long lines.
function whole(dir, file) {
  const real = path.join(dir, file);
  if (place(dir, file) !== 'inside' || !fs.statSync(real).isFile() || fs.statSync(real).size > MOST) throw new Error(`${file} can't be read, so nothing was taken`);
  return fs.readFileSync(real, 'utf8').replace(/^\uFEFF/, '');
}
function under(dir, at, deep = 0) {
  if (deep > 6 || place(dir, at) !== 'inside') return [at];
  return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? under(dir, `${at}/${f.name}`, deep + 1) : f.name === '.DS_Store' ? [] : [`${at}/${f.name}`]));
}

/** The team of a project as it can be used elsewhere, and in `left` the files next to it that don't go along. `r` is what the audit says of it. */
export function teamIn(dir, r) {
  const main = r.facts.factory;
  if (!main) throw new Error('This project has no factory/ yet, so there is no team to take');
  const known = new Set((r.departments ?? []).map((d) => d.facts.factory?.home).filter(Boolean));
  const files = []; const left = [];
  for (const from of under(dir, main.home).sort()) {
    const file = from.slice(main.home.length + 1);
    const part = /^departments\/[^/]+/.exec(file)?.[0];
    if (!FILE.test(file) || (part && !known.has(`${main.home}/${part}`))) { left.push(from); continue; }
    if (file.endsWith('.openfactory.json')) { const own = settings(dir, from); if (own) files.push({ file, text: `${JSON.stringify(own, null, 2)}\n` }); continue; }
    const text = whole(dir, from);
    if (unfit(text)) throw new Error(`${from} holds what looks like a key, or a sign that can't be shown. Take it out first: a team goes to other projects`);
    files.push({ file, text });
  }
  return { team: { version: 1, home: main.home, files, limits: settings(dir, '.openfactory.json') }, left };
}

/** Keeps a team under a name. An earlier one under it stays on the disk, and the newest counts. */
export function save(name, team, now = Date.now()) {
  if (!NAME.test(name)) throw new Error(`Not a name for a team: ${clean(name)}. Use small letters, numbers and -`);
  const was = versions(name).at(-1);
  keepNew(at(name, String(Math.max(now, Number(was ?? 0) + 1))), 'team.json', `${JSON.stringify(team, null, 2)}\n`);
  return !!was;
}
export function saved() { let all = []; try { all = fs.readdirSync(at()); } catch { /* none yet */ } return all.filter((n) => NAME.test(n) && versions(n).length).sort(); }
/** A saved team, or null when none has this name. */
export function teamOf(name) {
  const last = NAME.test(name) ? versions(name).at(-1) : undefined;
  if (!last) return null;
  const t = json(fs.readFileSync(at(name, last, 'team.json'), 'utf8'));
  const plain = t?.limits === null || (typeof t?.limits === 'object' && !Array.isArray(t.limits));
  if (t?.version !== 1 || !HOMES.includes(t.home) || !plain || !Array.isArray(t.files) || !t.files.some((f) => f?.file === 'factory.json') || !t.files.every((f) => FILE.test(f?.file) && typeof f.text === 'string')) throw new Error(`The saved team ${name} can't be read. Save it again`);
  return t;
}
/** Its pages for another project: they name the folder the team stands in there, and this version of ours. */
export const pagesFor = (team, to, run) => team.files.map((f) => ({ ...f, text: f.text.replace(/(?:@agentlylabs\/openfactory@|github:AgentlyLabs\/openfactory#v)\d+\.\d+\.\d+/g, run.replace(/^npx --yes /, ''))
  .replace(new RegExp(`(^|[^\\w./-]|(?<![\\w.])\\./)${team.home.replace('.', '\\.')}/`, 'gm'), (_, before) => `${before}${to}/`) }));
