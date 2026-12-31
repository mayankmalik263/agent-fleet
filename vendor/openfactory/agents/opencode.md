# OpenCode

How OpenCode does what [the standard](../STANDARD.md) asks. Checked against https://opencode.ai/docs on 2026-12-24.

| The standard asks for | In OpenCode |
|---|---|
| Instructions | `AGENTS.md`. In a folder without one it reads `CLAUDE.md`. |
| Rules for one part of the code | An `AGENTS.md` in that folder, loaded when it reads a file there |
| Repeatable jobs | `.opencode/skills/`, `.agents/skills/` or `.claude/skills/`, each `<name>/SKILL.md` with a `description` |
| Safe actions run, risky ones stop | `permissions` in `opencode.json`: `allow`, `ask` or `deny`. The last rule that matches wins. |
| The team's tools | `mcp.servers` in `opencode.json` (`mcp` directly in version 1) |
| Roles kept apart | `.opencode/agents/<role>.md`, with `permissions` rules that deny `edit` |
| A second agent reviews | Its GitHub action on `pull_request` |
| Upkeep on a schedule | Its GitHub action on `schedule` |
| Work with the laptop closed | The same GitHub action |

**Its hook for [the rules of a factory](../docs/factory.md#a-rule-that-holds-by-itself)**
- Read on 2026-12-30, https://opencode.ai/docs/plugins and https://opencode.ai/docs/permissions: its settings name no program to ask before a tool runs. That takes a plugin, so a `Command` isn't held here, and an `Edit` is found after a step that
  OpenFactory starts. The same refusals can stand by hand in its `permissions`.

**Work by itself**
- By itself in a chat (`shift tab`): `opencode run --auto`. Read on 2026-12-31, https://opencode.ai/docs/permissions: it approves everything the settings don't refuse, and nothing checks a step first. So the screen says "approves everything".

## What the audit reads

```json
{
  "id": "opencode",
  "name": "OpenCode",
  "command": "opencode",
  "chat": { "model": "--model", "models": [], "list": ["models"], "ask": { "first": ["run", "--format", "json"], "next": ["run", "--format", "json", "--session", "{session}"],
      "alone": { "says": "approves everything", "first": ["run", "--auto", "--format", "json"], "next": ["run", "--auto", "--format", "json", "--session", "{session}"] } } },
  "install": { "unix": "npm install -g @opencode/cli", "windows": "npm install -g @opencode/cli" },
  "docs": "https://opencode.ai/docs/",
  "uses": ["(^|/)opencode\\.jsonc?$", "(^|/)\\.opencode/"],
  "instructions": ["AGENTS.md"],
  "alsoReads": ["CLAUDE.md"],
  "sharesAgentsMd": "native",
  "skills": "(^|/)\\.(opencode|agents|claude)/skills/(?:[^/]+/)*SKILL\\.md$",
  "stops": [{ "file": "(^|/)opencode\\.jsonc?$", "text": "\"(ask|deny)\"" }],
  "tools": [{ "file": "(^|/)opencode\\.jsonc?$", "key": "mcp" }],
  "ci": "opencode/github@|\\bopencode\\s+run\\b|(npm|npx|pnpm|bun|bunx)\\b[^\\n]*\\bopencode-ai\\b"
}
```
