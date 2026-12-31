// Small readers shared by the audit. They read text; none of them runs anything from the project except `git`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Words a package manager runs itself, so they are never script names.
const PM_WORDS = new Set('install i ci add remove rm uninstall un update up upgrade outdated audit why list ls link unlink publish pack version view info init create dlx exec x run config login logout whoami store fetch import prune dedupe rebuild patch patch-commit licenses set cache workspace workspaces node bin root doctor env setup deploy approve-builds self-update global plugin constraints explain pm help repl build-binary'.split(' '));
export const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', 'out', 'target', '.venv', 'venv', '__pycache__', '.next', 'coverage', 'Pods', '.turbo']);

export const within = (top, p) => p === top || p.startsWith(top.endsWith(path.sep) ? top : top + path.sep);

// Paths are compared as the system itself writes them: Windows has a short form, RUNNER~1, for the same folder.
// Where a program is, never inside the project: npx puts the project's own node_modules/.bin first on the PATH.
export function program(name, root) {
  const top = fs.realpathSync.native(root);
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(dir) || /(^|[\\/])node_modules([\\/]|$)/.test(dir)) continue;
    const file = path.join(dir, process.platform === 'win32' ? `${name}.exe` : name);
    try {
      const real = fs.realpathSync.native(file);
      if (within(top, path.resolve(dir)) || within(top, real) || !fs.statSync(real).isFile()) continue;
      if (process.platform !== 'win32') fs.accessSync(real, fs.constants.X_OK);
      return file;
    } catch { /* not here */ }
  }
  return null;
}

// The project's own git settings may name programs to run, files to write or places to fetch from. All of that is off.
const SAFE_GIT = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.untrackedCache=false', '-c', 'core.sshCommand=false'];
const SAFE_ENV = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_TERMINAL_PROMPT: '0' };
export function git(root, args, options = {}) {
  const file = program('git', root);
  if (!file) return { status: null, stdout: '', stderr: '', error: new Error('git is not installed') };
  return spawnSync(file, [...SAFE_GIT, '-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, ...options, env: { ...process.env, ...SAFE_ENV, ...options.env } });
}

export const TEST_FILE = /(^|\/)(tests?|specs?|__tests__|e2e|cypress)\/|[._-](test|spec)\.[a-z]+$|_test\.(go|py|rb|exs)$|(^|\/)tests?\.py$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|swift|cs)$/;

// 'inside', 'outside' or 'missing'. A path or a link that leaves the project is never followed to its content.
export function place(root, file) {
  const top = fs.realpathSync.native(root);
  const full = path.resolve(top, file);
  if (!within(top, full)) return 'outside';
  try { return within(top, fs.realpathSync.native(full)) ? 'inside' : 'outside'; } catch { return 'missing'; }
}

export function listFiles(root) {
  const outside = [];
  const keep = (f) => {
    try { if (!fs.lstatSync(path.join(root, f)).isSymbolicLink()) return true; } catch { return false; }
    const at = place(root, f);
    if (at === 'outside') outside.push(f);
    return at === 'inside';
  };
  const r = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (r.status === 0) return { git: true, files: [...new Set(r.stdout.split('\0').filter(Boolean))].filter(keep), outside };
  const files = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; } // no right to read it
    for (const e of entries) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(rel); } else if ((e.isFile() || e.isSymbolicLink()) && keep(rel)) files.push(rel);
      if (files.length > 100000) return;
    }
  };
  walk('');
  const why = r.error ? 'git is not installed' : fs.existsSync(path.join(root, '.git')) ? r.stderr.split('\n')[0] : null;
  return { git: false, files, outside, why };
}

const MAX_BYTES = 2_000_000;
const MAX_LINE = 2000;
// A file's text, or '' when it is no ordinary file inside the project.
export function readInside(root, file) {
  if (place(root, file) !== 'inside') return '';
  try {
    const stat = fs.statSync(path.join(root, file));
    if (!stat.isFile() || stat.size > MAX_BYTES) return '';
    const text = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '');
    if (/\.(jsonc?|toml)$/.test(file)) return text;
    return text.split('\n').map((l) => (l.length > MAX_LINE ? l.slice(0, MAX_LINE) : l)).join('\n');
  } catch { return ''; }
}

// A file's whole text with every run of spaces and line breaks as one space, or null when it can't be read.
export function flatInside(root, file) {
  try {
    const full = path.join(root, file);
    if (place(root, file) !== 'inside' || !fs.statSync(full).isFile() || fs.statSync(full).size > MAX_BYTES) return null;
    return fs.readFileSync(full, 'utf8').replace(/\s+/g, ' ');
  } catch { return null; }
}

// Top-level keys only: enough to check names and read one-line or folded values, without a YAML package.
export function frontmatter(text) {
  if (!/^---\r?\n/.test(text)) return null;
  const end = text.slice(4).search(/^---\s*$/m);
  if (end < 0) return null;
  const fields = {};
  let at; // the key whose lines follow: { lines, kind }, where kind is 'block' after | or >, 'list', or 'text'
  // In a list, a comment ends with its line, and quotes keep a #. In a block # is a letter like any other.
  const bare = (line) => line.replace(/("[^"]*"|'[^']*')|(^|\s)#.*$/g, (_, quoted) => quoted ?? '').trim();
  for (const line of text.slice(4, 4 + end).split(/\r?\n/)) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (m) {
      const block = /^[>|][+-]?\s*$/.test(m[2]);
      at = fields[m[1]] = { lines: [block ? '' : m[2]], kind: block ? 'block' : m[2].startsWith('[') ? 'list' : null };
    } else if (at && /^(\s+\S|-\s)/.test(line)) {
      if (!at.kind && bare(line)) at.kind = !bare(at.lines[0]) && /^(-\s|\[)/.test(line.trim()) ? 'list' : 'text';
      at.lines.push(line.trim());
    }
  }
  for (const [k, { lines, kind }] of Object.entries(fields)) fields[k] = lines.length > 1 ? lines.map(kind === 'list' ? bare : (l) => l).join(' ').trim() : lines[0];
  return fields;
}

// Code spans and shell fences, each with its line. Prose is never read as a command.
export function codeIn(text) {
  const out = [];
  let fence = null;
  text.split(/\r?\n/).forEach((line, i) => {
    const f = /^\s*(`{3,}|~{3,})\s*([\w+-]*)/.exec(line);
    if (f) {
      if (!fence) fence = { mark: f[1], lang: f[2].toLowerCase() };
      else if (f[1][0] === fence.mark[0] && f[1].length >= fence.mark.length) fence = null;
      return;
    }
    if (fence) {
      if (['', 'bash', 'sh', 'shell', 'zsh', 'console', 'terminal'].includes(fence.lang)) out.push({ line: i + 1, code: line.replace(/^\s*\$\s+/, '').replace(/(?<!\s)\s+#.*$/, '').trim(), fence: true, shell: fence.lang !== '', prose: line });
      return;
    }
    for (const m of line.matchAll(/(?<!`)`([^`]+)`(?!`)/g)) out.push({ line: i + 1, code: m[1].trim(), fence: false, prose: line });
  });
  return out.filter((c) => c.code);
}

export const NEGATED = /\b(never|don'?t|do not|not|no longer|instead of|avoid|must not|without|rather than|cannot|can'?t)\b/i;

// Words that are always meant as a script, like any with a ":". Every other one can be a program of a package: tsc is in typescript, changeset in
// @changesets/cli, and neither package.json nor the lockfile of pnpm says so.
const ONLY_A_SCRIPT = /:|^(test|start|build|check|clean|coverage|deploy|dev|docs|e2e|fmt|format|generate|lint|preview|type-?check|watch)$/;

// Which script a command runs: { tool, name, sure, program } or null. `sure` is false where the word may be a binary, and `program` is true where
// nobody can tell it from one.
export function scriptOf(cmd) {
  const part = cmd.trim().replace(/^(?:[A-Z_][A-Z0-9_]*=\S+\s+)+/, '');
  const w = part.split(/\s+/);
  const tool = w[0];
  if (tool === 'make' || tool === 'just') {
    let i = 1;
    while (w[i]?.startsWith('-') || /^\w+=/.test(w[i] ?? '')) { if (w[i] === '-C' || w[i] === '-f') return null; i++; }
    return /^[a-zA-Z][\w.:-]*$/.test(w[i] ?? '') ? { tool, name: w[i], sure: true, shown: `${tool} ${w[i]}` } : null;
  }
  if (!['npm', 'pnpm', 'yarn', 'bun'].includes(tool)) return null;
  let i = 1;
  let ran = false;
  for (; i < w.length; i++) {
    if (/^(-C|--dir|--cwd|--prefix|--filter|-F|-w|--workspace)$/.test(w[i])) {
      if (!(tool === 'pnpm' && w[i] === '-w')) i++;
    } else if (w[i].startsWith('-')) continue;
    else if (tool === 'yarn' && w[i] === 'workspace') i++;
    else if (w[i] === 'run' || w[i] === 'run-script') ran = true;
    else break;
  }
  const name = w[i];
  if (!name || !/^[a-zA-Z@][\w:./@-]*$/.test(name)) return null;
  if (tool === 'bun' && /[./]/.test(name)) return null; // bun runs files too
  const shown = w.slice(0, i + 1).join(' '); // never the arguments: they can hold a key
  const program = !ONLY_A_SCRIPT.test(name);
  if (ran) return { tool, name, sure: true, program: program && (tool === 'yarn' || tool === 'bun'), shown };
  if (tool === 'npm') return ['test', 'start', 'stop', 'restart', 't'].includes(name) ? { tool, name: name === 't' ? 'test' : name, sure: true, shown } : null;
  if (tool === 'bun') return null;
  if (PM_WORDS.has(name)) return null;
  return { tool, name, sure: name === 'test' || name === 'start', program, shown };
}

export const PATHLIKE = /^(?:\.\/)?(?:[\w.@()[\]+-]+\/)+[\w.@()[\]+-]+\.[A-Za-z][A-Za-z0-9]{0,9}$/;

// The words of a heading, without the # it may close with.
export const titleOf = (s) => { let n = s.length; while (s[n - 1] === '#') n -= 1; return s.slice(0, n).trimEnd() || s[0]; };

// Headings outside code blocks that have real text under them. An empty heading, or one with only a <placeholder>, says nothing.
export function sections(text) {
  const all = [];
  let open = [];
  let fenced = false;
  text.split(/\r?\n/).forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fenced = !fenced;
    const h = !fenced && /^(#{1,6})\s+(.+)$/.exec(l);
    if (!h) { for (const s of open) s.body += `${l}\n`; return; }
    const next = { line: i + 1, depth: h[1].length, title: titleOf(h[2]), body: '' };
    open = [...open.filter((s) => s.depth < next.depth), next];
    all.push(next);
  });
  return all.filter((s) => (s.body.replace(/<[^<>\n]+>/g, '').match(/\p{L}/gu) ?? []).length >= 8);
}
