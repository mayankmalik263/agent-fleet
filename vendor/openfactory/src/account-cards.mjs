// The accounts as cards, two beside each other: what was used day by day, how full each limit is and when it begins again. Only what an agent says
// itself is drawn, so one that tells no use by day shows how its limit went, or says that it does not tell.
import { beside, bold, curve, cut, dim, ends, HERE, ink, pill, run } from './draw.mjs';
import { called, heat, mark, percent } from './talk.mjs';
import { many, sumOf } from './usage.mjs';

/** From this width on two cards have room beside each other. Below it the accounts stay rows. */
export const CARDS = 84;
const HIGH = 3;
const WORDS = { 'Now, 5 hours': 'of 5 hours', Today: 'of today', 'This month': 'of the month' };
const wordsOf = (title) => WORDS[title] ?? title.replace(/^This week/, 'of the week');
const RANK = (l) => (/^This week/.test(l.title) ? 0 : l.title === 'This month' ? 1 : 2);

/** The picture of a card, and the words under it that say what it shows. */
function drawn(a, w, { now, grow }) {
  const s = sumOf(a.used, 7, now);
  const colours = heat(0, a.agent);
  if (s && s.days.some(Boolean)) return [...curve(s.days, w, HIGH, colours, grow), dim(cut(s.split ? `${many(s.fresh)} new tokens in 7 days, ${many(s.today)} today` : `${many(s.tokens)} tokens in 7 days, the cache in it`, w))];
  const past = a.past ?? [];
  if (past.length > 2) return [...curve(past, w, HIGH, colours, grow, 100), dim(cut('how full its limit was, each time it was asked', w))];
  const why = ['out', 'gone'].includes(a.state) ? '' : a.state === 'asking' || a.counting ? 'counting …' : s || a.used?.days ? 'nothing used in 7 days' : 'does not say what was used each day';
  return [...Array(HIGH - 1).fill(''), ink('·'.repeat(w), 'line'), dim(cut(why, w))];
}

function lines(a, w, { on, busy, state, plan, soon, now, grow, may }) {
  const own = called(a)[1];
  const right = state || (busy ? ink(`${busy} busy`, 'text') : dim(cut(plan ?? '', 14)));
  const limits = a.limits.filter((l) => l.main).sort((x, y) => RANK(x) - RANK(y)).slice(0, 2);
  const head = `${mark(a.agent)} ${bold(called(a)[0])}${own ? ` ${cut(own, 14)}` : ''}${may ? ' ↷' : ''}`;
  const all = [ends(`${head}${a.who && w >= 44 ? ` ${dim(cut(a.who, Math.max(0, w - 34)))}` : ''}`, right, w), ...drawn(a, w, { now, grow }),
    ...limits.flatMap((l) => { const full = l.used >= 80; return [ends(`${full ? ink(percent(l.used), 'warn') : bold(percent(l.used))} ${dim(wordsOf(l.title))}`, l.used >= 100 ? ink(`back ${soon(l) || 'later'}`, 'warn') : l.resets ? dim(`resets ${soon(l)}`) : '', w), run(l.used * grow, w, heat(l.used, a.agent))]; }),
    ...(limits.length ? [] : ['', dim(cut(a.state === 'in' ? 'has not said how full its limits are' : '', w))])];
  return on ? all.map((l) => `${HERE}${HERE}${l}`) : all;
}

/** A sign-in that is on this computer already, offered with one key. */
const offered = ({ held, on }) => ({ title: 'Found on this computer', tone: 'pink', lines: (w) => ['', `${mark(held.agent)} ${bold(cut(`${called({ agent: held.agent })[0]} ${held.name}`, w - 2))}`, dim(cut(`  ${[held.who, held.plan].filter(Boolean).join(' · ')}`, w)), '', `  ${on ? pill('Enter', 'pink') : dim('Enter')} ${on ? bold('adds it') : dim('adds it')}`, '', dim(cut('No new sign-in. It stays where it is.', w))].map((l) => (on ? `${HERE}${HERE}${l}` : l)) });

/** Every account as a card. `facts` gives what the page knows of one: whether it is chosen, busy or waiting for an answer. */
export function accountCards(accounts, width, facts, found) {
  const list = [...accounts, ...(found ? [{ found }] : [])];
  const pairs = Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2));
  return pairs.flatMap((pair) => {
    const made = pair.map((a) => { if (a.found) return offered(a.found); const f = facts(a); return { title: '', tone: f.on ? 'pink' : 'dim', lines: (w) => lines(a, w, f) }; });
    // One alone keeps the width of the others, so every card on the page is the same.
    const rows = pair.length === 2 ? beside(width, ...made) : beside(Math.floor((width - 2) / 2), ...made);
    // The mark of what is chosen stands at the start of a line, where the screen looks for it.
    return rows.map((r) => (r.includes(HERE) ? HERE + r.replaceAll(HERE, '') : r));
  });
}
