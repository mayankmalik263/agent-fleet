# Grok Build (with Cursor)

How Grok Build does what [the standard](../STANDARD.md) asks. Cursor's docs now lead here, and the product still reads
`.cursor/`. Checked against https://docs.grok.com/build on 2026-12-24.

| The standard asks for | In Grok Build |
|---|---|
| Instructions | `AGENTS.md`. The terminal reads `CLAUDE.md` too. |
| Rules for one part of the code | `.cursor/rules/<topic>.mdc` with `globs`, or an `AGENTS.md` in that folder. The app ignores a plain `.md` in `.cursor/rules/`. |
| Repeatable jobs | `.agents/skills/` or `.cursor/skills/` in the app, `.grok/skills/` in the terminal |
| Safe actions run, risky ones stop | `.cursor/permissions.json` lists what runs without a click. Hooks in `.cursor/hooks.json` can refuse. The terminal's default mode works only from the person's own `~/.grok/config.toml`. |
| The team's tools | `.cursor/mcp.json`. The terminal reads it too. |
| A second agent reviews | Bugbot, switched on per repo in the dashboard. Its rules go in `.cursor/BUGBOT.md`. |
| Upkeep on a schedule | Automations, at https://cursor.com/automations. They don't show in the repo. |
| Work with the laptop closed | Cloud agents, set up in `.cursor/environment.json` |

**Its hook for [the rules of a factory](../docs/factory.md#a-rule-that-holds-by-itself)**
- Read on 2026-12-30, https://docs.grok.com/build/agents-window/hooks and https://docs.grok.com/build/features/hooks: `preToolUse` in `.cursor/hooks.json` runs for `Shell`, `Write` and `Delete`, from the top of the project. The app refuses with
  `{"permission":"deny"}`, the terminal with `{"decision":"deny"}`, and both with exit code 2. A crash or the end of its time lets the action go on. The terminal reads the file of the app too, once the person trusts the folder with `/hooks-trust`.
- Not said there: how the path of a file is called in `Write` and `Delete`, so the script takes any of the usual names.
- When it is allowed, the script prints nothing and ends with code 0. In the app an answer that is no JSON or doesn't have the right form blocks, whatever `failClosed` says, and `permission` is not marked optional, so `{}` could block everything.
  No output blocks only with `failClosed`, which our entry doesn't set. In the terminal only a `deny` blocks.
- **Not tried by us.**

**Work by itself**
- By itself in a chat (`shift tab`): `--permission-mode auto`. Read on 2026-12-31, https://docs.grok.com/build/features/permissions and the user guide in xai-org/grok-build: a classifier approves what is safe. Where nobody can answer, as in a chat here, a call it doesn't approve fails, and Grok is told so. **Not tried by us.**

## What the audit reads

```json
{
  "id": "grok-build",
  "name": "Grok Build",
  "command": "cursor-agent",
  "account": { "command": "grok", "home": "GROK_HOME", "signIn": ["login"], "signOut": ["logout"], "keys": ["XAI_API_KEY"], "asks": { "with": ["agent", "stdio"], "plan": "_x.ai/billing" } },
  "chat": { "model": "--model", "models": [], "list": ["models"],
    "ask": { "first": ["--no-auto-update", "--permission-mode", "acceptEdits", "--session-id", "{session}"], "next": ["--no-auto-update", "--permission-mode", "acceptEdits", "--resume", "{session}"], "last": ["--output-format", "streaming-json", "--prompt-file", "{words}"],
      "alone": { "first": ["--no-auto-update", "--permission-mode", "auto", "--session-id", "{session}"], "next": ["--no-auto-update", "--permission-mode", "auto", "--resume", "{session}"] } } },
  "install": { "unix": "curl -fsSL https://x.ai/cli/unified/install.sh | bash", "windows": "irm https://x.ai/cli/unified/install.ps1 | iex" },
  "docs": "https://docs.grok.com/build/",
  "uses": ["(^|/)\\.(cursor|grok)/", "^\\.cursorrules$"],
  "instructions": ["AGENTS.md"],
  "alsoReads": ["CLAUDE.md"],
  "sharesAgentsMd": "native",
  "rules": "(^|/)\\.cursor/rules/.+\\.mdc$",
  "skills": "(^|/)\\.(agents|cursor|grok)/skills/[^/]+/SKILL\\.md$",
  "stops": [
    { "file": "(^|/)\\.cursor/permissions\\.json$", "text": "terminalAllowlist|autoRun" },
    { "file": "(^|/)\\.cursor/hooks\\.json$", "text": "beforeShellExecution|preToolUse|beforeMCPExecution" }
  ],
  "hooks": "(^|/)\\.cursor/hooks\\.json$",
  "tools": [{ "file": "(^|/)\\.cursor/mcp\\.json$", "key": "mcpServers" }, { "file": "(^|/)\\.grok/config\\.toml$", "key": "mcp_servers" }],
  "ci": "\\bcursor-agent\\b|cursor\\.com/install|\\bgrok\\s+-p\\b",
  "review": "bugbot run|cursor review",
  "reviewRules": [".cursor/BUGBOT.md"],
  "holds": {"file": ".cursor/hooks.json", "at": ["hooks", "preToolUse"], "first": {"version": 1}, "entry": {"matcher": "Shell|Write|Delete", "command": "node {script}", "timeout": 15}, "person": "trust this folder in the app. In the terminal, type /hooks-trust once."}
}
```
