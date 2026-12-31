// An answer as text, not as raw marks: headings, bold words, code and lists look like what they are. What is not surely a mark stays as it was written.
import { bold, broken, dim, ink, on, pad, plain, size, slant } from './draw.mjs';

const CODE = [255, 196, 140];
const LONG = 4000; // a line longer than this is read as it stands, so no text can keep the screen busy
// Marks count only around words. A file pattern like **/x/** or a count(*) keeps its stars, and so does a name like snake_case.
const SPAN = /`([^`]{1,400})`|(?<![\p{L}\p{N}*/])\*\*([\p{L}\p{N}"'(`](?:[^*]{0,400}[\p{L}\p{N}.,:!?)"'%`])?)\*\*(?![\p{L}\p{N}*/])|(?<![\p{L}\p{N}*/])\*([\p{L}\p{N}](?:[^*]{0,200}[\p{L}\p{N}.!?])?)\*(?![\p{L}\p{N}*/])|\[([^[\]]{1,300})\]\((https?:[^\s()]{1,600})\)/gu;
function words(line) {
  const out = []; let at = 0;
  const put = (text, look) => { for (const w of text.split(/( +)/)) if (w) out.push({ text: w, look }); };
  for (const m of line.length > LONG ? [] : line.matchAll(SPAN)) {
    put(line.slice(at, m.index));
    if (m[1] !== undefined) put(m[1], 'code'); else if (m[2] !== undefined) put(m[2].replaceAll('`', ''), 'bold'); else if (m[3] !== undefined) put(m[3], 'slant'); else { put(m[4], 'bold'); put(` (${m[5]})`, 'dim'); }
    at = m.index + m[0].length;
  }
  put(line.slice(at));
  return out;
}
const LOOKS = { code: (t) => ink(t, CODE), bold, dim, slant, head: (t) => bold(ink(t, 'white')) };
const drawn = (list, look) => list.map((x) => (LOOKS[look ?? x.look] ?? ((t) => t))(x.text)).join('');
/** One paragraph over as many lines as it needs. What stands before the first line is as wide as what stands before the others. */
function filled(line, width, first = '', look) {
  const rows = [[]]; let n = 0;
  const indent = ' '.repeat(size(first)); const most = Math.max(4, width - size(first));
  for (const x of words(line)) {
    const wide = size(x.text); const blank = !x.text.trim();
    if (blank && (n + wide > most || (!n && rows.length > 1))) continue; // a space at the end of a row is not needed
    if (n + wide > most && n) { while (rows.at(-1).at(-1) && !rows.at(-1).at(-1).text.trim()) rows.at(-1).pop(); rows.push([]); n = 0; }
    if (wide <= most) { rows.at(-1).push(x); n += wide; continue; }
    for (const part of broken(x.text, most)) { if (rows.at(-1).length) rows.push([]); rows.at(-1).push({ text: part, look: x.look }); n = size(part); }
  }
  return rows.map((r, i) => `${i ? indent : first}${drawn(r, look)}`);
}
/** A line of code keeps its spaces, and goes on in the next row when it is too long, so it can be read and copied whole. */
const codeRows = (line, width) => broken(line, width);
const isRow = (l) => { const t = l.trim(); return t.length > 2 && t.length <= LONG && t.startsWith('|') && t.endsWith('|'); };
/** A table stands in columns where it fits. Where it does not, every cell is still there in full, one under the other. */
function table(lines, width) {
  const rows = lines.map((l) => l.trim().slice(1, -1).split('|').map((c) => c.trim())).filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
  const cell = (c, head) => drawn(words(c), head ? 'bold' : undefined);
  const wide = Array.from({ length: Math.max(0, ...rows.map((r) => r.length)) }, (_, i) => Math.max(...rows.map((r) => size(plain(cell(r[i] ?? ''))))));
  if (wide.reduce((a, b) => a + b + 3, -3) <= width) return rows.map((r, k) => wide.map((n, i) => pad(cell(r[i] ?? '', !k), n)).join('   ').trimEnd());
  const [head, ...rest] = rows;
  return rest.flatMap((r, k) => [...(k ? [''] : []), ...r.flatMap((c, i) => filled(head[i] ? `${head[i]}: ${c}` : c, width))]);
}
/** The rows of an answer. */
export function prose(text, width) {
  const out = []; let code = null; let rows = [];
  const add = (list) => { for (const l of list) out.push(l); };
  const shut = () => { const w = width - 2; for (const l of code.lines) for (const r of codeRows(l, w - 2)) out.push(on(pad(` ${ink(r, CODE)}`, w), 'raised')); code = null; };
  const settle = () => { if (rows.length) add(rows.length > 1 ? table(rows, width) : filled(rows[0], width)); rows = []; };
  for (const line of text.replaceAll('\t', '  ').split('\n')) {
    const bare = line.trim();
    const [sign] = /^(?:`{3,}|~{3,})/.exec(bare) ?? [];
    if (code) { if (sign && sign === bare && sign[0] === code.sign[0] && sign.length >= code.sign.length) shut(); else code.lines.push(line.startsWith(code.indent) ? line.slice(code.indent.length) : line); continue; }
    if (isRow(line)) { rows.push(line); continue; }
    settle();
    if (sign && !bare.slice(sign.length).includes('`')) { code = { sign, indent: line.slice(0, line.indexOf(sign)), lines: [] }; continue; }
    const [mark] = /^#{1,6}(?= )/.exec(line) ?? [];
    if (mark) { add(filled(bare.slice(mark.length).trim(), width, '', 'head')); continue; }
    if (bare.length > 2 && bare.length < 200 && /^(?:-[- ]*|\*[* ]*|_[_ ]*)$/.test(bare)) { out.push(dim('─'.repeat(Math.min(width, 24)))); continue; }
    const [, deep, point, item] = /^( *)([-*+]|\d{1,9}[.)]) +(.*)$/.exec(line) ?? [];
    if (point) { add(filled(item, width, `${' '.repeat(Math.min(8, deep.length))}${/\d/.test(point) ? dim(point) : ink('•', 'pink')} `)); continue; }
    if (bare.startsWith('>')) { add(filled(bare.slice(1).trim(), width - 2, '', 'dim').map((l) => `${ink('▎', 'line')} ${l}`)); continue; }
    add(filled(line, width));
  }
  settle();
  if (code) shut(); // it is still being written
  return out;
}
