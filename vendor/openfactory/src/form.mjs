// What a person fills in on the screen: a new task, an answer, where work goes next. A form is plain data, and ends as a command of ours.
import { edit, put } from './edit.mjs';
import { assign } from './roles.mjs';

// The command line would take words that begin with a dash for an option.
const words = (t) => t.trim().replace(/^(?:-+\s*)+/, '');
const text = (id, label, hint = '') => ({ id, label, hint, type: 'text', value: '' });
const choice = (id, label, options, at = 0) => ({ id, label, type: 'pick', options, at: Math.max(0, at) });
export const valueOf = (form, id) => { const f = form.fields.find((x) => x.id === id); return !f ? undefined : f.type === 'text' ? (['answer', 'say'].includes(id) ? f.value.trim() : words(f.value)) : f.options[f.at]?.value; };

const free = (r) => !r || r.free;
// What is suggested by itself is an account, never a preset: those a person chooses.
const fits = (r) => free(r) && !r?.preset;
const pickOf = (names, room) => names.map((n) => ({ value: n, label: room[n]?.label ?? n, does: room[n]?.says ?? '' }));
/** One more account: which agent, and what the person calls it. */
export const newAccountForm = (kinds, ready = {}) => ({ kind: 'account', title: 'Another account', send: 'Sign in', quick: true, on: 0, blocked: !kinds.length, ready, fields: [choice('agent', 'Which AI', kinds), { ...text('name', 'Its name here', 'Like work, or claude-2.'), value: ready[kinds[0]?.value] ?? '' }],
  says: kinds.length ? ['Its own sign-in opens right here. OpenFactory never sees your password.', 'Check that your plan allows several accounts.'] : ['Nothing is here yet that can hold a second account. Press esc, and choose an AI to install.'] });
/** Another name for an account that is here. */
export const labelForm = (a, says) => ({ kind: 'label', of: a.name, title: `What do you call ${says}?`, send: 'Keep it', quick: true, on: 0, fields: [{ ...text('label', 'Its name here', 'Like work or private. Empty means: the name it had.'), value: a.label ?? '' }], says: ['Only the name you see changes. Its sign-in, its chats and what it used stay with it.'] });
/** One of the settings that is typed or chosen. */
export const setForm = (key, { accounts, now, models = [], of }) => ({ kind: 'set', key, of, quick: true, on: 0, send: 'Keep it', ...{
  account: { title: 'Which account do new chats start with?', fields: [choice('value', 'Account', [{ value: null, label: 'The first one with room' }, ...accounts], accounts.findIndex((a) => a.value === now) + 1)], says: [] },
  model: { title: 'On which model?', fields: [{ ...text('value', 'Its exact name', 'Empty means: as that account is set.'), value: now ?? '' }], says: models.length ? [`Some it knows: ${models.slice(0, 6).join(', ')}`] : [] },
  folder: { title: 'Where do chats work when you are outside a project?', fields: [{ ...text('value', 'Folder', 'Empty means: where you are, after a second Enter.'), value: now ?? '' }], says: [] },
}[key] });
/** A preset: an account and a model by one name. */
export const presetForm = ({ accounts, preset, models = {} }) => ({ kind: 'preset', was: preset?.name, quick: true, title: preset ? `The preset ${preset.name}` : 'A new preset', send: 'Keep it', on: 0, models, blocked: !accounts.length,
  fields: [{ ...text('name', 'Name', 'Like plan, build or quick.'), value: preset?.name ?? '' }, choice('account', 'Account', accounts, accounts.findIndex((a) => a.value === preset?.account)), { ...text('model', 'Model, by its exact name', 'Empty means: as that account is set.'), value: preset?.model ?? '' }], says: accounts.length ? [] : ['Connect an account first. Press a for the accounts.'] });

// Only what that agent can be told as it opens.
const chatFields = (chats, who, folder) => { const c = chats[valueOf({ fields: [who] }, 'account')] ?? {}; return [...(c.words || c.ask ? [text('words', 'What do you want to do?', 'Enter starts it. Leave it empty to open the app of the agent itself.')] : []), who, ...(c.model ? [...(c.models?.length ? [choice('model', 'Which model', [{ value: null, label: 'As that account is set' }, ...c.models.map((m) => ({ value: m, label: m }))])] : []),
  text('named', c.models?.length ? 'Or another model, by its exact name' : 'Which model, by its exact name', 'You can leave this empty.')] : []), ...(folder === undefined ? [] : [{ ...text('folder', 'In which folder', 'The folder of a project.'), value: folder }])]; };
const some = (all) => (all?.length ? [`Some it knows: ${all.slice(0, 6).join(', ')}`] : []);
/** The form with the models the accounts listed by now. What was typed and chosen stays. */
export function withModels(form, lists) {
  if (form.kind === 'set') return form.key === 'model' && lists[form.of] ? { ...form, says: some(lists[form.of]) } : form;
  if (form.kind === 'preset') { const next = { ...form, models: { ...form.models, ...lists } }; return form.blocked ? next : { ...next, says: some(next.models[valueOf(form, 'account')]) }; }
  if (form.kind !== 'chat') return form;
  const chats = Object.fromEntries(Object.entries(form.chats).map(([n, c]) => [n, lists[n] ? { ...c, models: lists[n] } : c]));
  const was = Object.fromEntries(form.fields.map((f) => [f.id, f])); const on = form.fields[form.on]?.id;
  const fields = chatFields(chats, was.account, form.folder).map((f) => { const old = was[f.id]; return !old ? f : f.options ? { ...f, at: Math.max(0, f.options.findIndex((o) => o.value === old.options[old.at]?.value)) } : { ...f, value: old.value, ...(old.caret === undefined ? {} : { caret: old.caret }) }; });
  return { ...form, chats, fields, on: on === undefined ? fields.length : Math.max(0, fields.findIndex((f) => f.id === on)) };
}
/** A chat with one agent: the account, the model and the first words. */
export function newChat({ names, room = {}, chats, account, folder, words: begun, ours }) {
  const first = Math.max(0, account ? names.indexOf(account) : names.findIndex((n) => fits(room[n])));
  return { kind: 'chat', title: 'New chat', send: 'Start it', on: 0, blocked: !names.length, chats, folder, ours, typed: begun ? { words: begun } : {}, fields: chatFields(chats, choice('account', 'With which account', pickOf(names, room), first), folder).map((f) => (f.id === 'words' && begun ? { ...f, value: begun } : f)),
    says: names.length ? ['Claude Code and Codex answer right here. They can read, change and run things in this folder, with the permissions of that agent. Only in a project you trust. Without first words, or with another agent, its own app opens.'] : ['No agent was found here. Install Claude Code or Codex, or press a and add an account.'] };
}

/** A factory in any folder. A folder that is not there yet becomes a new project. */
export const newFactory = (folder) => ({ kind: 'factory', title: 'Set up a factory', send: 'Look at it', quick: true, on: 0, fields: [{ ...text('folder', 'The folder of your project', 'One that is not there yet is made.'), value: folder, offered: folder }],
  says: ['A factory is a team of agents for one project: one builds, another reviews. You see what it adds before anything is written.'] });

/** A new piece of work. `flows` are the workflows of the project, or `why` says why none can be followed. */
const TEAM = [{ id: 'builder' }, { id: 'reviewer', reads: true }];
// Who works when the roles decide, for one side of the team. It is said out loud, those nobody chose for too.
const byRole = (form, reads) => {
  const v = (id) => valueOf(form, id) ?? undefined;
  const all = assign(form.team, { names: form.able ?? form.names, who: v('builder'), reader: v('reader'), chosen: form.ai });
  const mine = form.team.filter((r) => !!r.reads === reads);
  const several = new Set(mine.map((r) => all[r.id])).size > 1;
  // Of several, one that nobody chose is settled only when the work starts, and no name goes along for it.
  const later = (r) => several && reads && !form.ai[r.id] && !v('builder') && !v('reader');
  return { all, several, does: mine.map((r) => `${r.id}: ${later(r) ? 'whoever is free when it starts' : `${all[r.id]}${form.names.includes(all[r.id]) ? '' : ' (not here any more)'}`}`).join(' · ') };
};
const saidAloud = (form) => ({ ...form, fields: form.fields.map((f) => (f.auto === undefined ? f : { ...f, options: f.options.map((o) => (o.value === null ? { ...o, does: byRole(form, f.auto).does } : o)) })) });
export function newTask({ flows, why, names, loose, room = {}, ai = {}, team = TEAM }) {
  const flow = [...flows.map((f) => ({ value: f.id, label: f.name, does: f.does })), { value: null, label: 'One agent, without a workflow', does: 'it builds, and stops' }];
  // What was chosen for a role stands first, and then no name goes along.
  const set = (reads) => team.some((r) => !!r.reads === reads && names.includes(ai[r.id]));
  const taken = team.filter((r) => r.reads).map((r) => ai[r.id]);
  const best = names.findIndex((n) => fits(room[n]) && !(set(true) && taken.includes(n)));
  const first = best >= 0 ? best : Math.max(0, names.findIndex((n) => fits(room[n])));
  const builds = set(false) ? team.filter((r) => !r.reads).map((r) => ai[r.id]) : [names[first]];
  // Fresh eyes: another account or agent reads, where one has room.
  const second = names.findIndex((n) => !builds.includes(n) && fits(room[n]));
  const other = second < 0 ? first : second;
  const who = (id, label, reads, at) => ({ ...choice(id, label, [...(set(reads) ? [{ value: null, label: 'As you set it for each role', does: '' }] : []), ...pickOf(names, room)], set(reads) ? 0 : at), ...(set(reads) ? { auto: reads } : {}) });
  const fit = names.filter((n) => fits(room[n]));
  return saidAloud({ kind: 'new', names, able: fit.length ? fit : names.filter((n) => !room[n]?.preset), ai, team, title: 'Give work', send: 'Start', on: 0, fields: [text('task', 'What should be done?', 'In your own words. The agent gets exactly this.'), choice('flow', 'How', flow, flow.findIndex((f) => f.value === 'feature')), who('builder', 'Who builds', false, first), who('reader', 'Who reviews', true, other)],
    says: [...(names.length ? [] : ['No agent was found here. Install Claude Code or Codex first, or list yours in workers.json.']), ...(why ? [`No workflow can be followed yet: ${why}.`] : []), ...(loose ? ['Your changes that are not committed are not part of it.'] : []),
      'It works by itself, in a copy of its own, with the permissions of that agent. Only for a project you trust. Nothing is merged without you.'], blocked: !names.length });
}
/** Which AI works for a role from now on. */
export const newRole = ({ role, name, names, now, room = {} }) => ({ kind: 'role', role, title: `Which AI works as ${name}?`, send: 'Keep it', on: 0, fields: [choice('who', name, [{ value: null, label: 'No fixed one', does: 'you choose when you give work' }, ...pickOf(names, room)], names.indexOf(now) + 1)], says: ['Only for this project, and only for you. A task that has begun stays with who works on it.'] });
/** The form behind a key on a task. */
export function formOf(of, t, names, room = {}) {
  const who = pickOf(names, room);
  // The same one goes on, unless it has nothing left.
  const same = names.indexOf(t.worker);
  // From building to reading, or back: who did that before, and for a first review somebody else than who built it.
  const turns = of.kind === 'again' && !!of.reads !== !!t.reads;
  const before = turns ? t.steps.findLast((s) => s.role !== 'person' && !!s.reads === !!of.reads)?.worker : undefined;
  const other = !turns ? -1 : names.includes(before) && free(room[before]) ? names.indexOf(before) : names.findIndex((n) => n !== t.worker && fits(room[n]));
  const next = other >= 0 ? other : same >= 0 && free(room[t.worker]) ? same : names.findIndex((n) => n !== t.worker && fits(room[n]));
  if (of.kind === 'answer') return { ...of, title: t.ask ?? 'Answer', send: 'Send the answer', on: 0, says: ['The one who asked goes on, and everyone after sees what you decided.'], fields: [text('answer', 'Your answer')] };
  if (of.kind === 'again') return { ...of, title: 'Go on', send: 'Go on', on: 0, says: ['It gets the same copy, and what was handed over so far.'], fields: [choice('who', 'Who goes on', who, next)], blocked: !names.length };
  if (of.kind === 'talk') { const all = t.talks.filter((s) => names.includes(s.worker)); return { ...of, title: 'Talk to an agent of this task', send: 'Send', on: 0, blocked: !all.length, fields: [text('say', 'What do you want to say?', 'A question, or something it should change.'), choice('to', 'To', all.map((s) => ({ value: String(s.n), label: `${s.title}: ${s.worker}`, does: `it did this step as the ${s.role}, and remembers it` })))],
    says: all.length ? ['It goes on in its own session, in the same copy. A question gets an answer, and the task stays where it stands. A change moves on from its step, so it is reviewed again where your workflow says so.'] : ['The account that did this is not here any more, and only that one has the session.'] }; }
  const ways = of.ways.map((id) => t.ways.find((w) => w.id === id)).filter(Boolean).map((w) => ({ value: w.id, label: w.title }));
  return { ...of, title: of.back ? 'Send it back' : 'Where does it go now?', send: 'Send it on', on: 0, says: [], fields: [choice('next', 'To', ways, ways.findIndex((w) => w.value === of.first)), text('say', 'What the next one should know', 'You can leave this empty.')] };
}

// Who works, as it stands on the form. The command gets the name, so it never works out another one.
const named = (form, id, reads) => {
  const said = valueOf(form, id);
  if (said) return said;
  // Each role has its own, and those were chosen for the project. A builder named along would review too, where nobody was chosen for that.
  if (byRole(form, reads).several || (!reads && byRole(form, true).several)) return undefined;
  return byRole(form, reads).all[form.team.find((r) => !!r.reads === reads)?.id];
};
/** The command a filled form stands for, or the field that is still missing. */
export function commandOf(form) {
  const v = (id) => valueOf(form, id);
  if (form.kind === 'new') return !v('task') ? { missing: 'task' } : { args: ['run', v('task'), ...(v('flow') ? ['--workflow', v('flow'), ...(named(form, 'reader', true) ? ['--review-with', named(form, 'reader', true)] : [])] : []), ...(named(form, 'builder', false) ? ['--with', named(form, 'builder', false)] : v('flow') ? [] : ['--with', byRole(form, false).all[form.team.find((r) => !r.reads)?.id] ?? form.names[0]])] };
  if (form.kind === 'role') return { args: [form.role, v('who')] };
  if (form.kind === 'talk') return !v('say') ? { missing: 'say' } : { args: ['run', '--on', form.task, '--say', v('say'), '--to', v('to')] };
  if (form.kind === 'chat') return { args: [v('account'), v('named') || v('model') || null, v('words') || '', ...(form.folder === undefined ? [] : [v('folder')])] };
  if (form.kind === 'factory') return !v('folder') ? { missing: 'folder' } : { args: [v('folder')] };
  if (form.kind === 'set') return { args: [form.key, v('value') || null] };
  if (form.kind === 'preset') return !v('name') ? { missing: 'name' } : { args: [{ name: v('name'), account: v('account'), model: v('model') ?? '' }, form.was] };
  if (form.kind === 'label') return { args: [form.of, v('label') ?? ''] };
  if (form.kind === 'account') return !v('name') ? { missing: 'name' } : { args: [v('agent'), v('name')] };
  // A task of the list is only answered, and a place goes on with it. Any other goes on right there.
  const answer = ['answer', form.task, ...(form.n === undefined ? [] : ['--at', String(form.n)])];
  if (form.kind === 'answer') return !v('answer') ? { missing: 'answer' } : form.listed ? { args: [...answer, '--', v('answer')] } : { args: ['run', '--on', form.task, '--answer', v('answer')] };
  if (form.kind === 'again') return { args: ['run', '--on', form.task, ...(form.flow ? [form.reads ? '--review-with' : '--with', v('who')] : ['--with', v('who'), '--as', form.reads ? 'reviewer' : 'builder'])] };
  if (form.listed) return { args: [...answer, '--next', v('next'), ...(v('say') ? ['--', v('say')] : [])] };
  return { args: ['run', '--on', form.task, '--next', v('next'), ...(v('say') ? ['--answer', v('say')] : [])] };
}

const typedIn = (form) => Object.fromEntries(form.fields.filter((f) => f.type === 'text').map((f) => [f.id, f.value]));
const at = (fields) => ({ fields, on: fields.findIndex((f) => f.id === 'account') });
// Another account has other models. What was typed stays, also past one that has no field for it.
const turned = (form) => (form.kind === 'chat' && form.fields[form.on].id === 'account' ? { ...form, typed: { ...form.typed, ...typedIn(form) }, ...at(chatFields(form.chats, form.fields[form.on], form.folder).map((f) => (f.options ? f : { ...f, value: typedIn(form)[f.id] ?? form.typed?.[f.id] ?? f.value }))) } : form.kind === 'preset' ? withModels(form, {}) : form.kind === 'new' ? saidAloud(form) : form.kind === 'account' && Object.values(form.ready).includes(form.fields[1].value) ? { ...form, fields: [form.fields[0], { ...form.fields[1], value: form.ready[valueOf(form, 'agent')] ?? '', caret: undefined }] } : form);

/** A form after a key. `quick` is a key that came too fast for a hand: pasted text, whose line breaks never send anything. Null closes the form. */
export function fill(form, char, key, { quick = false } = {}) {
  const last = form.fields.length; // the button stands after the fields
  const at = form.fields[form.on];
  const to = (n) => ({ ...form, missing: undefined, on: Math.max(0, Math.min(last, n)) });
  const set = (more) => ({ ...form, missing: undefined, fields: form.fields.map((f, i) => (i === form.on ? { ...f, ...more } : f)) });
  // Text is written where the cursor stands.
  const text = at?.type === 'text' ? { text: at.value, caret: at.caret ?? at.value.length } : null;
  // A whole path that is pasted takes the place of the folder that was suggested. What is typed goes on after it.
  if (text && at.offered && quick && char && text.text.startsWith(at.offered) && text.caret === text.text.length) { const own = text.text.slice(at.offered.length) + char; if (/^(?:[/~]|[a-z]:)/i.test(own)) return set({ value: own, caret: own.length, offered: undefined }); }
  const wrote = (t) => (t ? set({ value: t.text, caret: t.caret }) : form);
  const add = (t) => (text ? wrote(put(text, t)) : form);
  // A new chat: the words, and the account under them. Up and down choose the account while the words stay, tab goes to the model.
  if (form.kind === 'chat') {
    const who = form.fields.findIndex((f) => f.id === 'account');
    const stops = form.fields.map((_, i) => i).filter((i) => i !== who);
    const by = { up: -1, down: 1 }[key];
    if (by && !quick) { const f = form.fields[who]; if (!f.options.length) return form; const next = turned({ ...form, on: who, fields: form.fields.map((x, i) => (i === who ? { ...f, at: (f.at + by + f.options.length) % f.options.length } : x)) }); const back = next.fields.findIndex((x) => x.id === at?.id && x.id !== 'account'); return { ...next, on: back >= 0 ? back : next.fields.findIndex((x) => x.id !== 'account') < 0 ? next.on : next.fields.findIndex((x) => x.id !== 'account') }; }
    if (key === 'tab' && !quick) return stops.length ? to(stops[(stops.indexOf(form.on) + 1) % stops.length]) : form;
    if ((key === 'return' || key === 'enter') && !quick) return form.blocked ? form : { ...form, args: commandOf(form).args };
  }
  switch (key) {
    case 'escape': return null;
    case 'up': return to(form.on - 1);
    case 'tab': if (quick) return add(' '); // falls through
    case 'down': return to(form.on + 1);
    case 'return': case 'enter': {
      if (quick) return add(' ');
      if (form.on < last && !form.quick) return to(form.on + 1);
      if (form.blocked) return form;
      const { missing, args } = commandOf(form);
      return missing ? { ...form, missing, on: form.fields.findIndex((f) => f.id === missing) } : { ...form, args };
    }
    case 'left': case 'right': if (at?.type === 'pick') return at.options.length ? turned(set({ at: (at.at + (key === 'left' ? -1 : 1) + at.options.length) % at.options.length })) : form; // falls through
    default: return text ? wrote(edit(text, char, key)) : form;
  }
}
