// What a task changed so far, read from its worktree in one go: the files with their counts, the change line by line, and a mark that is another one
// as soon as any of it is. The list, the lines and the person's yes all rest on the same reading.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { clean } from './keys.mjs';
import { git } from './read.mjs';
import { isReview } from './flow.mjs';
import { head } from './run.mjs';

const SHOWN = 400; // lines of a change on the screen
const LONG = 200_000; // of one new file
/** Another one when a step began or ended. */
export const stageOf = (run) => `${run.steps.length} ${!!run.steps.at(-1)?.running}`;
const WIDE = 500; // signs of one line, more than any window shows
const tidy = (l) => { const t = clean(l.replace(/\t/g, '  ')); return t.length > WIDE ? `${t.slice(0, WIDE).replace(/[\ud800-\udbff]$/, '')}…` : t; };
const named = (l) => l.slice(4).replace(/\t$/, '').replace(/^"(.*)"$/, '$1').replace(/^[ab]\//, '');

/** What `git diff` printed, as lines of a kind. Each part says how many lines it has, so what a file holds is never taken for a heading. */
export function linesOf(patch) {
  const all = [];
  let [old, now] = [0, 0];
  for (const l of patch.split('\n')) {
    if ((old > 0 || now > 0) && /^[ +-]/.test(l)) {
      if (l[0] !== '+') old--;
      if (l[0] !== '-') now--;
      all.push({ kind: l[0], text: tidy(l) });
      continue;
    }
    const part = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l);
    if (part) { [old, now] = [Number(part[1] ?? 1), Number(part[2] ?? 1)]; all.push({ kind: '@', text: tidy(l) }); } else if (l.startsWith('diff --git ')) all.push({ kind: 'file', text: tidy(l.slice(11).replace(/^"?a\/(.*?)"? "?b\/.*$/, '$1')) });
    else if (/^(---|\+\+\+) (?!\/dev\/null)/.test(l)) all.findLast((x) => x.kind === 'file').text = tidy(named(l));
    else if (/^(new file|deleted file|old mode|new mode|rename|copy|Binary|\\)/.test(l)) all.push({ kind: 'note', text: tidy(l) });
  }
  return all;
}

// A new file Git does not know yet, as it stands there. A link is only named: what it leads to may be outside.
function fresh(work, file) {
  const at = path.join(work, file);
  const top = [{ kind: 'file', text: tidy(file) }];
  try {
    const s = fs.lstatSync(at);
    if (!s.isFile()) return [...top, { kind: 'note', text: s.isSymbolicLink() ? `new link to ${tidy(fs.readlinkSync(at))}` : 'a folder of its own, not shown here' }];
    const text = head(at, LONG);
    if (text.includes('\0')) return [...top, { kind: 'note', text: 'new file, not text' }];
    return [...top, { kind: 'note', text: `new file${s.size > LONG ? ', the beginning of it' : ''}` }, ...text.replace(/\n$/, '').split('\n').filter((l, i, a) => l || a.length > 1).map((l) => ({ kind: '+', text: tidy(`+${l}`) }))];
  } catch (e) { return [...top, { kind: 'note', text: `can't be read: ${clean(e.message)}` }]; }
}

// Whether any file is another one than the last review saw, whoever changed, deleted or restored it. Each step keeps an index of all files at its
// end, and Git compares the folder with that. A task of an older version may have none: then the time of the files has to do.
function sinceReview(run, seen) {
  const s = run.steps.findLast((x) => x.ok && !x.only && isReview(run, x));
  if (!s) return false;
  const index = path.join(run.at ?? '', `${s.n}.after`);
  if (run.at && fs.existsSync(index)) {
    const env = { GIT_INDEX_FILE: index, GIT_OPTIONAL_LOCKS: '0' };
    const [other, more] = [['diff', '--name-only', '--no-ext-diff', '--no-textconv'], ['ls-files', '--others', '--exclude-standard']].map((a) => git(run.work, a, { env, timeout: 5000 }));
    if (other.status === 0 && more.status === 0) return !!(other.stdout + more.stdout).trim();
  }
  const ended = Date.parse(s.began) + ((s.seconds ?? 0) + 2) * 1000;
  return seen.some((x) => Number(x.slice(x.lastIndexOf(' ') + 1)) > ended);
}

/** What a task changed, against where it began. `error` says why nobody can tell, which is not the same as no change. */
export function changesOf(run) {
  const base = { id: `task:${run.id}`, as: stageOf(run), work: run.work, files: [], plus: 0, minus: 0, lines: [], more: 0, later: false };
  const ask = (...args) => {
    const r = git(run.work, args, { timeout: 5000 });
    if (r.status !== 0) throw new Error((r.stderr || r.error?.message || 'Git gave no answer').trim().split('\n')[0]);
    return r.stdout;
  };
  const diff = (...how) => ask('-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', ...how, run.base, '--');
  try {
    if (!fs.existsSync(run.work)) throw new Error('its folder is gone');
    const patch = diff();
    const files = [];
    const counts = diff('--numstat', '-z').split('\0').filter(Boolean);
    // Of a file that was renamed, the old and the new name follow by themselves.
    for (let i = 0; i < counts.length; i++) { const [plus, minus, ...name] = counts[i].split('\t'); const file = name.join('\t') || counts[i += 2]; files.push({ file, plus: Number(plus) || 0, minus: Number(minus) || 0 }); }
    const more = ask('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean);
    const seen = [...files.map((f) => f.file), ...more].map((f) => { try { const s = fs.lstatSync(path.join(run.work, f)); return `${f} ${s.size} ${s.mtimeMs}`; } catch { return `${f} gone`; } });
    const lines = linesOf(patch);
    let left = 0;
    for (const f of more) if (lines.length < SHOWN) for (const l of fresh(run.work, f)) lines.push(l); else left++;
    return {
      ...base, files: clean([...files, ...more.map((file) => ({ file, plus: null, minus: 0 }))]), plus: files.reduce((n, f) => n + f.plus, 0), minus: files.reduce((n, f) => n + f.minus, 0), later: sinceReview(run, seen),
      lines: lines.slice(0, SHOWN), more: Math.max(0, lines.length - SHOWN), left, stamp: crypto.createHash('sha1').update(patch).update(seen.slice(files.length).join('\0')).digest('hex'),
    };
  } catch (e) { return { ...base, error: clean(e.message), stamp: `error ${e.message}` }; }
}
