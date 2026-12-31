// What each agent reads, from agents/<id>.md. A new agent is a new file there, and no new code.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const AGENTS_DIR = fileURLToPath(new URL('../agents/', import.meta.url));
const RE_FIELDS = ['rules', 'skills', 'commands', 'subagents', 'settings', 'personalSettings', 'allowsAll', 'hooks'];

export function loadAgent(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); // Windows may check it out with those
  const block = /^## What the audit reads\s+```json\n([\s\S]*?)^```/m.exec(text);
  if (!block) throw new Error(`${file} has no "What the audit reads" block`);
  const a = JSON.parse(block[1]);
  for (const k of RE_FIELDS) if (a[k]) a[k] = new RegExp(a[k]);
  a.uses = a.uses.map((u) => new RegExp(u));
  a.stops = (a.stops ?? []).map((s) => ({ file: new RegExp(s.file), text: new RegExp(s.text, 'm') }));
  a.tools = (a.tools ?? []).map((t) => ({ file: new RegExp(t.file), key: t.key }));
  a.keeps = (a.keeps ?? []).map((k) => ({ file: new RegExp(k.file), key: k.key }));
  for (const k of ['ci', 'review']) if (a[k]) a[k] = new RegExp(a[k], 'm');
  return a;
}

export const AGENTS = fs.readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md')).sort().map((f) => loadAgent(AGENTS_DIR + f));
