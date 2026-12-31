// The building blocks a setup starts with. `setup` and `new` put them in place, so they are there whatever the agent does next.
// The only part that writes in a project. It makes files that are not there yet, and never replaces or deletes one. One thing changes a file that is
// there: `openfactory rules --write`, which the person typed, adds its line to the settings of an AI and renews its own script.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clean } from './keys.mjs';
import { git, place, readInside } from './read.mjs';
import { AGENTS } from './agents.mjs';
import { HOMES, isFactory, readFactory, roleFile } from './factory.mjs';
import { pagesFor } from './teams.mjs';
import { DEFAULT, FACTORIES, FACTORY, PAGES } from './standard.mjs';

const template = (name, values) => fs.readFileSync(FACTORY + name, 'utf8').replace(/\r\n/g, '\n').replace(/\{\{(\w+)\}\}/g, (_, k) => values[k]);

const IGNORE = ['.env', '.env.*', '!.env.example', 'node_modules/', '.venv/', '__pycache__/', 'coverage/', '*.log', '.DS_Store'];

// Something is there under this name, a link that leads nowhere included.
const there = (dir, f) => { try { fs.lstatSync(path.join(dir, f)); return true; } catch { return false; } };

// The steps that install and test a fresh copy, or null where that takes more than the files at the top can tell.
function steps(has, command, pyproject) {
  const use = (name, key, value) => `      - uses: actions/setup-${name}@v6\n        with:\n          ${key}: ${value}\n`;
  const run = (...lines) => lines.map((l) => `      - run: ${l}\n`).join('');
  if (command === 'npm test') return use('node', 'node-version', 22) + run(has('package-lock.json') ? 'npm ci' : 'npm install', command);
  if (command === 'pnpm test') return use('node', 'node-version', 22) + run('corepack enable', 'pnpm install --frozen-lockfile', command);
  if (command === 'go test ./...' && has('go.mod')) return use('go', 'go-version-file', 'go.mod') + run(command);
  if (command === 'cargo test' && has('Cargo.toml')) return run(command);
  if (/^(pytest|python3 )/.test(command ?? '') && !['uv.lock', 'poetry.lock', 'pdm.lock', 'Pipfile', 'setup.py', 'setup.cfg'].some(has) && !/dependencies/.test(pyproject)) {
    const install = [has('requirements.txt') && 'pip install -r requirements.txt', command === 'pytest' && 'pip install pytest'].filter(Boolean);
    return use('python', 'python-version', "'3.x'") + run(...install, command);
  }
  return null;
}

// What is missing and can be made as a new file. Instructions that are there stay the only ones, those of the repo around this folder
// too: its agent repairs them.
// With a `team`, that one stands there instead of ours.
export function plan(dir, facts, run, team = null) {
  const has = (f) => there(dir, f);
  const stub = /no test specified/.test(readInside(dir, 'package.json'));
  const command = stub ? null : facts.tests.command;
  const top = git(dir, ['rev-parse', '--show-prefix']);
  const above = (top.stdout ?? '').trim().split('/').filter(Boolean).map((_, i) => '../'.repeat(i + 1));
  const guided = facts.instructions.files.length > 0 || above.some((up) => has(`${up}AGENTS.md`) || has(`${up}CLAUDE.md`));
  const name = clean(path.basename(fs.realpathSync.native(dir))).replace(/[^\p{L}\p{N} ._-]/gu, '') || 'This project';
  const mine = facts.factory?.home; // a factory that is there stays as the team made it
  const over = above.flatMap((up) => HOMES.map((h) => `${up}${h}`)).find((h) => isFactory(readInside(path.join(dir, path.dirname(h)), `${path.basename(h)}/factory.json`)));
  const home = mine ?? over ?? HOMES.find((h) => !has(h)) ?? HOMES[1];
  const values = {
    name, run, home, work: template('how-we-work.md', { home, run }),
    commands: command ? `- \`${command}\`: runs the tests` : '<The commands you ran, and what each does.>',
    check: command ? `\`${command}\` runs the tests. After every change, also start the real program, use what you changed, and see it work.` : 'After every change, start the real program, use what you changed, and see it work.',
  };
  const empty = facts.start === 'empty';
  // A project with its own guide gets a factory too, unless it has roles. Its guide says how work moves there, so it gets no workflows.
  // One further up is the team of this folder too.
  if (team && (mine || over)) throw new Error(`There is a team in ${mine ?? over}/ already, and it stays as it is. Nothing was added`);
  const pages = team ? pagesFor(team, home, run) : null;
  const part = (under, shared) => { const own = pages.filter((p) => p.file.startsWith(under)).map((p) => ({ ...p, file: p.file.slice(under.length) })).filter((p) => p.file.endsWith('.md') && !p.file.startsWith('departments/')); return readFactory(own.map((p) => p.file), (f) => pages.find((p) => p.file === `${under}${f}`).text, shared); };
  const its = pages && part('');
  const parts = !pages ? [] : [...new Set(pages.map((p) => /^departments\/[^/]+/.exec(p.file)?.[0]).filter(Boolean))].map((d) => ({ home: `${home}/${d}`, held: [], roles: part(`${d}/`, its.extensions).roles }));
  const roles = !mine && !over && (pages || !guided || (facts.instructions.files.length > 0 && !facts.instructions.subagents.length && !has('docs/roles.md')));
  const page = (f) => ({ file: `${home}/${f}`, text: template(f, values), why: [...DEFAULT.roles.values(), ...DEFAULT.workTypes.values(), ...DEFAULT.extensions.values()].find((x) => x.file === f).does });
  const teams = mine ? [facts.factory, ...(facts.departments ?? [])].map((t) => ({ home: t.home, held: t.roles, roles: readFactory(t.files, (f) => readInside(dir, `${t.home}/${f}`)).roles })) : [{ home, held: [], roles: (its ?? DEFAULT).roles }, ...parts];
  const holders = AGENTS.filter((a) => a.roleFile && (!mine || facts.agents.includes(a.id)));
  const files = [
    ...(guided ? [] : [{ file: 'AGENTS.md', text: template(empty ? 'new.md' : 'code.md', values), why: 'how agents work here, for every agent' },
      { file: 'CLAUDE.md', text: '@AGENTS.md\n', why: 'Claude Code reads the same file' }]),
    ...(pages ? pages.map((p) => ({ file: `${home}/${p.file}`, text: p.text, why: [...its.roles.values(), ...its.workTypes.values(), ...its.extensions.values()].find((x) => x.file === p.file)?.does ?? 'of your saved team' })) : roles ? [{ file: `${home}/factory.json`, text: `${JSON.stringify({ openfactory: 1, name: DEFAULT.name, title: DEFAULT.title }, null, 2)}\n`, why: 'the team and how work moves: change it as you like' },
      ...PAGES.filter((f) => !guided || !f.startsWith('workflows/')).map(page)] : []),
    ...((guided || above.length) && !(pages && team.limits) ? [] : [{ file: '.openfactory.json', text: pages && team.limits ? `${JSON.stringify(team.limits, null, 2)}\n` : template('limits.json', values), why: pages && team.limits ? 'the limits of your saved team' : 'the first limits, counted from Git: change them to what you expect' }]),
    ...(roles || mine ? holders.flatMap((a) => teams.flatMap((t) => [...t.roles.values()].filter((r) => !t.held.find((x) => x.id === r.id)?.held.includes(a.id)).map((r) => roleFile(a, r, t.home)))) : []),
    { file: '.gitignore', text: `${[...IGNORE, ...(empty ? ['dist/', 'build/'] : [])].join('\n')}\n`, why: 'keeps secrets and installed packages out of Git' },
  ];
  const elsewhere = /gitlab|bitbucket|dev\.azure/.test(git(dir, ['remote', '-v']).stdout ?? '');
  const ci = !facts.ci.files && !elsewhere && top.status === 0 && !top.stdout.trim() && steps(has, command, readInside(dir, 'pyproject.toml'));
  if (ci) files.push({ file: '.github/workflows/check.yml', why: 'runs the tests on every change, from a fresh copy',
    text: `name: Check\non: [push, pull_request]\npermissions:\n  contents: read\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v6\n${ci}` });
  return files.filter((f) => !has(f.file) && f.file.split('/').every((_, i, all) => !i || !has(all.slice(0, i).join('/')) || place(dir, all.slice(0, i).join('/')) === 'inside'));
}

/** The factories that come along and can stand next to the main one, as a department. */
export const extras = () => fs.readdirSync(FACTORIES).filter((n) => FACTORY !== path.join(FACTORIES, n, '/')).sort();

// The pages of one more department, and the files its roles need in the agents this project uses.
export function planDepartment(facts, name) {
  const from = path.join(FACTORIES, name);
  const home = `${facts.factory.home}/departments/${name}`;
  // What the main team has under the same name holds here too, so ours would only stand in its way.
  const shared = new Map((facts.factory.extensions ?? []).map((x) => [x.id, x]));
  const pages = ['factory.json', ...['roles', 'workflows', 'extensions'].flatMap((k) => { try { return fs.readdirSync(path.join(from, k)).sort().map((f) => `${k}/${f}`).filter((f) => k !== 'extensions' || !shared.has(path.basename(f, '.md'))); } catch { return []; } })];
  const text = (f) => fs.readFileSync(path.join(from, f), 'utf8').replace(/\r\n/g, '\n');
  const own = readFactory(pages.filter((f) => f !== 'factory.json'), text, shared);
  const does = new Map([...own.roles.values(), ...own.workTypes.values(), ...own.extensions.values()].map((x) => [x.file, x.does]));
  const files = [...pages.map((f) => ({ file: `${home}/${f}`, text: text(f), why: does.get(f) ?? 'the department: its name and what it is held to' })),
    ...AGENTS.filter((a) => a.roleFile && facts.agents.includes(a.id)).flatMap((a) => [...own.roles.values()].map((r) => roleFile(a, r, home)))];
  return { files, problem: own.problems[0] };
}

// 'wx' makes a new file or fails: it can't replace one, and it follows no link at the end of the path.
function make(file, text) {
  const fd = fs.openSync(file, 'wx');
  try { fs.writeSync(fd, text); } finally { fs.closeSync(fd); }
}

/** Changes a file that is there, and only while it still says what the person was shown. */
export function change(dir, file, before, after) {
  if (place(dir, file) !== 'inside') throw new Error('it leads out of the project');
  const fd = fs.openSync(path.join(dir, file), 'r+');
  try {
    if (fs.readFileSync(fd, 'utf8') !== before) throw new Error('it was changed a moment ago');
    const bytes = Buffer.from(after);
    for (let done = 0; done < bytes.length;) done += fs.writeSync(fd, bytes, done, bytes.length - done, done);
    fs.ftruncateSync(fd, bytes.length);
  } finally { fs.closeSync(fd); }
}

export const tooWide = (dir) => { const at = fs.realpathSync.native(dir); return at === fs.realpathSync.native(os.homedir()) || at === path.parse(at).root; };
/** The folder of a project a person named, made when only its own name is new. */
export function projectFolder(at) {
  if (!fs.existsSync(at)) {
    if (!fs.existsSync(path.dirname(at))) throw new Error(`There is no folder ${path.dirname(at)} to make it in`);
    fs.mkdirSync(at);
  }
  if (!fs.statSync(at).isDirectory()) throw new Error(`${at} is not a folder`);
  if (tooWide(at)) throw new Error('This is your home folder or the whole disk. Name the folder of one project');
  return fs.realpathSync.native(at);
}

// Writes what it can and says what it could not: a sandbox that refuses one file must not cost the others.
export function put(dir, files) {
  const done = [];
  const refused = [];
  for (const f of files) {
    try {
      const parts = path.dirname(f.file).split('/').filter((p) => p !== '.');
      parts.forEach((_, i) => {
        const folder = parts.slice(0, i + 1).join('/');
        if (place(dir, folder) === 'missing') fs.mkdirSync(path.join(dir, folder));
        if (place(dir, folder) !== 'inside') throw new Error('it leads out of the project');
      });
      make(path.join(dir, f.file), f.text);
      done.push(f);
    } catch (e) { refused.push({ ...f, error: clean(e.code ?? e.message) }); }
  }
  return { done, refused };
}

// The first result, kept outside the project, for the comparison at the end.
export function keep(result) {
  try {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'openfactory-')), 'before.json');
    make(file, JSON.stringify(result));
    return file;
  } catch { return null; }
}
