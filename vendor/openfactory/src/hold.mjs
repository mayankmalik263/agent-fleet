// Holds what the rules of a factory refuse. "openfactory rules --write" puts a copy of this file into the project, and a hook of each AI starts it
// before a command or an edit. It reads the pages each time, needs nothing but Node and uses no network. OpenFactory reads rules with it too, so a
// page means the same everywhere. It catches mistakes, and nobody who wants to get around it. Whatever goes wrong in here refuses nothing.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = 1; // one more with each change of this file, so an older copy is found
const SECONDS = 5; // for a program that decides
const MOST = 2000; // letters of a reason

/** The id of a role, a step or a page, from its name or its file's: `qa_lead`, `QA lead` and `2. QA lead` are all `qa-lead`. */
export const idOf = (name) => name.trim().replace(/^\d+\s*[.):-]?\s+/, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** The lines a reader sees as text: what stands in a code block or a comment is empty here, so line numbers stay true. */
export function shown(text) {
  const lines = text.split('\n');
  const closes = lines.reduce((last, l, i) => (l.includes('-->') ? i : last), -1);
  let fence = null;
  let note = false;
  return lines.map((l, i) => {
    if (fence) { const m = /^\s*(`{3,}|~{3,})\s*$/.exec(l); if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null; return ''; }
    let out = '';
    for (let rest = l; ;) {
      if (note) { const end = rest.indexOf('-->'); if (end < 0) return out; note = false; rest = rest.slice(end + 3); }
      const open = rest.replace(/`[^`]*`/g, (c) => ' '.repeat(c.length)).indexOf('<!--');
      if (open < 0 || i > closes || (i === closes && !rest.slice(open).includes('-->'))) { out += rest; break; }
      out += rest.slice(0, open);
      rest = rest.slice(open + 4);
      note = true;
    }
    const m = /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})(.*)$/.exec(out);
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) { fence = m[1]; return ''; }
    return out;
  });
}

/** What a page refuses: its kind and name, the sentence that says why, each line of "## Refuses", and in `bad` the lines nobody can hold. */
export function readRule(text) {
  const all = shown(text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
  const end = /^---\s*$/.test(all[0]) ? all.findIndex((l, i) => i && /^---\s*$/.test(l)) : -1;
  const fact = (k) => { const v = all.slice(1, Math.max(1, end)).map((l) => new RegExp(`^${k}:\\s*(.*)$`).exec(l)?.[1]).find((x) => x !== undefined) ?? ''; return (/^(["'])(.*?)\1/.exec(v.trim())?.[2] ?? v.replace(/(^|\s)#.*$/, '')).trim(); };
  const title = all.findIndex((l, i) => i > end && /^ {0,3}#\s/.test(l));
  const first = all.slice(Math.max(title, end) + 1).join('\n').trim().split(/\n\s*\n|\n(?= {0,3}#)/)[0].replace(/\s+/g, ' ');
  const rule = { kind: fact('kind').toLowerCase(), name: fact('name'), why: (/^#/.test(first) ? '' : /^.*?[.!?](?=\s|$)/.exec(first)?.[0] ?? first).slice(0, 300) || fact('does'), lines: [], bad: [] };
  let on = false;
  all.forEach((l, i) => {
    if (/^ {0,3}#{1,2}\s/.test(l)) { on = /^ {0,3}##\s+Refuses\s*#*\s*$/i.test(l); return; }
    const m = on && /^\s*([-*+]\s|\d+[.)]\s)?\s*(.*?)\s*$/.exec(l);
    const [, word, says] = (m && /^(?:\*\*|__)?([\p{L}-]+)(?:(?:\*\*|__)?\s*:(?:\*\*|__)?)\s*(.*)$/u.exec(m[2])) || [];
    const kind = { command: 'command', edit: 'edit', decides: 'decides' }[word?.toLowerCase()];
    if (!m || !m[2] || (!kind && !m[1])) return; // text between the lines is for people
    const bad = (message) => rule.bad.push({ message, line: i + 1 });
    if (!kind) { bad(/^roles$/i.test(word ?? '') ? '"Roles" stands behind what is refused, on the same line.' : `"${(word ?? m[2]).slice(0, 40)}" is nothing a rule can refuse. A line under "Refuses" begins with Command:, Edit: or Decides:.`); return; }
    const [, what, who] = /^(.*?)[\s,;|(]*(?<=^|[\s,;|(])Roles\s*:\s*(.*)$/i.exec(says) ?? [null, says];
    const roles = who === undefined ? [] : who.split(',').map(idOf).filter(Boolean);
    if (who !== undefined && !roles.length) { bad('"Roles" names nobody. Without it the line holds for everyone.'); return; }
    const [, those, but = ''] = (kind !== 'decides' && /^(.*?)(?:,\s*|\s+)except\s+(.+)$/i.exec(what)) || [null, what];
    // A comma may be part of a command: there one parts two of them when a space or a backtick follows, and never inside backticks.
    const list = (t) => (kind === 'edit' ? t.split(',') : kind === 'decides' ? [t] : t.split(/,(?=[\s`])(?=(?:[^`]*`[^`]*`)*[^`]*$)/)).map((p) => p.trim().replace(/^`(.*)`$/, '$1').trim()).filter(Boolean);
    const [patterns, except] = [list(those), list(but)].map((l2) => (kind === 'edit' ? l2.map((p) => p.replace(/\\/g, '/').replace(/^(\.?\/)+/, '')) : l2));
    if (!patterns.length || patterns.includes('')) bad(`"${word}" says nothing.`);
    else if ([...patterns, ...except].some((p) => /(^|\W)roles?(\*\*)?\s*:(\*\*)?\s/i.test(p))) bad('Who a line holds for stands at its end, as "Roles: builder, cleaner".');
    else if (kind === 'edit' && [...patterns, ...except].some((p) => /^~|(^|\/)\.\.(\/|$)/.test(p))) bad('"Edit" holds for files in the project, by their path from its top folder.');
    else if (kind === 'command' && [...patterns, ...except].some((p) => /[;|\n]|&&|\$\(/.test(p))) bad('A "Command" is one command: those joined with &&, ; or | are read one by one, so give each a line of its own.');
    else rule.lines.push({ kind, patterns, except, roles, line: i + 1 });
  });
  return rule;
}
/** The rules among these pages. One that can't be read is passed over. */
export const rulesFrom = (files, read) => files.flatMap((file) => { try { const r = readRule(read(file)); return r.kind === 'rule' && r.lines.length ? [{ ...r, file }] : []; } catch (e) { process.stderr.write(`openfactory: ${file} can't be read, so it refuses nothing: ${e.message}\n`); return []; } });
/** One line of a rule, as the page has it. */
export const inWords = (l) => `${l.kind[0].toUpperCase()}${l.kind.slice(1)}: ${l.patterns.join(', ')}${l.except.length ? `, except ${l.except.join(', ')}` : ''}`;
const holdsFor = (l, role) => !l.roles.length || l.roles.includes(role);

// `*` stands for anything. Piece by piece, so no pattern takes long.
function fits(text, pattern) {
  const parts = pattern.split(/\*+/);
  if (parts.length === 1) return text === pattern;
  const last = parts.pop();
  let at = parts[0].length;
  if (!text.startsWith(parts.shift())) return false;
  for (const p of parts) { const i = text.indexOf(p, at); if (i < 0) return false; at = i + p.length; }
  return text.length - last.length >= at && text.endsWith(last);
}

/** The commands in a line for a shell, each as its words, whether a word was quoted, and nothing of a quoted text, a heredoc or a comment. */
export function commandsIn(text) {
  const found = [];
  let i = 0;
  const upTo = (stop, more = 0) => { const at = text.indexOf(stop, i); i = at < 0 ? text.length : at + more; };
  // At a "(": a sum in two of them is no command.
  const inside = () => { if (text[i + 1] !== '(') { i += 1; read(')'); return; } let deep = 0; do { deep += { '(': 1, ')': -1 }[text[i]] ?? 0; i += 1; } while (deep && i < text.length); };
  const run = () => { const from = i; if (text[i] === '`') { i += 1; read('`'); } else { i += 1; inside(); } return text.slice(from, i); };
  const runs = () => text[i] === '`' || (text[i] === '$' && text[i + 1] === '(');
  function read(end) {
    let [words, word, quoted, target] = [[], null, false, false];
    const later = [];
    const add = (s) => { word = (word ?? '') + s; };
    const close = () => { if (word !== null) { if (!target) words.push({ text: word, quoted }); target = false; } word = null; quoted = false; };
    const over = () => { close(); if (words.length) found.push(words); words = []; };
    while (i < text.length) {
      const c = text[i];
      if (c === end) { i += 1; break; }
      if (c === '\\') { if (!/^\r?\n/.test(text.slice(i + 1, i + 3))) add(text[i + 1] ?? ''); i += text[i + 1] === '\r' ? 3 : 2; }
      else if (c === "'" || (c === '$' && text[i + 1] === "'")) { quoted ||= word === null; const from = i += c === '$' ? 2 : 1; if (c === '$') while (i < text.length && text[i] !== "'") i += text[i] === '\\' ? 2 : 1; else upTo("'"); add(text.slice(from, i)); i += 1; }
      else if (c === '"') { quoted ||= word === null; add(''); for (i += 1; i < text.length && text[i] !== '"';) { if (runs()) add(run()); else { if (text[i] === '\\' && /["\\$`]/.test(text[i + 1] ?? '')) i += 1; add(text[i]); i += 1; } } i += 1; }
      else if (runs()) add(run());
      else if (c === '$' && text[i + 1] === '{') { const from = i; upTo('}', 1); add(text.slice(from, i)); }
      else if (c === '#' && word === null) upTo('\n');
      else if ((c === '<' || c === '>') && text[i + 1] === '(') add(run());
      else if (c === '<' || c === '>') {
        if (/^\d+$/.test(word ?? '')) word = null; else close();
        const here = /^<<(?!<)-?[ \t]*((?:'[^'\n]*'|"[^"\n]*"|\\.|[^\s;&|<>()'"\\])+)/.exec(text.slice(i, i + 300));
        if (here) { later.push(here[1].replace(/['"\\]/g, '')); i += here[0].length; } else { i += /^(<<<|[<>]{1,2}[&|]?)/.exec(text.slice(i, i + 3))[0].length; target = true; }
      } else if (c === '\n') {
        over();
        i += 1;
        for (const stop of later.splice(0)) while (i < text.length) { const from = i; upTo('\n', 1); if (text.slice(from, i).trim() === stop) break; }
      } else if (c === '&' && text[i + 1] === '>') i += 1;
      else if (c === '(' && text[i + 1] === '(' && word === null && !words.length) inside();
      else if (/[;&|()]/.test(c)) { over(); i += 1; } else if (/\s/.test(c)) { close(); i += 1; } else { add(c); i += 1; }
    }
    over();
  }
  read();
  // What `bash -c` is given is a command, whatever quotes stand around it.
  return found.flatMap((words) => { const at = /^(.*\/)?(ba|z|da|k)?sh$/.test(words[0].text) ? words.findIndex((w) => /^-[a-z]*c$/.test(w.text)) + 1 : 0; return at && words[at] ? [words, ...commandsIn(words[at].text)] : [words]; });
}
const nameOf = (word) => word.replace(/^.*[\\/](?=[^\\/])/, '').replace(/\.exe$/i, '');
const BEFORE = new Set('if then else elif do while until ! { time sudo env command exec builtin nohup nice timeout xargs npx bunx export'.split(' '));
const TAKES = { sudo: /^-[ug]$/, env: /^-u$/, xargs: /^-I$/ }; // options with a word of their own behind them
const sets = (word) => /^\w+(\[[^\]]*\])?\+?=/.test(word); // `A=b` is no program
// One command in each form a rule may mean: as it stands, then without what only starts it, like `sudo` or `A=b`, and with the program's bare name.
function formsOf(words) {
  const forms = [];
  let names = false; // behind `export` stand variables, and no program
  for (let w = words; w.length;) {
    const set = sets(w[0].text);
    const name = set || names ? '' : nameOf(w[0].text);
    if (set) forms.push(w);
    else if (!names) forms.push(w, [{ ...w[0], text: name }, ...w.slice(1)]);
    names ||= name === 'export';
    if (name === 'git' && /^(-C|-c|--git-dir|--work-tree|--no-pager)$/.test(w[1]?.text)) { w = [w[0], ...w.slice(w[1].text === '--no-pager' ? 2 : 3)]; continue; } // where it works is not what it does
    if (!set && !names && (!BEFORE.has(name) || (name === 'command' && /^-p?[vV]/.test(w[1]?.text)))) break; // `command -v x` only asks where x is
    w = w.slice(1);
    while (!set && w.length > 1 && /^(-.*|\d+(\.\d+)?[smhd]?|\{\})$/.test(w[0].text)) w = w.slice(TAKES[name]?.test(w[0].text) ? 2 : 1);
  }
  return forms;
}
const option = (w) => !w.quoted && /^-./.test(w.text);
const short = /^-[A-Za-z]{1,4}$/;
// `whole` is for an exception: it covers a command only when no option and no word is left over.
function fitsCommand(forms, pattern, whole) {
  const want = pattern.replace(/["']/g, '').split(/\s+/);
  const options = want.filter((w, i) => i && /^-./.test(w));
  const rest = want.filter((w) => !options.includes(w)).join(' ');
  return forms.some((words) => {
    if (sets(words[0].text) && !want[0].includes('=')) return false;
    if (!options.length) return fits(words.map((w) => w.text).join(' '), rest);
    const given = words.slice(1).filter(option).map((w) => w.text);
    const letters = given.filter((g) => short.test(g)).join('');
    const plain = [words[0], ...words.slice(1).filter((w) => !option(w))].map((w) => w.text).join(' ');
    const own = options.filter((o) => short.test(o)).join('');
    if (whole && !given.every((g) => options.some((o) => fits(g, o)) || (short.test(g) && [...g.slice(1)].every((x) => own.includes(x))))) return false;
    const more = !whole || (want.at(-1).endsWith('*') && options.includes(want.at(-1)));
    return options.every((o) => given.some((g) => fits(g, o)) || (short.test(o) && [...o.slice(1)].every((x) => letters.includes(x)))) && (fits(plain, rest) || (more && fits(plain, `${rest} *`)));
  });
}
const any = (l, test) => l.patterns.some((p) => test(p)) && !l.except.some((p) => test(p, true));
/** The first line of these rules that refuses a command to this role, with its rule. */
export function refusedCommand(rules, command, role) {
  const lines = rules.flatMap((rule) => rule.lines.filter((l) => l.kind === 'command' && holdsFor(l, role)).map((line) => ({ rule, line })));
  const all = lines.length ? commandsIn(command).map(formsOf) : [];
  // Each form is held to the page as it stands, and then a program the page names with its path is held by its name too.
  return lines.find(({ line }) => all.some((forms) => any(line, (p, whole) => fitsCommand(forms, p, whole) || (/^[^\s*=]*\/[^\s/*]+/.test(p) && fitsCommand(forms, p.replace(/^\S*\//, ''), whole)))));
}
// Each "/" is held as two, so that "**/" can stand between them for no folder at all.
const wide = (p) => `/${p}`.replace(/(\/\*\*+(?=\/))+\/|\//g, (m) => (m === '/' ? '//' : '/*/'));
const fitsFile = (file, p) => fits(wide(file), wide(p)) || fits(wide(file), wide(`${p.replace(/\/$/, '')}/*`));
/** The same for files, by their path from the top folder. A pattern that names a folder means all in it. */
export function refusedFile(rules, files, role) {
  for (const rule of rules) for (const line of rule.lines) if (line.kind === 'edit' && holdsFor(line, role)) for (const file of files) if (any(line, (p) => fitsFile(file, p))) return { rule, line, file };
  return undefined;
}

// Where a path really leads, also one that isn't there yet.
function real(file, deep = 0) {
  try { return fs.realpathSync.native(file); } catch { /* not there, or a link to nothing */ }
  let to;
  try { to = fs.readlinkSync(file); } catch { /* no link */ }
  if (to !== undefined && deep < 20) return real(path.resolve(path.dirname(file), to), deep + 1);
  return path.dirname(file) === file ? file : path.join(real(path.dirname(file), deep), path.basename(file));
}
// The repository a folder is a checkout of, or null when it is the top of none.
function repo(dir) {
  try { return real(fs.statSync(path.join(dir, '.git')).isDirectory() ? path.join(dir, '.git') : path.resolve(dir, /^gitdir: (.*?)([\\/]worktrees[\\/][^\\/]+)?\s*$/.exec(fs.readFileSync(path.join(dir, '.git'), 'utf8'))[1])); } catch { return null; }
}
const above = (dir) => [dir, ...(path.dirname(dir) === dir ? [] : above(path.dirname(dir)))];
/** A path as a rule names it: from the top of the project, by its name and by where its links lead. In another worktree of the project it counts from there. */
export function fromTop(top, file) {
  const home = above(top).find(repo);
  const out = new Set();
  for (const p of new Set([file, real(file)])) for (const dir of above(p)) {
    const at = real(dir);
    const from = at === top ? dir : home && at !== home && repo(dir) === repo(home) ? path.join(dir, path.relative(home, top)) : null;
    const to = from && path.relative(from, p).split(path.sep).join('/');
    if (to && !/^\.\.(\/|$)/.test(to)) out.add(to);
  }
  return [...out];
}

/** What an AI is about to do, from what its hook gets. They name the same things differently, and nothing here asks which one it is. */
export function about(input) {
  const args = input.tool_input ?? input.toolInput ?? input.toolCall?.args ?? {};
  const tool = String(input.tool_name ?? input.toolName ?? input.toolCall?.name ?? '');
  if (/^mcp/i.test(tool)) return {};
  const said = args.command ?? args.CommandLine;
  const command = Array.isArray(said) ? said.map((w) => (/^[\w./:=-]+$/.test(w) ? w : `'${String(w).replace(/'/g, "'\\''")}'`)).join(' ') : typeof said === 'string' ? said : undefined;
  const patch = [command, args.input, args.patch].find((t) => typeof t === 'string' && t.includes('*** Begin Patch'));
  if (patch && (/patch/i.test(tool) || commandsIn(patch).some((w) => nameOf(w[0].text) === 'apply_patch'))) return { files: [...patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+?)\s*$/gm)].map((m) => m[1]) };
  if (command !== undefined) return { command };
  const file = ['file_path', 'notebook_path', 'path', 'Path', 'filePath', 'target_file', 'TargetFile'].map((k) => args[k]).find((v) => typeof v === 'string');
  return file && /edit|write|replace|delete|patch|create|move|rename/i.test(tool) ? { files: [file] } : {};
}

// Asks a program of the team. Only 0 and 2 are an answer.
function ask(program, what, top) {
  return new Promise((resolve) => {
    let [said, how] = ['', ''];
    const [file, ...args] = program.split(/\s+/);
    const apart = process.platform !== 'win32';
    const child = spawn(file, args, { cwd: top, detached: apart, windowsHide: true });
    const end = () => { try { if (apart) process.kill(-child.pid, 'SIGKILL'); else child.kill(); } catch { /* it has ended */ } };
    const timer = setTimeout(() => { how = `was stopped after ${SECONDS} seconds`; end(); }, SECONDS * 1000);
    const over = (code) => { clearTimeout(timer); end(); resolve({ refused: !how && code === 2, said: said.trim(), wrong: how || ([0, 2].includes(code) ? '' : `ended with ${code === null ? 'a signal' : `code ${code}`}`) }); };
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8').on('data', (d) => { if (said.length < MOST) said = (said + d).slice(0, MOST); });
    child.on('error', (e) => { how ||= `could not start (${e.code ?? e.message})`; over(null); });
    child.on('exit', (code) => { const late = setTimeout(over, 300, code); child.on('close', () => { clearTimeout(late); over(code); }); }); // what it left running may hold its output open
    child.stdin.on('error', () => { /* it reads nothing */ });
    child.stdin.end(JSON.stringify(what));
  });
}

async function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const home = path.dirname(real(fileURLToPath(import.meta.url)));
  const top = path.dirname(home);
  const list = (dir) => { try { return fs.readdirSync(path.join(home, dir)).sort(); } catch { return []; } };
  const parts = ['', ...list('departments').map((d) => `departments/${d}/`)];
  const pages = parts.flatMap((p) => list(`${p}extensions`).filter((f) => f.endsWith('.md')).map((f) => `${p}extensions/${f}`));
  const rules = rulesFrom(pages, (f) => fs.readFileSync(path.join(home, f), 'utf8'));
  // A step that OpenFactory starts says the role. Else an AI may say which of its agents this is, and that is one when it has a page.
  const its = idOf(String(input.agent_type ?? ''));
  const role = process.env.OPENFACTORY_ROLE || (its && parts.some((p) => list(`${p}roles`).some((f) => f.endsWith('.md') && idOf(f.slice(0, -3)) === its)) ? its : undefined);
  const { command, files } = about(input);
  const paths = files && [...new Set(files.flatMap((f) => fromTop(top, path.resolve(input.cwd ?? top, f))))];
  let no = command !== undefined ? refusedCommand(rules, command, role) : paths ? refusedFile(rules, paths, role) : undefined;
  if (!no && (command !== undefined || paths?.length)) {
    const what = { what: paths ? 'edit' : 'command', ...(paths ? { paths } : { command }), ...(role ? { role } : {}), folder: top };
    const asked = rules.flatMap((rule) => rule.lines.filter((l) => l.kind === 'decides' && holdsFor(l, role)).map((line) => ({ rule, line })));
    const answers = await Promise.all(asked.map(async (a) => ({ ...a, ...await ask(a.line.patterns[0], what, top) })));
    for (const a of answers) if (a.wrong) fs.writeSync(2, `openfactory: "${a.line.patterns[0]}" of the rule "${a.rule.name}" ${a.wrong}, so it refused nothing.\n`);
    no = answers.find((a) => a.refused);
  }
  const why = no && `Refused by the rule "${no.rule.name}" (${path.basename(home)}/${no.rule.file}): ${no.said || no.rule.why}`;
  // Three ways to say no. The first two are for an AI that reads the reason only from an answer in its own form. Where an answer that isn't whole
  // refuses, nothing is printed when it may happen.
  const own = input.toolCall || input.toolName ? { decision: 'deny', reason: why } : input.cursor_version ? { permission: 'deny', user_message: why, agent_message: why } : null;
  if (own) { if (why || input.toolCall) fs.writeSync(1, JSON.stringify(why ? own : {})); }
  else if (why) { fs.writeSync(2, `${why}\n`); return 2; } else fs.writeSync(1, '{}');
  return 0;
}
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) main().then((code) => process.exit(code), (e) => { fs.writeSync(2, `openfactory: the rules could not be read, so nothing was refused: ${e.message}\n`); process.exit(1); });
