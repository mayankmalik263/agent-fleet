# Antigravity CLI

How Antigravity CLI does what [the standard](../STANDARD.md) asks. Checked against https://antigravity.google/docs on 2026-12-26.

| The standard asks for | In Antigravity CLI |
|---|---|
| Instructions | `AGENTS.md` or `GEMINI.md`, from the folder it starts in up to the top of the repo |
| Rules for one part of the code | `.agents/rules/<name>.md`. Without the facts at its top, or with a `trigger` it does not know, a rule is dropped without a word. |
| Repeatable jobs | `.agents/skills/<name>/SKILL.md` |
| Safe actions run, risky ones stop | Permission rules (deny wins over ask, ask over allow) and its modes, set by each person. A `PreToolUse` hook in `.agents/hooks.json` can refuse, but one that crashes lets the action through. |
| The team's tools | `mcpServers` in `.agents/mcp_config.json` |
| Roles kept apart | `factory/roles/` through `AGENTS.md`, or `.agents/agents/<role>.md` |
| A second agent reviews | A second run with only the change to read. Or run it in CI. |
| Upkeep on a schedule | A scheduled CI job |
| Work with the laptop closed | Its remote agents, or CI |

**Good to know**
- Google's own plans moved here from Gemini CLI. Gemini CLI still works with a key.
- It keeps its sign-in in the computer's keychain, so OpenFactory knows one Antigravity account for each computer so far.

**Its hook for [the rules of a factory](../docs/factory.md#a-rule-that-holds-by-itself)**
- Read on 2026-12-30, https://antigravity.google/docs/hooks/: `PreToolUse` gets `toolCall` with `name` and `args`, `CommandLine` for `run_command` and `Path` for `write_file` and `edit_file`. It refuses only with exit code 0 and
  `{"decision":"deny","reason":"..."}` on the output. A crash, any other code, the end of its time or an answer that is no JSON lets the action go on. A folder nobody trusted yet blocks the hooks of the project.
- On Windows we count a rule as not held before it happens: hooks run through `cmd.exe` there, which doesn't fill in the `$(git ...)` of ours, and nobody could try it. The look at the files after a step stays.
- **Not tried by us.**

**Work by itself**
- By itself in a chat (`shift tab`): `--mode auto`. Read on 2026-12-31, https://antigravity.google/docs/cli/reference/: commands run in its sandbox, and the ones outside it are checked. What still needs a yes is refused. It isn't there for business and enterprise accounts: they stay in the default mode. **Not tried by us.**

## What the audit reads

```json
{
  "id": "antigravity",
  "name": "Antigravity CLI",
  "command": "agy",
  "account": { "signIn": ["login"], "signOut": ["logout"], "state": ["login", "--status"], "usage": ["usage", "--json"] },
  "chat": { "model": "--model", "models": [], "list": ["models"],
    "ask": { "as": "event", "first": ["--mode", "accept-edits", "--disable-slash-commands"], "next": ["--mode", "accept-edits", "--disable-slash-commands", "--conversation", "{session}"], "last": ["--input-format", "stream-json", "--output-format", "stream-json"],
      "alone": { "first": ["--mode", "auto", "--disable-slash-commands"], "next": ["--mode", "auto", "--disable-slash-commands", "--conversation", "{session}"] } } },
  "docs": "https://antigravity.google/docs/",
  "uses": ["(^|/)\\.agents/(rules/|hooks\\.json$|mcp_config\\.json$)"],
  "instructions": ["AGENTS.md", "GEMINI.md"],
  "sharesAgentsMd": "native",
  "rules": "(^|/)\\.agents/rules/[^/]+\\.md$",
  "skills": "(^|/)\\.agents/skills/[^/]+/SKILL\\.md$",
  "stops": [{ "file": "(^|/)\\.agents/hooks\\.json$", "text": "\"PreToolUse\"" }],
  "hooks": "(^|/)\\.agents/hooks\\.json$",
  "tools": [{ "file": "(^|/)\\.agents/mcp_config\\.json$", "key": "mcpServers" }],
  "ci": "\\bagy\\s+(-p|--print|--prompt)\\b|antigravity\\.google/cli",
  "holds": {"file": ".agents/hooks.json", "at": ["openfactory", "PreToolUse"], "entry": {"matcher": "run_command|write_file|edit_file", "hooks": [{"type": "command", "command": "node \"$(git rev-parse --show-toplevel)/{from}{script}\"", "timeout": 15}]}, "off": {"at": ["openfactory", "enabled"], "is": false}, "windows": false, "person": "trust this folder where Antigravity asks for it. Until then it blocks the hook."}
}
```
