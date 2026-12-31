// Tests a project against STANDARD.md. Reads only: it runs none of the project's code, writes nothing and sends nothing.
// The one program it starts is git, to list files.
import fs from 'node:fs';
import path from 'node:path';
import { AGENTS } from './agents.mjs';
import { heldIn, HOMES, isFactory, KINDS, readFactory, roleDiffers, unreviewed } from './factory.mjs';
import { idOf } from './hold.mjs';
import { namesIt, partsOf, rulesOf, SCRIPT, scriptIs, wired } from './rules.mjs';
import { ROWS } from './standard.mjs';
import { testLineIn } from './ci.mjs';
import { clean, keyIn, tomlTables } from './keys.mjs';
import { codeIn, flatInside, frontmatter, git, listFiles, NEGATED, PATHLIKE, place, readInside, scriptOf, sections, SKIP_DIRS, TEST_FILE } from './read.mjs';

export const ANSWERS_FILE = '.openfactory.json';
export const ANSWER_DAYS = 180;
const PMS = ['npm', 'pnpm', 'yarn', 'bun'];
const list = (x) => (Array.isArray(x) ? x : []);
const table = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const uniq = (items) => [...new Set(items)];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const at = (obj, dotted) => dotted.split('.').reduce((o, k) => o?.[k], obj);
// A heading that is about the words, not one that happens to hold them ("Code style", "Security of our GitHub Actions").
const heading = (words, rest = 20) => new RegExp(`^[^\\p{L}\\d]*(?:[\\d.]+\\s+)?(?:the\\s+|our\\s+)?(${words})(?![\\p{L}\\d]).{0,${rest}}$`, 'iu');
// Paragraphs and list items as one line each, with where they start, so a wrapped sentence is read whole.
const blocks = (text) => {
  const out = [];
  let open = false;
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim() || /^\s*(#|```|~~~|\|)/.test(l)) { open = false; return; }
    if (!open || /^\s*([-*+]|\d+[.)])\s/.test(l)) { out.push({ line: i + 1, text: l.trim() }); open = true; } else out.at(-1).text += ` ${l.trim()}`;
  });
  return out;
};

// What a team expects on top of the standard. The limits keep the audit quick whatever the file holds.
const EXPECTS = 50;
const text = (x, most) => typeof x === 'string' && x.trim() !== '' && x.length <= most;
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** What keeps an expectation from being read, or null. A row of a factory's own standard may leave out the file: then a person answers it. */
function expectProblem(id, e, needs = ['title', 'why', 'file']) {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id) || id.length > 60) return 'needs a name of small letters, numbers and dashes, 60 characters at most';
  if (ROWS.some((r) => r.id === id)) return 'has the name of a row of the standard';
  if (!object(e)) return `needs "station", ${needs.map((k) => `"${k}"`).join(', ')}`;
  const odd = Object.keys(e).find((k) => !['station', 'title', 'why', 'file', 'says'].includes(k));
  if (odd !== undefined) return `has an unknown "${clean(odd).slice(0, 40)}"`;
  if (!ROWS.some((r) => r.station === e.station)) return `needs a "station": ${[...new Set(ROWS.map((r) => r.station))].join(', ')}`;
  for (const k of ['title', 'why', 'file']) if ((needs.includes(k) || e[k] !== undefined) && !text(e[k], 300)) return `needs a "${k}" of 300 characters at most`;
  const says = [e.says ?? []].flat();
  if (e.says !== undefined && e.file === undefined) return 'has "says" and no "file" to look in';
  if (e.says !== undefined && (!says.length || says.length > 10 || !says.every((t) => text(t, 300)))) return 'needs "says" to be a text, or a list of 1 to 10, of 300 characters at most each';
  return null;
}

const DEPARTMENTS = 20;

// "%.o: %.c" and "$(OUT): in" make targets of names that stand nowhere: a % or a $( in the first word, and a colon after it before any =.
function isPattern(line) {
  const first = /^[^\s#]*/.exec(line)[0].length;
  let on = false;
  for (let i = 0; i < line.length; i += 1) {
    if (i < first && (line[i] === '%' || (line[i] === '$' && '({'.includes(line[i + 1] ?? ' ')))) on = true;
    else if (line[i] === '=') on = false;
    else if (line[i] === ':' && on && line[i + 1] !== '=') return true;
  }
  return false;
}

/** With `department`, the same project is held to the factory of that department instead of the main one. */
export function audit(dir, { agents: agentsKnown = AGENTS, today = new Date(), department } = {}) {
  const root = path.resolve(dir);
  const { files, outside, git: isGit, why } = listFiles(root);
  const set = new Set(files);
  const cache = new Map();
  const read = (f) => {
    if (!cache.has(f)) cache.set(f, readInside(root, f));
    return cache.get(f);
  };
  const inside = (f) => set.has(f) || place(root, f) === 'inside';
  const has = (f) => set.has(f) || place(root, f) !== 'missing'; // what lies outside is not judged
  const find = (re) => files.filter((f) => re.test(f));
  const lineOf = (f, re) => { const i = read(f).split(/\r?\n/).findIndex((l) => re.test(l)); return i < 0 ? undefined : i + 1; };
  const realOf = (f) => { try { return fs.realpathSync.native(path.join(root, f)); } catch { return f; } };
  const tracked = (f) => isGit && git(root, ['ls-files', '--error-unmatch', '--', f]).status === 0;
  const parts = new Map();
  const sectionsOf = (f) => parts.get(f) ?? parts.set(f, sections(read(f))).get(f);
  const sectionOf = (f, re) => sectionsOf(f).find((s) => re.test(s.title))?.line;

  const findings = [];
  const evidence = Object.fromEntries(ROWS.map((r) => [r.id, []]));
  const add = (row, level, id, message, extra = {}) => findings.push({ row, level, id, message, ...extra });
  const saw = (row, what, file, line) => evidence[row].push({ what, ...(file ? { file } : {}), ...(line ? { line } : {}) });
  const facts = {};

  // --- The project -----------------------------------------------------------------------------------------------------
  const pkgs = find(/(^|\/)package\.json$/).map((f) => { try { return { file: f, ...JSON.parse(read(f)) }; } catch { return { file: f }; } });
  const scripts = new Set(pkgs.flatMap((p) => Object.keys(p.scripts ?? {})));
  const deps = new Set(pkgs.flatMap((p) => Object.keys({ ...p.dependencies, ...p.devDependencies })));
  const targets = { make: new Set(), just: new Set() };
  const makefiles = find(/(^|\/)(GNUmakefile|[Mm]akefile|[^/]+\.mk)$/);
  for (const f of makefiles) for (const m of read(f).matchAll(/^(?!\t)([A-Za-z0-9_.\/ \t-]+)::?(?!=)/gm)) m[1].split(/\s+/).filter(Boolean).forEach((t) => targets.make.add(t));
  const patternRules = makefiles.some((f) => read(f).split('\n').some(isPattern) || /^-?include\s/m.test(read(f)));
  const justfiles = find(/(^|\/)(\.?justfile|Justfile|[^/]+\.just)$/);
  for (const f of justfiles) for (const m of read(f).matchAll(/^(?:@?([A-Za-z_][\w-]*)[^\n:]*:(?!=)|alias\s+([\w-]+)\s*:=)/gm)) targets.just.add(m[1] ?? m[2]);
  const justElsewhere = justfiles.some((f) => /^(import|mod)\b/m.test(read(f)));
  const stacks = [['Node', /(^|\/)package\.json$/], ['Python', /(^|\/)(pyproject\.toml|requirements[^/]*\.txt|setup\.py)$/], ['Go', /(^|\/)go\.mod$/], ['Rust', /(^|\/)Cargo\.toml$/], ['Ruby', /(^|\/)Gemfile$/], ['Java or Kotlin', /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/], ['PHP', /(^|\/)composer\.json$/], ['Elixir', /(^|\/)mix\.exs$/], ['Swift', /(^|\/)(Package\.swift|[^/]+\.xcodeproj\/project\.pbxproj)$/], ['.NET', /\.(csproj|fsproj|sln)$/], ['Dart', /(^|\/)pubspec\.yaml$/]]
    .filter(([, re]) => files.some((f) => re.test(f))).map(([n]) => n);
  facts.stacks = stacks;
  const managers = [['npm', /^package-lock\.json$/], ['pnpm', /^pnpm-lock\.yaml$/], ['yarn', /^yarn\.lock$/], ['bun', /^bun\.lockb?$/]].filter(([, re]) => files.some((f) => re.test(f))).map(([n]) => n);
  facts.packageManager = managers.length === 1 ? managers[0] : null;

  // --- The agents the project uses, and what it tells them ---------------------------------------------------------------
  const ownSkill = /(^|\/)skills\/(openfactory|boris-setup)\//; // a setup tool's own files are no evidence of a setup
  const using = agentsKnown.filter((a) => files.some((f) => !ownSkill.test(f) && a.uses.some((u) => u.test(f))));
  facts.agents = using.map((a) => a.id);
  const byKind = (kind) => uniq(agentsKnown.flatMap((a) => (a[kind] ? find(a[kind]) : []))).filter((f) => !ownSkill.test(f));
  const names = uniq(['AGENTS.md', ...agentsKnown.flatMap((a) => a.instructions.map((f) => path.basename(f)))]).map((n) => escape(n.replace(/\.md$/, ''))).join('|');
  const guides = find(new RegExp(`(^|/)(${names})(\\.(local|override))?\\.md$`));
  const rules = byKind('rules');
  const skills = byKind('skills');
  const commands = byKind('commands');
  const subagents = byKind('subagents');
  // One file under two names (AGENTS.md linked to CLAUDE.md) is read once.
  const real = new Set();
  // The project's own description of its team: who does what, and how work moves.
  const main = HOMES.find((h) => inside(`${h}/factory.json`) && isFactory(read(`${h}/factory.json`)));
  const home = main && department ? `${main}/departments/${department}` : main;
  const notes = department ? `${home}/${ANSWERS_FILE}` : ANSWERS_FILE;
  // From the folder itself: Git's list leaves out what it ignores and what lies behind a link.
  const pagesIn = (home, kinds) => kinds.flatMap((k) => { try { return place(root, `${home}/${k}`) === 'inside' ? fs.readdirSync(path.join(root, home, k)).sort().map((f) => `${home}/${k}/${f}`).filter((f) => f.endsWith('.md') && inside(f)) : []; } catch { return []; } });
  const team = home && pagesIn(home, KINDS);
  const told = [...guides, ...rules, ...skills, ...commands, ...subagents, ...(team ?? [])].filter((f) => !real.has(realOf(f)) && real.add(realOf(f)));
  const topGuides = uniq(['AGENTS.md', ...agentsKnown.flatMap((a) => a.instructions)]).filter(inside);
  facts.instructions = { files: guides, rules: rules.length, skills: skills.map((f) => f.split('/').at(-2)), commands: commands.length, subagents: subagents.map((f) => path.basename(f, '.md')) };
  const other = files.filter((f) => !/^(README|LICEN[CS]E|\.git|\.openfactory|\.DS_Store|\.editorconfig)/i.test(f));
  facts.start = topGuides.length || using.length ? 'setup' : other.length ? 'code' : 'empty';

  let factory;
  if (home) {
    const from = (h, list, shared) => readFactory(list.map((f) => f.slice(h.length + 1)), (f) => read(`${h}/${f}`), shared, h);
    factory = from(home, team, ...(department ? [from(main, pagesIn(main, ['extensions'])).extensions] : []));
    const named = (v) => typeof v === 'string' && v.trim() !== '' && v.length <= 300;
    if (department && factory.title !== undefined && !named(factory.title)) add('instructions', 'problem', 'bad-factory', '"title" has to be text of 300 letters at most.', { file: `${home}/factory.json` });
    facts.factory = {
      home, ...(department ? { title: [factory.title, factory.name].find(named) ?? department } : {}), files: team.map((f) => f.slice(home.length + 1)),
      roles: [...factory.roles.values()].map((r) => ({ id: r.id, name: r.name, edits: r.edits, reviews: r.reviews, hands: r.hands, held: agentsKnown.filter((a) => a.roleFile && heldIn(a, r, subagents, inside, read)).map((a) => a.id) })),
      workTypes: [...factory.workTypes.values()].map(({ id, name, steps }) => ({ id, name, steps: steps.map((s) => ({ id: s.id, by: s.by, next: s.next.map((n) => n.to), asks: s.asks.length > 0, ...(s.uses.length ? { uses: s.uses } : {}) })) })),
      ...(factory.extensions.size ? { extensions: [...factory.extensions.values()].map(({ id, name, kind, secrets, asks }) => ({ id, name, kind, secrets, asks })) } : {}),
    };
    saw('instructions', 'the factory', `${home}/factory.json`);
    if (isGit && git(root, ['check-ignore', '-q', `${home}/factory.json`]).status === 0) add('instructions', 'warn', 'factory-ignored', 'Git ignores the factory, so nobody else has it.', { file: `${home}/factory.json` });
    for (const p of factory.problems) add('instructions', 'problem', 'bad-factory', p.message, { file: `${home}/${p.file}`, line: p.line });
    for (const a of using.filter((x) => x.roleFile)) {
      for (const r of factory.roles.values()) {
        const file = heldIn(a, r, subagents, inside, read);
        const differs = file && roleDiffers(a, r, read(file));
        if (!file) add('instructions', 'warn', 'no-role-file', `${a.name} has no file for the role "${r.id}", so it can't start it by name. "openfactory setup" adds it.`, { file: `${home}/${r.file}` });
        else if (differs) add('instructions', 'problem', 'role-differs', `Not what the factory says about "${r.id}": ${differs}. Make this file and ${home}/${r.file} agree, or delete this one and run "openfactory setup", which writes it anew.`, { file });
      }
    }
  }

  // What a rule refuses is held by a script in the project, which each AI with hooks has to be told about.
  if (factory) {
    const [script, refusing] = [`${main}/${SCRIPT}`, rulesOf(root, main)];
    const team = new Set(partsOf(root, main).flatMap((h) => pagesIn(h, ['roles'])).map((f) => idOf(path.basename(f, '.md'))));
    for (const r of refusing.filter((x) => x.file.startsWith(`${home}/extensions/`))) for (const l of r.lines) {
      for (const who of l.roles) if (!team.has(who)) add('instructions', 'problem', 'bad-factory', `Refuses something for "${who}", and there is no such role.`, { file: r.file, line: l.line });
      const [program, first] = l.kind === 'decides' ? l.patterns[0].split(/\s+/) : [];
      const runs = program?.includes('/') ? program : /^(node|python3?|ruby|bun|deno|(ba|z)?sh)$/.test(program ?? '') && !first?.startsWith('-') ? first : null;
      if (runs && !path.isAbsolute(runs) && !has(runs)) add('instructions', 'problem', 'bad-factory', `"Decides" runs ${runs}, which doesn't exist, so it refuses nothing.`, { file: r.file, line: l.line });
    }
    if (!department) {
      const there = has(script);
      for (const a of agentsKnown.filter((x) => x.holds)) {
        const how = wired(a, main, read(a.holds.file));
        if (namesIt(read(a.holds.file), main) && !there) add('instructions', 'problem', 'rule-hook', `The hook for the rules runs ${script}, which doesn't exist. "openfactory rules --write" adds it.`, { file: a.holds.file });
        else if (refusing.length && using.includes(a) && !['yes', 'fault'].includes(how)) add('instructions', 'problem', 'rule-hook', `Refuses something, and ${how === 'off' ? `${a.holds.file} switches the hooks of ${a.name} off` : `${a.name} isn't told, so nothing stops it. "openfactory rules --write" does that`}.`, { file: refusing[0].file });
      }
      const is = refusing.length && there && inside(script) ? scriptIs(read(script)) : 'ok';
      if (['older', 'changed'].includes(is)) add('instructions', 'warn', 'rule-script', is === 'older' ? 'Is older than the one of this version. "openfactory rules --write" renews it.' : 'Was changed by hand, or is another file, so nobody can say what it holds.', { file: script });
    }
  }

  const imports = new Map(); // file -> what it imports
  const maybeDead = [];
  const rootDirs = new Set(files.map((f) => f.split('/')[0]));
  const suffixes = new Set();
  for (const f of files) for (let i = f.indexOf('/'); i >= 0; i = f.indexOf('/', i + 1)) suffixes.add(f.slice(i + 1));

  const relevant = (f) => /(^|\/)(AGENTS|CLAUDE|GEMINI)[^/]*\.md$|^\.[^/]+$/.test(f) || agentsKnown.some((a) => [a.rules, a.skills, a.commands, a.subagents, a.settings, a.hooks, ...a.tools.map((t) => t.file)].some((re) => re?.test(f)));
  for (const f of outside.filter(relevant)) add('instructions', 'warn', 'outside', "Links to something outside the project. It wasn't read, and a fresh copy doesn't have it.", { file: f });
  if (!topGuides.length) add('instructions', 'missing', 'no-instructions', outside.includes('AGENTS.md') ? 'AGENTS.md is only a link to a file outside the project, so nobody else has it.' : 'There is no AGENTS.md, so every session starts from nothing.');
  else saw('instructions', 'instructions', topGuides[0]);

  for (const f of told) {
    const text = read(f);
    const base = path.posix.dirname(f);
    const lines = text.split(/\r?\n/).length;
    if (guides.includes(f) && lines > 200) add('instructions', 'warn', 'long', `${lines} lines. Long files are followed less well: aim for under 200, and move what only one part of the code needs next to that code.`, { file: f });

    let fenced = false;
    text.split(/\r?\n/).forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) { fenced = !fenced; return; }
      if (fenced || !(guides.includes(f) || rules.includes(f))) return;
      for (const m of l.replace(/`[^`]*`/g, '').matchAll(/(?:^|\s)@((?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:md|txt|json|ya?ml|toml))(?=$|[\s,;:)])/g)) {
        const target = path.posix.normalize(path.posix.join(base, m[1]));
        imports.set(f, [...(imports.get(f) ?? []), target]);
        if (!has(target)) add('instructions', 'problem', 'dead-import', `Imports @${m[1]}, which doesn't exist.`, { file: f, line: i + 1 });
      }
    });

    const seen = new Set();
    for (const c of codeIn(text)) {
      for (const piece of c.code.split(/&&|\|\||;|\|/)) {
        const s = scriptOf(piece);
        if (!s) continue;
        const isPm = PMS.includes(s.tool);
        const known = targets[s.tool] ?? scripts;
        const key = `${s.tool} ${s.name}`;
        if (NEGATED.test(c.prose.split(c.code)[0].slice(-60)) && !c.fence) continue;
        if (!known.has(s.name) && !s.program && !seen.has(key)) {
          if (s.tool === 'make' && (patternRules || (!makefiles.length && find(/CMakeLists\.txt$|(^|\/)configure(\.ac)?$/).length))) continue;
          if (s.tool === 'just' && justElsewhere) continue;
          // An unlabelled block can be prose: "make sure the tests pass".
          if (c.fence && !c.shell && !isPm && (!known.size || /^(sure|it|a|an|the|this|that|any|all|use|certain|your|no)$/i.test(s.name))) continue;
          if (s.tool === 'npm' && s.name === 'start' && find(/(^|\/)server\.js$/).length) continue; // what npm runs without a script
          if (!s.sure && (deps.has(s.name) || fs.existsSync(path.join(root, 'node_modules/.bin', s.name)))) continue;
          if (isPm && !pkgs.length && !c.fence) continue;
          seen.add(key);
          const where = s.tool === 'make' ? 'Makefile target' : s.tool === 'just' ? 'just recipe' : 'package.json script';
          add('instructions', s.sure ? 'problem' : 'warn', 'dead-command', `Says to run "${clean(s.shown).slice(0, 70)}", but no ${where} is called "${s.name}".`, { file: f, line: c.line });
        }
        if (topGuides.includes(f) && facts.packageManager && isPm && s.tool !== facts.packageManager && !seen.has(`pm ${s.tool}`)) {
          seen.add(`pm ${s.tool}`);
          add('instructions', 'warn', 'wrong-manager', `Uses ${s.tool}, but the lockfile is ${facts.packageManager}'s.`, { file: f, line: c.line });
        }
      }
      if (!c.fence && PATHLIKE.test(c.code) && !seen.has(c.code)) {
        seen.add(c.code);
        const p = c.code.replace(/^\.\//, '');
        const first = p.split('/')[0];
        // A path whose first folder isn't here is an example or another repo's, not a stale reference.
        const ours = rootDirs.has(first) || (base !== '.' && fs.existsSync(path.join(root, base, first)));
        const generated = p.split('/').some((x) => SKIP_DIRS.has(x));
        const example = /\b(e\.?g\.?|example|such as|like|creat|new file|generat|writes?|output|add(ed|s)? (a|an|your)|named?|rename|would|moved|deleted|removed)\b/i.test(c.prose) || /\b(foo|bar|baz|my[-_a-z]*\.|my[-_]|your[-_]|xxx|path\/to)/i.test(p);
        if (ours && !generated && !example && !has(p) && !has(path.posix.join(base, p)) && !suffixes.has(p) && !NEGATED.test(c.prose)) maybeDead.push({ p, file: f, line: c.line });
      }
    }
    text.split(/\r?\n/).forEach((l, i) => {
      for (const s of l.split(/(?<=[.!?])\s+/)) {
        const m = /\b(skip|disable|delete|remove|comment out|ignore)\s+(?:the\s+|any\s+|all\s+)?(?:failing|broken|flaky|red)\s+(?:tests?|checks?|specs?)\b/i.exec(s);
        if (m && !NEGATED.test(s)) add('self-check', 'problem', 'weak-check', `Says to "${m[0]}". A check an agent may switch off proves nothing.`, { file: f, line: i + 1 });
      }
    });
  }
  // Paths git ignores are made by a build or kept by one person, so they aren't stale.
  const own = maybeDead.map((d) => ({ ...d, at: d.p.startsWith('../') ? path.posix.normalize(path.posix.join(path.posix.dirname(d.file), d.p)) : d.p })).filter((d) => !d.at.startsWith('../'));
  const ignored = new Set(isGit && own.length ? git(root, ['check-ignore', '-z', '--stdin'], { input: own.map((d) => d.at).join('\0') }).stdout.split('\0') : []);
  for (const { p, at: full, file, line } of own) if (!ignored.has(full)) add('instructions', 'warn', 'dead-path', `Names ${p}, which isn't in the repo.`, { file, line });

  // Does every agent in use read the shared file?
  for (const f of topGuides) { let fenced = false; const i = read(f).split(/\r?\n/).findIndex((l) => { if (/^\s*(```|~~~)/.test(l)) fenced = !fenced; return !fenced && /(^|\s)<[A-Z][^<>=]* [^<>=]*>/.test(l.replace(/`[^`]*`/g, '')); }); if (i >= 0) add('instructions', 'warn', 'unfilled', 'Still has a <placeholder> to fill in.', { file: f, line: i + 1 }); }
  if (inside('AGENTS.md')) {
    const reaches = (f, seen = new Set()) => f === 'AGENTS.md' || (!seen.has(f) && !!seen.add(f) && (imports.get(f) ?? []).some((t) => reaches(t, seen)));
    for (const a of using.filter((x) => x.sharesAgentsMd === 'import')) {
      const own = a.instructions.filter(inside);
      const setting = a.sharesAgentsMdSetting;
      if (setting && new RegExp(setting.text).test(read(setting.file))) continue;
      if (!own.length) { if (setting) add('instructions', 'problem', 'agents-ignored', `${a.name} reads only ${a.instructions[0]}, so it never sees AGENTS.md. Add AGENTS.md to context.fileName in ${setting.file}.`, { file: 'AGENTS.md' }); continue; }
      const same = own.some((f) => realOf(f) === realOf('AGENTS.md') || read(f).trim() === read('AGENTS.md').trim() || reaches(f));
      if (!same && !own.some((f) => read('AGENTS.md').includes(path.basename(f)))) add('instructions', 'problem', 'agents-ignored', `${a.name} reads ${own[0]} and never sees AGENTS.md. Add a line with @AGENTS.md to ${own[0]}.`, { file: 'AGENTS.md' });
    }
    for (const a of using.filter((x) => x.maxInstructionBytes)) {
      const size = fs.statSync(path.join(root, 'AGENTS.md')).size;
      if (size > a.maxInstructionBytes) add('instructions', 'problem', 'cut-off', `${Math.round(size / 1024)} KiB, and ${a.name} stops reading at ${a.maxInstructionBytes / 1024} KiB without saying so.`, { file: 'AGENTS.md' });
    }
  } else if (topGuides.length) {
    const unread = using.filter((a) => ![...a.instructions, ...(a.alsoReads ?? [])].some(has));
    if (unread.length) add('instructions', 'problem', 'no-shared-file', `${unread.map((a) => a.name).join(' and ')} can't read ${topGuides[0]}. Put the shared part in AGENTS.md and import it.`, { file: topGuides[0] });
    else add('instructions', 'warn', 'one-agent-only', `Only some agents read ${topGuides[0]}. AGENTS.md is the name they share.`, { file: topGuides[0] });
  }

  // Skills and subagents: fields an agent would drop without a word
  for (const a of agentsKnown) {
    for (const [re, fields, kind] of [[a.skills, a.skillFields, 'skill'], [a.subagents, a.subagentFields, 'agent']]) {
      if (!re || !fields) continue;
      for (const f of find(re).filter((x) => !ownSkill.test(x))) {
        const fm = frontmatter(read(f));
        if (!fm) {
          if (kind === 'agent' && path.basename(f).toLowerCase() === 'readme.md') continue;
          add('instructions', kind === 'agent' ? 'problem' : 'warn', 'no-frontmatter', `Has no frontmatter on line 1, so ${a.name} ${kind === 'agent' ? "can't load this agent" : 'has little to tell it when to use this skill'}.`, { file: f });
          continue;
        }
        for (const k of Object.keys(fm)) if (!fields.includes(k)) add('instructions', 'warn', 'unknown-field', `"${k}" isn't a field ${a.name} knows in ${kind === 'agent' ? 'an agent' : 'a skill'}, so it is ignored without an error.`, { file: f, line: lineOf(f, new RegExp(`^${k}:`)) });
        if (kind === 'agent') for (const k of a.subagentRequires ?? []) if (!fm[k]) add('instructions', 'problem', 'missing-field', `This agent has no ${k}, which ${a.name} requires.`, { file: f });
        // Claude Code drops the whole tool for an entry like Bash(git push*), so the role loses its shell without a word.
        const narrowed = kind === 'agent' && a.wholeToolOnly && new RegExp(`^${a.wholeToolOnly}:.*?(\\w+)\\(`, 'm').exec(read(f));
        if (narrowed) add('instructions', 'problem', 'whole-tool-blocked', `${a.wholeToolOnly} takes away all of ${narrowed[1]}, not only the command in brackets. Block single commands in the settings or with a hook.`, { file: f, line: lineOf(f, new RegExp(`^${a.wholeToolOnly}:`)) });
        if (kind === 'skill' && !fm.description) add('instructions', 'warn', 'missing-field', 'This skill has no description, so nothing says when to use it.', { file: f });
        const length = `${fm.description ?? ''}${fm.when_to_use ?? ''}`.length;
        if (kind === 'skill' && a.maxDescription && length > a.maxDescription) add('instructions', 'warn', 'long-description', `The description is ${length} characters, and ${a.name} cuts it at ${a.maxDescription}.`, { file: f });
      }
    }
  }

  // --- Principles ------------------------------------------------------------------------------------------------------
  const pages = find(/(^|\/)(PRODUCT|DESIGN|SECURITY|ARCHITECTURE|PRINCIPLES|THREAT[-_]?MODEL|VISION|BRAND|STYLE[-_]?GUIDE)([-_. ][^/]*)?\.mdx?$/i)
    .filter((f) => { const d = f.split('/').slice(0, -1); return !told.includes(f) && d.length <= 2 && (!d.length || /^(\.github|.*docs?|documentation)$/i.test(d[0])) && !/prompts|workflows/.test(f); });
  facts.principles = pages;
  // What the whole project is told: the top files, what they import, and the top rules. A subfolder speaks for itself only.
  const reached = (f, seen = new Set()) => (seen.has(f) ? [] : (seen.add(f), [f, ...(imports.get(f) ?? []).filter(has).flatMap((x) => reached(x, seen))]));
  const guideFiles = uniq([...topGuides.flatMap((f) => reached(f)), ...rules.filter((f) => f.startsWith('.'))]);
  const corpus = guideFiles.map(read).join('\n');
  // GitHub's SECURITY.md says how to report a hole. What needs protecting is another page.
  const policy = /^(\.github\/|docs\/)?SECURITY\.md$/i;
  const topics = { product: [/product|vision|principles/i, 'product|who (?:it|this) is for|vision'], design: [/design|brand/i, 'design|look and feel|brand'], security: [/security|threat/i, 'security|privacy|threats?|what (?:needs|we) protect\\w*'] };
  const absent = [];
  for (const [topic, [name, words]] of Object.entries(topics)) {
    const page = pages.find((f) => name.test(path.basename(f)) && !(policy.test(f) && /report(ing)? (a |any )?(security )?vulnerabilit/i.test(read(f)) && read(f).length < 6000) && (read(f).match(/\p{L}/gu) ?? []).length >= 20);
    const inGuide = [...pages, ...guideFiles].find((f) => sectionOf(f, heading(words)));
    if (page) saw('principles', topic, page);
    else if (inGuide) saw('principles', topic, inGuide, sectionOf(inGuide, heading(words)));
    else absent.push(topic);
  }
  if (absent.length) add('principles', 'missing', 'no-principles', `No page or heading for: ${absent.join(', ')}. A heading with that word in AGENTS.md, and what holds under it, is enough.`);
  const hidden = pages.filter((f) => !corpus.includes(path.basename(f)) && !policy.test(f));
  if (hidden.length && corpus) add('principles', 'warn', 'unlinked-docs', `The instructions never mention ${hidden.slice(0, 4).join(', ')}${hidden.length > 4 ? ` and ${hidden.length - 4} more` : ''}.`);

  // --- Safety ----------------------------------------------------------------------------------------------------------
  const badJson = new Set();
  const parse = (f, row, who) => {
    try { return JSON.parse(read(f)); } catch (e) {
      if (f.endsWith('.jsonc') || /opencode\.json$/.test(f)) { try { return JSON.parse(read(f).replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '$1').replace(/,(\s*[}\]])/g, '$1')); } catch { /* reported below */ } }
      if (!badJson.has(f)) { badJson.add(f); add(row, 'problem', 'bad-json', `Not valid JSON, so ${who} can't use it.`, { file: f, line: read(f).slice(0, Number(/position (\d+)/.exec(e.message)?.[1] ?? 0)).split('\n').length }); }
      return null;
    }
  };
  for (const a of agentsKnown) {
    for (const f of a.settings ? find(a.settings) : []) {
      const s = parse(f, 'safety', a.name);
      if (!s) continue;
      for (const g of a.ignoredSettings ?? []) if (g.values.includes(at(s, g.path))) add('safety', 'problem', 'ignored-setting', `${g.path} "${at(s, g.path)}" has no effect in a project file. ${a.name} takes it only from ${g.worksFrom}.`, { file: f, line: lineOf(f, new RegExp(g.path.split('.').at(-1))) });
      if (a.personalSettings?.test(f) && tracked(f)) add('safety', 'warn', 'personal-tracked', 'This is meant for one person, but it is committed for everyone.', { file: f });
      const allow = a.allowList ? list(at(s, a.allowList)).filter((r) => typeof r === 'string') : [];
      const wide = allow.filter((r) => a.allowsAll?.test(r));
      if (wide.length) add('safety', 'problem', 'wide-allow', `Lets every shell command run without asking (${wide.join(', ')}).`, { file: f, line: lineOf(f, new RegExp(`"${escape(wide[0])}"`)) });
      if (allow.length > 40) add('safety', 'info', 'long-allow', `${allow.length} allow rules. A list that long is hard to keep safe.`, { file: f });
    }
    for (const f of a.hooks ? find(a.hooks) : []) {
      for (const [event, groups] of Object.entries(table(parse(f, 'safety', a.name)?.hooks))) {
        if (a.hookEvents && !a.hookEvents.includes(event)) { add('safety', 'problem', 'unknown-hook', `"${event}" isn't an event ${a.name} has, so this never runs.`, { file: f, line: lineOf(f, new RegExp(`"${escape(event)}"`)) }); continue; }
        for (const h of (Array.isArray(groups) ? groups : []).flatMap((g) => g?.hooks ?? [g])) {
          for (const m of `${h?.command ?? ''} ${list(h?.args).join(' ')}`.matchAll(/(?:\$\{?CLAUDE_PROJECT_DIR\}?"?\/|\$\(git rev-parse --show-toplevel\)"?\/|(?<![\w/~$}])\.\/|(?<=^|[\s"']))((?:\.claude|\.codex|\.cursor|scripts|hooks|tools|bin)\/[\w./-]+\.\w+)/g)) {
            const at = [m[1], path.posix.join(f.replace(/(^|\/)\.[^/]+\/[^/]+$/, '') || '.', m[1])].find(has); // a package can hold its own .claude folder
            if (!at) add('safety', 'problem', 'dead-hook', `The ${event} hook runs ${m[1]}, which doesn't exist.`, { file: f, line: lineOf(f, new RegExp(escape(m[1]))) });
            else if (/\.(sh|bash|zsh)$/.test(at) && inside(at) && fs.statSync(path.join(root, at)).size < 2000 && !read(at).split(/\r?\n/).some((l) => !/^\s*(#.*|exit(\s+0)?|true|:|set\s.*)?\s*$/.test(l))) add('safety', 'problem', 'empty-hook', `The ${event} hook runs ${m[1]}, which does nothing. Remove the hook, or write what it should do.`, { file: f, line: lineOf(f, new RegExp(escape(m[1]))) });
          }
        }
      }
    }
    for (const s of a.stops) for (const f of find(s.file)) if (s.text.test(read(f)) && !evidence.safety.some((e) => e.file === f)) saw('safety', `${a.name}'s rules`, f, lineOf(f, s.text));
  }
  const askFirst = heading('(?:always |when to |what to |stop and )?ask(?: me| us)? (?:first|before)|when to ask|stop and ask|(?:needs?|requires?) (?:(?:a|the|your|human) )?(?:yes|approval|permission)|(?:safety )?boundaries|off limits|(?:never|do not|don.t|approvals?)(?=\\W*$)', 60);
  const stopper = guideFiles.find((f) => sectionOf(f, askFirst));
  if (stopper) saw('safety', 'what must stop', stopper, sectionOf(stopper, askFirst));
  // Only a heading counts: what a sentence means can't be told from its words ("don't ask before testing").
  if (!evidence.safety.length) add('safety', 'missing', 'no-stops', 'No heading like "Ask first" in the instructions, and no agent\'s own settings that stop anything. If a rule already says what must stop and ask, put it under such a heading. If not, add one.');
  for (const f of find(/(^|\/)\.env(\.(local|production|prod|staging))?$/)) if (tracked(f)) add('safety', 'warn', 'env-tracked', 'This file is committed. If it holds real secrets, remove it from git and change them.', { file: f });

  // An agent told to repair a settings file may throw it away, or lose a rule in it that worked. A commit is the person's yes.
  const setupFile = (f) => /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$/.test(f) || agentsKnown.some((a) => [a.rules, a.skills, a.commands, a.subagents, a.settings, a.hooks, ...a.keeps.map((k) => k.file), ...a.tools.map((x) => x.file)].some((re) => re?.test(f)));
  const STRICT = { allow: 0, ask: 1, prompt: 1, deny: 2, forbidden: 2 };
  // What a file permits or stops, as rule -> how strict. Layout, comments and order don't matter, and a stricter rule is not a lost one.
  const rulesIn = (text, k) => {
    const out = new Map();
    const put = (rule, how) => out.set(rule, Math.max(out.get(rule) ?? 0, STRICT[how] ?? 0));
    if (k.key) {
      let lists = {};
      try { lists = table(at(JSON.parse(text), k.key)); } catch { /* reported as broken above */ }
      for (const [how, rules] of Object.entries(lists)) if (Array.isArray(rules)) for (const r of rules) put(String(r), how);
      return out;
    }
    // Starlark: only the words of pattern=[...] and the decision count.
    let field = '';
    let depth = 0;
    let rule = null;
    for (const [t] of text.matchAll(/#[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\w+|[()[\]=]/g)) {
      if (t[0] === '#') continue;
      if (t === '(' && !rule) { rule = { pattern: [], decision: 'allow' }; depth = 0; } else if (!rule) continue;
      else if (t === ')' && !depth) { put(rule.pattern.join(' '), rule.decision); rule = null; field = ''; } else if (/^\w/.test(t)) { if (!depth) field = t; } else if (t !== '=') {
        if (t === '[') depth += 1;
        const word = /^["']/.test(t) ? JSON.stringify(t.slice(1, -1)) : t;
        if (field === 'pattern') rule.pattern.push(word);
        else if (field === 'decision') rule.decision = word.slice(1, -1);
        if (t === ']') depth -= 1;
      }
    }
    return out;
  };
  const gone = (f) => { try { fs.lstatSync(path.join(root, f)); return false; } catch { return true; } };
  const committed = (isGit ? git(root, ['ls-tree', '-r', '-z', '--name-only', 'HEAD']).stdout.split('\0') : []).filter((f) => f && setupFile(f));
  const leftOut = new Set(committed.some(gone) ? git(root, ['ls-files', '-z', '-t']).stdout.split('\0').filter((l) => l.startsWith('S ')).map((l) => l.slice(2)) : []); // a sparse checkout
  const settled = 'If the person wanted it gone, their commit settles this.';
  for (const f of committed) {
    if (gone(f)) {
      if (!leftOut.has(f)) add('safety', 'problem', 'deleted', `This file is gone since the last commit. Bring it back from there, after looking at what else changed in it. ${settled}`, { file: f });
      continue;
    }
    for (const a of agentsKnown) for (const k of a.keeps.filter((x) => x.file.test(f) && place(root, f) === 'inside')) {
      const now = rulesIn(read(f), k);
      const before = rulesIn(git(root, ['cat-file', 'blob', `HEAD:./${f}`]).stdout, k);
      const lost = [...before].filter(([rule, how]) => !((now.get(rule) ?? -1) >= how) && !(how === 0 && a.allowsAll?.test(rule))).length;
      // A rule can hold a key, so it is counted and never printed.
      if (lost) add('safety', 'problem', 'lost-rule', `${lost === 1 ? 'A rule' : `${lost} rules`} in the last commit ${lost === 1 ? 'is' : 'are'} gone or weaker here. The difference from that commit shows which. Put ${lost === 1 ? 'it' : 'them'} back. ${settled}`, { file: f });
    }
  }

  // --- Tools -----------------------------------------------------------------------------------------------------------
  facts.tools = [];
  for (const a of agentsKnown) for (const t of a.tools) for (const f of find(t.file)) {
    let servers = {};
    if (f.endsWith('.toml')) servers = tomlTables(read(f), t.key);
    else { const found = table(at(parse(f, 'tools', a.name), t.key)); servers = table(found.servers ?? found); }
    for (const [name, srv] of Object.entries(servers)) {
      if (!srv || typeof srv === 'boolean') continue;
      if (!f.replace(/^\.[^/]+\//, '').includes('/')) facts.tools.push(name); // a nested file belongs to a package or an example
      const line = lineOf(f, new RegExp(escape(name)));
      const key = keyIn(srv);
      if (key === 'yes') add('tools', 'problem', 'secret-in-file', `The "${name}" tool has a key written in the file. Change the key, and name a variable here instead.`, { file: f, line });
      if (key === 'maybe') add('tools', 'warn', 'maybe-key', `The "${name}" tool may have a key written in the file. If it is one, change it and name a variable here instead.`, { file: f, line });
      if (key !== 'yes' && facts.tools.includes(name) && !evidence.tools.some((e) => e.what === name)) saw('tools', name, f, line);
    }
  }
  if (!facts.tools.length) add('tools', 'ask', 'no-tools', "No tool is connected in the repo. Ones connected in a person's account don't show here.");

  // --- CI: upkeep, a fresh copy, the second review ----------------------------------------------------------------------
  const workflows = find(/^\.github\/workflows\/.+\.ya?ml$|^(\.gitlab-ci\.yml|\.circleci\/config\.yml|azure-pipelines\.yml|Jenkinsfile|\.buildkite\/.+\.ya?ml|bitbucket-pipelines\.yml)$/);
  const live = (f) => read(f).replace(/^[ \t]*#.*$/gm, ''); // not \s: it takes line breaks along, and the lines after it move
  const withAgent = workflows.filter((f) => agentsKnown.some((a) => a.ci?.test(live(f))));
  const SCHEDULED = /^[ \t]*(?:-[ \t]*)?schedules?:|CI_PIPELINE_SOURCE\s*==\s*["']schedule|^[ \t]*-[ \t]*schedules[ \t]*$/m;
  const upkeep = withAgent.find((f) => SCHEDULED.test(live(f)));
  if (upkeep) saw('upkeep', 'scheduled agent', upkeep, lineOf(upkeep, /schedule/));
  else add('upkeep', 'ask', 'no-upkeep', "No scheduled job in the repo starts an agent. Schedules in a person's account don't show here.");

  const remote = isGit ? git(root, ['remote']).stdout.trim() : '';
  // CI checks out from a remote, and a detached checkout there may carry no remote name.
  if (why) add('fresh-copy', 'missing', 'git-failed', `Git could not read this folder: ${why}`);
  else if (!isGit) add('fresh-copy', 'missing', 'no-git', "This folder isn't in git, so there is no fresh copy to make.");
  else if (!remote) add('fresh-copy', 'missing', 'no-remote', "Git has no remote, so only this computer has the project.");
  const bodies = Object.assign({}, ...pkgs.map((p) => table(p.scripts)).reverse());
  const testLine = (f) => testLineIn(live(f), bodies, /\.ya?ml$/.test(f));
  const named = (f) => /(^|[-_/.])(tests?|ci)[-_.]/i.test(f);
  const ciTests = workflows.filter(testLine).sort((x, y) => named(y) - named(x));
  facts.ci = { files: workflows.length, runsTests: ciTests.length > 0 };
  if (!workflows.length) add('fresh-copy', 'missing', 'no-ci', 'No CI, so nothing proves that a fresh copy works.');
  else if (!ciTests.length) add('fresh-copy', 'ask', 'ci-no-tests', "There is CI, but the audit couldn't see that it runs the tests. If a step does, name it in the answer. If none does, add one.", { file: workflows[0] });
  else saw('fresh-copy', 'tests in CI', ciTests[0], testLine(ciTests[0]));
  const top = pkgs.find((p) => p.file === 'package.json');
  if (top && Object.keys({ ...top.dependencies, ...top.devDependencies }).length && !managers.length) add('fresh-copy', 'missing', 'no-lockfile', 'Has packages but no lockfile at the top, so a fresh install can differ.', { file: 'package.json' });
  const wants = find(/^requirements\.txt$/).flatMap((f) => read(f).split(/\r?\n/)).filter((l) => /^[\w.-]+/.test(l));
  const pinned = wants.length > 0 && wants.every((l) => /==|@\s|--hash/.test(l));
  const python = wants.length > 0 || find(/^pyproject\.toml$/).some((f) => /^dependencies\s*=\s*\[\s*["']/m.test(read(f)));
  if (python && !pinned && !find(/(^|\/)((uv|poetry|pdm)\.lock|Pipfile\.lock|pylock[^/]*\.toml|requirements[^/]*\.lock|conda-lock\.yml|pixi\.lock)$/).length) add('fresh-copy', 'warn', 'not-locked', 'Its Python packages are not pinned, so a fresh install can differ.');
  if (managers.length > 1) add('fresh-copy', 'warn', 'many-lockfiles', `Has lockfiles for ${managers.join(' and ')}. Nobody can tell which one is real.`);

  // --- Check -----------------------------------------------------------------------------------------------------------
  const testCount = files.filter((f) => TEST_FILE.test(f) && !/(^|\/)(__init__|conftest)\.py$/.test(f) && /\.[a-z]+$/i.test(f) && !/\.(pyc|pyo|class|snap|json|ya?ml|md|txt|png|svg|csv|html|lock)$/i.test(f)).length + files.filter((f) => /\.rs$/.test(f) && /#\[(tokio::)?test\]/.test(read(f))).length;
  const usesPytest = find(/(^|\/)(pytest\.ini|conftest\.py)$/).length > 0 || find(/(^|\/)(pyproject\.toml|requirements[^/]*\.txt|setup\.(py|cfg)|tox\.ini)$/).some((f) => /pytest/.test(read(f)));
  const pyTests = files.find((f) => TEST_FILE.test(f) && /(^|\/)test_[^/]+\.py$/.test(f));
  const pyDir = pyTests && path.posix.dirname(pyTests); // unittest looks into a folder by itself only when it is a package
  const unittest = `python3 -m unittest${/^\w+$/.test(pyDir ?? '') && !set.has(`${pyDir}/__init__.py`) ? ` discover -s ${pyDir}` : ''}`;
  const testCommand = top?.scripts?.test ? `${facts.packageManager ?? 'npm'} test` : targets.make.has('test') ? 'make test' : targets.just.has('test') ? 'just test' : { Go: 'go test ./...', Rust: 'cargo test', Python: usesPytest ? 'pytest' : unittest, '.NET': 'dotnet test', Swift: 'swift test', Elixir: 'mix test' }[stacks.find((s) => s !== 'Node')] ?? (pyTests ? unittest : null);
  facts.tests = { files: testCount, command: testCount ? testCommand : null };
  if (!testCount) add('self-check', 'missing', 'no-tests', 'No test files found.');
  if (/no test specified/.test(top?.scripts?.test ?? '')) add('self-check', 'problem', 'stub-test', "The test script is npm's placeholder, which always fails.", { file: 'package.json' });
  const nameOf = (f) => (f.endsWith('SKILL.md') ? f.split('/').at(-2) : path.basename(f, '.md'));
  const ways = skills.concat(commands);
  const checker = ways.find((f) => /^verify/i.test(nameOf(f))) ?? ways.find((f) => /verify|e2e|smoke|qa\b|check|validate/i.test(nameOf(f)) || /end.to.end|run the (real |actual )?app|verify (the|a|your) (change|work|app)/i.test(frontmatter(read(f))?.description ?? ''));
  const checkHeading = heading('(?:how to |when to |always )?(?:(?:check|verify|test|validate|try)(?:ing)? (?:your|the|a|each|every) (?:own )?(?:work|changes?)|verif(?:y|ying|ication)(?! *(?:e-?mails?|codes?|tokens?|links?))|try(?:ing)? it|see it work|end.to.end|manual (?:test|check)(?:s|ing)?)');
  const checkPage = find(/^(docs\/)?(CHECK|VERIFY)[^/]*\.md$/i)[0];
  const inGuide = guideFiles.find((f) => sectionOf(f, checkHeading));
  if (checker) saw('self-check', 'how to check', checker);
  else if (checkPage && corpus.includes(path.basename(checkPage))) saw('self-check', 'how to check', checkPage);
  else if (inGuide) saw('self-check', 'how to check', inGuide, sectionOf(inGuide, checkHeading));
  else add('self-check', 'missing', 'no-self-check', 'No heading like "Check your work" in the instructions, and no skill or command called verify. If a line already says how to run the project and see that a change works, put it under such a heading. If not, add one.');
  // Judging what a check does by its words or its code went wrong too often, so the report only says what stays open.
  if (evidence['self-check'].length && testCount) add('self-check', 'info', 'check-not-run', "The audit ran no check, so it can't tell whether this one uses the program. Breaking a rule of the program in a temporary copy shows it: the check must fail there.");

  // Event names like pull_request_review say when a job may run, not that it reviews.
  const reviewCi = withAgent.find((f) => !f.startsWith('.github/') ? /review/i.test(live(f)) : /^[ \t]*(?:-[ \t]*)?(pull_request(_target)?|workflow_call):?[ \t]*$|\bon:.*pull_request\b(?!_)/m.test(live(f)) && /review/i.test(live(f).replace(/pull_request_review\w*|event\.review[\w.]*/g, '')));
  const generic = /(second|another|separate|different|fresh) (\w+ )?(agent|model|session)[^.\n]{0,60}review|review[^.\n]{0,60}(second|another|separate|different|fresh) (\w+ )?(agent|model|session)|reviewer (sub)?agent|code.reviewer/i;
  const refused = /\b(never|don'?t|do not|no need to|without)\s+(ask|asking|have|having|use|using|let|require|request|run|get)\b[^.]*$/i;
  const asks = (f) => blocks(read(f)).find((b) => [generic, ...agentsKnown.map((a) => a.review)].some((re) => { const m = re?.exec(b.text); return m && !refused.test(b.text.slice(0, m.index)); }))?.line ?? (agentsKnown.some((a) => a.review && sectionsOf(f).some((s) => a.review.test(`## ${s.title}`))) ? 1 : undefined);
  const reviewTold = told.find(asks);
  const reviewer = subagents.find((f) => /review/i.test(path.basename(f)));
  const reviewRules = agentsKnown.flatMap((a) => a.reviewRules ?? []).find(has);
  if (reviewCi) saw('second-review', 'review in CI', reviewCi);
  if (reviewTold) saw('second-review', 'review asked for', reviewTold, asks(reviewTold));
  if (reviewer) {
    saw('second-review', 'reviewer', reviewer);
    const fm = frontmatter(read(reviewer)) ?? {};
    const kind = agentsKnown.find((a) => a.editTools && a.subagents?.test(reviewer));
    const listed = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[,\s]+/)).map((t) => t.replace(/[[\]'"]/g, ''));
    const free = kind?.editTools.filter((t) => !listed(fm[kind.wholeToolOnly]).includes(t) && (!fm.tools || listed(fm.tools).includes(t)));
    if (free?.length) add('second-review', 'warn', 'reviewer-edits', `This reviewer can edit files (${free.join(', ')}), so it can change what it should judge. Take those tools away with ${kind.wholeToolOnly}.`, { file: reviewer });
  }
  if (reviewRules) saw('second-review', 'review rules', reviewRules);
  if (factory && !reviewCi) { // CI that reviews every change does so whatever the team's own steps are
    const open = unreviewed(factory);
    for (const u of open) add('second-review', 'missing', 'unreviewed', `In "${u.workflow}", what the role "${u.role}" makes can get to the end without another role that reviews: ${u.way.join(' → ')}.`, { file: `${home}/${u.file}` });
    if (![...factory.roles.values()].some((r) => r.reviews)) add('second-review', 'missing', 'no-reviewer', 'No role in the factory reviews: none says "reviews: yes".', { file: `${home}/factory.json` });
    else if (!open.length && factory.workTypes.size && !factory.problems.length) saw('second-review', 'a review on every way through the workflows', `${home}/factory.json`);
  }
  if (!evidence['second-review'].length) add('second-review', 'missing', 'no-review', 'The audit found no line that asks a second agent for a review. One in AGENTS.md is enough, like "A second agent reviews each change".');

  // --- Ship ------------------------------------------------------------------------------------------------------------
  const tellers = uniq([...guideFiles, ...skills.filter((f) => f.startsWith('.')), ...find(/^(\.github\/|docs\/)?(CONTRIBUTING|PULL_REQUEST_TEMPLATE)\.md$/i)]);
  const said = (...res) => { for (const f of tellers) { const b = blocks(read(f)).find((x) => res.every((re) => re.test(x.text))); if (b) return [f, b.line]; } return null; };
  const change = /\b(pull requests?|merge requests?|PRs?|merge (queue|lane)|branch|changes?)\b/i;
  const follow = said(change, /\b(CI|checks?|comments?|review(s|ers?)?|feedback|queue|lane)\b/i, /\b(until|green|(fix|address|answer|resolve|respond to|reply to|handle)\b[^.]{0,60}\b(fail\w*|checks?|CI|comments?|feedback|findings?|review))/i);
  const owners = ['CODEOWNERS', '.github/CODEOWNERS', 'docs/CODEOWNERS', '.gitlab/CODEOWNERS'].find(has);
  const DECIDES = [
    /\b(decides?|approves?|signs? off|(has|have) the (final|last) (say|word))\b[^.]{0,60}\bmerg(e|es|ed|ing)\b/i,
    /\bmerg(e|es|ed|ing)\b[^.]{0,60}\b(needs?|requires?|only (after|when|with|by)|until|unless|without|up to|decided by|decision)\b[^.]{0,60}\b(approv\w+|yes|sign-?off|decision|maintainers?|owners?|people|person|human|someone)\b/i,
    /\b(approval|sign-?off)\b[^.]{0,60}\b(before|to)\b[^.]{0,20}\bmerg/i,
    /\b(maintainers?|owners?|person|human|people|founders?|team) (merges?|(may|can|will|must) merge)\b/i,
    /\bonly\b[^.]{0,40}\b(merges?|(may|can) merge)\b/i,
    /\b(never|don.t|do not|must not)\b[^.]{0,20}\bmerge\b(?=\s*([.,;:!)]|$|it\b|them\b|anything|into |to (main|master)|until|without|before|on your own|yourself|(your|the|any|a|an|this)?\s*(own )?(pull|merge request|PRs?\b|branch|changes?\b)))/i,
  ];
  const decides = said({ test: (text) => DECIDES.some((re) => re.test(text)) });
  if (follow) saw('merge', 'follows a change', ...follow);
  else add('merge', 'missing', 'no-follow', 'The audit found no line on what the agent does after it opens a change. One in AGENTS.md is enough, like "After you open a pull request, fix failed checks and answer comments until it is merged".');
  if (owners) saw('merge', 'who decides', owners);
  else if (decides) saw('merge', 'who decides', ...decides);
  else add('merge', 'missing', 'no-merge-rule', 'The audit found no line on who decides the merge. One in AGENTS.md is enough, like "The owner decides every merge".');

  // --- What the person answered ------------------------------------------------------------------------------------------
  const age = (day) => Math.floor((today - Date.parse(day)) / 86400000);
  let answers = {};
  const expected = [];
  const texts = new Map();
  const hold = (id, e) => {
    evidence[id] = [];
    const why = `The team's reason: "${e.why}"`;
    const lacks = (level, message, extra) => add(id, level, 'not-as-expected', `The team expects this. ${message} ${why}`, extra);
    if (e.file === undefined) return lacks('ask', `No file shows it, so a person answers it in ${notes}.`);
    const at = path.posix.normalize(e.file);
    if (place(root, at) !== 'inside') return lacks('missing', `"${at}" isn't in the project.`);
    // Git keeps a file under its real path, and a link on the way to it under the link's own.
    const kept = [path.relative(realOf('.'), realOf(at)).split(path.sep).join('/'), at].map((f) => f.split('/').some((_, i, all) => set.has(all.slice(0, i + 1).join('/'))));
    if (!fs.statSync(path.join(root, at)).isFile()) return lacks('missing', `"${at}" is no file.`);
    if (isGit && kept.includes(false)) return lacks('missing', `"${at}" is only on this computer: Git doesn't keep it.`);
    if (!texts.has(at)) texts.set(at, flatInside(root, at));
    const now = texts.get(at);
    const gone = now === null ? [] : [e.says ?? []].flat().filter((t) => !now.includes(t.replace(/\s+/g, ' ')));
    if (now === null) return lacks('ask', `"${at}" can't be read here.`, { file: at });
    if (gone.length) return lacks('missing', `It doesn't say ${gone.map((t) => `"${t}"`).join(' or ')}.`, { file: at });
    return saw(id, 'expected by the team', at);
  };

  // A factory may bring its own standard: rows of ours by their id, and rows of its own. The instructions always stay, since that row is
  // where a broken setup shows.
  let standard = ROWS;
  if (factory?.standard !== undefined) {
    const badly = (message) => add('instructions', 'problem', 'bad-standard', message, { file: `${home}/factory.json` });
    if (!Array.isArray(factory.standard) || !factory.standard.length || factory.standard.length > EXPECTS) badly(`"standard" has to be a list of 1 to ${EXPECTS} rows, so the nine rows of OpenFactory are used.`);
    else {
      const taken = new Map();
      for (const entry of factory.standard) {
        const { id, ...e } = object(entry) ? entry : { id: entry };
        const named = typeof id === 'string' ? id : '';
        const ours = ROWS.find((r) => r.id === named);
        const problem = taken.has(named) ? 'is there twice' : ours ? (Object.keys(e).some((k) => !['station', 'title'].includes(k)) ? 'is a row of OpenFactory, so it can only have a "title" of its own' : e.station !== undefined && e.station !== ours.station ? `stands under "${ours.station}"` : e.title !== undefined && !text(e.title, 300) ? 'needs a "title" of 300 characters at most' : null) : expectProblem(named, e, ['title', 'why']);
        if (problem) { badly(`The row "${clean(named).slice(0, 60)}" ${problem}.`); continue; }
        taken.set(named, ours ? { ...ours, title: e.title ?? ours.title } : { station: e.station, id: named, title: e.title, own: true });
        if (!ours) hold(named, e);
      }
      standard = taken.has('instructions') ? [...taken.values()] : [ROWS.find((r) => r.id === 'instructions'), ...taken.values()];
      const without = ROWS.filter((r) => !standard.some((s) => s.id === r.id)).map((r) => r.id);
      if (without.length || standard.some((r) => r.own)) facts.standard = { own: standard.filter((r) => r.own).length, without };
    }
  }
  if (has(notes)) {
    const file = parse(notes, 'instructions', 'OpenFactory');
    answers = object(file?.answers) ? file.answers : {};
    if (file?.answers !== undefined && !object(file.answers)) add('instructions', 'problem', 'bad-answer', '"answers" is no list of answers by row.', { file: notes });
    const wanted = file?.expects ?? {};
    const badly = (message) => add('instructions', 'problem', 'bad-expectation', message, { file: notes });
    if (!object(wanted)) badly('"expects" is no list of expectations by name.');
    else if (Object.keys(wanted).length > EXPECTS) badly(`"expects" has more than ${EXPECTS} expectations.`);
    else {
      for (const [id, e] of Object.entries(wanted)) {
        const problem = standard.some((r) => r.id === id) ? 'has the name of a row of the standard' : expectProblem(id, e);
        if (problem) { badly(`The expectation "${clean(id).slice(0, 60)}" ${problem}.`); continue; }
        expected.push({ station: e.station, id, title: e.title, own: true });
        hold(id, e);
      }
    }
    for (const [id, a] of Object.entries(answers)) {
      const text = a && 'yes' in Object(a) && 'skip' in Object(a) ? null : a?.yes ?? a?.skip;
      if (!Object.hasOwn(evidence, id)) add('instructions', 'problem', 'bad-answer', `Answers for "${id}", which isn't a row of the standard.`, { file: notes });
      else if (typeof text !== 'string' || text.trim().length < 10) { add(id, 'problem', 'bad-answer', 'The answer needs either a "yes" with where it is, or a "skip" with the reason, of 10 characters or more.', { file: notes }); delete answers[id]; }
      else if (!/^\d{4}-\d\d-\d\d$/.test(a.on ?? '') || !(age(a.on) >= -1)) { add(id, 'problem', 'bad-answer', 'The answer needs "on", the day someone last checked it, like "2026-12-24".', { file: notes }); delete answers[id]; }
      else if (age(a.on) > ANSWER_DAYS) { add(id, 'ask', 'old-answer', `The answer is from ${a.on}. After ${ANSWER_DAYS} days someone has to look again and put the new day in "on".`, { file: notes }); delete answers[id]; }
    }
  }

  // Each department is a factory of the same form inside this one. What is wrong with the project as a whole is said once, by the main one.
  const departments = [];
  if (main && !department) {
    let names = [];
    const badly = (name, message) => add('instructions', 'problem', 'bad-factory', message, { file: `${main}/departments${name ? `/${name}` : ''}` });
    const OUT = "Leads out of the project or to nothing, so it isn't read.";
    const link = (f) => { try { return fs.lstatSync(path.join(root, f)).isSymbolicLink(); } catch { return false; } };
    const stands = (n) => { const f = `${main}/departments/${n}`; if (place(root, f) === 'inside') return fs.statSync(path.join(root, f)).isDirectory(); if (link(f)) badly(n, OUT); return false; };
    if (place(root, `${main}/departments`) === 'inside') { try { names = fs.readdirSync(path.join(root, main, 'departments')).sort().filter(stands); } catch { badly('', "Can't be read here."); } } else if (link(`${main}/departments`)) badly('', OUT);
    if (names.length > DEPARTMENTS) badly('', `Has ${names.length} departments, and only the first ${DEPARTMENTS} are read.`);
    const taken = new Map([...factory.roles.keys()].map((id) => [id, main]));
    for (const id of names.slice(0, DEPARTMENTS)) {
      if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(id)) { badly(id, 'Needs a folder name of small letters, numbers and dashes.'); continue; }
      const file = `${main}/departments/${id}/factory.json`;
      if (!inside(file) || !isFactory(read(file))) { badly(id, 'Has no factory.json with "openfactory": 1, so nothing here is read.'); continue; }
      const { facts: of, rows, findings: its, met, onWord, meets } = audit(root, { agents: agentsKnown, today, department: id });
      for (const r of of.factory.roles) { if (taken.has(r.id)) badly(id, `Has a role called "${r.id}", and so has ${taken.get(r.id)}. An agent knows a role by its name alone, so give one of them another.`); else taken.set(r.id, `${main}/departments/${id}`); }
      departments.push({ id, title: of.factory.title, facts: { factory: of.factory, ...(of.standard ? { standard: of.standard } : {}) }, rows, findings: its, met, onWord, meets });
    }
  }

  // What is broken is broken for everyone: a row a factory leaves out takes its open questions along, never its problems.
  const listed = new Set([...standard, ...expected].map((r) => r.id));
  // A department answers for its own pages. Of the rest it only says what its rows still lack.
  const ours = (f) => !department || f.id === 'role-differs' || f.file?.startsWith(`${home}/`);
  for (const f of findings) if (f.level === 'problem' && !listed.has(f.row) && ours(f)) f.row = 'instructions';
  const about = (f) => listed.has(f.row) && (ours(f) || (f.row !== 'instructions' && ['missing', 'ask'].includes(f.level)));
  findings.splice(0, Infinity, ...findings.filter(about));
  const order = { problem: 0, missing: 1, ask: 2, warn: 3, info: 4 };
  findings.sort((a, b) => order[a.level] - order[b.level]);
  const rows = [...standard, ...expected].map((r) => {
    const levels = findings.filter((f) => f.row === r.id).map((f) => f.level);
    const said = Object.hasOwn(answers, r.id) ? answers[r.id] : undefined;
    const open = levels.includes('missing') || levels.includes('ask');
    const state = levels.includes('problem') ? 'fail' : open && said ? (said.skip ? 'skip' : 'pass') : levels.includes('missing') ? 'fail' : levels.includes('ask') ? 'ask' : 'pass';
    return { ...r, state, evidence: evidence[r.id], ...(open && said ? { said: said.yes ?? said.skip, on: said.on } : {}) };
  });
  const met = rows.filter((r) => r.state === 'pass' || r.state === 'skip').length;
  return clean({ version: 1, root, facts, rows, findings, met, onWord: rows.filter((r) => r.said && r.state !== 'fail').length, meets: met === rows.length && departments.every((d) => d.meets), ...(departments.length ? { departments } : {}) });
}
