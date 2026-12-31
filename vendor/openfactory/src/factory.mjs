// Reads a factory: who does what, how work moves, who may stop it. The one in a project and the default in factories/ have the same form:
// factory.json, a page for each role in roles/, one for each kind of work in workflows/, and one in extensions/ for each thing they build on.
import { idOf as slug, readRule, shown } from './hold.mjs';
import { clean, seen } from './keys.mjs';
import { frontmatter, titleOf } from './read.mjs';

/** Where a project keeps it. The second is for a project that has a folder of its own called "factory". */
export const HOMES = ['factory', '.factory'];
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const MODEL = /^[a-z0-9][\w.:/-]{0,78}(?<!:)(\[\w+\])?$/i;
const MOST = 50; // pages of each kind, and steps on a page
const LONG = 300; // letters in one fact
const FIELDS = {
  roles: { needs: ['name', 'does'], may: ['never', 'use', 'edits', 'reviews', 'hands-to', 'reaches', 'at-once', 'model'] },
  workflows: { needs: ['name', 'does', 'starts', 'done'], may: ['every', 'until', 'at most', 'leaves'] },
  extensions: { needs: ['name', 'does', 'kind'], may: ['secrets', 'asks', 'list', 'take', 'note', 'close', 'workflow'] },
};
/** The folders of a factory that hold pages. */
export const KINDS = Object.keys(FIELDS);
const EXTENDS = ['service', 'rule', 'check', 'board'];
// What a board can do, and what is put into each command. Without the first two nothing can be taken from it.
const BOARD = { list: [], take: ['{id}'], note: ['{id}', '{text}'], close: ['{id}', '{text}'] };
// A value as YAML means it: without its quotes, or without the comment behind it.
const plain = (v) => { const t = String(v).trim(); const q = /^(["'])(.*?)\1\s*(#.*)?$/.exec(t); return q ? q[2] : t.replace(/(^|\s)#.*$/, '').trim(); };
const items = (v) => plain(v).replace(/^\[|\]$/g, '').split(/,|(?:^|\s)-\s/).map((x) => x.trim()).filter(Boolean);
const names = (v) => items(v).map(slug).filter(Boolean);
// A name, and not a value: words in capitals, and digits only where _ stands too. A key made of capitals and digits has no _.
const SECRET = /^(?=.*_|[A-Z]+$)[A-Z][A-Z0-9_]{0,79}$/;

/** The factory's own file under `home`, parsed, or null when this folder is something else. */
export function isFactory(text) {
  try { return Object.hasOwn(Object(JSON.parse(text)), 'openfactory'); } catch { return /"openfactory"\s*:/.test(text); }
}

// The steps of a workflow: a heading of the second level for each. A fact is one whole line, "- By: ...", and so are Next, Uses, Asks and Changes.
// It starts at the edge of the page. No other line is ever read as one, and none is joined to it, so text can stand anywhere.
function stepsOf(text, bad) {
  const steps = [];
  shown(text).forEach((l, i) => {
    const line = i + 1;
    const h = /^ {0,3}##\s+(.+)\r?$/.exec(l);
    if (h) { const title = titleOf(h[1]); steps.push({ id: slug(title), title, line, by: [], next: [], uses: [], asks: [], reads: false }); return; }
    const s = steps.at(-1);
    const m = s && /^[-*+] +(?:\*\*|__)?(By|Next|Uses|Asks|Changes)(?::(?:\*\*|__)?|(?:\*\*|__):)\s*(.*)\r?$/i.exec(l);
    if (!m) return;
    const [what, says] = [m[1].toLowerCase(), m[2].trimEnd()];
    if (!says || says.endsWith(',')) bad(`"${m[1]}" has to stand on one line, to its end.`, line);
    if (what === 'by') s.by.push(...names(says));
    else if (what === 'uses') s.uses.push(...names(says));
    else if (what === 'asks') s.asks.push(says);
    else if (what === 'next') { const [to, ...when] = says.split(','); s.next.push({ to: slug(to), ...(when.length ? { when: when.join(',').trim() } : {}), line }); }
    else if (/^nothing\.?$/i.test(plain(says))) s.reads = true;
    else bad('"Changes" can only say "nothing". Without that line, a role that edits is taken to change something.', line);
  });
  if (steps.length > MOST) { bad(`Has ${steps.length} steps, and ${MOST} is the most.`); return null; }
  const known = new Set();
  steps.forEach((s, i) => {
    if (!s.id || s.id === 'end') bad(`The step "${s.title}" needs another name.`, s.line);
    else if (known.has(s.id)) bad(`Two steps are called "${s.title}".`, s.line);
    known.add(s.id);
    s.by = [...new Set(s.by)];
    s.uses = [...new Set(s.uses)];
    if (!s.next.length) s.next.push({ to: steps[i + 1]?.id ?? 'end', line: s.line });
  });
  return steps;
}

// The commands of a board, word by word. Nothing here is run: that takes the person's yes.
function boardIn(head, say) {
  const commands = {};
  for (const [k, may] of Object.entries(BOARD)) {
    const words = (head[k] ?? '').split(/\s+/).filter(Boolean);
    if (!words.length) { if (k === 'list' || k === 'take') say(`A board needs "${k}": the command that ${k === 'list' ? 'prints the cards that may be taken' : 'takes one of them'}.`); continue; }
    commands[k] = words.join(' ');
    if (/\[(key )?hidden\]/.test(commands[k])) say(`"${k}" holds what looks like a key. Take it out and replace it: the command finds its key by itself.`);
    // The person agrees to what is shown, so all of it has to show. And the program is never a word of a card.
    if (seen(commands[k]) !== commands[k] || /\p{Default_Ignorable_Code_Point}/u.test(commands[k])) say(`"${k}" has a sign that can't be seen. Type the command again, letter by letter.`);
    if (may.includes(words[0])) say(`"${k}" has to begin with a program, not with ${words[0]}.`);
    // A word that is all placeholder has to be one we fill in. Inside a word only ours are looked for: other programs have braces of their own.
    const wrong = words.find((w) => (/^\{[^{}\s]*\}$/.test(w) ? !may.includes(w) : may.some((x) => w.includes(x))));
    if (wrong) say(may.includes(/\{\w+\}/.exec(wrong)?.[0]) ? `"${k}" has "${wrong}": a placeholder has to be a word of its own.` : `"${k}" has an unknown "${wrong}". It can have: ${may.join(', ') || 'no placeholder'}.`);
    if (may.length && !words.includes('{id}')) say(`"${k}" doesn't say which card: add {id}.`);
    if (words.some((w) => ['"', "'"].some((q) => w.split(q).length % 2 === 0))) say(`"${k}" has a quote around several words. It is started word by word, without a shell, so put that into a script.`);
  }
  return { commands, ...(head.workflow ? { workflow: slug(head.workflow) } : {}) };
}

// The lines of a time, also with a capital letter or a space too many: a limit that is passed over without a word would be no limit.
const TIMED = /^(every|until|at(?:[^\S\n]|-)*most|leaves)[^\S\n]*:/gim;
// A limit that is passed over all the same: without its colon, in quotes, or set in, where it belongs to the line above it.
const LOOSE = /^(?!(?:until|at(?:[^\S\n]|-)*most|leaves)[^\S\n]*:)[^\S\n]*["'-]?[^\S\n]*(?:until|at(?:[^\S\n]|-)*most|leaves)\b["' \t:]*\d.*$/im;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** When a workflow starts by itself, and its limits. `says` has the lines as they stand there, for that is what a person agrees to. Null without a time. */
function timeIn(head, say) {
  const [every, until, most, leaves] = FIELDS.workflows.may.map((k) => head[k]);
  const lost = Object.entries({ until, 'at most': most, leaves }).filter(([, v]) => v !== undefined).map(([k]) => k);
  if (every === undefined) { if (lost.length) say(`"${lost[0]}" goes with a time, and this workflow has none: add "every".`); return null; }
  const clock = (v) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const [day, at] = every.toLowerCase().split(/\s+/);
  const hours = Number(/^([1-9]\d{0,2}) hours?$/i.exec(every)?.[1] ?? 0);
  const on = day === 'day' ? DAYS.map((_, i) => i) : day === 'weekday' ? [1, 2, 3, 4, 5] : [DAYS.indexOf(day)];
  if (!hours && (on[0] < 0 || clock(at) === null || every.split(/\s+/).length > 2)) say(`"every" is a time nobody can read: "${every.slice(0, 40)}". Write it like "Monday 08:00", "day 01:00", "weekday 07:30" or "6 hours".`);
  if (until !== undefined && hours) say('"until" goes with a time of the day, and not with hours.');
  else if (until !== undefined && (clock(until) === null || clock(until) === clock(at))) say(`"until" has to be another time of the day, like 06:00, and not "${until.slice(0, 40)}".`);
  const minutes = /^([1-9]\d{0,3}) minutes?$/i.exec(most ?? '')?.[1];
  if (most !== undefined && !minutes) say(`"at most" has to be a number of minutes, like "90 minutes", and not "${most.slice(0, 40)}".`);
  const percent = /^(\d{1,2}|100) ?(?:percent|%)$/i.exec(leaves ?? '30 percent')?.[1];
  if (percent === undefined) say(`"leaves" has to be a part of the plan, like "50 percent", and not "${leaves.slice(0, 40)}".`);
  return { ...(hours ? { hours } : { on, at: clock(at) }), ...(until === undefined ? {} : { until: clock(until) }), ...(minutes ? { most: Number(minutes) } : {}), leaves: Number(percent), says: Object.fromEntries(Object.entries({ every, until, 'at most': most, leaves }).filter(([, v]) => v !== undefined)) };
}

/** `list` holds the names of the files under the factory's folder, `read` gives one of them. A department may use the extensions of the
 * factory it stands in, which are `shared`. `home` is the folder, for a message that names a second page. */
export function readFactory(list, read, main, home) {
  const shared = main ?? new Map();
  const problems = [];
  const bad = (file) => (message, line) => problems.push({ file, message, ...(line ? { line } : {}) });
  let own = {};
  try { own = JSON.parse(read('factory.json')); } catch { bad('factory.json')('Isn\'t valid JSON, so nothing can read this factory.'); }
  if (own === null || typeof own !== 'object' || Array.isArray(own)) own = {};
  else if (own.openfactory !== undefined && own.openfactory !== 1) bad('factory.json')('"openfactory" is the version of this form, and has to be 1.');
  const model = (file, v) => { if (v === undefined || v === '' || (typeof v === 'string' && MODEL.test(v) && clean(v) === v)) return v; bad(file)('"model" has to be the name of a model, on one line.'); return undefined; };
  own.model = model('factory.json', own.model);
  const pages = (kind) => {
    const found = list.filter((f) => new RegExp(`^${kind}/[^/]+\\.md$`).test(f) && !/\/README\.md$/i.test(f)).sort();
    if (found.length > MOST) bad(found[MOST])(`Only the first ${MOST} pages are read.`);
    const taken = new Set();
    return found.slice(0, MOST).flatMap((file) => {
      const id = slug(clean(file.slice(kind.length + 1, -3)));
      const say = bad(file);
      const text = read(file).split(/\r?\n/).map(clean).join('\n'); // before anything is taken from it, so nothing taken can hold a key
      const head = frontmatter(kind === 'workflows' ? text.replace(TIMED, (_, k) => `${/^at/i.test(k) ? 'at-most' : k.toLowerCase()}:`) : text);
      if (head?.['at-most'] !== undefined) { head['at most'] = head['at-most']; delete head['at-most']; }
      if (!id || !NAME.test(kind === 'extensions' ? `x${id}` : id) || id === 'person') { say(`Needs a file name of letters, numbers and dashes${kind === 'extensions' ? '' : ' that starts with a letter'}, and "person" is taken.`); return []; }
      if (taken.has(id)) { say(`Is the second page called "${id}".`); return []; }
      taken.add(id);
      if (!head) { say(`Needs its facts at the top, between two lines of ---: ${FIELDS[kind].needs.join(', ')}.`); return []; }
      const { needs, may } = FIELDS[kind];
      const gone = needs.filter((k) => !plain(head[k] ?? ''));
      if (gone.length) say(`Has no ${gone.map((k) => `"${k}"`).join(' and no ')} at the top.`);
      for (const k of needs.concat(may)) if ((head[k] ?? '').length > LONG) say(`"${k}" is longer than ${LONG} letters. The rest belongs in the text below.`);
      for (const k of Object.keys(head)) if (![...needs, ...may].includes(k) && !k.startsWith('x-')) say(`Has an unknown "${k.slice(0, 40)}" at the top. It can have: ${[...needs, ...may].join(', ')}.`);
      return [{ id, file, text, head: Object.fromEntries(Object.entries(head).map(([k, v]) => [k, plain(v).slice(0, LONG)])) }];
    });
  };
  const says = (file, head) => (k) => { if (head[k] !== undefined && !/^(yes|no|true|false)$/i.test(head[k])) bad(file)(`"${k}" has to be yes or no.`); return /^(yes|true)$/i.test(head[k] ?? ''); };
  // What the work builds on, whatever the work is. A secret is only ever named here: the value stays where the project keeps its secrets.
  const extensions = new Map(pages('extensions').map(({ id, file, text, head }) => {
    const said = (head.kind ?? '').toLowerCase();
    const kind = EXTENDS.includes(said) ? said : ''; // what isn't a kind is never passed on: it may be a value on the wrong line
    if (said && !kind) bad(file)(`"kind" has to be one of: ${EXTENDS.join(', ')}.`);
    const listed = [...new Set(items(head.secrets ?? '').map((x) => x.replace(/^(["'`])(.*)\1$/, '$2')))].filter((x) => !/^none$/i.test(x));
    const secrets = listed.filter((x) => SECRET.test(x) && clean(x) === x);
    if (secrets.length < listed.length) bad(file)('"secrets" takes names only, in capitals with _ between the words, like SHOP_TOKEN. What else stands there isn\'t shown here. If it is a real secret, take it out and replace it.');
    if (listed.length && kind === 'rule') bad(file)('A rule needs no secrets.');
    if (kind && kind !== 'board') for (const k of [...Object.keys(BOARD), 'workflow']) if (head[k] !== undefined) bad(file)(`Only a board has "${k}".`);
    const { lines, bad: odd } = readRule(text);
    if (kind === 'rule') for (const { message, line } of odd) bad(file)(message, line);
    else if (kind && lines.length) bad(file)('Only a rule can refuse something: "kind" has to be rule for that.', lines[0].line);
    return [id, { id, file, name: head.name || id, does: head.does || '', kind, secrets, asks: says(file, head)('asks'), ...(kind === 'board' ? { board: boardIn(head, bad(file)) } : {}) }];
  }));
  const boards = [...extensions.values()].filter((x) => x.board);
  if (main && boards.length) bad(boards[0].file)('A department has no board of its own: cards are taken for the main factory.');
  else if (boards.length > 1) bad(boards[1].file)(`Is a second board, next to ${home ? `${home}/` : ''}${boards[0].file}. A factory can have one.`);
  for (const { id, file } of extensions.values()) if (shared.has(id)) bad(file)(`The main factory has a page called "${id}" too, and its rules hold here. Give this one another name.`);
  const reach = new Map([...extensions, ...shared]);
  const roles = new Map(pages('roles').map(({ id, file, head }) => {
    const yes = says(file, head);
    if (head['at-once'] !== undefined && !/^[1-9]\d{0,2}$/.test(head['at-once'])) bad(file)('"at-once" has to be a number from 1 to 999.');
    const runs = model(file, head.model) || own.model;
    return [id, { id, file, name: head.name || id, does: head.does || '', never: head.never, use: head.use, edits: yes('edits'), reviews: yes('reviews'), hands: names(head['hands-to'] ?? ''), reaches: names(head.reaches ?? ''), ...(runs ? { model: runs } : {}) }];
  }));
  if (!roles.size) bad('factory.json')('This factory has no role: add a page to roles/.');
  for (const r of roles.values()) for (const to of r.hands) if (!roles.has(to)) bad(r.file)(`Hands work to "${to}", and there is no such role.`);
  for (const r of roles.values()) for (const x of r.reaches) if (!reach.has(x)) bad(r.file)(`Reaches "${x}", and there is no such page in extensions/.`);
  const plugged = reach.size > 0 || [...roles.values()].some((r) => r.reaches.length); // without any, "Uses" is a word like others
  const workTypes = new Map(pages('workflows').map(({ id, file, text, head }) => {
    const say = bad(file);
    const steps = stepsOf(text, say);
    if (!steps) return [id, { id, file, name: head.name || id, does: head.does || '', steps: [] }];
    if (!steps.length) say('Has no steps: give each a heading like "## build", with "- By: <role>" under it.');
    const by = new Map(steps.map((s) => [s.id, s]));
    for (const s of steps) {
      if (!s.by.length) say(`The step "${s.id}" doesn't say who does it: add "- By: <role>".`, s.line);
      for (const r of s.by) if (r !== 'person' && !roles.has(r)) say(`The step "${s.id}" is done by "${r}", and there is no such role.`, s.line);
      for (const x of plugged ? s.uses : []) {
        if (!reach.has(x)) { say(`The step "${s.id}" uses "${x}", and there is no such page in extensions/.`, s.line); continue; }
        for (const r of s.by) if (roles.has(r) && !roles.get(r).reaches.includes(x)) say(`The step "${s.id}" uses "${x}", and the role "${r}" doesn't reach it. Add it to "reaches" on that role's page, or give the step to another.`, s.line);
        if (reach.get(x).asks && !s.asks.length && s.by.some((r) => r !== 'person')) say(`The step "${s.id}" uses "${x}", which asks a person first, and the step asks nobody: add "- Asks: ...".`, s.line);
      }
      for (const n of s.next) if (n.to !== 'end' && !by.has(n.to)) say(`The step "${s.id}" goes on to "${n.to}", and there is no such step.`, n.line);
      if (s.next.filter((n) => !n.when).length > 1) say(`The step "${s.id}" has two ways on without saying when: "- Next: <step>, when ...".`, s.line);
    }
    // From the first step on: every step is reached, and from every step there is a way to the end.
    const walk = (from, ways) => { const seen = new Set(from); for (const id of seen) for (const n of ways(id)) seen.add(n); return seen; };
    const ahead = walk(steps.slice(0, 1).map((s) => s.id), (id) => (by.get(id)?.next ?? []).map((n) => n.to));
    const back = walk(['end'], (id) => steps.filter((s) => s.next.some((n) => n.to === id)).map((s) => s.id));
    for (const s of steps) if (!ahead.has(s.id)) say(`No step leads to "${s.id}". Add a line to the step before it: "- Next: ${s.id}, when ...".`, s.line);
    const stuck = steps.filter((s) => ahead.has(s.id) && !back.has(s.id));
    if (stuck.length) say(`The work never gets to the end from here: ${stuck.map((s) => `"${s.id}"`).join(', ')}. The last of them needs "- Next: end".`, stuck[0].line);
    const time = timeIn(head, say);
    const loose = time && LOOSE.exec(text.split(/^---\s*$/m)[1])?.[0].trim();
    if (loose) say(`Nothing reads the line "${loose.slice(0, 40)}" as a limit. Start the line with its name and a colon, like "at most: 90 minutes".`);
    if (time && main) say('Only a workflow of the main factory starts by itself, so a department\'s has no "every".');
    // An agent that may change something can say that nothing has to change, which ends the work. One that only reads needs a way to the end.
    const alone = (s) => s.by.length === 1 && (roles.get(s.by[0])?.edits || roles.get(s.by[0])?.reviews) && !s.uses.some((x) => reach.get(x)?.asks);
    const quiet = walk(steps.slice(0, 1).map((s) => s.id), (id) => { const s = by.get(id); return !s || !alone(s) ? [] : !s.reads && roles.get(s.by[0]).edits ? ['end'] : s.next.map((n) => n.to); });
    if (time && steps.length && !quiet.has('end')) say('Has a time, and no way to its end without a person when nothing needs doing. Let the first step look, and give it "- Next: end, when nothing needs doing".');
    return [id, { id, file, name: head.name || id, does: head.does || '', steps, ...(time ? { time } : {}) }];
  }));
  for (const { file, board } of boards) if (board.workflow && !workTypes.has(board.workflow)) bad(file)(`"workflow" is "${board.workflow}", and there is no such page in workflows/.`);
  return { name: own.name, title: own.title, standard: own.standard, roles, workTypes, extensions, problems };
}

/** The ways through a workflow on which what one role made reaches the end, and no other role that reviews has read it. */
export function unreviewed({ roles, workTypes }) {
  const found = [];
  for (const w of workTypes.values()) {
    const by = new Map(w.steps.map((s) => [s.id, s]));
    const readers = (s, maker) => s.by.some((r) => r !== maker && roles.get(r)?.reviews);
    for (const maker of roles.values()) {
      if (!maker.edits || !w.steps.length) continue;
      // One walk for each maker over (step, is something of theirs still unread), so it ends whatever the page says.
      const seen = new Map();
      const queue = [[w.steps[0].id, false, null]];
      for (const [id, open, from] of queue) {
        const key = `${id} ${open}`;
        if (seen.has(key)) continue;
        seen.set(key, from);
        if (id === 'end') { if (open) break; continue; }
        const s = by.get(id);
        if (!s) continue;
        const now = (open || (!s.reads && s.by.includes(maker.id))) && !readers(s, maker.id);
        for (const n of s.next) queue.push([n.to, now, key]);
      }
      if (!seen.has('end true')) continue;
      const way = [];
      for (let k = 'end true'; k; k = seen.get(k)) way.unshift(k.split(' ')[0]);
      found.push({ file: w.file, workflow: w.name, role: maker.id, way });
    }
  }
  return found;
}

/** What an agent's own file for a role holds: what the agent itself can enforce, and where the rest stands. */
export function roleFile(agent, role, home) {
  const facts = { name: role.id, description: JSON.stringify([role.does, role.use].filter(Boolean).map((t) => t.replace(/[.\s]*$/, '.')).join(' ').replace(/^./, (c) => c.toUpperCase())) };
  if (!role.edits) facts[agent.wholeToolOnly] = agent.roleFile.blocks.join(', ');
  if (role.model) facts.model = role.model;
  return {
    file: agent.roleFile.path.replace('{role}', role.id), why: role.does,
    text: `---\n${Object.entries(facts).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nYou are the ${role.name.toLowerCase()}. Read \`${home}/${role.file}\` first and follow it: it says what you do, and what you never do.\n`,
  };
}

/** Where an agent's own file for a role says something else than the role's page. */
export function roleDiffers(agent, role, text) {
  const own = frontmatter(text) ?? {};
  const listed = (v) => plain(v ?? '').replace(/\([^)]*\)/g, '').split(/[,\s]+/).map((t) => t.replace(/[[\]'"]/g, '')).filter(Boolean);
  const [blocked, only] = [listed(own[agent.wholeToolOnly]), listed(own.tools)];
  const still = Object.entries(agent.readOnlyWhen ?? {}).some(([k, v]) => plain(own[k] ?? '') === v);
  const free = still ? [] : agent.editTools.filter((t) => !blocked.includes(t) && (own.tools === undefined || only.includes(t)));
  if (!role.edits && free.length) return `its page says it edits nothing, and here it can (${free.join(', ')})`;
  if (role.edits && !free.length) return 'its page says it edits, and here it can\'t';
  if (own.name !== undefined && plain(own.name) !== role.id) return `it has to be called "${role.id}", and here its name is "${plain(own.name)}"`;
  const model = plain(own.model ?? '');
  if (role.model && model !== role.model) return `the factory says the model "${role.model}", and here it ${model ? `is "${model}"` : 'has none'}`;
  return null;
}

/** An agent's own file for a role: where a setup puts it, or anywhere beside that under the role's name. */
export function heldIn(agent, role, files, inside, read) {
  const usual = agent.roleFile.path.replace('{role}', role.id);
  return inside(usual) ? usual : files.find((f) => f.startsWith(`${agent.roleFile.path.split('/{role}')[0]}/`) && plain(frontmatter(read(f))?.name ?? '') === role.id);
}
