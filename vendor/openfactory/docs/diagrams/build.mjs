// Draws every diagram in docs/ and the README, in light and dark: node docs/diagrams/build.mjs
// test/docs.test.mjs fails when a picture here is not what this file draws.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const THEMES = {
  light: { bg: '#FFFFFF', card: '#FAFAF8', line: '#E8E8E5', edge: '#DEDEDA', text: '#20201F', soft: '#60605D', arrow: '#6550B5', amber: '#876500', accent: '#6550B5', green: '#1A7A42', red: '#C2412D', tint: 0.08 },
  dark: { bg: '#0D1117', card: '#191919', line: '#2E2E2E', edge: '#050608', text: '#F5F5F4', soft: '#969693', arrow: '#9C9AFE', amber: '#E8BA8A', accent: '#9C9AFE', green: '#35A566', red: '#E0705A', tint: 0.14 },
};
const SANS = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function kit(c) {
  // GitHub shows a picture at about 70% of its width, so small text is drawn larger than its nominal size.
  const text = (x, y, s, { size = 15, fill = c.text, weight = 400, anchor = 'start', mono = false } = {}) => `<text x="${x}" y="${y}" font-family="${mono ? MONO : SANS}" font-size="${size < 16 ? +(size * 1.09).toFixed(2) : size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" xml:space="preserve">${esc(s)}</text>`;
  // A card stands a little off the page: the same shape once more under it, a few points lower.
  const rect = (x, y, w, h, { fill = c.card, stroke = c.line, r = 12, dash = '', opacity = 1, width = 1.5 } = {}) => (fill === c.card && stroke === c.line ? `<rect x="${x}" y="${y + 6}" width="${w}" height="${h}" rx="${r}" fill="${c.edge}"/>` : '') + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="${width}"${dash && ` stroke-dasharray="${dash}"`}/>`;
  const tint = (x, y, w, h, color, r = 12) => rect(x, y, w, h, { fill: color, opacity: c.tint, stroke: 'none', r });
  // A line through points, with a head on its last one.
  const arrow = (points, { color = c.arrow, dash = '' } = {}) => {
    const [[ax, ay], [bx, by]] = points.slice(-2);
    const [dx, dy] = [Math.sign(bx - ax), Math.sign(by - ay)];
    const head = `${bx},${by} ${bx - dx * 10 - dy * 6},${by - dy * 10 - dx * 6} ${bx - dx * 10 + dy * 6},${by - dy * 10 + dx * 6}`;
    const end = [bx - dx * 8, by - dy * 8];
    return `<polyline points="${[...points.slice(0, -1), end].map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"${dash && ` stroke-dasharray="${dash}"`}/><polygon points="${head}" fill="${color}"/>`;
  };
  const card = (x, y, w, h, title, lines = [], { color, mono = false } = {}) => [
    rect(x, y, w, h), color ? `<rect x="${x}" y="${y + 14}" width="4" height="24" rx="2" fill="${color}"/>` : '',
    text(x + 20, y + 33, title, { size: 17, weight: 650 }),
    ...lines.map((l, i) => text(x + 20, y + 60 + i * 21, l, { size: 14, fill: c.soft, mono })),
  ].join('');
  const pill = (cx, cy, s, color, { w = s.length * 8.2 + 26 } = {}) => rect(cx - w / 2, cy - 15, w, 30, { fill: c.bg, stroke: 'none', r: 15 }) + tint(cx - w / 2, cy - 15, w, 30, color, 15) + text(cx, cy + 5, s, { size: 14, weight: 600, fill: color, anchor: 'middle' });
  return { c, text, rect, tint, arrow, card, pill };
}

// A picture whose parts light up one after the other, then stay lit for `rest` seconds. A part that waits stays readable, and
// the first frame is lit, so whoever sees one frame, or asked for less motion, sees everything.
function inTurn(parts, { every = 0.35, rest = 9 } = {}) {
  const total = +(parts.length * every + rest).toFixed(2);
  const at = (s) => `${+((s / total) * 100).toFixed(2)}%`;
  const css = parts.map((_, i) => `@keyframes p${i}{0%,${at(i * every)}{opacity:0.3}${at(i * every + 0.3)},100%{opacity:1}}.p${i}{animation:p${i} ${total}s ease-out infinite;animation-delay:-${+(total - rest).toFixed(2)}s}`);
  return [`<style>${css.join('')}@media (prefers-reduced-motion:reduce){g{animation:none!important}}</style>`, ...parts.map((p, i) => `<g class="p${i}">${[p].flat().join('')}</g>`)];
}

const DIAGRAMS = {
  results: {
    size: [1200, 520],
    alt: 'Twenty-four sessions on one small app, six for each column. Claude Code with the setup: 6 of 6 ran the app, 6 of 6 were reviewed by a second agent, 6 of 6 worked. Without: 4, 0 and 6. Codex with the setup: 5, 0 and 4. Without: 0, 0 and 5.',
    draw({ c, text, rect }) {
      const cols = [['with', 480, c.green], ['without', 640, c.soft], ['with', 850, c.green], ['without', 1010, c.soft]];
      const rows = [['Ran the app to check its work', '', [6, 4, 5, 0]], ['A second agent reviewed the change', '', [6, 0, 0, 0]], ['What was asked works', '', [6, 6, 4, 5]]];
      const dots = (x, y, n, color) => Array.from({ length: 6 }, (_, i) => `<circle cx="${x + (i % 3) * 26}" cy="${y + Math.floor(i / 3) * 26}" r="9" fill="${i < n ? color : 'none'}" stroke="${i < n ? color : c.soft}"${i < n ? '' : ' stroke-opacity="0.5"'} stroke-width="2"/>`).join('');
      return [
        text(558, 52, 'Claude Code', { size: 18, weight: 650, anchor: 'middle' }), text(928, 52, 'Codex', { size: 18, weight: 650, anchor: 'middle' }),
        ...cols.map(([n, x, color]) => text(x, 86, n, { size: 15, weight: 600, fill: color === c.soft ? c.soft : c.green })),
        ...inTurn([...rows.map(([a, , v], r) => { const y = 138 + r * 100; return [`<line x1="40" y1="${y - 34}" x2="1160" y2="${y - 34}" stroke="${c.line}" stroke-width="1.5"/>`, text(40, y + 18, a, { size: 17, weight: 600 }), ...cols.map(([, x, color], i) => dots(x, y, v[i], color) + text(x + 82, y + 19, String(v[i]), { size: 19, weight: 650, fill: v[i] ? c.text : c.red }))].join(''); }),
        [`<line x1="40" y1="404" x2="1160" y2="404" stroke="${c.line}" stroke-width="1.5"/>`, text(40, 440, 'Time for all six', { size: 17, weight: 600 }),
        ...[['571 s', 480], ['150 s', 640], ['261 s', 850], ['253 s', 1010]].map(([s, x]) => text(x, 440, s, { size: 17, weight: 600 }))]], { every: 0.7 }),
        text(40, 492, 'Each dot is one fresh session with one short request, on the app that agent had set up. 4 against 5 is within chance.', { size: 14.5, fill: c.soft }),
      ];
    },
  },
};

export function drawings() {
  return Object.entries(DIAGRAMS).flatMap(([name, d]) => Object.entries(THEMES).map(([theme, c]) => {
    const [w, h] = d.size;
    return { file: `docs/diagrams/${name}-${theme}.svg`, alt: d.alt, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(d.alt)}">\n<rect width="${w}" height="${h}" rx="20" fill="${c.bg}"/>\n${d.draw(kit(c)).flat().filter(Boolean).join('\n')}\n</svg>\n` };
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { file, svg } of drawings()) fs.writeFileSync(new URL(`../../${file}`, import.meta.url), svg);
}
