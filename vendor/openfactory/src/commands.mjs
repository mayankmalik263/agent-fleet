// What a person can type after a slash, on the first page and in a chat. Anything that is not exactly one of these goes to the agent as it stands,
// for the agents have commands of their own.
import { canChat } from './chats.mjs';

const ALL = [
  { name: 'model', arg: 'maybe', say: 'choose the model, or name it' }, { name: 'account', arg: 'maybe', say: 'another account answers' }, { name: 'use', arg: 'yes', say: 'a preset: account and model by one name' },
  { name: 'folder', arg: 'yes', say: 'where it works', only: 'box' }, { name: 'handover', arg: 'no', say: 'another account goes on with this chat', only: 'chat' }, { name: 'auto', arg: 'no', say: 'let it work by itself, or take that back', only: 'chat' },
  { name: 'stop', arg: 'no', say: 'stop the answer', only: 'chat' }, { name: 'steps', arg: 'no', say: 'show or fold everything it did', only: 'chat' }, { name: 'menu', arg: 'no', say: 'show or fold the menu on the left', only: 'chat' }, { name: 'new', arg: 'no', say: 'a new chat', only: 'chat' }, { name: 'delete', arg: 'no', say: 'delete this chat, after a question', only: 'chat' },
  { name: 'chats', arg: 'no', say: 'all your chats' }, { name: 'who', arg: 'no', say: 'who is doing what' }, { name: 'usage', arg: 'no', say: 'what you used, and every limit' }, { name: 'accounts', arg: 'no', say: 'your AI plans, and add another' },
  { name: 'factories', arg: 'no', say: 'your factories' }, { name: 'settings', arg: 'no', say: 'presets, and how chats start' }, { name: 'help', arg: 'no', say: 'the keys' },
];
const here = (place) => ALL.filter((c) => !c.only || c.only === place);
/** The command in a text, or null when it is no command of ours. One that needs a name and has none says so with `lacks`. */
export function commandIn(text, place) {
  const [, name, arg = ''] = /^\/([a-z]+)(?:[ \t]+([^\n]*?))?\s*$/.exec(text) ?? [];
  const c = here(place).find((x) => x.name === name);
  if (!c || (arg && c.arg === 'no') || (name !== 'folder' && !(name === 'account' && arg.length <= 30) && /\s/.test(arg) && !(name === 'model' && /^[a-z][\w-]* \d[\w.-]*$/i.test(arg)))) return null; // "opus 5.5" is a model, a sentence is not
  return { name, arg, ...(!arg && c.arg === 'yes' ? { lacks: true } : {}) };
}
/** The accounts that can answer there. What the list shows and what the command takes are these. */
export const answering = (accounts, place) => (accounts ?? []).filter((a) => !['out', 'gone'].includes(a.state) && (place !== 'chat' || canChat(a.agent)));
const shownAs = (name, all) => all.filter((a) => (a.label || a.name).toLowerCase() === name.toLowerCase());
/** The account a person means by a name: the one that is shown with it, or, where two are, the one that has it inside. */
export function accountFor(name, all) { const shown = shownAs(name, all); return shown.length === 1 ? shown[0] : all.find((a) => a.name === name) ?? shown[0]; }
/** What fits the beginning of a command: the commands, then the names they take. Null when nothing does. */
export function suggest(text, place, { accounts = [], presets = [] } = {}) {
  const [, head] = /^\/([a-z]*)$/.exec(text) ?? [];
  const [, name, part] = /^\/(use|account) +(|\S.*)$/.exec(text) ?? [];
  const list = head !== undefined ? here(place).filter((c) => c.name.startsWith(head)).map((c) => ({ text: `/${c.name}${c.arg === 'no' ? '' : ' '}`, label: `/${c.name}`, say: c.say, whole: c.arg !== 'yes' }))
    : name === 'use' ? presets.filter((p) => p.name.startsWith(part)).map((p) => ({ text: `/use ${p.name}`, label: p.name, say: [p.account, p.model].filter(Boolean).join(' · '), whole: true }))
      : name ? answering(accounts, place).filter((a) => a.name.startsWith(part) || a.label?.toLowerCase().startsWith(part.toLowerCase())).map((a) => ({ text: `/account ${a.label && shownAs(a.label, answering(accounts, place)).length === 1 ? a.label : a.name}`, label: a.label || a.name, say: a.title ?? '', whole: true })) : [];
  return list.length ? list : null;
}
