// The first page: say what you want, and one of your accounts does it. Under the box stand the accounts, the chats before and the factories.
// Also the help and the settings, for they are of the same few lines.
import { WORDS, isReady } from './connect.mjs';
import { beside, bold, cut, dim, ends, ink, pad, pick, pill, rest, run, short, size, spinner, whole } from './draw.mjs';
import { nowLines, nowRow } from './doing.mjs';
import { helpOf } from './keymap.mjs';
import { called, heat, mark, named, percent, rowsAround } from './talk.mjs';
import { worst } from './accounts.mjs';
import { chosenOf, startsWith } from './who.mjs';

/** Wishes to begin with. Choosing one only writes it into the box. */
export const TRY = ['Explain this project to me in simple words', 'Find the riskiest bug here, and show me before you change anything', 'Make a small web page that greets people, and tell me how to open it'];
const full = (a) => called(a).filter(Boolean).join(' ');
/** Who and what a new chat starts with, as it stands now. */
export const wishOf = ({ wish = {}, accounts = [], presets = [], set = {}, here, wide }) => {
  const p = presets.find((x) => x.name === wish.preset);
  const free = (a) => !['out', 'gone', 'late'].includes(a.state) && worst(a) < 95;
  const w = startsWith(p ? { account: p.account, model: p.model, preset: p.name } : wish, accounts, { set, free });
  return { ...w, wants: p?.account ?? wish.account, folder: wish.folder ?? (wide && set.folder ? set.folder : here) };
};
const end = (t, w) => (size(t) > w ? `…${t.slice(-(w - 1))}` : t);

/** The lines under the box, in their order. Beside the menu, what stands in there is not said twice. */
export function homeLines({ accounts = [], chats = [], factories = [], beside: menu, ...s }, most = fits(40)) {
  const busy = nowLines({ ...s, accounts, chats, factories }, most.busy);
  const old = chats.filter((c) => !busy.some((l) => l.chat === c.id)); // nobody stands there twice
  const few = menu ? [] : accounts.slice(0, most.accounts);
  const all = few.map((a) => ({ id: `use:${a.name}`, of: a, title: full(a), ...(isReady(a) || a.state === 'asking' ? { use: a.name } : a.can && a.state !== 'gone' ? { act: { signIn: a.name } } : { go: { view: 'accounts' } }) }));
  return [...busy, ...all, ...(!accounts.length ? [{ id: 'connect', title: 'Connect your AI', go: { view: 'accounts', meet: true } }] : !menu && accounts.length > few.length ? [{ id: 'connect', title: `${accounts.length - few.length} more`, go: { view: 'accounts' } }] : []),
    ...(chats.length < 3 && (menu || !chats.length) ? TRY.map((t, i) => ({ id: `try:${i}`, fill: t, title: t })) : []), ...old.slice(0, most.chats).map((c) => ({ id: `chat:${c.id}`, chat: c.id, of: c, title: c.title })),
    ...(factories.length ? menu ? [] : factories.slice(0, most.factories).map((f, i) => ({ id: `factory:${f.folder}`, of: f, title: f.name, go: { view: undefined, at: i + 1, tab: 0 } })) : [{ id: 'factory', title: 'Set up a factory', act: { form: { kind: 'factory' } } }])].map((l) => ({ parts: [], acts: [], ...l }));
}
/** How many of each fit in this window. */
export const fits = (high) => (high < 24 ? { busy: 2, accounts: 3, chats: 3, factories: 1 } : high < 32 ? { busy: 4, accounts: 4, chats: 4, factories: 2 } : { busy: 6, accounts: 6, chats: 6, factories: 3 });

const state = (a, tick) => (a.state === 'asking' && !a.limits.length ? `${spinner(tick)} ${dim(WORDS.asking)}` : a.counting && !a.limits.length ? `${ink('✓', 'good')} ${dim('ready, its limits come in a moment')}` : a.state === 'in' ? `${ink('✓', 'good')} ${dim('ready')}` : `${isReady(a) ? ink('✓', 'good') : dim('○')} ${dim(WORDS[a.state] ?? '')}`);
/** The box: the words, then where it works and who does it. */
function box(s, now, width, low) {
  const { words = '', caret = words.length } = s.wish ?? {};
  const typing = s.writing && !s.side;
  return beside(width, { title: '', tone: typing ? 'pink' : 'dim', lines: (w) => {
    const text = !words ? [`${typing ? '▏' : ''}${dim('Say it in your own words')}`] : typing || words ? rowsAround(typing ? `${words.slice(0, caret)}▏${words.slice(caret)}` : words, w - 2, low ? 3 : 6) : [];
    const who = now.account ? `${named(now.account)}${now.model ? ` ${dim('·')} ${cut(now.model, 24)}` : ''}` : now.wants ? ink(cut(`${now.wants} is not here any more`, 34), 'warn') : dim('no AI connected yet');
    return [...(low ? [] : ['']), ...text.map((l, i) => `${i ? ' ' : ink('❯', 'pink')} ${l}`), ...(low ? [] : ['']), ends(`${dim('in')} ${end(short(now.folder), Math.max(8, w - size(who) - 6))}`, who, w)];
  } });
}
/** What can be typed after a slash in a chat, under the field: no frame, like in the agents' own apps. */
export const slashes = (list, at, width, high) => { const from = Math.max(0, Math.min(list.length - high, at - high + 2)); return list.slice(from, from + high).map((x, i) => { const here = from + i === at; return ` ${pad(here ? bold(ink(x.label, 'pink')) : ink(x.label, 'text'), 15)}${(here ? (t) => t : dim)(cut(x.say, width - 18))}`; }); };
/** What can be typed after a slash, under the box where it is typed. */
export const hints = (list, at, width, high = 6) => { const from = Math.max(0, Math.min(list.length - high, at - high + 2)); return beside(width, { title: '', tone: 'pink', lines: (w) => list.slice(from, from + high).map((x, i) => pick(from + i === at, `${pad(ink(x.label, 'pink'), 14)}${dim(cut(x.say, w - 16))}`)) }); };

const ago = (at, now = Date.now()) => { const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000)); return !Number.isFinite(m) ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
export function homePage(s, { width, high, tick, line, under = [] }) {
  const now = wishOf(s);
  const low = high < 20;
  const lines = homeLines(s, fits(high));
  const here = (l) => !s.writing && !s.side && lines[line] === l;
  const kind = (k) => lines.filter((l) => l.id.startsWith(k));
  const ai = [...kind('use:'), ...kind('connect')];
  const row = (l, w) => {
    if (l.id === 'connect') return pick(here(l), ends(s.accounts?.length ? dim(l.title) : `${ink('+', 'pink')} ${bold(l.title)}`, dim(s.accounts?.length ? '' : 'Claude, ChatGPT, Grok, Gemini and more'), w));
    const a = l.of; const used = worst(a);
    const chosen = now.account?.name === a.name;
    const name = `${chosen ? ink('●', 'pink') : ' '} ${pad(size(named(a)) > 22 ? cut(full(a), 22) : chosen ? named(a, true) : named(a), 24)}`;
    if (used < 0) return pick(here(l), ends(`${name}${state(a, tick)}`, l.act ? dim('enter signs in') : '', w));
    return pick(here(l), ends(`${name}${w < 62 ? '' : run(used, Math.max(8, Math.min(40, w - 48)), heat(used, a.agent))}`, `${a.state === 'asking' || a.counting ? `${spinner(tick)} ` : ''}${bold(percent(used))} ${dim('used')}`, w));
  };
  const chats = kind('chat:');
  const factories = kind('factory');
  const older = (l) => ends(`${mark(l.of.turns.at(-1)?.agent)} ${cut(l.title, 60)}`, l.of.running ? `${spinner(tick)} ${dim('answering now')}` : dim(ago(l.of.at, s.now)), width - 4);
  const place = (l) => { const x = s.status?.[l.of.folder]; const n = x?.working?.length; return ends(`${ink('■', 'pink')} ${cut(l.title, 40)}`, x?.needs?.length ? ink(`${x.needs.length} for you`, 'warn') : n ? `${spinner(tick)} ${dim(`${n} at work`)}` : '', width - 4); };
  // The presets under the box: the one in use is lit.
  const chips = (s.presets ?? []).reduce((list, p) => { const a = s.accounts?.find((x) => x.name === p.account); const chip = `${now.preset === p.name ? pill(p.name, 'pink') : rest(p.name)} ${dim(a ? [full(a), p.model].filter(Boolean).join(', ') : `${p.account} is gone`)}`; return size([...list, chip].join('   ')) < width - 16 ? [...list, chip] : list; }, []);
  const presets = chips.length ? [` ${[...chips, dim('tab picks one')].join('   ')}`, ...(low ? [] : [''])] : [];
  const busy = kind('now:');
  return [...box(s, now, width, low), ...presets, ...(under.length ? under : [
    ...(busy.length ? beside(width, { title: `Who is doing what   ${s.writing && !s.side ? 'ctrl t' : 'w'} shows all`, tone: busy[0].of.kind === 'work' ? 'dim' : 'warn', lines: (w) => busy.map((l) => pick(here(l), nowRow(l.of, w, tick))) }) : []),
    ...(ai.length ? beside(width, { title: s.accounts?.length ? 'Your AI' : '', lines: (w) => ai.map((l) => row(l, w)) }) : []),
    ...(kind('try:').length ? beside(width, { title: 'Try one of these', lines: (w) => kind('try:').map((l) => pick(here(l), cut(l.title, w))) }) : []),
    ...(chats.length ? beside(width, { title: 'Go on with', lines: () => chats.map((l) => pick(here(l), older(l))) }) : []),
    ...(!factories.length ? [] : s.factories?.length ? beside(width, { title: 'Factories', lines: () => factories.map((l) => pick(here(l), place(l))) }) : [pick(here(factories[0]), ` ${dim(cut('Want several agents to build and review for you?', width - 24))}  ${ink('+', 'pink')} ${here(factories[0]) ? bold('set up a factory') : 'set up a factory'}`)])])];
}

/** The keys of where a person is, then those that hold everywhere. */
export function helpPage(place, width) {
  const row = ([key, say], w) => `${pad(ink(key, 'pink'), 10)}${cut(say, w - 10)}`;
  const text = { box: ['/', 'Commands'], chat: ['/', 'Commands'] }[place];
  const list = [...helpOf(place), ...(text ? [text] : [])];
  const half = Math.ceil(list.length / 2);
  const each = Math.floor((width - 6) / 2);
  const title = { page: 'Keys', box: 'Keys while you write', chat: 'Keys in a chat', connect: 'Keys while you connect your AI' }[place];
  return [...beside(width, { title, tone: 'pink', lines: (w) => (w < 60 ? list.map((l) => row(l, w)) : Array.from({ length: half }, (_, i) => `${pad(row(list[i], each), each + 2)}${list[half + i] ? row(list[half + i], each) : ''}`)) }),
    dim(cut(place === 'page' ? ' While you write, letters are words. /help shows the keys there.' : place === 'connect' ? ' You can come back to this page any time: ctrl k, then "connect".' : ' Outside a text box, ? shows the keys of the other pages.', width))];
}

/** Everything a person can set, each with what holds now. */
export function settingLines({ set = {}, presets = [], accounts = [] }) {
  const who = accounts.find((a) => a.name === set.account);
  const line = (key, title, value, says, more) => ({ id: `set:${key}`, title, value, says, parts: [], acts: [], ...more });
  const form = (key) => ({ act: { form: { kind: 'set', key } } });
  return [line('account', 'New chats start with', set.account ? who ? full(who) : `${set.account}, which is not here any more` : 'the first one with room', 'You can still choose another one each time', form('account')),
    line('model', 'on the model', set.model ?? 'that account is set to', 'Goes with the account above', set.account ? form('model') : { act: { note: 'Choose the account first, because each one has its own models' } }),
    line('folder', 'Outside a project they work in', set.folder ? short(set.folder) : 'the folder you are in, after a second Enter', 'In a project they always work there', form('folder')),
    line('opening', 'The opening', set.opening === false ? 'off' : 'on', 'The few seconds with the name', { act: { toggle: 'opening' } }),
    line('update', 'Look for a new version', set.update === false ? 'off' : 'on', 'Once at the start. Nothing about you is sent', { act: { toggle: 'update' } }),
    line('quiet', 'An agent counts as quiet after', ((m) => (m ? `${m} minutes without a sign` : 'never'))(chosenOf(set, 'quiet')), 'It is only said. OpenFactory stops nobody by itself', { act: { turn: 'quiet' } }),
    line('nudge', 'This terminal calls you', { off: 'never', needs: 'when an agent needs you or goes quiet', all: 'then, and when one has finished' }[chosenOf(set, 'nudge')], 'With its bell, and a notification where the terminal has them. Not for what is on the screen', { act: { turn: 'nudge' } }),
    ...presets.map((p) => { const a = accounts.find((x) => x.name === p.account); return line(`preset ${p.name}`, p.name, a ? `${full(a)}${p.model ? ` · ${p.model}` : ''}` : `${p.account} is not here any more`, '', { preset: p.name, lost: !a, act: { form: { kind: 'preset', preset: p.name } } }); }),
    line('new', 'A new preset', '', 'An account and a model by one name, like plan or quick', { fresh: true, act: { form: { kind: 'preset' } } })];
}
export function settingsPage(s, { width, line, side }) {
  const all = settingLines(s);
  const row = (l, w) => pick(!side && all[line] === l, `${pad(l.fresh ? `${ink('+', 'pink')} ${l.title}` : l.preset ? bold(l.title) : l.title, 34)}${l.fresh ? dim(cut(l.says, w - 34)) : l.lost ? ink(cut(l.value, w - 34), 'warn') : cut(l.value, w - 34)}`);
  const some = all.find((l, i) => i === line && l.says && !l.fresh);
  return [...beside(width, { title: 'New chats', lines: (w) => all.slice(0, 3).map((l) => row(l, w)) }), ...beside(width, { title: 'This screen', lines: (w) => all.slice(3, 7).map((l) => row(l, w)) }),
    ...beside(width, { title: 'Presets', lines: (w) => all.slice(7).map((l) => row(l, w)) }), ...whole(some && !side ? `${some.says}.` : 'Choose a preset with tab in a new chat, with /use and its name, or when you give work.', width - 2).map((l) => ` ${dim(l)}`),
    ...whole(`All of it is in plain files: ${short(s.home0)}/settings and ${short(s.home0)}/presets. The newest file counts.`, width - 2).map((l) => ` ${dim(l)}`)];
}
