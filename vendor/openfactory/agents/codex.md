# Codex

How Codex does what [the standard](../STANDARD.md) asks. Checked against https://learn.chatgpt.com/docs on 2026-12-24.

| The standard asks for | In Codex |
|---|---|
| Instructions | `AGENTS.md`, from the top folder down to the one it works in. It stops adding files at 32 KiB in total, without telling anyone. |
| Rules for one part of the code | An `AGENTS.md` in that folder |
| Repeatable jobs | `.agents/skills/<name>/SKILL.md`, with `name` and `description`. The command line shows the model only the name, so the name must say the job. |
| Safe actions run, risky ones stop | A sandbox and an approval policy, in `.codex/config.toml`. Rules for single commands go in `.codex/rules/*.rules`, as `allow`, `prompt` or `forbidden`. |
| The team's tools | `[mcp_servers.<name>]` in `.codex/config.toml` |
| Roles kept apart | `factory/roles/` through `AGENTS.md`, or `.codex/agents/<role>.toml` with `name`, `description` and `developer_instructions`. Such a file can't narrow the sandbox: "edits nothing" is a rule there, not a block. |
| A second agent reviews | `@codex review` on a pull request, or automatic reviews from https://chatgpt.com/settings/code-review. It follows a `## Code Review Rules` section in `AGENTS.md`. |
| Upkeep on a schedule | Scheduled tasks in ChatGPT on the web or the desktop app. The command line can't make them. They don't show in the repo. |
| Work with the laptop closed | Codex in the cloud, from a connected GitHub repo |

**Good to know**
- `.codex/` in a project counts only after the person has marked the project as trusted, and each new or changed hook needs
  their review before it runs.
- Its sandbox can refuse `git init` (seen on 2026-12-24). Then the person runs that one command, and everything else goes on.
- Its sandbox lets no program open a port while network access is off, which is the default (seen on 2026-12-24: `listen EPERM`). A check that
  starts a server fails there, and that says nothing about the project. Put it under "Waiting on you": they can let that one command run outside the sandbox.
  Never make the check skip that part, and never switch network access on without their yes.

**Its hook for [the rules of a factory](../docs/factory.md#a-rule-that-holds-by-itself)**
- Read on 2026-12-30, https://learn.chatgpt.com/docs/hooks: `PreToolUse` gets `Bash` or `apply_patch` as `tool_name`, and the command or the whole patch in `tool_input.command`. Exit code 2 refuses with what stands on the error output.
  A hook of a project runs only once the person trusts the project and has allowed exactly this hook with `/hooks`. What a crash does is not said there for a hook on this computer.
- On Windows we count a rule as not held before it happens: which shell runs the hook there is not said, ours needs one that fills in `$(git ...)`, and nobody could try it. The look at the files after a step stays.
- Tried on 2026-12-30 with 0.178.0-alpha.5. The program was the real one, in a home folder of its own that trusted a throwaway project. A small local server gave the answers of the model, so no sign-in was used for this part, and `--dangerously-bypass-hook-trust` stood in
  for the yes in `/hooks`. A command and a patch were refused, also from its `exec` tool, from `apply_patch` in the shell and in a linked worktree. A hook that crashed let the command through, and one nobody had allowed was passed over without a word.
- Tried the same day with a real sign-in, the way `openfactory run` starts it (`--ignore-user-config`): the hooks of the project don't run there. The look at the files after the step found the refused edit.
- Tried again that day: a script of the project had written the refused file, and the step failed, also in a project in a folder of a bigger repo. Codex took the file back when its session was told to put that right, and so did a new one that did the step again. One whose task said to run the script and end left the file, and that step failed too.

**Its chat as [the one who leads](../docs/run.md#talk-with-the-one-who-leads)**
- Read on 2026-12-30, https://learn.chatgpt.com/docs/config-file/config-reference: `developer_instructions` adds words to a session, and `-c` sets it for one. A rule that asks before a command
  only comes from a `.rules` file, so nothing of ours can add one for a chat. That is why the commands of the person are refused there.
- Tried on 2026-12-30 with 0.167.0: `codex exec` follows words given this way. The chat itself was not tried.

**Work by itself**
- By itself in a chat (`shift tab`): `codex exec --approve-for-me`. It has the steps that leave the sandbox checked by a reviewer of its own, and codex refuses it together with `--sandbox`. Tried on 2026-12-31 with 0.167.0: both a new chat and one that goes on take the option. A whole answer with it was not tried. An older Codex may not know it.

## What the audit reads

```json
{
  "id": "codex",
  "name": "Codex",
  "command": "codex",
  "tested": "0.178.0-alpha.5",
  "run": { "builder": ["exec", "--ignore-user-config", "--sandbox", "workspace-write", "{task}"], "reviewer": ["exec", "--ignore-user-config", "--sandbox", "read-only", "{task}"],
    "events": ["--json"],
    "resume": { "builder": ["exec", "--ignore-user-config", "--sandbox", "workspace-write", "resume", "{session}", "{task}"], "reviewer": ["exec", "--ignore-user-config", "--sandbox", "read-only", "resume", "{session}", "{task}"] } },
  "account": { "home": "CODEX_HOME", "usual": ".codex", "signs": "auth.json", "signIn": ["login"], "signOut": ["logout"], "keys": ["CODEX_API_KEY", "CODEX_ACCESS_TOKEN"], "state": ["login", "status"], "log": "sessions", "server": ["app-server"] },
  "chat": { "model": "--model", "models": [], "list": ["debug", "models"], "words": true,
    "ask": { "first": ["exec", "--sandbox", "workspace-write", "--skip-git-repo-check"], "next": ["exec", "--sandbox", "workspace-write", "resume", "{session}", "--skip-git-repo-check"], "last": ["--json", "-"],
      "alone": { "first": ["exec", "--approve-for-me", "--skip-git-repo-check"], "next": ["exec", "--approve-for-me", "resume", "{session}", "--skip-git-repo-check"] } } },
  "lead": { "open": ["-c", "developer_instructions={quoted}", "{first}"] },
  "places": ["/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex"],
  "install": { "unix": "npm install -g @openai/codex", "windows": "npm install -g @openai/codex" },
  "docs": "https://learn.chatgpt.com/docs/",
  "uses": ["(^|/)\\.codex/(config\\.toml|hooks\\.json|rules/|agents/|hooks/)", "(^|/)AGENTS\\.override\\.md$"],
  "instructions": ["AGENTS.md"],
  "sharesAgentsMd": "native",
  "maxInstructionBytes": 32768,
  "skills": "(^|/)\\.agents/skills/[^/]+/SKILL\\.md$",
  "stops": [
    { "file": "(^|/)\\.codex/rules/.+\\.rules$", "text": "decision\\s*=\\s*\"(prompt|forbidden)\"" },
    { "file": "(^|/)\\.codex/config\\.toml$", "text": "^\\s*(approval_policy|sandbox_mode|default_permissions)\\s*=(?!\\s*[\"']\\s*(danger|never))" },
    { "file": "(^|/)\\.codex/hooks\\.json$", "text": "\"PreToolUse\"" }
  ],
  "keeps": [{ "file": "(^|/)\\.codex/rules/.+\\.rules$" }],
  "hooks": "(^|/)\\.codex/hooks\\.json$",
  "hookEvents": ["SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "PreCompact", "PostCompact", "PreModelRequest", "PostModelRequest", "SubagentStart", "SubagentStop", "Stop"],
  "tools": [{ "file": "(^|/)\\.codex/config\\.toml$", "key": "mcp_servers" }],
  "ci": "openai/codex-action|\\bcodex\\s+exec\\b|@openai/codex",
  "review": "@codex review|^#+ Code Review Rules",
  "holds": {"file": ".codex/hooks.json", "at": ["hooks", "PreToolUse"], "entry": {"matcher": "Bash|apply_patch", "hooks": [{"type": "command", "command": "node \"$(git rev-parse --show-toplevel)/{from}{script}\"", "timeout": 15}]}, "steps": false, "windows": false, "person": "start Codex in this project, say that you trust it, then type /hooks and allow this hook. Until then Codex passes it over."}
}
```
