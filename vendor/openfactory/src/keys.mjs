// Keys: finding them in a tool's settings, and keeping them out of everything that is printed.
const KEY = String.raw`\b(sk-[A-Za-z0-9_-]{16,}|sk_live_\w{16,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|xox[abprs]-[\w-]{16,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|glpat-[\w-]{16,})`;
const ADDRESS = String.raw`(:\/\/[^\/\s:@]+:)([^@\s\/$<{%][^@\s\/]*)@`;

// What follows "Bearer", "--api-key" or "TOKEN=", when it looks made by a machine.
const VALUE = String.raw`(?![$<{%])(?=[^\s"',]{0,2000}\d)[^\s"',]{12,}`;
const NAMED = new RegExp(String.raw`(\b(?:Bearer|Basic)\s+|--?[\w-]{0,200}(?:key|token|secret|password)["']?[\s=,]+["']?|\w{0,60}(?:key|token|secret|password)["']?\s*[=:]\s*["']?)${VALUE}`, 'gi');

const hide = (text) => text.replace(new RegExp(KEY, 'g'), '[key hidden]').replace(new RegExp(ADDRESS, 'g'), '$1[hidden]@').replace(NAMED, '$1[hidden]');
// Everything printed passes here: no key, no password in an address, no terminal codes, one line per value.
export function clean(value) {
  if (typeof value === 'string') return hide(value).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ');
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [clean(k), clean(v)]));
  return value;
}

// The same for a text of several lines, like a handover or an answer. Its tabs stay: a Makefile, or a page of Go, is another one without them.
export const cleanLines = (text) => text.split('\n').map((l) => hide(l).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]+/g, ' ')).join('\n');

// A value that points at a key kept elsewhere, or stands in for one: ${TOKEN}, %TOKEN%, op://vault/item, /run/secrets/x, your-key.
const STANDS_IN = /your|example|changeme|placeholder|x{4,}/i;
const POINTS = /[$<{%]|^[a-z][\w+.-]*:\/\/|^[/~.]|\benv\b|your|example|changeme|placeholder|x{4,}/i;

// 'yes' for a known kind of key or a password for a server on the internet, 'maybe' when only the name says so, else null.
export function keyIn(value, name = '') {
  if (typeof value === 'string') {
    const known = new RegExp(KEY).exec(value);
    if (known && !STANDS_IN.test(known[0])) return 'yes';
    const address = new RegExp(`${ADDRESS}([^/:?\\s]+)`).exec(value);
    if (address && STANDS_IN.test(address[2])) return null;
    if (address) return /\.[a-z]{2,}$/i.test(address[3]) && !/\.(local|localhost|internal|test)$/i.test(address[3]) ? 'yes' : null;
    const flag = /^(--?[\w-]+)=(.+)$/.exec(value);
    if (flag) return keyIn(flag[2], flag[1]);
    const query = [...value.matchAll(/[?&]([\w-]*(?:key|token|secret))=([^&\s]+)/gi)];
    if (query.length) return query.some((q) => keyIn(q[2], q[1])) ? 'maybe' : null;
    const header = /^([\w-]+):\s*(.+)$/.exec(value);
    if (header && !name.includes(':')) return keyIn(header[2], `:${header[1]}`);
    const bare = value.replace(/^(Bearer|Basic|Token)\s+/i, '');
    const long = /(password|passwd)$/i.test(name) ? 8 : /(key|token|secret|authorization)$/i.test(name) ? 16 : Infinity;
    return bare.length >= long && /\d/.test(bare) && /[a-z]/i.test(bare) && !/\s|^[A-Z][A-Z0-9_]*$/.test(bare) && !POINTS.test(bare) ? 'maybe' : null;
  }
  if (!value || typeof value !== 'object') return null;
  const inside = Array.isArray(value)
    ? value.map((v, i) => keyIn(v, typeof v === 'string' && /^--?[\w-]+$/.test(value[i - 1]) ? value[i - 1] : name))
    : Object.entries(value).map(([k, v]) => keyIn(v, k));
  return inside.includes('yes') ? 'yes' : inside.includes('maybe') ? 'maybe' : null;
}

// The tables under one TOML key, like [mcp_servers.logs] and [mcp_servers.logs.env], with one-line tables read too.
export function tomlTables(text, key) {
  const out = {};
  let into = null;
  const plain = (v) => v.trim().replace(/^(["'])(.*)\1$/, '$2');
  for (const line of text.split(/\r?\n/)) {
    const h = /^\s*\[+([^\]]+)\]+\s*(#.*)?$/.exec(line);
    if (h) {
      const parts = (h[1].match(/"[^"]*"|'[^']*'|[^.\s]+/g) ?? []).map(plain);
      into = parts[0] === key && parts[1] ? (out[parts[1]] ??= {}) : null;
      for (const p of into ? parts.slice(2) : []) into = into[p] && typeof into[p] === 'object' ? into[p] : (into[p] = {});
      continue;
    }
    const kv = into && /^\s*("[^"]+"|[\w-]+)\s*=\s*(.+)$/.exec(line);
    if (kv) into[plain(kv[1])] = kv[2].trim().startsWith('{') ? Object.fromEntries([...kv[2].matchAll(/("[^"]+"|[\w-]+)\s*=\s*("[^"]*"|'[^']*'|[^,}\s]+)/g)].map((m) => [plain(m[1]), plain(m[2])])) : plain(kv[2]);
  }
  return out;
}

// An agent reads signs that a terminal doesn't show, so they are taken out. A joiner stays where a script or an emoji needs it.
export const seen = (t) => t.replace(/(?![\u200c\u200d\ufe0e\ufe0f])[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cs}\p{Co}\p{Cn}\u2800]/gu, '')
  .replace(/([\ufe0e\ufe0f])[\ufe0e\ufe0f]+/g, '$1').replace(/(?<![\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}#*])[\u200c\u200d\ufe0e\ufe0f]|[\u200c\u200d](?![\p{L}\p{M}\p{Extended_Pictographic}])/gu, '').replace(/\s+/g, ' ').trim();
