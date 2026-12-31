// What the Git history shows about the work. Counts only: no names, no messages.
import { git, TEST_FILE } from './read.mjs';

export const WEEKS = 12;
const DAY = 86_400_000;
const CODE = /\.(m?[jt]sx?|cjs|py|go|rs|rb|java|kts?|swift|cs|cpp|cc|c|h|hpp|php|ex|exs|scala|dart|vue|svelte|sql|sh)$/i;
// By bot name or by the address agents sign with. A first name proves nothing: people are called Claude and Devin too.
const AGENT = /\b(claude|codex|copilot|cursor|devin|jules|gemini|grok|opencode|amp|aider)[\w-]*\[bot\]|\bnoreply@(anthropic\.com|openai\.com|x\.ai|opencode\.ai|aider\.chat)|codex@openai\.com|\+copilot@users\.noreply\.github\.com|cursoragent@cursor\.com|aider@aider\.chat|amp@ampcode\.com|\(aider\)/i;
const MOST = 20_000;
// Git's own settings may ask to check signatures, which starts another program.
const LOG = ['log', '--no-show-signature', '--no-ext-diff', '--no-textconv'];

export function history(root, instructions = [], today = new Date()) {
  const now = today.getTime();
  const r = git(root, [...LOG, '--no-merges', '--no-renames', '-z', '-n', String(MOST), `--since=${new Date(now - WEEKS * 7 * DAY).toISOString()}`, '--relative', '--name-only', '--format=%x1e%ct%x1f%an <%ae>%x1f%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)%x1f%s%x1f', '--', '.']);
  if (r.status !== 0 || git(root, ['rev-parse', '--verify', '-q', 'HEAD']).status !== 0) return null;
  const commits = r.stdout.split('\x1e').slice(1).map((c) => {
    const [time, author, helpers, subject, files = ''] = c.split('\x1f');
    const names = files.split(/[\0\n]/).filter(Boolean);
    const test = names.some((f) => TEST_FILE.test(f));
    return { ago: Math.max(0, (now - Number(time) * 1000) / DAY), agent: AGENT.test(`${author} ${helpers}`), undone: /^Revert\b/.test(subject), code: names.some((f) => CODE.test(f) && !TEST_FILE.test(f)), test };
  });
  const weeks = Array(WEEKS).fill(0);
  for (const c of commits) weeks[Math.max(0, WEEKS - 1 - Math.floor(c.ago / 7))]++;
  const recent = commits.filter((c) => c.ago < 28);
  const code = recent.filter((c) => c.code);
  const files = instructions.flatMap((file) => {
    const [hash, time] = git(root, [...LOG, '-1', '--format=%H %ct', '--', file]).stdout.trim().split(' ');
    if (!hash) return [];
    return [{ file, days: Math.max(0, Math.floor((now - Number(time) * 1000) / DAY)), since: Number(git(root, ['rev-list', '--count', '--no-merges', `${hash}..HEAD`, '--', '.']).stdout) }];
  });
  return {
    weeks, partial: commits.length >= MOST || git(root, ['rev-parse', '--is-shallow-repository']).stdout.trim() === 'true',
    recent: { commits: recent.length, agent: recent.filter((c) => c.agent).length, code: code.length, tested: code.filter((c) => c.test).length, undone: recent.filter((c) => c.undone).length },
    instructions: files,
  };
}
