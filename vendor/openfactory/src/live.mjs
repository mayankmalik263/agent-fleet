// Which projects have a coding agent open on this computer now. Claude Code keeps a small file for each open session in its settings folder;
// this reads the folder, the name and the state from it, never what was said. Only `ps` is started, to tell whether a process is still the
// one that wrote its file, and nothing is written.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { within } from './read.mjs';
import { home, starts } from './run.mjs';

const DAY = 86_400_000;
const RECENT_MS = 30 * 60_000; // between two answers an agent waits for its person, and the factory still runs
const small = (file) => { try { const s = fs.statSync(file); return s.isFile() && s.size < 100_000 ? fs.readFileSync(file, 'utf8') : ''; } catch { return ''; } };
const entries = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Someone with several accounts has a settings folder for each: ~/.claude, ~/.claude-work, or ~/.claude-accounts/work.
function sessionFiles(top) {
  const own = entries(top).filter((n) => /^\.claude(-|$)/.test(n)).map((n) => path.join(top, n));
  const more = own.filter((d) => path.basename(d) !== '.claude').flatMap((d) => entries(d).map((n) => path.join(d, n)));
  const folders = new Set([...own, ...more, ...(process.env.CLAUDE_CONFIG_DIR ? [path.resolve(process.env.CLAUDE_CONFIG_DIR)] : [])].map((d) => real(path.join(d, 'sessions'))));
  return [...folders].flatMap((d) => entries(d).filter((n) => /^\d+\.json$/.test(n)).map((n) => path.join(d, n)));
}

/** The project a folder belongs to: its main copy, also from inside a worktree. Null outside Git. */
export function projectOf(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return null;
  for (let at = dir; ; at = path.dirname(at)) {
    const dot = path.join(at, '.git');
    let s;
    try { s = fs.statSync(dot); } catch { /* one folder up */ }
    const branch = (git) => /^ref: refs\/heads\/(.+)/.exec(small(path.join(git, 'HEAD')))?.[1].trim() ?? '';
    if (s?.isDirectory()) return { root: real(at), branch: branch(dot) };
    if (s?.isFile()) {
      const to = /^gitdir: (.+)/.exec(small(dot))?.[1].trim();
      if (!to) return null;
      const git = path.resolve(at, to);
      const shared = small(path.join(git, 'commondir')).trim();
      const main = shared ? path.resolve(git, shared) : '';
      return { root: path.basename(main) === '.git' ? real(path.dirname(main)) : real(at), branch: branch(git) };
    }
    if (path.dirname(at) === at) return null;
  }
}

/** The open agents, each with its project. One that `openfactory run` started is left out, because its task says more. */
export function agents(top = os.homedir(), now = Date.now()) {
  const ours = real(home());
  const files = sessionFiles(top);
  const pidOf = (file) => Number(path.basename(file, '.json'));
  const began = starts([...new Set(files.map(pidOf))].filter(alive), top);
  return files.flatMap((file) => {
    let s;
    try { s = JSON.parse(small(file)); } catch { return []; }
    if (typeof s?.cwd !== 'string' || !alive(pidOf(file)) || within(ours, real(s.cwd))) return [];
    const p = projectOf(s.cwd);
    if (!p) return [];
    // A session that was cut off leaves its file, and another program may have its number now. The file says when its process started, in UTC,
    // so the two are compared. Where that can't be read, a file from before the computer started, or busy without a word for a day, counts as cut off.
    const moment = (v) => (Number.isFinite(v) && v > 0 && v <= now + DAY ? v : 0);
    const at = moment(s.statusUpdatedAt ?? s.updatedAt);
    const told = /^[A-Z][a-z]{2} [A-Z][a-z]{2} /.test(s.procStart ?? '') ? Date.parse(`${s.procStart} UTC`) : NaN;
    const known = began.has(pidOf(file)) && !Number.isNaN(told);
    if (known ? Math.abs(began.get(pidOf(file)) - told) > 120_000 : Math.max(at, moment(s.startedAt)) < now - os.uptime() * 1000 - 300_000) return [];
    const busy = (s.status === 'busy' || s.status === 'shell') && (known || now - at < DAY);
    return [{ root: p.root, id: typeof s.sessionId === 'string' ? s.sessionId : null, who: typeof s.name === 'string' && s.name.trim() ? s.name : 'an agent', what: p.branch || path.basename(s.cwd) || 'at work', since: at ? new Date(at).toISOString() : null, busy, recent: busy || now - at < RECENT_MS }];
  });
}

/** The projects where one of them works, or did a moment ago. A folder for temporary things is no factory. */
export function running(open) {
  const no = [os.tmpdir(), '/tmp', '/var/tmp'].map(real);
  const own = real(os.homedir());
  return [...new Set(open.filter((a) => a.recent).map((a) => a.root))].filter((r) => r !== own && !no.some((d) => within(d, r)));
}
