// The audit as text for a person or an agent to read.
import { clean } from './keys.mjs';
import { ROWS } from './standard.mjs';

export const STATE = { pass: 'Pass', fail: 'Fail', ask: 'Ask', skip: 'Skip' };
export const MARK = { problem: '✗', missing: '+', warn: '!', ask: '?', info: 'i' };
const START = { setup: 'a project with an agent setup', code: 'code with no agent setup yet', empty: 'an empty folder' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const where = (f) => (f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '');

// What the audit proved and what it was told are never one number.
export const score = (r) => `${r.met} of ${r.rows.length} rows pass${r.onWord ? `, ${r.onWord} of them on the team's word` : ''}${r.facts?.standard?.without?.length ? `, and ${r.facts.standard.without.length} of OpenFactory's rows are left out` : ''}`;

export function toText(r) {
  const about = [START[r.facts.start], r.facts.stacks.join(', '), r.facts.packageManager, r.facts.tests.files && `${r.facts.tests.files} test file${r.facts.tests.files === 1 ? '' : 's'}`, r.facts.agents.length && `set up for ${r.facts.agents.join(', ')}`].filter(Boolean);
  const out = [`OpenFactory: ${score(r)}`, `Found ${about.join(' · ')}`];
  const mine = r.facts.standard;
  if (mine) out.push(`Held to this factory's own standard: ${mine.own} ${mine.own === 1 ? 'row' : 'rows'} of its own${mine.without.length ? `, and without these of OpenFactory: ${mine.without.join(', ')}` : ''}`);
  out.push(...rowsOf(r));
  for (const d of r.departments ?? []) out.push('', `DEPARTMENT ${d.title} (${d.facts.factory.home}): ${score(d)}`, ...rowsOf(d));
  out.push('', "✗ broken   + missing   ? the repo can't show it   ! worth a look, doesn't fail   i note");
  return out.join('\n');
}

function rowsOf(r) {
  const out = [];
  for (const station of [...new Set(ROWS.map((x) => x.station))].filter((s) => r.rows.some((x) => x.station === s))) {
    out.push('', station.toUpperCase());
    for (const row of r.rows.filter((x) => x.station === station)) {
      out.push(`${STATE[row.state].padEnd(5)}${row.title}  (${row.id}${row.own ? ", the team's own" : ''})`);
      if (row.said) out.push(`       Said by the team on ${row.on}, not checked here: ${row.said}`);
      const mine = r.findings.filter((f) => f.row === row.id && !(row.said && ['missing', 'ask'].includes(f.level)));
      if (!row.said && row.evidence.length) out.push(`       ${row.evidence.slice(0, 3).map((e) => `${e.what}: ${where(e) || 'yes'}`).join(', ')}${row.evidence.length > 3 ? ` and ${row.evidence.length - 3} more` : ''}`);
      for (const f of mine.slice(0, 10)) out.push(`     ${MARK[f.level]} ${where(f) ? `${where(f)}  ` : ''}${f.message}`);
      if (mine.length > 10) out.push(`     … and ${mine.length - 10} more (--json shows all)`);
    }
  }
  return out;
}

export const AFTER = 'Nothing is open. Build something, and run this again next week.';
export const percent = (n, of) => (of ? Math.floor((n / of) * 100) : 0); // so 100% means all of them
export const ago = (days) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`);
/** What keeps a row from passing, in the main factory and in every department, what is broken first. */
export function next(r, most = 8) {
  const unmet = (t) => t.findings.filter((f) => ['fail', 'ask'].includes(t.rows.find((x) => x.id === f.row)?.state));
  const key = (f) => `${f.file ?? ''}|${f.message}`;
  const said = new Set(unmet(r).map(key));
  const all = [...unmet(r), ...(r.departments ?? []).flatMap((d) => unmet(d).filter((f) => !said.has(key(f))).map((f) => ({ ...f, message: `${d.title}: ${f.message}` })))];
  return ['problem', 'missing', 'ask'].flatMap((level) => all.filter((f) => f.level === level)).slice(0, most);
}

// The same facts as the page, for a terminal. `paint` colours a word, or leaves it.
export function toBoard(r, h, { name, paint = (s) => s }) {
  const state = { pass: ['✓', 'green'], skip: ['–', 'dim'], ask: ['?', 'yellow'], fail: ['✗', 'red'] };
  const bar = (share) => paint('█'.repeat(Math.round(share / 5)), 'violet') + paint('░'.repeat(20 - Math.round(share / 5)), 'dim');
  const out = [`${name}: ${score(r)}`, '', `  ${r.rows.map((x) => paint('███', state[x.state][1])).join(' ')}`, ''];
  for (const s of [...new Set(ROWS.map((x) => x.station))]) out.push(`  ${s.toUpperCase().padEnd(7)}${r.rows.filter((x) => x.station === s).map((x) => `${paint(state[x.state][0], state[x.state][1])} ${x.id}${x.own ? ' (own)' : ''}`).join('   ')}`);
  if (h) {
    const max = Math.max(...h.weeks, 1);
    const { commits, agent, code, tested, undone } = h.recent;
    out.push('', `COMMITS EACH WEEK, ${h.weeks.length} WEEKS`, `  ${paint(h.weeks.map((n) => (n ? '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor((n / max) * 7.99))] : '·')).join(' '), 'violet')}   most ${Math.max(...h.weeks)}, this week ${h.weeks.at(-1)}`);
    out.push('', 'THE LAST 4 WEEKS', `  Commits                     ${commits}`);
    if (commits) out.push(`  Written with an agent       ${bar(percent(agent, commits))} ${percent(agent, commits)}%  (${agent} of ${commits})`);
    if (code) out.push(`  Code that came with a test  ${bar(percent(tested, code))} ${percent(tested, code)}%  (${tested} of ${code})`);
    out.push(`  Undone again                ${undone}`);
    if (h.partial) out.push("  This counts only part of the history, so the real numbers can be higher.");
    if (h.instructions.length) out.push('', 'INSTRUCTIONS', ...h.instructions.map((f) => `  ${f.file}: last changed ${ago(f.days)}, ${f.since} commit${f.since === 1 ? '' : 's'} since`));
  } else out.push('', 'No numbers of the work: Git shows no history here. They start with the first commit.');
  const todo = next(r, 5);
  if (r.departments) out.push('', 'DEPARTMENTS', ...r.departments.map((d) => `  ${paint(d.meets ? '✓' : '✗', d.meets ? 'green' : 'red')} ${d.title}: ${score(d)}`));
  out.push('', 'NEXT', ...(todo.length ? todo.map((f) => `  ${MARK[f.level]} ${where(f) ? `${where(f)}  ` : ''}${f.message}`) : [`  ${AFTER}`]));
  return out.join('\n');
}

export function toDiff(earlier, after) {
  const before = clean(earlier); // it comes from a file
  const teams = (Array.isArray(before.departments) ? before.departments : []).filter((d) => Array.isArray(d?.rows) && Array.isArray(d.findings));
  const out = [diffOf(before, after)];
  for (const d of after.departments ?? []) out.push(`DEPARTMENT ${d.title}\n${diffOf(teams.find((t) => t.id === d.id), d)}`);
  for (const t of teams) if (!after.departments?.some((d) => d.id === t.id)) out.push(`DEPARTMENT ${t.title}\nIt is no longer here.`);
  return out.join('\n\n');
}

function diffOf(earlier, after) {
  const before = earlier ?? { rows: [], findings: [] };
  const own = new Set([...before.rows, ...after.rows].filter((x) => x.own).map((x) => x.id));
  const key = (f) => (own.has(f.row) ? [f.row, f.id] : [f.id, f.file ?? '', f.message]).join('|'); // a team may reword its rule
  const now = new Set(after.findings.map(key));
  const old = new Set(before.findings.map(key));
  const kept = new Set(after.rows.map((x) => x.id)); // a rule the team took out is not a fix
  const shown = (f) => ['problem', 'warn', 'missing'].includes(f.level);
  const fixed = before.findings.filter((f) => shown(f) && kept.has(f.row) && !now.has(key(f)) && !after.findings.some((x) => x.row === f.row && x.level === 'ask' && f.level === 'missing')); // a question is not a fix;
  const added = after.findings.filter((f) => shown(f) && !old.has(key(f)));
  const line = (mark, f) => `  ${mark} ${f.file ? `${f.file}  ` : ''}${f.message}`;
  const out = [`Before: ${earlier ? score(before) : 'not there yet'}`, `After:  ${score(after)}`, ''];
  for (const a of after.rows) out.push(`${cap(a.station).padEnd(6)} ${a.id.padEnd(14)} ${(STATE[before.rows.find((b) => b.id === a.id)?.state] ?? 'New').padEnd(4)} → ${STATE[a.state]}${a.said ? ` (said by the team on ${a.on})` : ''}`);
  if (fixed.length) out.push('', `Fixed (${fixed.length})`, ...fixed.map((f) => line('✓', f)));
  if (added.length) out.push('', `New since then (${added.length})`, ...added.map((f) => line(MARK[f.level], f)));
  return out.join('\n');
}
