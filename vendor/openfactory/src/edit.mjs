// One line of text a person writes in, wherever that is: the box on the first page, a chat, a form. Every one of them has the same keys.
import { segments, size, whole } from './draw.mjs';

/** The key as one word, like `ctrl-w`, `meta-left` or `return`. Escape alone comes with meta set. */
export const nameOf = (key) => (!key?.name ? undefined : key.name === 'escape' ? 'escape' : key.name === 'tab' && key.shift ? 'shift-tab' : key.ctrl ? `ctrl-${key.name}` : key.meta ? `meta-${key.name}` : key.shift && ['up', 'down'].includes(key.name) ? `shift-${key.name}` : key.name);
const printed = (char) => !!char && !/[\x00-\x1f\x7f-\x9f]/.test(char);

/** The text after a key, with the place of the cursor. Null when that key writes nothing. */
export function edit({ text = '', caret = text.length }, char, k, most = Infinity) {
  const at = Math.max(0, Math.min(caret, text.length));
  const [front, back] = [text.slice(0, at), text.slice(at)];
  if (printed(char) && k !== 'backspace' && !/^(ctrl|meta)-/.test(k ?? '')) return put({ text, caret: at }, char, most); // first, for a pasted text is thousands of these
  const before = [...segments.segment(front.slice(-64))].at(-1)?.segment.length ?? 0; // one sign can be several long
  const after = [...segments.segment(back.slice(0, 64))][0]?.segment.length ?? 0;
  const word = /\S+\s*$/.exec(front)?.[0].length ?? at;
  const next = /^\s*\S*/.exec(back)[0].length;
  const take = (left, right = 0) => ({ text: front.slice(0, at - left) + back.slice(right), caret: at - left });
  switch (k) {
    case 'left': return { text, caret: at - before };
    case 'right': return { text, caret: at + after };
    case 'ctrl-left': case 'meta-left': case 'meta-b': return { text, caret: at - word };
    case 'ctrl-right': case 'meta-right': case 'meta-f': return { text, caret: at + next };
    case 'home': case 'ctrl-a': return { text, caret: 0 };
    case 'end': case 'ctrl-e': return { text, caret: text.length };
    case 'ctrl-u': return take(at);
    case 'ctrl-w': case 'meta-backspace': return take(word);
    case 'backspace': return take(before);
    case 'delete': return take(0, after);
    default: return null;
  }
}
/** The text with more written at the cursor. */
export const put = ({ text = '', caret = text.length }, more, most = Infinity) => (text.length + more.length > most ? { text, caret } : { text: text.slice(0, caret) + more + text.slice(caret), caret: caret + more.length });

// Where each row on the screen begins in the text, when it is `width` wide.
function rowsOf(text, width) {
  const out = [];
  let from = 0;
  for (const line of text.split('\n')) {
    let at = 0;
    for (const r of whole(line, width)) { const i = Math.max(at, line.indexOf(r, at)); out.push({ from: from + i, long: r.length }); at = i + r.length; }
    from += line.length + 1;
  }
  return out;
}
const STEP = 2000;
/** Of a very long text only the part around the cursor is broken into rows, so writing and moving in it stay quick. */
export const around = (text, caret) => (text.length < 6 * STEP ? { text, from: 0 } : ((from) => ({ text: text.slice(from, caret + 2 * STEP), from }))(Math.max(0, (Math.floor(caret / STEP) - 2) * STEP)));
/** The cursor one row up or down, in the same column. Null where there is no such row. */
export function byRow(all, by, width) {
  const { text, caret = text.length } = { text: '', ...all };
  const part = around(text, caret);
  const t = inRows({ text: part.text, caret: caret - part.from }, by, width);
  return t && { text, caret: t.caret + part.from };
}
function inRows({ text, caret }, by, width) {
  const all = rowsOf(text, width);
  const now = Math.max(0, all.findLastIndex((r) => r.from <= caret));
  const to = all[now + by];
  if (!to) return null;
  const column = size(text.slice(all[now].from, caret));
  let at = to.from;
  for (const { segment } of segments.segment(text.slice(to.from, to.from + to.long))) { if (size(text.slice(to.from, at)) >= column) break; at += segment.length; }
  return { text, caret: at };
}
