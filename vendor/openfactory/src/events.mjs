// What an agent reports while it works, line by line, in one form for all of them: its words, what it did, what it changed, and how it ended. A chat
// and a step of a task both read it here.
import path from 'node:path';
import { clean, cleanLines, seen } from './keys.mjs';

const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
const words = (x) => clean(typeof x === 'string' ? x : Array.isArray(x) ? x.join(' ') : x === undefined || x === null ? '' : JSON.stringify(x));
export const tidy = (t) => String(t ?? '').split('\n').map(clean).join('\n').trim();
// What it says can hold code, so there the tabs stay.
const answer = (t) => cleanLines(String(t ?? '')).trim();
const short = (file, folder) => { const r = path.relative(folder, String(file ?? '')); return clean(r && !r.startsWith('..') ? r : String(file ?? '')); };

// What a tool did, in a few words of ours. The agent's own words come first where it gives some.
const DID = { Read: (i, f) => `Read ${short(i.file_path, f)}`, Grep: (i) => `Searched for ${clean(i.pattern)}`, Glob: (i) => `Looked for ${clean(i.pattern)}`, WebSearch: (i) => `Searched the web for ${clean(i.query)}`, WebFetch: (i) => `Read ${clean(i.url)}` };
const changed = (i, folder) => ({ kind: 'diff', file: short(i.file_path, folder), minus: i.old_string === undefined ? [] : tidy(i.old_string).split('\n'), plus: tidy(i.new_string ?? i.content).split('\n') });
const doing = (name, i, folder) => (['Edit', 'Write'].includes(name) ? changed(i, folder) : { kind: 'did', what: DID[name]?.(i, folder) ?? clean(i.description ?? i.command ?? name) });

const ENDED = { completed: 'done', failed: 'failed' };
// Words that came in pieces are one text once a step or the end follows them.
const settle = (a) => { if (a.live.trim()) a.items.push({ kind: 'text', text: answer(a.live) }); a.live = ''; };
// The other agents name their tools and what goes into them each in their own way.
const SAME = { edit: 'Edit', search_replace: 'Edit', replace_file_content: 'Edit', write: 'Write', write_to_file: 'Write', read: 'Read', read_file: 'Read', view_file: 'Read', grep: 'Grep', grep_search: 'Grep', glob: 'Glob' };
const FIELD = { file_path: ['file_path', 'filePath', 'path', 'TargetFile', 'AbsolutePath'], old_string: ['old_string', 'oldString', 'TargetContent'], new_string: ['new_string', 'newString', 'ReplacementContent'], content: ['content', 'contents', 'CodeContent'], pattern: ['pattern', 'Query'], command: ['command', 'CommandLine'], description: ['description'] };
function used(tool, input, folder) {
  const i = {};
  for (const [k, names] of Object.entries(FIELD)) { const has = names.find((n) => typeof input[n] === 'string'); if (has) i[k] = input[has]; }
  const name = SAME[tool];
  // Without a file there is nothing to show but the tool's own name.
  return name && (i.file_path || i.pattern) ? doing(name, i, folder) : { kind: 'did', what: clean(i.description ?? i.command ?? tool ?? 'Used a tool') };
}

// What an agent wanted to do and was not allowed to. `rule` names exactly that and nothing more, so it is left out where the words on the
// screen would not be all of it, or a sign in them could stand for more: a star, or a bracket that ends the rule early.
function wanted({ tool_name: tool, tool_input: i = {} }) {
  if (tool === 'Bash') { const command = String(i.command ?? '').trim(); const what = tidy(command); return { what, rule: what && what === command && seen(command) === command.replace(/\s+/g, ' ') && what.length <= 600 && !/[*()\\]/.test(what) ? `Bash(${what})` : null }; }
  if (tool === 'WebSearch') return { what: 'Search the web', rule: 'WebSearch' };
  if (tool === 'WebFetch') { let host = ''; try { host = new URL(i.url).hostname; } catch { /* no address */ } return { what: `Read pages of ${host || 'the web'}`, rule: /^[a-z0-9.-]+$/.test(host) ? `WebFetch(domain:${host})` : null }; }
  return { what: clean(`${tool ?? 'A tool'} ${words(i.file_path ?? i.description ?? '')}`).trim(), rule: null };
}
const PARSE = {
  'claude-code'(d, a, folder) {
    if (d.session_id) a.session = d.session_id;
    const model = d.type === 'system' ? d.model : d.type === 'assistant' && !d.parent_tool_use_id ? d.message?.model : null; // a helper it starts can have another one
    if (typeof model === 'string' && !model.startsWith('<')) a.ran = model;
    if (d.type === 'stream_event' && d.event?.delta?.type === 'text_delta') a.live += d.event.delta.text;
    if (d.type === 'assistant') for (const c of d.message?.content ?? []) {
      if (c.type === 'text') { a.items.push({ kind: 'text', text: answer(c.text) }); a.live = ''; }
      if (c.type === 'tool_use') a.items.push({ ...doing(c.name, c.input ?? {}, folder), id: c.id, state: 'running' });
    }
    if (d.type === 'user') for (const c of Array.isArray(d.message?.content) ? d.message.content : []) { const at = c.type === 'tool_result' && a.items.find((x) => x.id === c.tool_use_id); if (at) at.state = c.is_error ? 'failed' : 'done'; }
    if (d.type === 'rate_limit_event') for (const [k, w] of Object.entries(d.rate_limit_info?.unifiedWindows ?? {})) a.limits[k] = { used: Math.round((w.utilization ?? 0) * 100), resets: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null };
    if (d.type === 'result') { a.done = true; a.final = typeof d.result === 'string' ? d.result : ''; a.wants = (d.permission_denials ?? []).map(wanted); if (d.is_error) a.error = tidy(d.result ?? d.subtype) || 'It ended with an error'; }
  },
  codex(d, a) {
    if (d.type === 'thread.started') a.session = d.thread_id;
    const i = d.item;
    if (i && /^item\./.test(d.type)) {
      const now = i.type === 'agent_message' ? { kind: 'text', text: answer(i.text) } : i.type === 'command_execution' ? { kind: 'did', what: clean(i.command) } : i.type === 'file_change' ? { kind: 'did', what: `Changed ${(i.changes ?? []).map((c) => clean(c.path)).join(', ')}` } : i.type === 'web_search' ? { kind: 'did', what: `Searched the web for ${clean(i.query)}` } : null;
      if (now) { const at = a.items.findIndex((x) => x.id === i.id); const whole = { ...now, id: i.id, state: d.type !== 'item.completed' ? 'running' : i.status === 'failed' ? 'failed' : 'done' }; if (at < 0) a.items.push(whole); else a.items[at] = whole; }
    }
    if (d.type === 'turn.completed') a.done = true;
    // An "error" alone can be a line that broke and is tried again. It counts when nothing comes after it.
    if (d.type === 'error') a.hint = tidy(d.message);
    if (d.type === 'turn.failed') a.error = tidy(d.error?.message ?? a.hint) || 'It ended with an error';
  },
  'grok-build'(d, a, folder) {
    if (d.type === 'text') { a.live += d.data ?? ''; return; }
    if (d.type === 'tool_call') { settle(a); a.items.push({ ...used(d.toolName ?? d.title, d.rawInput ?? {}, folder), id: d.toolCallId, state: 'running' }); }
    if (d.type === 'tool_call_update') { const it = a.items.find((x) => x.id === d.toolCallId); if (it && ENDED[d.status]) it.state = ENDED[d.status]; }
    if (d.type === 'end' || d.type === 'error') settle(a);
    if (d.type === 'end') { a.session = d.sessionId ?? a.session; a.done = true; if (['refusal', 'cancelled'].includes(d.stopReason)) a.error = d.stopReason === 'refusal' ? 'It declined to answer' : 'It was stopped'; }
    if (d.type === 'error') a.error = tidy(d.message) || 'It ended with an error';
  },
  opencode(d, a, folder) {
    if (d.sessionID) a.session = d.sessionID;
    const p = d.part ?? {};
    if (d.type === 'text') a.items.push({ kind: 'text', text: answer(p.text) });
    if (d.type === 'tool_use') a.items.push({ ...used(p.tool, p.state?.input ?? {}, folder), id: p.callID ?? p.id, state: p.state?.status === 'error' ? 'failed' : 'done' });
    if (d.type === 'step_finish' && p.reason !== 'tool-calls') a.done = true;
    if (d.type === 'error') a.error = tidy(d.error?.data?.message ?? d.error?.message ?? d.message ?? d.error?.name) || 'It ended with an error';
  },
  antigravity(d, a, folder) {
    const s = d.step_update;
    a.session = d.conversation_id ?? s?.conversation_id ?? d.result?.conversation_id ?? a.session;
    if (s?.step_type === 'agent_response') { a.live += s.text_delta ?? ''; if (s.state === 'DONE') settle(a); }
    if (s?.step_type === 'tool') {
      const id = `s${s.step_index}`; const it = a.items.findIndex((x) => x.id === id);
      const now = { ...used(s.tool_name ?? s.tool_info?.name, s.tool_info?.parameters ?? {}, folder), id, state: s.tool_info?.error ? 'failed' : s.state === 'DONE' ? 'done' : 'running' };
      if (it < 0) a.items.push(now); else a.items[it] = now;
    }
    // One that was interrupted reports an end as well, and that is no end of its own.
    if (d.event === 'result') { settle(a); a.done = d.result?.finished_reason !== 'interrupted'; if (d.result?.status !== 'SUCCESS') a.error = tidy(d.result?.error) || `It ended with ${clean(d.result?.status ?? 'an error')}`; }
  },
};
/** Whether we know the form in which an agent reports what it does. */
export const canRead = (id) => !!PARSE[id];
/** One answer, from what the agent reported so far: its steps and words in order, what is being written now, and what is left of the plan. */
export function answerOf(agent, text, folder = '') {
  const a = { items: [], wants: [], live: '', session: null, limits: {}, done: false, error: null, hint: '' };
  for (const l of text.split('\n')) { const d = l && json(l); if (d && typeof d === 'object') try { PARSE[agent]?.(d, a, folder); } catch { /* a line in a form we don't know */ } }
  // Whatever an agent sent, only words go on to the screen.
  const items = a.items.map((i) => ({ ...i, ...Object.fromEntries(['what', 'file'].filter((k) => k in i).map((k) => [k, words(i[k])])) }));
  return { ...a, items, ran: typeof a.ran === 'string' ? clean(a.ran).slice(0, 80) : null, final: answer(a.final ?? items.findLast((i) => i.kind === 'text')?.text), session: typeof a.session === 'string' ? a.session : null, live: answer(a.live) };
}
