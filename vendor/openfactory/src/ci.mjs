// Whether a line of a CI file runs tests. It reads the command, because "test" also names folders, tags and builds.
const RUNNERS = new Set('pytest py.test vitest jest mocha ava rspec phpunit pest ctest tox nox unittest gotestsum bats karma cucumber behave'.split(' '));
// Tools whose own word for it comes first: "go test", "cargo nextest run", "playwright test".
const WORDS = { go: 'test', cargo: 'test nextest llvm-cov', swift: 'test', dotnet: 'test', deno: 'test', mix: 'test', rails: 'test spec', artisan: 'test', flutter: 'test', dart: 'test', bazel: 'test', bazelisk: 'test', playwright: 'test', cypress: 'run', hatch: 'test', rake: 'test spec', xcodebuild: 'test', sbt: 'test', zig: 'test', make: '', just: '', task: '', composer: '', poe: '', invoke: '', mvn: 'test verify package install deploy', mvnw: 'test verify package install deploy', 'react-scripts': 'test', ng: 'test', forge: 'test', hardhat: 'test', gradle: 'test check build', gradlew: 'test check build' };
const ANYWHERE = new Set(['xcodebuild', 'sbt', 'zig', 'mvn', 'mvnw', 'gradle', 'gradlew', 'make', 'just', 'task']);
const NAMED = (n) => (/^(t|check|verify|e2e)$/.test(n) || /(^|[:_-])tests?([:_-]|$)/.test(n)) && !/(^|[:_-])(build|lint|format|publish|types?|typecheck|clean|prepare|install|image)([:_-]|$)/.test(n);
const WRAPPERS = [/^(if|then|do|else|!|sudo|time|env|cross-env|c8|nyc|npx|bunx|uvx|xvfb-run|bash|sh|exec|command)$/, /^(pnpm|yarn) (exec|dlx)$/, /^(npm) (exec|x)$/, /^(bun) x$/, /^(uv|poetry|pdm|pipenv|hatch|rye|coverage|conda|mise|pixi) run$|^deno task$|^timeout \S+$/, /^bundle exec$/, /^(mise|devbox|nix) (exec|develop)$/];
const VALUED = /^(--with|--group|--extra|--python|-p|--package|--directory|--project|-C|--dir|--cwd|--prefix|--filter|-F|-w|--workspace|-c|--config)$/;

// Without the brackets and quotes around it. A pattern for the end would look again from every one of them.
const bare = (s) => { let a = 0; let b = s.length; while (a < b && /[[("'\s]/.test(s[a])) a += 1; while (b > a && /[\])"'\s]/.test(s[b - 1])) b -= 1; return s.slice(a, b); };
// Scripts can call each other many times over, so what one comes to is found out once.
const known = new WeakMap();
function scriptRunsTests(name, scripts, depth) {
  const of = known.get(scripts) ?? known.set(scripts, new Map()).get(scripts);
  const key = `${depth} ${name}`;
  if (!of.has(key)) of.set(key, linesRunTests(scripts[name], scripts, depth));
  return of.get(key);
}

export function runsTests(command, scripts = {}, depth = 0) {
  let w = bare(command).split(/\s+/).filter(Boolean);
  const flags = () => { while (w[0]?.startsWith('-') || /^[A-Za-z_]\w*=/.test(w[0] ?? '')) w = w.slice(VALUED.test(w[0]) ? 2 : 1); };
  let task = false; // "hatch run test": what follows may be the project's own name for a task
  for (let i = 0; i < 6; i++) {
    flags();
    const one = WRAPPERS.some((re) => re.test(w[0] ?? ''));
    const two = !one && WRAPPERS.some((re) => re.test(`${w[0]} ${w[1]}`));
    if (/^python[\d.]*$/.test(w[0] ?? '') && w[1] === '-m') w = w.slice(2);
    else if (one) w = w.slice(1);
    else if (two) { task = /^(pdm|hatch|rye|mise|pixi|deno)$/.test(w[0]); w = w.slice(2); }
    else break;
  }
  const head = (w[0] ?? '').split('/').at(-1);
  const rest = w.slice(1);
  const words = rest.filter((x) => !/^[-+]/.test(x) && !/=/.test(x));
  if (RUNNERS.has(head) || (task && NAMED(w[0]) && !/^(check|verify)$/.test(w[0]))) return true;
  if (/^(mvn|mvnw)$/.test(head) && /-D(skipTests|maven\.test\.skip)\b(?!=false)/.test(command)) return false;
  if (/^(\.\/|bin\/|scripts?\/)([\w.-]+\/)*(run[-_])?tests?$/.test(w[0] ?? '')) return true;
  if (/^gradlew?$/.test(head) && /\s(-x|--exclude-task)\s+:?([\w-]+:)*test\b/.test(command)) return false;
  if (/^(run[-_])?tests?([-_][\w-]*)?\.(sh|py|m?js|ts)$/.test(head)) return true;
  if (/^(node|python[\d.]*|ruby|php|tsx|ts-node)$/.test(head)) {
    if (head === 'node' && rest.includes('--test')) return true;
    if (/(^|\/)(manage\.py|artisan)$/.test(words[0] ?? '')) return words[1] === 'test';
    return /(^|\/)(run[-_])?tests?([-_][\w-]*)?\.(py|m?js|ts|rb|php)$/.test(words[0] ?? '');
  }
  if (/^docker(-compose)?$/.test(head)) {
    const at = rest.findIndex((x) => x === 'run' || x === 'exec');
    return at >= 0 && rest.slice(at + 1).some((x, i, all) => RUNNERS.has(x) || (depth < 6 && i > 0 && runsTests(all.slice(i).join(' '), scripts, 6)));
  }
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(head)) {
    let i = 0;
    while (i < rest.length && (/^-/.test(rest[i]) || /^(run|run-script|workspace|workspaces|foreach|recursive)$/.test(rest[i]))) i += VALUED.test(rest[i]) && !(head === 'pnpm' && rest[i] === '-w') ? 2 : rest[i] === 'workspace' ? 2 : 1;
    const name = rest[i] ?? '';
    if (name === 'cit' && head === 'npm') return true;
    if (!rest.slice(0, i).some((x) => x.startsWith('run')) && /^(ci|install|i|add|publish|pack|version)$/.test(name)) return false;
    if (depth < 4 && typeof scripts[name] === 'string') return (NAMED(name) && !/^(check|verify)$/.test(name)) || scriptRunsTests(name, scripts, depth + 1);
    // pnpm, yarn and bun also start a package's own program by its bare name: "yarn jest".
    return NAMED(name) || (head !== 'npm' && depth < 4 && !!name && runsTests(rest.slice(i).join(' '), scripts, 4));
  }
  if (/^(turbo|nx|lerna)$/.test(head)) return rest.some((x) => x.split(/[=,:]/).some((y) => /^(test|tests|e2e|affected-test)$/.test(y)));
  if (head in WORDS) {
    const own = WORDS[head].split(' ').filter(Boolean);
    const hit = (x) => own.includes(x.split(':').at(-1)) || (!own.length && NAMED(x));
    return ANYWHERE.has(head) ? words.some(hit) : hit(words[0] ?? '') || (head === 'composer' && NAMED(words[words[0]?.startsWith('run') ? 1 : 0] ?? ''));
  }
  return false;
}

const linesRunTests = (text, scripts, depth) => text.split(/&&|\|\||[;|]/).some((c) => runsTests(c, scripts, depth));

export function lineRunsTests(line, scripts) {
  if (/^\s*#/.test(line)) return false;
  // "run: npm test", "- npm test", "script: ["npm ci", "npm test"]", "sh 'npm test'". Another key's value is no command.
  const key = /^\s*(?:-\s*)?["']?([\w.-]+)["']?\s*:(?:\s+|$)(.*)$/.exec(line);
  if (key && !/^(run|script|command|commands|bash|sh|before_script|after_script)$/.test(key[1])) return false;
  const text = (key ? key[2].replace(/^[|>][+-]?\s*$/, '') : line.replace(/^\s*-\s+/, '')).replace(/^\s*(sh|bat)\s*\(?\s*(?=["'])/, '');
  return text.split(/["']\s*,\s*["']/).some((part) => linesRunTests(part, scripts, 0));
}

const COMMAND_KEYS = /^(run|script|command|commands|bash|sh|before_script|after_script)$/;

// The line of a CI file that runs tests, or 0. In YAML, text and lists under any other key (path, paths, branches) are no commands.
export function testLineIn(text, scripts, yaml = true) {
  const under = []; // the keys a line stands under
  let i = 0;
  for (const l of text.split(/\r?\n/)) {
    i += 1;
    if (!l.trim() || /^\s*#/.test(l)) continue;
    if (yaml) {
      const indent = /^\s*/.exec(l)[0].length;
      while (under.length && (under.at(-1).indent > indent || (under.at(-1).indent === indent && !/^\s*-/.test(l)))) under.pop();
      const key = under.at(-1)?.text ? null : /^(\s*(?:-\s+)?)["']?([\w.-]+)["']?\s*:(?:\s+(.*))?$/.exec(l);
      if (!key && !(under.length && COMMAND_KEYS.test(under.at(-1).key))) continue;
      if (key) under.push({ key: key[2], indent: key[1].length, text: /^[|>]/.test(key[3] ?? '') });
    }
    if (lineRunsTests(l, scripts)) return i;
  }
  return 0;
}
