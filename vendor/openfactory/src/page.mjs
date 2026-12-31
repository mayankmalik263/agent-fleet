// The report as one page that stands alone: no script, nothing loaded from anywhere.
import { AFTER, ago, MARK, next, percent, STATE, score } from './report.mjs';
import { ROWS } from './standard.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const ICON = { pass: '✓', skip: '–', ask: '?', fail: '✗' };
const SAY = { find: 'The work shows up by itself', build: 'The agent knows how you build', check: 'It proves its own work', ship: 'People decide what goes in' };
const CSS = `:root{color-scheme:light dark;--bg:#fff;--card:#fafaf8;--line:#e8e8e5;--edge:#dededa;--text:#20201f;--soft:#60605d;--accent:#6550b5;--pass:#1a7a42;--fail:#c2412d;--ask:#876500}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#191919;--line:#2e2e2e;--edge:#050608;--text:#f5f5f4;--soft:#969693;--accent:#9c9afe;--pass:#35a566;--fail:#e0705a;--ask:#e8ba8a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:1040px;margin:0 auto;padding:48px 24px 64px}h1{font-size:34px;line-height:1.15;margin:0 0 6px;letter-spacing:-.02em}h2{font-size:20px;margin:48px 0 16px}h3{font-size:15px;margin:0}
p{margin:0}.soft{color:var(--soft)}.small{font-size:14px}a{color:var(--accent)}
.card{background:var(--card);border:1.5px solid var(--line);border-radius:14px;box-shadow:0 6px 0 var(--edge);padding:20px}
.grid{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(218px,1fr))}.tile{display:flex;flex-direction:column}.tile .bar{margin-top:auto}.tile .small{margin-bottom:12px}
.line{display:flex;gap:8px;margin:28px 0 0}.block{flex:1;height:38px;border-radius:9px;color:var(--bg);display:grid;place-items:center;font-weight:700;box-shadow:0 5px 0 var(--edge)}
.pass{--c:var(--pass)}.skip{--c:var(--soft)}.ask{--c:var(--ask)}.fail{--c:var(--fail)}.block{background:var(--c)}
.row{display:flex;gap:10px;margin-top:12px;font-size:14px;line-height:1.4}.dot{flex:none;width:20px;height:20px;border-radius:6px;background:var(--c);color:var(--bg);display:grid;place-items:center;font-size:12px;font-weight:700}
.big{font-size:32px;font-weight:650;line-height:1.2;letter-spacing:-.02em}.bar{height:8px;border-radius:4px;background:var(--line);margin-top:12px;overflow:hidden}.bar i{display:block;height:100%;border-radius:4px;background:var(--accent)}
svg{display:block;width:100%;height:auto}svg text{font:12px Inter,-apple-system,"Segoe UI",sans-serif;fill:var(--soft)}.col{fill:var(--accent)}g:hover>.col{opacity:.75}
ol{margin:0;padding:0;list-style:none}li{display:flex;gap:12px;padding:14px 0;border-top:1.5px solid var(--line)}li:first-child{border:0;padding-top:0}li:last-child{padding-bottom:0}code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{text-align:left;padding:9px 12px 9px 0;border-top:1.5px solid var(--line);font-variant-numeric:tabular-nums}tr:first-child th{border:0}details{margin-top:14px}summary{cursor:pointer;color:var(--soft);font-size:14px}`;

function chart(weeks, day) {
  const [w, h, top, base] = [960, 190, 18, 160];
  const max = Math.max(...weeks, 1);
  const step = w / weeks.length;
  const starts = weeks.map((_, i) => new Date(day - (weeks.length - i) * 7 * 86_400_000).toISOString().slice(0, 10));
  const cols = weeks.map((n, i) => {
    const high = n ? Math.max(4, (n / max) * (base - top - 6)) : 0;
    const [x, y, r] = [i * step + step / 2 - 14, base - high, Math.min(4, high)];
    const label = n && (n === max || i === weeks.length - 1) ? `<text x="${x + 14}" y="${y - 6}" text-anchor="middle">${n}</text>` : '';
    return `<g><title>Seven days from ${starts[i]}: ${n} commit${n === 1 ? '' : 's'}</title><rect x="${i * step}" y="0" width="${step}" height="${h}" fill="transparent"/>${n ? `<path class="col" d="M${x} ${base}V${y + r}q0-${r} ${r}-${r}h${28 - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>` : ''}${label}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Commits in each of the last ${weeks.length} weeks: ${weeks.join(', ')}"><line x1="0" y1="${base}" x2="${w}" y2="${base}" stroke="var(--line)" stroke-width="1.5"/>${cols}<text x="${step / 2 - 14}" y="${base + 20}">${weeks.length} weeks ago</text><text x="${w - step / 2 + 14}" y="${base + 20}" text-anchor="end">this week</text></svg>
<details><summary>As a table</summary><table><tr><th>Seven days from</th><th>Commits</th></tr>${weeks.map((n, i) => `<tr><td>${starts[i]}</td><td>${n}</td></tr>`).join('')}</table></details>`;
}

const tile = (title, big, sub, share) => `<div class="card tile"><h3 class="soft">${title}</h3><p class="big">${big}</p><p class="soft small">${sub}</p>${share === undefined ? '' : `<div class="bar"><i style="width:${share}%"></i></div>`}</div>`;

export function toPage(r, h, { name, version, today = new Date() }) {
  const stations = [...new Set(ROWS.map((x) => x.station))];
  const todo = next(r);
  const date = today.toISOString().slice(0, 10);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(name)}: OpenFactory report</title><style>${CSS}</style></head><body><main>
<p class="soft small">OpenFactory report · ${date}</p>
<h1>${esc(name)}</h1>
<p>${esc(score(r))}</p>${(r.departments ?? []).map((d) => `\n<p class="soft">${esc(`${d.title}: ${score(d)}`)}</p>`).join('')}
<div class="line" role="img" aria-label="${esc(r.rows.map((x) => `${x.id}: ${STATE[x.state]}`).join(', '))}">${r.rows.map((x) => `<div class="block ${x.state}" title="${esc(`${x.own ? "The team's own: " : ''}${x.title}: ${STATE[x.state]}`)}">${ICON[x.state]}</div>`).join('')}</div>
<h2>The line</h2>
<div class="grid">${stations.map((s) => `<section class="card"><h3>${s[0].toUpperCase()}${s.slice(1)}</h3><p class="soft small">${SAY[s]}</p>${r.rows.filter((x) => x.station === s).map((x) => `<div class="row ${x.state}"><span class="dot">${ICON[x.state]}</span><span>${esc(x.title)}${x.own ? '<br><span class="soft">The team\'s own rule</span>' : ''}${x.said ? `<br><span class="soft">Said by the team on ${esc(x.on)}</span>` : ''}</span></div>`).join('')}</section>`).join('')}</div>
<p class="soft small" style="margin-top:18px">✓ passes &nbsp; ✗ broken or missing &nbsp; ? the repo can't show it &nbsp; – not needed here, says the team</p>
<h2>What to do next</h2>
<div class="card">${todo.length ? `<ol>${todo.map((f) => `<li class="${f.level === 'ask' ? 'ask' : 'fail'}"><span class="dot">${MARK[f.level]}</span><span>${f.file ? `<code>${esc(f.file)}${f.line ? `:${f.line}` : ''}</code><br>` : ''}${esc(f.message)}</span></li>`).join('')}</ol>` : `<p>${AFTER}</p>`}</div>
${h ? `<h2>The work, from the Git history</h2>
<div class="card"><h3>Commits each week</h3>${chart(h.weeks, today.getTime())}</div>
<div class="grid" style="margin-top:18px">
${tile('Commits', h.recent.commits, 'in the last 4 weeks')}
${tile('Written with an agent', h.recent.commits ? `${percent(h.recent.agent, h.recent.commits)}%` : '–', `${h.recent.agent} of ${h.recent.commits} commits name one`, percent(h.recent.agent, h.recent.commits))}
${tile('Code with a test', h.recent.code ? `${percent(h.recent.tested, h.recent.code)}%` : '–', `${h.recent.tested} of ${h.recent.code} commits that change code`, percent(h.recent.tested, h.recent.code))}
${tile('Undone', h.recent.undone, `commit${h.recent.undone === 1 ? '' : 's'} that take${h.recent.undone === 1 ? 's' : ''} an earlier one back`)}
</div>
${h.partial ? '<p class="soft small" style="margin-top:18px">This counts only part of the history, so the real numbers can be higher.</p>' : ''}
${h.instructions.length ? `<h2>How old the instructions are</h2><div class="card"><table><tr><th>File</th><th>Last changed</th><th>Commits since</th></tr>${h.instructions.map((f) => `<tr><td><code>${esc(f.file)}</code></td><td>${ago(f.days)}</td><td>${f.since}</td></tr>`).join('')}</table><p class="soft small" style="margin-top:12px">Many commits since the last change can mean that a file no longer says what is true.</p></div>` : ''}` : '<h2>The work</h2><div class="card"><p>Git shows no history here. The numbers start with the first commit.</p></div>'}
<p class="soft small" style="margin-top:40px">Made by <a href="https://github.com/AgentlyLabs/openfactory">OpenFactory</a> ${esc(version)} from the files and the Git history on this computer. Nothing was sent anywhere. OpenFactory is made by <a href="https://agently.dev/?utm_source=github&amp;utm_medium=report&amp;utm_campaign=openfactory">Agently</a>.</p>
</main></body></html>`;
}
