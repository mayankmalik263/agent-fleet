# Claude Code

How Claude Code does what [the standard](../STANDARD.md) asks. Checked against https://code.claude.com/docs on 2026-12-24.

| The standard asks for | In Claude Code |
|---|---|
| Instructions | `CLAUDE.md`. It reads `AGENTS.md` by itself only when there is no `CLAUDE.md`, so when both exist, `CLAUDE.md` needs a line with `@AGENTS.md`. |
| Rules for one part of the code | `.claude/rules/<topic>.md` with `paths:` in the frontmatter |
| Repeatable jobs | `.claude/skills/<name>/SKILL.md`, with a `description` that says when to use it |
| Safe actions run, risky ones stop | `permissions.allow`, `ask` and `deny` in `.claude/settings.json`. Auto mode decides the rest, and works only from the person's own `~/.claude/settings.json`: in a project file it is ignored. |
| The team's tools | `.mcp.json`, with `${VARIABLE}` in place of any key. The person signs in with `/mcp`. |
| Roles kept apart | `.claude/agents/<role>.md`. `disallowedTools` takes whole tools away: `Bash(git push*)` there removes all of Bash. Start the lead with `openfactory lead`. |
| A second agent reviews | `/code-review` before a pull request, on any plan. On Team and Enterprise plans an owner can switch on Code Review for the repo. |
| Upkeep on a schedule | `/schedule`, or https://claude.ai/code/routines. Neither shows in the repo. |
| Work with the laptop closed | A cloud session at https://claude.ai/code, started from a fresh clone |

**Good to know**
- It asks the person before writing in `.claude/` and to a few files like `.mcp.json`, and project settings can't turn that
  off. Nobody there to click? Go on with everything else, and put the file's text under "Waiting on you". *"Yes, and allow Claude to edit files in this project's .claude folder for
  this session"* answers it once.
- Hooks point to scripts with `"$CLAUDE_PROJECT_DIR"/.claude/hooks/...`, so they run from any folder.
- Changing `~/.claude/settings.json` affects every project on that machine. Say so, and do it only on a yes to that.

**Its chat as [the one who leads](../docs/run.md#talk-with-the-one-who-leads)**
- Read on 2026-12-30, https://code.claude.com/docs/en/permissions: a rule under `ask` asks the person in every mode, also in auto mode, and wins over one that allows. It looks at each part of a command joined with `&&`. The same command
  written in another way is not found, so it is no wall. `--append-system-prompt` and `--settings` count for that chat only, and no file is written.
- Tried on 2026-12-30 with 2.1.358 on a Mac, in auto mode: it asked before each `openfactory answer`, also one with two lines of text, and a "No" kept it from running.

**Its hook for [the rules of a factory](../docs/factory.md#a-rule-that-holds-by-itself)**
- Read on 2026-12-30, https://code.claude.com/docs/en/hooks: `PreToolUse` gets the tool as `tool_name` and `tool_input`, with `command`, `file_path` or `notebook_path`, and the agent's name as `agent_type` when it is one of `.claude/agents/`.
  Exit code 2 refuses, and Claude hears what stands on the error output. Any other code, a crash or the end of its time lets the action go on.
- Tried on 2026-12-30 with 2.1.358, `claude -p` in a throwaway project and as a step of `openfactory run`: a harmless command and an edit were refused, and Claude repeated the reason. Another command went through. No yes to the hook was needed there.
- Tried the same day in a project in a folder of a bigger repo: started in that folder, Claude had the command refused. Started at the top of the repo, it didn't read the settings of the folder below, and the command went through.

## What the audit reads

```json
{
  "id": "claude-code",
  "name": "Claude Code",
  "command": "claude",
  "tested": "2.1.358",
  "run": { "builder": ["-p", "{task}", "--permission-mode", "auto", "--strict-mcp-config", "--disallowedTools", "Bash(gh pr merge:*),Bash(gh release:*),Bash(npm publish:*)"], "reviewer": ["-p", "{task}", "--permission-mode", "auto", "--strict-mcp-config", "--disallowedTools", "Edit,Write,NotebookEdit,Bash(gh pr merge:*),Bash(gh release:*),Bash(npm publish:*)"],
    "events": ["--output-format", "stream-json", "--verbose"],
    "resume": { "builder": ["-p", "{task}", "--resume", "{session}", "--permission-mode", "auto", "--strict-mcp-config", "--disallowedTools", "Bash(gh pr merge:*),Bash(gh release:*),Bash(npm publish:*)"], "reviewer": ["-p", "{task}", "--resume", "{session}", "--permission-mode", "auto", "--strict-mcp-config", "--disallowedTools", "Edit,Write,NotebookEdit,Bash(gh pr merge:*),Bash(gh release:*),Bash(npm publish:*)"] } },
  "account": { "home": "CLAUDE_CONFIG_DIR", "usual": ".claude", "signs": ".claude.json", "counts": "projects", "signIn": ["auth", "login"], "signOut": ["auth", "logout"], "keys": ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"], "state": ["auth", "status", "--json"], "usage": ["-p", "/usage", "--output-format", "json", "--strict-mcp-config", "--no-session-persistence"] },
  "chat": { "model": "--model", "models": ["opus", "sonnet", "haiku", "fable"], "newest": true, "words": true,
    "list": ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--strict-mcp-config", "--setting-sources", "project"],
    "say": "{\"type\":\"control_request\",\"request_id\":\"models\",\"request\":{\"subtype\":\"initialize\"}}",
    "ask": { "first": ["-p", "--session-id", "{session}"], "next": ["-p", "--resume", "{session}"], "last": ["--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "acceptEdits"], "allow": "--allowedTools",
      "alone": { "last": ["--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "auto"] } } },
  "lead": { "open": ["{first}", "--append-system-prompt", "{words}", "--settings", "{\"permissions\":{\"ask\":{asks}}}", "--disallowedTools", "Edit,Write,NotebookEdit"], "asks": ["Bash({command})", "Monitor({command})"] },
  "places": ["~/.local/bin/claude"],
  "install": { "unix": "curl -fsSL https://claude.ai/install.sh | bash", "windows": "irm https://claude.ai/install.ps1 | iex" },
  "docs": "https://code.claude.com/docs/en/",
  "uses": ["(^|/)CLAUDE(\\.local)?\\.md$", "(^|/)\\.claude/(settings(\\.local)?\\.json|(rules|skills|agents|commands|hooks)/)"],
  "instructions": ["CLAUDE.md", ".claude/CLAUDE.md"],
  "sharesAgentsMd": "import",
  "rules": "(^|/)\\.claude/rules/.+\\.md$",
  "skills": "(^|/)\\.claude/skills/[^/]+/SKILL\\.md$",
  "commands": "(^|/)\\.claude/commands/.+\\.md$",
  "subagents": "(^|/)\\.claude/agents/.+\\.md$",
  "skillFields": ["name", "description", "when_to_use", "argument-hint", "arguments", "disable-model-invocation", "user-invocable", "allowed-tools", "disallowed-tools", "model", "effort", "context", "agent", "background", "hooks", "paths", "shell", "metadata", "license", "compatibility"],
  "subagentFields": ["name", "description", "tools", "disallowedTools", "model", "permissionMode", "maxTurns", "autoCompactWindow", "skills", "mcpServers", "hooks", "memory", "background", "omitClaudeMd", "effort", "isolation", "color", "initialPrompt", "experimental"],
  "roleFile": { "path": ".claude/agents/{role}.md", "blocks": ["Edit", "Write", "NotebookEdit"] },
  "readOnlyWhen": { "permissionMode": "plan" },
  "subagentRequires": ["name", "description"],
  "wholeToolOnly": "disallowedTools",
  "editTools": ["Edit", "Write"],
  "maxDescription": 1536,
  "settings": "(^|/)\\.claude/settings(\\.local)?\\.json$",
  "personalSettings": "\\.local\\.json$",
  "ignoredSettings": [{ "path": "permissions.defaultMode", "values": ["auto", "bypassPermissions"], "worksFrom": "~/.claude/settings.json" }],
  "allowList": "permissions.allow",
  "keeps": [{ "file": "(^|/)\\.claude/settings\\.json$", "key": "permissions" }],
  "allowsAll": "^Bash(\\(\\*?\\))?$",
  "stops": [{ "file": "(^|/)\\.claude/settings\\.json$", "text": "\"(deny|ask)\"\\s*:\\s*\\[\\s*\"|\"PreToolUse\"" }],
  "hooks": "(^|/)\\.claude/settings(\\.local)?\\.json$",
  "hookEvents": ["SessionStart", "Setup", "InstructionsLoaded", "UserPromptSubmit", "UserPromptExpansion", "PreSkillShellCommand", "MessageDisplay", "PreToolUse", "PermissionRequest", "PostToolUse", "PostToolUseFailure", "PostToolBatch", "PermissionDenied", "Notification", "SubagentStart", "SubagentStop", "TaskCreated", "TaskCompleted", "Stop", "StopFailure", "Interrupt", "TeammateIdle", "ConfigChange", "CwdChanged", "DirectoryAdded", "FileChanged", "WorktreeCreate", "WorktreeRemove", "PreCompact", "PostCompact", "PreModelSwitch", "PostModelSwitch", "SessionEnd", "Elicitation", "ElicitationResult"],
  "tools": [{ "file": "(^|/)\\.mcp\\.json$", "key": "mcpServers" }],
  "ci": "claude-code-action|\\bclaude\\s+(-p|--print)\\b|@anthropic-ai/claude-code",
  "review": "(?<![\\w./-])/(code-)?review(?![\\w/-])",
  "reviewRules": ["REVIEW.md"],
  "holds": {"file": ".claude/settings.json", "at": ["hooks", "PreToolUse"], "entry": {"matcher": "Bash|PowerShell|Monitor|Edit|Write|NotebookEdit", "hooks": [{"type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/{script}", "timeout": 15}]}, "off": {"at": ["disableAllHooks"], "is": true}}
}
```
