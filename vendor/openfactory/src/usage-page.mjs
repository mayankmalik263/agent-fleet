// The Usage section: what is used of every plan now, where the tokens went, and how the work ended. A plain function of the state, so the screen, the
// terminal and a test read the same page.
import { howItWent, moment, mostUsed, runsOut, stillTrue } from './analytics.mjs';
import { beside, bold, chart, column, curve, curves, cut, dim, ends, FLOW, ink, left, middle, mix, pad, run, size, whole } from './draw.mjs';
import { SAID, since } from './screen.mjs';
import { brandOf, called, heat, mark, named, percent } from './talk.mjs';
import { took } from './tasks.mjs';
import { lastDays, many, sumOf } from './usage.mjs';

const DAY = 86_400_000;
const PERIODS = [7, 30];
/** The other period, for the key that switches. */
export const otherPeriod = (days) => PERIODS[(PERIODS.indexOf(days ?? 7) + 1) % PERIODS.length];
const ofWhat = (title) => ({ 'Now, 5 hours': '5 hours', Today: 'today', 'This month': 'month' })[title] ?? title.replace(/^This week/, 'week');
const nameOf = (a, w) => (size(named(a)) > w ? `${mark(a.agent)} ${cut(called(a).filter(Boolean).join(' '), w - 2)}` : named(a));
const ahead = (ms) => since(new Date(Date.now() - ms).toISOString(), Date.now());

/** The limits of an account as it said them last, and when that was. What started again since then is left out, because nobody knows it now. */
function saidOf(a, now) {
  if (a.limits?.length) return { limits: a.limits, at: a.at ?? now };
  const last = ['out', 'gone'].includes(a.state) ? null : a.readings?.at(-1);
  const limits = last ? stillTrue(last, now) : [];
  return limits.length ? { limits, at: last.at } : null;
}
const need = (x) => (x ? Math.max(...x.limits.filter((l) => l.main).map((l) => l.used), 0) + (x.soon ? 1000 - x.soon / 3_600_000 : 0) : -1);

function limits(accounts, width, now) {
  const all = accounts.map((a) => {
    const said = saidOf(a, now);
    if (!said) return { a };
    const list = [...said.limits].sort((x, y) => y.used - x.used).map((l) => ({ ...l, out: runsOut({ limit: l, readings: a.readings, at: said.at, now }), again: moment(l.resets, said.at) }));
    return { a, x: { ...said, limits: list, soon: Math.min(...list.filter((l) => l.main && l.out?.at).map((l) => l.out.at - now)) } };
  }).map((r) => (r.x && !Number.isFinite(r.x.soon) ? { ...r, x: { ...r.x, soon: 0 } } : r)).sort((p, q) => need(q.x) - need(p.x));
  const says = all.filter((r) => r.x);
  const silent = all.filter((r) => !r.x);
  // Asked together, so one line says when. An account that answered at another time says so itself.
  const fresh = (x) => now - x.at < 90_000;
  return beside(width, { title: 'Limits now', tone: says.some((r) => r.x.limits.some((l) => l.main && l.used >= 95)) ? 'warn' : 'dim', lines: (w) => {
    const who = w >= 84 ? 24 : 20;
    const long = Math.max(8, Math.min(34, w - who - 46));
    return [...says.flatMap(({ a, x }) => x.limits.flatMap((l, i) => [
      ends(`${pad(i ? '' : nameOf(a, who - 2), who)}${run(l.used, long, heat(l.used, a.agent))} ${left(bold(percent(l.used)), 4)}  ${dim(cut(ofWhat(l.title), 16))}`, dim(l.again ? `resets in ${ahead(l.again - now)}` : l.resets ? cut(`resets ${l.resets}`, 20) : ''), w),
      ...(l.out?.at && width < 70 ? whole(`! Estimate: at this pace it runs out in ${ahead(l.out.at - now)}`, w - who).map((t) => `${' '.repeat(who)}${ink(t, 'warn')}`) : []),
      ...(i === x.limits.length - 1 && !fresh(x) ? [`${' '.repeat(who)}${dim(`asked ${since(new Date(x.at).toISOString(), now)} ago`)}`] : [])])),
    ...silent.map(({ a }) => ends(nameOf(a, 34), dim(a.state === 'asking' ? 'asking …' : ['out', 'gone'].includes(a.state) ? SAID[a.state] : 'does not say what is used'), w)),
    ...(says.some((r) => fresh(r.x)) ? ['', dim(says.every((r) => fresh(r.x)) ? 'Asked just now.' : 'The others were asked just now.')] : []),
    ...(all.length ? [] : [dim('No account yet. a shows where to add one')])];
  } });
}
/** What the menu says under Usage: the new tokens of the last seven days, together. Never one percentage over several plans. */
export function weekOf(accounts, now) {
  const all = accounts.map((a) => sumOf(a.used, 7, now)).filter(Boolean);
  const split = all.filter((s) => s.split);
  // A sum with one account still missing looks final and then jumps, so none is shown until all are in.
  if (accounts.some((a) => a.used?.partial || (a.agent === 'claude-code' && !a.used && !a.counted))) return 'counting …';
  if (!all.length) return 'nothing counted yet';
  return split.length ? `${many(split.reduce((n, s) => n + s.fresh, 0))} new tokens this week` : `${many(all.reduce((n, s) => n + s.tokens, 0))} tokens this week`;
}

/** The same week as a small curve for the menu, only of accounts that count the same way. */
export function weekCurve(accounts, now, width) {
  const all = accounts.map((a) => sumOf(a.used, 7, now)).filter(Boolean); const split = all.filter((s) => s.split); const of = split.length ? split : all;
  if (!of.length || weekOf(accounts, now) === 'counting …') return [];
  return curve(of[0].days.map((_, i) => of.reduce((n, s) => n + s.days[i], 0)), width, 3, FLOW);
}

const LABEL = (day) => { const [y, m, d] = day.split('-').map(Number); const t = new Date(y, m - 1, d); return [`${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.getDay()]} ${d}`, `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${d}`]; };
// Each account has its own sign as well as its colour, so they stay apart without colour. The first one is the lowest.
const SIGNS = ['█', '▒', '▓', '░'];
const paint = (i, agent) => mix(brandOf(agent)[0], 'warn', i % 2 ? 0.75 : 0);
/** The days as columns, one block of each on top of the other for every account. A day with any use has at least one block. */
export function stacked(lists, width, high) {
  const each = column(lists[0].of.length, width);
  const sum = lists[0].of.map((_, d) => lists.reduce((n, l) => n + l.of[d], 0));
  const top = Math.max(...sum, 1);
  const cells = sum.map((all, d) => {
    const n = all ? Math.max(1, Math.round((all / top) * high)) : 0;
    let seen = 0;
    const ends_ = lists.map((l) => { seen += l.of[d]; return all ? Math.round((seen / all) * n) : 0; });
    return Array.from({ length: high }, (_, i) => (i < n ? ends_.findIndex((e) => e > i) : -1));
  });
  const wide = Math.max(1, each - (each > 2 ? 1 : 0));
  return Array.from({ length: high }, (_, row) => cells.map((c, d) => { const i = c[high - 1 - row]; return (i >= 0 ? ink(SIGNS[i % SIGNS.length].repeat(wide), paint(i, lists[i].agent)) : row === high - 1 && !sum[d] ? ink('·'.repeat(wide), 'line') : ' '.repeat(wide)) + ' '.repeat(each - wide); }).join(''));
}
// Columns for the days, with the day under each where there is room. Today is not over, and says so.
function daily(list, days, w, high, grow, lists) {
  // Wide enough for a curve: the days stand under the points where it turns. It tells two accounts apart by colour alone, so more of them stay columns.
  if (w >= 70 && days.length === 7 && (lists.length < 2 || (lists.length < 3 && ink(' ', 'pink') !== ' '))) {
    const spot = (i) => Math.round((i * (w - 1)) / (days.length - 1));
    const under = (words, tone) => { let l = ''; words.forEach((t, i) => { const from = Math.max(size(l) + (i ? 1 : 0), Math.min(w - size(t), spot(i) - (i ? size(t) >> 1 : 0))); l = pad(l, from) + tone(t, i); }); return l; };
    const best = list.indexOf(Math.max(...list));
    return [...curves(lists.map((l) => l.of), w, high, lists.map((l, i) => { const [a, b] = brandOf(l.agent); return i % 2 ? [mix(a, 'warn', 0.7), mix(b, 'warn', 0.7)] : [a, b]; }), grow),
      under(days.map((d, i) => (i === days.length - 1 ? (w >= 90 ? 'so far today' : 'today') : LABEL(d)[0].slice(0, 3))), (t, i) => (i === days.length - 1 ? bold(t) : dim(t))), under(list.map((v) => (v ? many(v) : '0')), (t, i) => (i === best && list[i] ? ink(t, 'pink') : dim(t)))];
  }
  const each = column(list.length, w);
  const top = Math.max(...list);
  const rows = lists.length > 1 ? stacked(lists, w, high) : chart(list, w, high, { grow });
  if (each >= 8) return [...rows, list.map((v) => `${middle(v ? many(v) : '0', each - 1)} `).join(''), dim(days.map((d, i) => `${middle(i === days.length - 1 ? 'so far' : LABEL(d)[0], each - 1)} `).join(''))];
  const wide = each * list.length;
  return [...rows, ends(dim(LABEL(days[0])[1]), dim('today, so far'), wide), ...(top ? [dim(cut(`Most on ${LABEL(days[list.indexOf(top)])[1]}: ${many(top)}`, w))] : [])];
}
// A name, a bar where there is room, and what is new beside what came from the cache.
const NUMBERS = 22;
const line = (name, [fresh, again], top, w, colours, wide = 26) => { const long = Math.min(60, w - wide - NUMBERS - 2); return ends(`${pad(name, wide)}${long < 8 ? '' : run(top ? (fresh / top) * 100 : 0, long, colours)}`, `${left(bold(many(fresh)), 10)}${left(dim(many(again)), 12)}`, w); };
const over = (w) => ends('', dim(`${left('new', 10)}${left('from cache', 12)}`), w);

function tokens(accounts, width, { now, days, grow, low }) {
  const all = accounts.map((a) => [a, sumOf(a.used, days, now)]).filter(([, s]) => s);
  const split = all.filter(([, s]) => s.split).sort(([, x], [, y]) => y.fresh - x.fresh);
  const whole1 = all.filter(([, s]) => !s.split).sort(([, x], [, y]) => y.tokens - x.tokens);
  const title = `Tokens, last ${days} days`;
  if (!all.length) return beside(width, { title, lines: (w) => whole(accounts.some((a) => a.agent === 'claude-code' && !a.counted) ? 'Counting the records on this computer. The first time takes a minute or two.' : 'Nothing to count yet: none of these accounts has records of its days here.', w).map(dim) });
  const sum = (k) => split.reduce((n, [, s]) => n + s[k], 0);
  const span = lastDays(days, now);
  const shown = split.length ? split : whole1;
  const each = span.map((_, i) => shown.reduce((n, [, s]) => n + s.days[i], 0));
  const top = Math.max(...split.map(([, s]) => s.fresh), 1);
  return beside(width, { title, lines: (w) => [
    ...(split.length ? [ends(`${bold(many(sum('fresh')))} new ${dim(`and ${many(sum('again'))} from the cache`)}`, dim(cut(`${many(sum('before'))} new in the ${days} days before`, w - 34)), w), ''] : []),
    ...daily(each, span, w, low ? 5 : 7, grow, shown.map(([a, s]) => ({ agent: a.agent, of: s.days }))), '',
    ...(split.length ? [over(w), ...split.map(([a, s], i) => line(split.length > 1 ? `${ink(SIGNS[i % SIGNS.length].repeat(2), paint(i, a.agent))} ${nameOf(a, 21)}` : nameOf(a, 24), [s.fresh, s.again], top, w, brandOf(a.agent)))] : []),
    ...whole1.map(([a, s], i) => ends(!split.length && whole1.length > 1 ? `${ink(SIGNS[i % SIGNS.length].repeat(2), paint(i, a.agent))} ${nameOf(a, 21)}` : nameOf(a, 24), `${bold(many(s.tokens))} ${dim(cut(`in all, ${many(s.before)} before`, w - 34))}`, w)),
    ...(whole1.length ? whole(`${whole1.map(([a]) => called(a)[0]).filter((x, i, l) => l.indexOf(x) === i).join(' and ')} gives one number, with the cache in it${split.length ? ', so it is not in the chart' : ''}.`, w).map(dim) : []),
    ...(split.some(([, s]) => s.partial) ? ['', ink(cut('Still counting older records. These numbers grow until it is done', w), 'warn')] : [])] });
}

const MOST = 6;
function parts(accounts, width, { now, days }, key, title, nothing) {
  const by = new Map();
  for (const a of accounts) for (const [k, [fresh, again]] of sumOf(a.used, days, now)?.[key] ?? []) { const x = by.get(k) ?? { fresh: 0, again: 0, agent: a.agent }; x.fresh += fresh; x.again += again; by.set(k, x); }
  const all = [...by.entries()].sort(([, a], [, b]) => b.fresh - a.fresh);
  const rest = all.slice(MOST);
  const total = all.reduce((n, [, x]) => n + x.fresh, 0);
  const share = (n) => { const p = total ? (n / total) * 100 : 0; return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`; };
  const rows = [...all.slice(0, MOST).map(([k, x]) => [k || nothing, x]), ...(rest.length ? [[`${rest.length} more`, rest.reduce((o, [, x]) => ({ fresh: o.fresh + x.fresh, again: o.again + x.again }), { fresh: 0, again: 0 })]] : [])];
  return !all.length ? null : { title, lines: (w) => [ends('', dim(`${left('new', 12)}${left('from cache', 11)}`), w), ...rows.map(([k, x], i) => ends(i === MOST ? dim(k) : cut(k, w - 24), `${left(dim(share(x.fresh)), 5)}${left(bold(many(x.fresh)), 7)}${left(dim(many(x.again)), 11)}`, w))] };
}

function ownRecords(state, width) {
  const { own = [], accounts, now, days } = state;
  const from = now - days * DAY;
  const top = mostUsed(own, from);
  const went = howItWent(own, from);
  const who = (g) => accounts.find((a) => a.name === g.account) ?? { name: g.account, agent: g.agent };
  if (!went.length) return beside(width, { title: 'Your chats and tasks', lines: (w) => whole(`Nothing was done through OpenFactory in the last ${days} days. Then this shows what each chat and task used, and how often each account and model got to its end.`, w).map(dim) });
  return [...(top.length ? beside(width, { title: 'Chats and tasks that used most', lines: (w) => [over(w), ...top.map((x) => line(`${dim(pad(x.kind, 5))}${cut(x.title, Math.max(14, Math.min(40, w - NUMBERS - 8)))}`, [x.fresh, x.again], top[0].fresh, w, brandOf('claude-code'), Math.max(20, Math.min(47, w - NUMBERS - 1))))] }) : []),
    ...beside(width, { title: 'How it ended, by account and model', lines: (w) => [...went.map((g) => ends(`${nameOf(who(g), 18)}  ${dim(cut(`${g.model ?? 'model not said'}, ${g.kind === 'chat' ? 'chats' : 'tasks'}`, Math.max(10, w - 50)))}`,
      g.enough ? `${bold(`${g.well} of ${g.cases}`)} ended well${g.typical === null ? '' : dim(`, ${took(g.typical)} each`)}` : dim(`${g.cases} so far, too few to say`), w)), '',
    ...whole('Ended well means that the agent came to its end without an error. It does not say that the work was right. The time is the one in the middle.', w).map(dim)] })];
}

/** One line for each plan, from now to the moment its nearest limit begins again, with a mark where it is used up before that. */
function pace(accounts, width, now) {
  const rows = accounts.flatMap((a) => {
    const said = saidOf(a, now);
    const all = (said?.limits ?? []).filter((l) => l.main).map((l) => ({ l, end: moment(l.resets, said.at), out: runsOut({ limit: l, readings: a.readings, at: said.at, now }) })).filter((x) => x.end > now || (x.l.used >= 100 && !x.end));
    // One that is used up stops the account now. Then comes the one that ends first, then the longest one.
    const x = all.filter((r) => r.l.used >= 100).sort((p, q) => q.end - p.end)[0] ?? all.filter((r) => r.out?.at).sort((p, q) => p.out.at - q.out.at)[0] ?? all.sort((p, q) => q.end - p.end)[0];
    return x ? [{ a, ...x }] : [];
  });
  if (!rows.length || width < 70) return [];
  return beside(width, { title: 'At this pace, an estimate', tone: rows.some((r) => r.out?.at) ? 'warn' : 'dim', lines: (w) => {
    const long = Math.max(8, w - 24 - 34);
    return [...rows.map(({ a, l, end, out }) => {
      const [from, to] = brandOf(a.agent); const n = out?.at ? Math.max(1, Math.min(long - 1, Math.round(((out.at - now) / (end - now)) * long))) : long;
      const bar = l.used >= 100 ? dim('╌'.repeat(long)) : !out ? ink('─'.repeat(long), 'line') : `${Array.from({ length: out.at ? n - 1 : n }, (_, i) => ink('━', mix(from, to, i / long))).join('')}${out.at ? `${ink('●', 'warn')}${dim('╌'.repeat(long - n))}` : ''}`;
      const words = l.used >= 100 ? ink(end ? `used up, back in ${ahead(end - now)}` : 'used up', 'warn') : out?.at ? ink(`runs out in ${ahead(out.at - now)}`, 'warn') : out ? dim(`lasts until its ${ofWhat(l.title)} is over`) : dim('too early to say');
      return `${pad(nameOf(a, 22), 24)}${bar}  ${cut(words, 32)}`;
    }), `${' '.repeat(24)}${ends(dim('now'), dim('starts again'), long)}`];
  } });
}

const SHADES = [0.12, 0.35, 0.6, 0.85, 1];
/** When the tokens were used, hour by hour. Only an agent that writes the time of each answer into its records can be in it, and the title names it. */
function hourly(accounts, width, { now }) {
  const all = accounts.map((a) => [a, sumOf(a.used, 7, now)]).filter(([, s]) => s?.hours.some(Boolean));
  if (!all.length || width < 70) return [];
  const rows = lastDays(7, now).map((day, d) => ({ day, of: Array.from({ length: 24 }, (_, h) => all.reduce((n, [, s]) => n + (s.hours[d]?.[h] ?? 0), 0)) }));
  const top = Math.max(...rows.flatMap((r) => r.of), 1); const here = new Date(now).getHours();
  const who = [...new Set(all.map(([a]) => called(a)[0]))].join(' and ');
  return beside(width, { title: `${who}, hour by hour`, lines: (w) => {
    const each = Math.min(5, Math.floor((w - 7) / 24)); const sign = '■'.repeat(Math.max(1, each - 1));
    const cell = (v, later) => { if (later) return ' '.repeat(each); const k = v ? Math.min(4, Math.floor((v / top) ** 0.5 * 5)) : -1; return `${k < 0 ? ink('·'.repeat(sign.length), 'line') : ink((ink(' ', 'pink') === ' ' ? ['░', '▒', '▒', '▓', '█'][k] : '█').repeat(sign.length), mix('base', mix(...FLOW, k / 4), SHADES[k]))}${' '.repeat(each - sign.length)}`; };
    const best = rows.flatMap((r, d) => r.of.map((v, h) => ({ v, h, d }))).sort((a, b) => b.v - a.v)[0];
    return [...rows.map((r, d) => `${pad((d === 6 ? bold : dim)(d === 6 ? 'today' : LABEL(r.day)[0].slice(0, 3)), 7)}${r.of.map((v, h) => cell(v, d === 6 && h > here)).join('')}`),
      `${' '.repeat(7)}${[0, 6, 12, 18].map((h) => pad(dim(['midnight', '6 am', 'noon', '6 pm'][h / 6]), each * 6)).join('')}`,
      ...(best.v ? [dim(cut(`Most in one hour: ${many(best.v)} new tokens, ${best.d === 6 ? 'today' : LABEL(rows[best.d].day)[1]} from ${best.h}:00`, w))] : [])];
  } });
}

function covers(accounts, width) {
  const quiet = accounts.filter((a) => !a.used?.days?.length && !['out', 'gone', 'asking'].includes(a.state)).map((a) => called(a).filter(Boolean).join(' '));
  return beside(width, { title: 'Where these numbers come from', lines: (w) => [
    'New is what was sent for the first time and what the model wrote. From the cache is what it read once more: a long chat reads all of it again with every answer.',
    'Claude Code: counted from the records it keeps on this computer. Work on another computer or on the web is not in them, and neither are records you deleted.',
    'Codex: what it says itself for the whole account.',
    ...(accounts.some((a) => a.used?.source === 'worker') ? ['Custom workers: counts they supplied in a local file.'] : []),
    ...(accounts.some((a) => a.used?.source === 'worker' && a.used?.incomplete) ? ['Some custom worker requests did not report token counts.'] : []),
    ...(quiet.length ? [`${quiet.join(', ')}: no tokens by day, because ${quiet.length === 1 ? 'it does not' : 'they do not'} say so.`] : []),
    'Limits: what each agent says of its plan, asked every five minutes while this screen is open.',
    'All of it stays on this computer. Nothing is sent, and tokens are not turned into money, because a plan is not billed by them.'].flatMap((l) => whole(l, w).map((t, i) => (i ? `  ${dim(t)}` : dim(t)))) });
}

/** The whole page. `days` is 7 or 30, and `own` what OpenFactory's own records say. */
export function usagePage({ accounts = [], own = [], days = 7, now = Date.now(), grow = 1, low = false }, width) {
  const state = { accounts, own, days, now, grow, low };
  const two = [parts(accounts, width, state, 'folders', 'By project', 'no folder said'), parts(accounts, width, state, 'models', 'By model', 'model not said')].filter(Boolean);
  return [...tokens(accounts, width, state), ...pace(accounts, width, now), ...limits(accounts, width, now), ...hourly(accounts, width, state), ...(width >= 84 && two.length > 1 ? beside(width, ...two) : two.flatMap((x) => beside(width, x))), ...ownRecords(state, width), ...covers(accounts, width)];
}
