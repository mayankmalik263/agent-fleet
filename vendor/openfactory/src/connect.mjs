// The AI a person has: every account, every agent we know that is not here yet, and one clear next step. On a first start this is the page
// "Connect your AI", and later the page Accounts. Both have these lines.
import { worst } from './accounts.mjs';
import { AGENTS } from './agents.mjs';

import { beside, bold, cut, dim, ends, ink, pad, pick, pill, rest, size, spinner, whole } from './draw.mjs';
import { called, mark, named } from './talk.mjs';

const ORDER = ['claude-code', 'codex', 'grok-build', 'antigravity', 'gemini-cli', 'opencode'];
export const rank = (agent) => { const i = ORDER.indexOf(agent); return i < 0 ? ORDER.length : i; };
export const brandName = (agent) => called({ agent, name: agent })[0];
const full = (a) => called(a).filter(Boolean).join(' ');
export const isReady = (a) => ['in', 'unknown'].includes(a.state);
const canBeMore = (agent) => !!AGENTS.find((a) => a.id === agent)?.account?.home;
export const WORDS = { asking: 'looking …', in: 'ready', out: 'found, not signed in', gone: 'not installed any more', unknown: 'found. It does not say if it is signed in', late: 'found. It did not answer in time' };

/** An agent that is not on this computer: how to get it, from its own docs. Nothing is installed before the person presses Enter on that very line. */
const canInstall = (m) => !!m.install && !m.lacks && !m.byHand;
export const missingLine = (m) => ({ id: `missing:${m.agent}`, of: m, title: `Install ${brandName(m.agent)}`, missing: m, parts: [], acts: canInstall(m) ? [{ key: 'return', install: m }] : [] });
// All of it is shown, however narrow the window is: nobody says yes to a line that is cut off.
const line = (m, width) => whole(m.install, width - 3).map((l) => `   ${ink(l, 'pink')}`);
/** The page of one that is not installed. The command stands alone on its line, so it can be read, and copied. */
export const installPage = (m, width) => [bold(`Install ${m.title}`), '', ...(canInstall(m)
  ? [...whole('This runs here, in this terminal. The line is from its own docs:', width), '', ...line(m, width), '', `${pill('Enter', 'pink')} ${bold('install it')}`, '', ...whole('Then you are back here and can sign in. Or run the line yourself in another window: this page notices.', width), '', dim(cut(`Its docs: ${m.docs}`, width))]
  : m.lacks ? [...whole(`Its installer needs ${m.lacks}, which comes with Node.js and is not on this computer:`, width), '', `   ${ink('https://nodejs.org', 'pink')}`, '', ...whole('With that, run this line in a new terminal window:', width), '', ...line(m, width), '', dim(cut(`Its docs: ${m.docs}`, width))]
  : m.byHand ? [...whole('Run this line in another terminal window. It is from its own docs:', width), '', ...line(m, width), '', dim(cut(`Its docs: ${m.docs}`, width))]
  : [...whole('1. Its own page says how to install it on this computer:', width), '', `   ${ink(m.docs, 'pink')}`, '', ...whole('2. Come back here. This page looks again by itself, and then you can sign in.', width)]), '', dim(cut('OpenFactory installs nothing without your Enter.', width))];

/** The lines of "Connect your AI": what is here, then what is not, and the last one goes on. */
export function connectLines(lines, missing = [], held = []) {
  const by = (a, b) => rank(a.of.agent) - rank(b.of.agent);
  return [...lines.map((l) => ({ ...l, ...(isReady(l.of) ? { use: l.of.name } : {}), ...(l.of.state === 'in' && canBeMore(l.of.agent) ? { another: l.of.agent } : {}) })).sort(by), ...held, ...missing.map(missingLine).sort(by), { id: 'continue', title: 'Continue', on: true, parts: [], acts: [] }];
}
/** Where a person starts on that page: at Continue once something is ready or still being asked, else at the first agent that is here, else at the first to install. */
export function nextStep(lines) {
  const at = (f) => lines.findIndex(f);
  const go = at((l) => l.on);
  if (lines.some((l) => l.of && !l.missing && (isReady(l.of) || l.of.state === 'asking'))) return go;
  const out = at((l) => !l.missing && ['out', 'late'].includes(l.of?.state));
  return out >= 0 ? out : at((l) => l.missing) >= 0 ? at((l) => l.missing) : go;
}
/** Sign-ins that are on this computer already. One key adds them, and nobody signs in again. None is shown until the usual
 *  account said who it is, since one of these could be the same. */
export const heldLines = (held = [], accounts = []) => { const all = held.filter((f) => !accounts.some((a) => a.agent === f.agent && (Object.values(a.env ?? {}).includes(f.home) || (f.same && a.same === f.same) || ((a.state === 'asking' || a.counting) && !a.added && !a.same)))); return [...(all.length > 1 ? [{ id: 'held:all', take: all, act: { take: all }, title: `Add all ${all.length}`, parts: [], acts: [] }] : []), ...all.map((f) => ({ id: `held:${f.home}`, take: [f], act: { take: [f] }, held: f, title: `Add ${f.name}`, parts: [], acts: [] }))]; };
export const heldRows = (lines, here, width) => (lines.length ? beside(width, { title: 'Already signed in on this computer', tone: lines.some(here) ? 'pink' : 'dim', lines: (w) => [...lines.map((l) => pick(here(l), ends(l.held ? `${pad(cut(`${mark(l.held.agent)} ${brandName(l.held.agent)} ${l.held.name}`, 22), 24)}${dim(cut([l.held.who, l.held.plan].filter(Boolean).join(' · '), Math.max(8, w - 40)))}` : `${ink('+', 'pink')} ${bold(l.title)}`, here(l) ? `${pill('Enter', 'pink')} ${bold('add')}` : '', w))), dim(cut('You do not sign in again. Each one stays where it is.', w))] }) : []);
const mind = "You sign in with each company's app. OpenFactory never sees a password and sends nothing.";
export const CONNECT_WIDTH = 92;
export function connectPage(lines, { line, tick, low }, width) {
  const here = (l) => lines[line] === l;
  const tell = (a) => (a.state === 'asking' ? `${spinner(tick)} ${dim(WORDS.asking)}` : a.state === 'in' ? `${worst(a) >= 100 ? ink('! Used up for now', 'warn') : ink('✓ Ready', 'good')}${a.plan ? `   ${dim(`${a.plan} plan`)}` : ''}` : a.state === 'unknown' ? `${ink('✓ Found', 'good')}   ${dim('it does not say if it is signed in')}` : ink(`○ ${WORDS[a.state][0].toUpperCase()}${WORDS[a.state].slice(1)}`, 'warn'));
  const does = (l) => (l.missing ? canInstall(l.missing) ? 'install it' : 'how to get it' : isReady(l.of) ? 'start with it' : l.of.can && l.of.state !== 'asking' ? 'sign in' : '');
  const row = (l, w) => {
    const a = l.of;
    const name = l.missing ? dim(`${mark(l.missing.agent)} ${brandName(l.missing.agent)}`) : named(a, true);
    const more = l.another ? `${here(l) ? 'a' : dim('a')} ${dim('add another')}` : '';
    const key = [more, here(l) && does(l) ? `${pill('Enter', 'pink')} ${bold(does(l))}` : ''].filter(Boolean).join('   ');
    return pick(here(l), ends(`${pad(size(name) > 22 ? cut(full(a), 22) : name, 24)}${l.missing ? '' : tell(a)}`, key, w));
  };
  const mine = lines.filter((l) => l.of && !l.missing);
  const not = lines.filter((l) => l.missing);
  const go = lines.at(-1);
  const card = (title, list) => beside(width, { title, tone: list.some(here) ? 'pink' : 'dim', lines: (w) => list.map((l) => row(l, w)) });
  const ready = mine.filter((l) => isReady(l.of) && worst(l.of) < 100).map((l) => full(l.of));
  const names = ready.length > 3 ? `${ready.length} accounts` : ready.join(', ').replace(/, ([^,]*)$/, ' and $1');
  return [...(low && mine.length > 2 ? card('', mine) : mine.flatMap((l) => card('', [l]))), ...heldRows(lines.filter((l) => l.take), here, width), ...(not.length ? card('Not installed yet', not) : []), ...(low ? [] : ['']),
    pick(here(go), ` ${here(go) ? pill('▸ Continue', 'pink') : rest('Continue')}  ${dim(ready.length ? `with ${names}` : 'you can connect one later')}`), ...(low ? [] : ['']), ...whole(mind, width - 2).map((l) => ` ${dim(l)}`)];
}
/** Under the cards of the accounts: the agents that are not here. */
export const missingRows = (missing, line, from, width) => (missing.length ? beside(width, { title: 'Not on this computer', tone: line >= from && line < from + missing.length ? 'pink' : 'dim', lines: (w) => missing.map((m, i) => pick(line === from + i, ends(`${pad(dim(`${mark(m.agent)} ${brandName(m.agent)}`), 24)}${w < 60 ? '' : dim(cut(m.install ?? m.docs, w - 44))}`, dim(canInstall(m) ? 'enter installs it' : 'enter shows how'), w))) }) : []);
