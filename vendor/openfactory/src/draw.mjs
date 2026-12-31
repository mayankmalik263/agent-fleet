// What a terminal screen is made of: colours, panels, bars and small pictures. Every part is plain text with colour codes, and without
// colour it says the same.
import os from 'node:os';
import path from 'node:path';
const RGB = { base: [23, 23, 28], raised: [35, 35, 43], line: [58, 58, 70], text: [236, 236, 241], dim: [146, 146, 160], pink: [240, 120, 190], deep: [160, 74, 128], good: [127, 209, 160], warn: [242, 192, 99], bad: [242, 116, 96], white: [255, 255, 255], block: [84, 84, 98] };
// 0: none. 8: the 256 colours every terminal has. 24: all of them.
let depth = 0;
export const setDepth = (d) => { depth = d; };
// In 256 colours a dark tone has to stay grey, or the whole ground turns blue.
const step = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.round((v - 35) / 40));
const near = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b) <= 18 ? 232 + Math.max(0, Math.min(23, Math.round(((r + g + b) / 3 - 8) / 10))) : 16 + 36 * step(r) + 6 * step(g) + step(b));
const code = (c, ground) => (depth === 24 ? `\x1b[${ground};2;${c.join(';')}m` : `\x1b[${ground};5;${near(c)}m`);
const rgb = (c) => (typeof c === 'string' ? RGB[c] : c);
export const ink = (s, c) => (depth && s ? `${code(rgb(c), 38)}${s}\x1b[39m` : s);
export const on = (s, c) => (depth ? `${code(rgb(c), 48)}${s}\x1b[49m` : s);
export const bold = (s) => (depth ? `\x1b[1m${s}\x1b[22m` : s);
export const slant = (s) => (depth ? `\x1b[3m${s}\x1b[23m` : s);
export const dim = (s) => ink(s, 'dim');
export const mix = (a, b, t) => rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * Math.max(0, Math.min(1, t))));

export const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** The signs of a text, one after the other. It is split a part at a time: each sign keeps a copy of all it was split from, which takes gigabytes for one long line. */
export function* signs(text) { for (let at = 0; at < text.length;) { let end = at + 512; if (/[\ud800-\udbff]/.test(text[end - 1] ?? '')) end += 1; for (const { segment } of segments.segment(text.slice(at, end))) yield segment; at = end; } }
// Wide signs, like Chinese and emoji, take two places in a terminal.
const wide = (s) => (/\p{Extended_Pictographic}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f1e6}-\u{1f1ff}\u{20000}-\u{3ffff}]/u.test(s) ? 2 : 1);
const NARROW = /^[\x20-\x7e\u00a0-\u00a8\u00aa-\u00ad\u00af-\u02ff\u2010-\u2027\u2190-\u2193\u2500-\u25a9\u25cb-\u25cf\u2800-\u28ff\u2713\u2717]*$/;
/** A text with no spaces to break at, in rows that fit. Signs of one place each are cut by number. */
export function broken(text, most) {
  const rows = []; let room = most;
  if (NARROW.test(text)) { for (let i = 0; i < text.length || !rows.length;) { rows.push(text.slice(i, i + room)); i += room; room = most; } return rows; }
  let row = '';
  for (const segment of signs(text)) { const n = wide(segment); if (n > room) { rows.push(row); row = ''; room = most; } row += segment; room -= n; }
  return [...rows, row];
}
export const plain = (s) => s.replace(/\x1b\[[\d;]*m|\u0001/g, '');
export const size = (s) => { const p = plain(s); if (NARROW.test(p)) return p.length; let n = 0; for (const s1 of signs(p)) n += wide(s1); return n; };
const TURNS = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
/** One line of any text. Every row of the screen comes through here, so no line break or tab from outside can move what stands under it,
 *  and no unseen sign can turn the words around or shift the edge of a card. */
export const oneLine = (t) => { const s = t.replace(TURNS, ''); return (/[\t\n\v\f\r\u0085\u2028\u2029]/.test(s) ? s.replace(/ *[\t\n\v\f\r\u0085\u2028\u2029]+\s*/g, ' ') : s); };
/** Shortens plain words. A line with colours is cut only as a last resort, and loses them. */
export function cut(text, most) {
  const s = oneLine(text);
  if (size(s) <= most) return s;
  let out = '';
  let n = 0;
  for (const segment of signs(plain(s))) { n += wide(segment); if (n > most - 1) break; out += segment; }
  return most > 0 ? `${out}…` : '';
}
export const pad = (s, to) => s + ' '.repeat(Math.max(0, to - size(s)));
export const left = (s, to) => ' '.repeat(Math.max(0, to - size(s))) + s;
export const middle = (s, to) => pad(' '.repeat(Math.max(0, (to - size(s)) >> 1)) + s, to);
/** Words on the left, more on the right, exactly as wide as asked. */
export const ends = (a, end, width) => { const b = oneLine(end); return `${pad(cut(a, Math.max(0, width - size(b) - (b ? 1 : 0))), width - size(b))}${b}`; };

/** A whole line of the screen on its ground. */
export const ground = (text, width) => { const s = oneLine(text); const l = size(s) > width ? cut(s, width) : s; return depth ? `${code(RGB.base, 48)}${code(RGB.text, 38)}${pad(l, width).replaceAll('\x1b[39m', code(RGB.text, 38)).replaceAll('\x1b[49m', code(RGB.base, 48))}\x1b[0m` : l; };

// Stands before the line a person is on, and only a card reads it. Nothing from outside holds one: control signs never get this far.
export const HERE = '\u0001';
export const pick = (chosen, line) => (chosen ? HERE + line : line);
const POINTER = '▸';
const EDGE = { pink: 'pink', warn: 'warn', bad: 'bad' };
/** A card: a thin round line around its lines, in colour where it is chosen or needs a person. Without colour it is its title and its lines. */
export function card(title, lines, width, tone = 'dim') {
  const inner = width - 4;
  if (!depth) return [...[...(title ? [cut(title, inner)] : []), ...lines].map((l) => (l[0] === HERE ? `${HERE}${cut(`${POINTER} ${l.slice(1)}`, width)}` : cut(l, width))), ''];
  const edge = mix(EDGE[tone] ?? 'line', 'base', EDGE[tone] ? 0.35 : 0);
  const head = title ? ` ${cut(title, inner - 2)} ` : '';
  const row = (words) => {
    const line = oneLine(words);
    const here = line[0] === HERE;
    if (here && line[1] === HERE) return `${HERE}${ink('│', edge)} ${pad(cut(line.slice(2), inner), inner)} ${ink('│', edge)}`; // the whole card is chosen, and its edge says so
    const l = here ? line.slice(1) : line;
    const under = code(RGB.raised, 48);
    const text = pad(size(l) > inner ? cut(l, inner) : l, inner);
    return `${here ? HERE : ''}${ink('│', edge)}${here ? `${under}${ink('▎', 'pink')}${text.replaceAll('\x1b[49m', under)} \x1b[49m` : ` ${text} `}${ink('│', edge)}`;
  };
  return [`${ink('╭─', edge)}${title ? ink(head, EDGE[tone] ?? 'dim') : ''}${ink(`${'─'.repeat(Math.max(0, width - 3 - size(head)))}╮`, edge)}`, ...lines.map(row), ink(`╰${'─'.repeat(width - 2)}╯`, edge)];
}
const GAP = 2;
/** Cards next to each other, as high as the highest. Each is made for its width. */
export function beside(width, ...makes) {
  const each = Math.floor((width - GAP * (makes.length - 1)) / makes.length);
  const wide = makes.map((_, i) => (i === makes.length - 1 ? width - (each + GAP) * i : each));
  const inner = makes.map((m, i) => m.lines(wide[i] - 4));
  const high = Math.max(...inner.map((l) => l.length));
  const done = makes.map((m, i) => card(m.title, [...inner[i], ...Array(high - inner[i].length).fill('')], wide[i], m.tone));
  return done[0].map((_, row) => done.map((l, i) => (i === done.length - 1 ? l[row] : pad(l[row], wide[i] + GAP))).join(''));
}
/** Plain words over as many lines as they need, all of them. A word wider than a line goes on in the next. */
export const whole = (text, width) => once('rows', text, width, () => text.split('\n').flatMap((l) => filled(l, width)));
const LONG = 400; const MOST = 24_000_000; // letters
const had = new Map(); let holds = 0;
/** What is made of a long text for one width. It is made once and kept, the last used longest, for the screen is drawn many times a second. */
export function once(kind, text, width, make) {
  if (text.length < LONG) return make();
  const name = `${kind} ${width} ${depth}`;
  const by = had.get(text) ?? new Map();
  had.delete(text);
  if (!by.has(name)) { by.set(name, make()); holds += text.length; }
  had.set(text, by);
  for (const [t, m] of had) { if (holds <= MOST || t === text) break; had.delete(t); holds -= t.length * m.size; }
  return by.get(name);
}
function filled(line, width) {
  const out = [''];
  for (const w of line.split(' ')) {
    if (out.at(-1) && size(out.at(-1)) + 1 + size(w) <= width) { out[out.length - 1] += ` ${w}`; continue; }
    if (out.at(-1)) out.push('');
    out.pop(); for (const part of broken(w, width)) out.push(part);
  }
  return out;
}
/** Plain words over as many lines as they need, and never more than `most`. */
export function wrap(text, width, most = 2) {
  const out = [''];
  for (const w of text.split(' ')) {
    const next = out.at(-1) ? `${out.at(-1)} ${w}` : w;
    if (size(next) <= width || !out.at(-1)) out[out.length - 1] = next; else out.push(w);
  }
  return (out.length > most ? [...out.slice(0, most - 1), out.slice(most - 1).join(' ')] : out).map((l) => cut(l, width));
}

const EIGHTHS = ' ▁▂▃▄▅▆▇█';
/** How wide one column of a chart is. */
export const column = (n, width) => Math.max(1, Math.min(8, Math.floor(width / n)));
/** Columns that rise from the ground. The last `now` of them are bright, the ones before are quiet. */
export function chart(list, width, high, { now = list.length, grow = 1 } = {}) {
  const most = Math.max(...list, 1);
  const across = column(list.length, width);
  const gap = across > 2 ? 1 : 0;
  return Array.from({ length: high }, (_, row) => list.map((v, i) => {
    const full = v > 0 ? Math.max(1, Math.round((v / most) * high * 8 * grow)) : 0;
    const here = Math.max(0, Math.min(8, full - (high - 1 - row) * 8));
    const bright = i >= list.length - now;
    const sign = v === 0 && row === high - 1 ? ink('·'.repeat(across - gap), 'line') : ink(EIGHTHS[here].repeat(across - gap), bright ? mix('deep', 'pink', 1 - row / (high * 2)) : mix('line', 'block', 1 - row / high));
    return sign + ' '.repeat(gap);
  }).join(''));
}
/** One sign for each value. Nothing at all is a dot, and a time nobody measured a gap, so neither looks like a small one. */
export const bars = (list) => { const most = Math.max(...list, 0); return list.map((v) => (v === null ? ' ' : v > 0 ? EIGHTHS[Math.min(8, Math.ceil((v / most) * 8))] : '·')).join(''); };
/** How full something is, from 0 to 100. */
export const meter = (value, width, colour, grow = 1) => { const n = Math.round(width * Math.max(0, Math.min(100, value)) / 100 * grow); return `${ink('━'.repeat(n), colour)}${ink('─'.repeat(width - n), 'line')}`; };
/** A line up to the value, with a mark where the limit is. What lies past a limit that may not be passed has its own colour. */
export function ruler(value, limit, most, width, colour, grow = 1) {
  const scale = Math.max(value ?? 0, limit) * 1.12 || 1;
  const at = Math.min(width - 1, Math.round((limit / scale) * width));
  const n = value > 0 ? Math.max(1, Math.round((value / scale) * width * grow)) : 0;
  return Array.from({ length: width }, (_, i) => (i === at ? ink('┃', 'text') : i < n ? ink('━', most && colour === 'bad' && i < at ? 'warn' : colour) : ink('─', 'line'))).join('');
}
/** One block for each thing, in the colour of how it stands. */
export function blocks(colours, width) {
  const each = Math.max(1, Math.min(4, Math.floor(width / Math.max(1, colours.length)) - 1));
  return cut(colours.map((c) => ink((c === 'line' ? '─' : '━').repeat(each), c)).join(' '), width);
}
/** A label: coloured words on a quiet ground of the same colour. */
/** One that is not chosen: the same shape, at rest. */
export const rest = (words) => (depth ? on(ink(` ${words} `, 'text'), 'raised') : `[${words}]`);
export const pill = (words, colour) => (depth ? on(ink(` ${words} `, mix(colour, 'white', 0.12)), mix('base', colour, 0.17)) : `[${words}]`);
const VIOLET = [176, 130, 255];
/** A folder as people write it, with ~ for their home. */
export const short = (p = '') => { const h = os.homedir(); return (p === h || p.startsWith(h + path.sep) ? `~${p.slice(h.length)}` : p).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' '); };
export const FLOW = [VIOLET, [240, 120, 190]];
/** A bar whose colour runs along it. */
export const run = (value, width, [from, to]) => { const n = value > 0 ? Math.max(1, Math.min(width, Math.round((value / 100) * width))) : 0; return Array.from({ length: width }, (_, i) => (i < n ? ink('━', mix(from, to, n < 2 ? 1 : i / (n - 1))) : ink('─', 'line'))).join(''); };
const DOTS = [[1, 2, 4, 64], [8, 16, 32, 128]];
/** A curve of fine dots, eight to a sign, brightest along its edge. */
export function curve(list, width, high, [from, to], grow = 1, top = Math.max(...list, 1)) {
  const at = (x) => { const p = (x / (width * 2 - 1)) * (list.length - 1); const i = Math.floor(p); const t = (p - i) ** 2 * (3 - 2 * (p - i)); return ((list[i] + ((list[i + 1] ?? list[i]) - list[i]) * t) / top) * (high * 4 - 1) * grow; };
  return Array.from({ length: high }, (_, y) => Array.from({ length: width }, (_, x) => {
    let dots = 0; let edge = false;
    for (let i = 0; i < 2; i++) { const v = Math.round(at(x * 2 + i)); for (let j = 0; j < 4; j++) { const up = (high - y) * 4 - 1 - j; if (up <= v) { dots |= DOTS[i][j]; edge ||= up >= v - 1; } } }
    return dots ? ink(String.fromCharCode(0x2800 + dots), mix('base', mix(from, to, x / Math.max(1, width - 1)), edge ? 1 : 0.22 + 0.3 * ((high - y) / high))) : ' ';
  }).join(''));
}
/** Several curves on top of each other, the first one lowest, each in its own colours. The edge between two is a line of the upper one's colour. */
export function curves(lists, width, high, colours, grow = 1) {
  const n = lists[0].length; const up = lists.reduce((o, l) => [...o, l.map((v, i) => v + (o.at(-1)?.[i] ?? 0))], []);
  const top = Math.max(...up.at(-1), 1);
  const at = (l, x) => { const p = (x / (width * 2 - 1)) * (n - 1); const i = Math.floor(p); const t = (p - i) ** 2 * (3 - 2 * (p - i)); return Math.round(((l[i] + ((l[i + 1] ?? l[i]) - l[i]) * t) / top) * (high * 4 - 1) * grow); };
  const tops = Array.from({ length: width * 2 }, (_, x) => up.map((l) => at(l, x)));
  return Array.from({ length: high }, (_, y) => Array.from({ length: width }, (_, x) => {
    let dots = 0; let whose = 0; let edge = false;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) {
      const h = (high - y) * 4 - 1 - j; const t = tops[x * 2 + i];
      if (h > t.at(-1)) continue;
      dots |= DOTS[i][j]; const k = t.findIndex((v) => v >= h); whose = Math.max(whose, k); edge ||= h >= t[k] - 1;
    }
    return dots ? ink(String.fromCharCode(0x2800 + dots), mix('base', mix(...colours[whose], x / Math.max(1, width - 1)), edge ? 1 : 0.25 + 0.3 * ((high - y) / high))) : ' ';
  }).join(''));
}
export const spinner = (tick) => ink('⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[tick % 10], 'pink');

/** A small picture, two dots high in each line. `rows` are signs, `colours` says which sign is which colour. */
export function picture(rows, colours) {
  const at = (y, x) => colours[rows[y]?.[x]];
  return Array.from({ length: Math.ceil(rows.length / 2) }, (_, l) => [...rows[0]].map((_c, x) => {
    const [up, down] = [at(l * 2, x), at(l * 2 + 1, x)];
    if (!up && !down) return ' ';
    if (!depth) return up && down ? '█' : up ? '▀' : '▄';
    return up && down ? on(ink('▀', up), down) : up ? ink('▀', up) : ink('▄', down);
  }).join(''));
}

const DIGITS = { 0: '####.##.##.####', 1: '.#.##..#..#.###', 2: '###..#####..###', 3: '###..####..####', 4: '#.##.####..#..#', 5: '####..###..####', 6: '####..####.####', 7: '###..#..#..#..#', 8: '####.#####.####', 9: '####.####..####', '.': '....#', '%': '#.#..#.#.#..#.#', '–': '......###......' };
/** A value in large digits, three lines high, with its unit in small. What has no digit, or no room, stays as it is. */
export function large(value, width, colour = 'text') {
  const [n, unit = ''] = value.split(' ');
  const signs = [...n].map((c) => DIGITS[c]);
  if (!depth) return [value];
  if (signs.some((x) => !x)) return ['', bold(ink(value, colour)), ''];
  const rows = Array.from({ length: 5 }, (_, y) => signs.map((x) => x.slice((y * x.length) / 5, ((y + 1) * x.length) / 5)).join('.'));
  if (rows[0].length + unit.length + 1 > width) return ['', bold(ink(value, colour)), ''];
  const drawn = picture(['.'.repeat(rows[0].length), ...rows], { '#': RGB[colour] });
  return drawn.map((l, i) => (i === 2 && unit ? `${l} ${dim(unit)}` : l));
}

const LETTERS = {
  O: ['####', '#..#', '#..#', '#..#', '####'], P: ['####', '#..#', '####', '#...', '#...'], E: ['####', '#...', '###.', '#...', '####'], N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  F: ['####', '#...', '###.', '#...', '#...'], A: ['####', '#..#', '####', '#..#', '#..#'], C: ['####', '#...', '#...', '#...', '####'], T: ['###', '.#.', '.#.', '.#.', '.#.'], R: ['####', '#..#', '###.', '#.#.', '#..#'], Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
};
/** The name in large letters. The light goes over it with `t`, from 0 to 1. */
export function name(t = 1) {
  const word = [...'OPENFACTORY'].map((l) => LETTERS[l]);
  const rows = Array.from({ length: 5 }, (_, y) => word.map((l) => l[y]).join('.'));
  const across = rows[0].length;
  const lit = rows.map((r) => [...r].map((c, x) => (c === '#' ? String.fromCharCode(0x100 + x) : '.')).join(''));
  return picture(lit, Object.fromEntries(Array.from({ length: across }, (_, x) => {
    const far = t * (across + 16) - x;
    return [String.fromCharCode(0x100 + x), far < 0 ? RGB.line : far < 8 ? mix('white', 'pink', far / 8) : x < 20 ? RGB.text : RGB.pink];
  })));
}

// The six building blocks, made of the same squares as the large name.
const PICTURES = {
  roles: ['....####....', '....####....', '....####....', '............', '..########..', '.##.####.##.', '.##.####.##.', '....####....', '....#..#....', '...##..##...'],
  workflows: ['............', '####........', '####........', '####........', '##..####....', '....####....', '....####....', '....##..####', '........####', '........####'],
  checks: ['............', '..........##', '.........###', '........###.', '.......###..', '##....###...', '###..###....', '.######.....', '..####......', '...##.......'],
  limits: ['...######...', '..##....##..', '..##....##..', '..##....##..', '.##########.', '.##########.', '.####..####.', '.####..####.', '.##########.', '.##########.'],
  standard: ['##.wwwwwwwww', '##.wwwwwwwww', '............', '............', '##.wwwwwww..', '##.wwwwwww..', '............', '............', '##.wwwwwwww.', '##.wwwwwwww.'],
  numbers: ['.........###', '.........###', '.........###', '.....###.###', '.....###.###', '.....###.###', '.###.###.###', '.###.###.###', '.###.###.###', '.###.###.###'],
};
const TONES = { roles: 'pink', workflows: [111, 168, 245], checks: 'good', limits: 'warn', standard: 'good', numbers: VIOLET };
/** The picture of a building block, five lines high. One that is not there yet is grey. */
export const blockPicture = (id, there = true) => picture(PICTURES[id], { '#': there ? rgb(TONES[id]) : RGB.block, w: there ? mix('dim', 'text', 0.4) : RGB.line });

const BUILDER = ['ddddddddd', 'ddddddddd', 'ppppppppp', 'ppwkpwkpp', 'ppkkpkkpp', 'ppppppppp', 'ppppppppp', '.ddddddd.', '...ddd...'];
/** The builder at the belt: dark blocks come in from the left, and leave finished. */
export function belt(tick, width, sparks = false) {
  const w = Math.min(width, 56);
  const mid = w >> 1;
  const dip = tick % 9 < 2 ? 1 : 0;
  const sky = Array.from({ length: 12 }, () => Array(w).fill('.'));
  BUILDER.forEach((r, y) => [...r].forEach((c, x) => { if (c !== '.') sky[y + dip][mid - 4 + x] = c; }));
  const blocks = Array.from({ length: 6 }, () => Array(w).fill('.'));
  for (let x = -9 + (tick % 9); x < w; x += 9) for (let i = 0; i < 5; i += 1) for (let y = 0; y < 4; y += 1) if (x + i >= 0 && x + i < w) blocks[y][x + i] = x + 2 > mid ? 'W' : 'B';
  blocks[4].fill('L'); blocks[5].forEach((_, x) => { blocks[5][x] = (x + w * 9 - tick) % 4 === 0 ? 'B' : 'L'; });
  // Each hit throws light, which falls and goes out before the next one.
  const age = tick % 9; const hit = Math.floor(tick / 9);
  if (sparks && age < 8) for (let i = 0; i < 26; i += 1) {
    const by = (n) => { const x = Math.sin((hit * 31 + i * 7 + n) * 127.1) * 43758.5453; return x - Math.floor(x); };
    const x = Math.round(mid + (by(1) - 0.5) * (6 + age * 7)); const y = Math.round(9 - by(2) * 9 * Math.sin((age + 1) / 3) + age * 0.2);
    if (x >= 0 && x < w && y >= 0 && y < 10 && sky[y][x] === '.') sky[y][x] = age < 3 ? 'w' : age < 6 ? 'p' : 'd';
  }
  return picture([...sky.slice(0, 10), ...blocks].map((r) => r.join('')), { d: RGB.deep, p: RGB.pink, w: RGB.white, k: [14, 14, 18], W: RGB.text, B: RGB.block, L: RGB.line });
}
