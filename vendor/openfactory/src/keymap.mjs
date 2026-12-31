// Every key of the screen, once. What a key does, what the line at the bottom calls it and what the help says all come from here, so they
// cannot disagree. A place is where the person is: on a page, in the menu, in a chat, in the box of the first page.
const k = (keys, show, foot, help) => ({ keys, show, foot, help });
const TEXT = { word: k(['meta-left', 'meta-right', 'ctrl-left', 'ctrl-right', 'meta-b', 'meta-f'], 'alt ←→', 'by word', 'Move by a word'), ends: k(['ctrl-a', 'ctrl-e', 'home', 'end'], 'ctrl a e', 'start, end', 'To start, or end'), wipe: k(['ctrl-u', 'ctrl-w'], 'ctrl u w', 'delete', 'Delete line, or word') };
export const KEYS = {
  page: {
    up: k(['up', 'k'], '↑↓', 'choose', 'Choose a line'), down: k(['down', 'j'], '↓', 'choose'), open: k(['return'], 'enter', 'open', 'Open the chosen line'),
    back: k(['escape', 'backspace'], 'esc', 'back', 'Go back'), left: k(['left', 'h'], '←', 'menu', 'To the menu, or back'), right: k(['right', 'l'], '→', 'page', 'Into it, or a page on'), turn: k(['tab'], 'tab', 'next page', 'Next page of a factory'),
    more: k(['space', 'pagedown'], 'space', 'more', 'Read on'), before: k(['pageup', 'b'], 'b', 'up', 'A page up'),
    chat: k(['t'], 't', 'new chat', 'New chat'), chats: k(['c'], 'c', 'chats', 'Chats'), accounts: k(['a'], 'a', 'accounts', 'Accounts, connect an AI'), factories: k(['f'], 'f', 'factories', 'Factories'), settings: k([','], ',', 'settings', 'Settings and presets'),
    new: k(['n'], 'n', 'new', 'New one of what is here'), add: k(['p'], 'p', 'add this project', 'Add this project'), remove: k(['x'], 'x', 'remove', 'Twice: remove the line'),
    usage: k(['s'], 's', 'usage', 'Usage: limits and tokens'), period: k(['d'], 'd', '30 days', 'On Usage: 7 or 30 days'), again: k(['r'], 'r', 'refresh', 'Read everything again'), doing: k(['w', 'ctrl-t'], 'w', 'who does what', 'Who is doing what'), hand: k(['g'], 'g', 'hand over', 'In that list: hand over'), update: k(['u'], 'u', 'update', 'Install a new version'), find: k(['ctrl-k'], 'ctrl k', 'find', 'Find or do anything'), allow: k(['y'], 'y', 'stand in', 'On Accounts: may stand in'), help: k(['?'], '?', 'keys', 'This help'), quit: k(['q', 'ctrl-c'], 'q', 'quit', 'Leave. What runs goes on'),
  },
  side: { up: k(['up', 'k'], '↑↓', 'choose', 'Choose'), down: k(['down', 'j'], '↓', 'choose'), in: k(['right', 'l', 'return', 'tab', 'escape'], '→', 'go in', 'Go into it'), stay: k(['left', 'h', 'backspace'], '←', 'menu') },
  box: {
    send: k(['return'], 'enter', 'start', 'Start the chat'), line: k(['enter', 'meta-return'], 'alt enter', 'new line', 'A new line'), account: k(['ctrl-s'], 'ctrl s', 'account', 'The next account'), model: k(['ctrl-o'], 'ctrl o', 'model', 'Choose the model'), preset: k(['tab', 'ctrl-p'], 'tab', 'preset', 'Next preset, or account'),
    leave: k(['escape'], 'esc', 'to the list', 'Out of the box. The words stay'), up: k(['up'], '↑↓', 'by row', 'Move by a row'), down: k(['down'], '↓', 'to the list'), menu: k(['left'], '←', 'menu', 'Menu, if box is empty'), find: k(['ctrl-k'], 'ctrl k', 'find', 'Find anything'), doing: k(['ctrl-t'], 'ctrl t', 'who does what', 'Who is doing what'), ...TEXT, quit: k(['ctrl-c'], 'ctrl c', 'quit', 'Leave'),
  },
  chat: {
    send: k(['return'], 'enter', 'send', 'Send, or let it wait'), line: k(['enter', 'meta-return'], 'alt enter', 'new line', 'A new line'), account: k(['ctrl-s'], 'ctrl s', 'account', 'The next account'), model: k(['ctrl-o'], 'ctrl o', 'model', 'Choose the model'), preset: k(['ctrl-p'], 'ctrl p', 'preset', 'The next preset'),
    stop: k(['ctrl-x'], 'ctrl x', 'stop it', 'Stop the answer'), hand: k(['ctrl-g'], 'ctrl g', 'hand over', 'Another account goes on'), doing: k(['ctrl-t'], 'ctrl t', 'who does what', 'Who is doing what'), fold: k(['ctrl-b'], 'ctrl b', 'menu', 'Show or fold the menu'), alone: k(['shift-tab'], 'shift tab', 'by itself', 'Work by itself, or not'), yes: k(['y'], 'y', 'allow', 'Allow what it asks for'), delete: k(['ctrl-d'], 'ctrl d', 'delete', 'Twice: delete the chat'),
    earlier: k(['up'], '↑', 'earlier', 'Your messages before'), later: k(['down'], '↓', 'later'), up: k(['pageup', 'shift-up', 'ctrl-r'], 'ctrl r f', 'scroll', 'Scroll, like page keys'), down: k(['pagedown', 'shift-down', 'ctrl-f'], 'ctrl f', 'scroll'),
    leave: k(['escape'], 'esc', 'back', 'Back to all chats'), menu: k(['left'], '←', 'menu', 'Menu, if box is empty'), find: k(['ctrl-k'], 'ctrl k', 'find', 'Find anything'), ...TEXT, quit: k(['ctrl-c'], 'ctrl c', 'quit', 'Leave'),
  },
  connect: { open: k(['return'], 'enter', 'open', 'Sign in, or how to get it'), up: k(['up', 'k'], '↑↓', 'choose', 'Choose'), down: k(['down', 'j'], '↓', 'choose'), another: k(['a'], 'a', 'add another', 'One more account of the same AI'), on: k(['c', 'escape'], 'c', 'continue', 'Go on to the first page'), again: k(['r'], 'r', 'look again', 'Look again who is signed in'), find: k(['ctrl-k'], 'ctrl k', 'find', 'Find or do anything'), help: k(['?'], '?', 'keys', 'This help'), quit: k(['q', 'ctrl-c'], 'q', 'quit', 'Leave') },
  list: { up: k(['up'], '↑↓', 'choose', 'Choose'), down: k(['down'], '↓', 'choose'), take: k(['return', 'enter'], 'enter', 'use it', 'Take the chosen one'), leave: k(['escape'], 'esc', 'back', 'Back') },
  form: { field: k(['up', 'down', 'tab'], '↑↓', 'field', 'The next field'), turn: k(['left', 'right'], '←→', 'choose', 'Another choice'), send: k(['return', 'enter'], 'enter', 'next', 'Go on'), leave: k(['escape'], 'esc', 'leave it', 'Leave it') },
};
const byKey = Object.fromEntries(Object.entries(KEYS).map(([place, acts]) => [place, new Map(Object.entries(acts).flatMap(([act, a]) => a.keys.map((x) => [x, act])))]));
/** What a key does in a place. */
export const actOf = (place, key) => byKey[place].get(key);
/** A key for the line at the bottom, with other words for it where the page has better ones. */
export const foot = (place, act, words) => { const a = KEYS[place][act]; return [a.show, words ?? a.foot]; };
/** All keys of a place that the help lists. */
export const helpOf = (place, skip = []) => Object.entries(KEYS[place]).filter(([act, a]) => a.help && !skip.includes(act)).map(([, a]) => [a.show, a.help]);
