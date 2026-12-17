# Plan: Local coding mode (Opus plans, Sonnet builds)

Status: waiting for approval. Date: 2026-12-16. Branch for the work: `feat/local-coding-mode`.

## 1. Goal

Use Agent Fleet to write code in your own project folders on your PC.

- Opus is the orchestrator. It plans the work and writes a detailed brief (an MD file) for each agent.
- Sonnet agents (designer, coders, tester, reviewer) do the work. Haiku agents do research and analysis.
- You approve the plan before the work starts. You approve risky commands while the work runs.
- The browser dashboard stays the user interface. No desktop app.

## 2. Your decisions

| Topic | Decision |
|---|---|
| App type | Keep the browser dashboard. |
| Folders | Type any path. The app checks it and shows green ("Agent Fleet can use this folder") or red (with the reason). System folders are always red. |
| Not a Git folder | Show a warning and a "Start Git here" button. Without Git, the run still works, but you cannot undo its changes. |
| Git | `git status`, `git diff` and `git log` run without asking. `git add`, `git commit`, `git branch` and `git checkout` ask you each time. `git push`, `git reset --hard` and `git clean` are blocked. |
| curl | Reading a page or API runs without asking. These ask you first: commands that send data, files larger than 50 MB, saving outside the project, and local or private addresses. |
| Other commands | Install, build, test and run commands (npm, pnpm, yarn, pip, uv, pytest, node, python) run without asking. Delete commands ask you first. `sudo`, `format` and `shutdown` are blocked. |
| No answer to an approval | The run waits, and the waiting time does not count toward the timeout. The browser shows a notification and the tab title flashes. After 1 hour, the request is denied. |
| Orchestrator | Opus by default for all runs. Sonnet can still be selected in New Run. |
| Subagents | Never Opus. Coders, designer, tester and reviewer use Sonnet. Researcher and analyst use Haiku. Opus may use Haiku for small tasks. |
| Agents | Fixed roles exist. If no fixed role fits the job, Opus writes a new agent with a very detailed brief. |
| Custom agents | They are for one run only. A "Save this agent" button adds a custom agent to your fixed set. |
| Plan review | The run pauses after planning. You approve the plan or ask for changes. |
| Parallel coders | Opus gives each coder its own files. Each brief lists the files the coder owns and the files it must not touch. |
| Designer | Writes a design spec file that the coders follow. Opus gives it UI skills from your allowed list. |
| Skills | An "allowed skills" list in settings. Opus picks skills for each agent from that list. The dashboard shows them. |
| Tester | Runs the tests. Failures go back to the coders, with at most 2 fix rounds. Then the reviewer checks the work. |
| Limits | 6 agents at the same time. A 3-hour timeout for each run. |
| Other users | The new powers stay off until a user turns on `AGENT_FLEET_LOCAL_CODING=true` in `.env`. Your `.env` gets it on. |
| Brief files | Saved in the Agent Fleet data folder, not in your project. A "Copy into project" button copies them if you want. |

## 3. How a coding run works

1. In New Run, you type the task and the project folder. The folder check turns green or red.
2. **Planning phase.** Opus reads the project. It does not change files in this phase. It writes:
   - the plan: the steps, the agents, and which agent owns which files
   - one brief MD file for each agent
   - a definition for each custom agent (role, model, tools, skills)
3. The run pauses with the status "Waiting for your approval". The dashboard shows the plan, the agents and each brief.
4. You click **Approve**, or you write what to change. If you ask for changes, Opus changes the plan, and the run pauses again.
5. After you approve, the runner makes the Git branch `agent-fleet/<short run id>`. This needs no other approval, because you approved the plan.
6. **Build phase.** Opus continues the same Claude Code session (`--resume`) with the approved agents loaded. It starts the agents, with at most 6 at the same time.
7. When an agent wants to run a command that needs approval, the run waits. The dashboard shows the command, the agent and the reason. You click Allow or Deny.
8. The tester runs the tests. Failures go back to the coders for at most 2 fix rounds. Then the reviewer checks the work.
9. Opus asks to commit, and you approve. Then Opus writes the final answer: what changed, which files, the test results, and what is still open.

Why two phases: Claude Code reads its list of agents only when a session starts. Opus cannot add a new agent type while a session runs. A pause between the phases is the natural place for your plan review.

## 4. Technical design

### 4.1 Settings (`core/config.py`, `.env`, `.env.example`)

- `AGENT_FLEET_LOCAL_CODING` (default `false`): turns on any-folder access, the wider command rules, approvals and the planning phase.
- `AGENT_FLEET_DEFAULT_ORCHESTRATOR_MODEL=opus`.
- `AGENT_FLEET_MAX_CONCURRENT_AGENTS=6`. `AGENT_FLEET_RUN_TIMEOUT_SECONDS=10800`.
- `AGENT_FLEET_APPROVAL_TIMEOUT_SECONDS=3600`.
- `AGENT_FLEET_ALLOWED_SKILLS`: a list of skill folders, with the 8 skills from your answer as the first list.
- The model choice accepts `opus` (`schemas/models.py` and the New Run form).

### 4.2 Database (migration `0005`, plain `ADD COLUMN`, back up the database first)

- `runs`: `phase` (`planning`, `build`, or empty for old runs), `plan_json`, `claude_session_id`, `git_branch`, `paused_seconds`.
- `approval_requests`: `tool_name`, `tool_input_json`, `reason`, `expires_at`, `decision_note`. The table already exists. Today only the folder-edit confirmation uses it.
- New table `run_agent_specs`: one row for each planned agent (name, base role, model, tools, skills, owned files, path of the brief).

### 4.3 Folder check

- New endpoint `POST /workspace/check {path}`. It returns `ok`, `reason`, `is_git`, `branch`, and `has_uncommitted_changes`.
- Green when the path is absolute, exists, is a folder, and the app can read and write it. The app tests write access with a temporary file that it deletes at once.
- Always red: `C:\Windows`, `C:\Program Files`, `C:\Program Files (x86)`, `C:\ProgramData`, the root of any drive, and your user folder itself (`C:\Users\<you>`). Folders inside your user folder are allowed.
- If `AGENT_FLEET_ALLOWED_WORKSPACE_ROOTS` is set, it still limits the folders, for users who want that.
- `POST /workspace/git-init {path}` is used by the "Start Git here" button.
- The dashboard checks the path while you type, with a short delay. It shows the green or red line, the Git status, and a list of recent folders.
- A warning shows if the folder has uncommitted changes. The run can still start.

### 4.4 Command rules and approvals

Claude Code makes the decision in three levels:

1. **Allowed** (`--allowedTools`): read-only Git, and the install, build, test and run commands. Also safe read commands such as `ls`, `dir`, `cat`, `mkdir`, `pwd` and `echo`.
2. **Blocked** (`--disallowedTools`): `git push`, `git reset --hard`, `git clean`, `sudo`, `format`, `shutdown`, `chmod` and `chown`.
3. **All other commands** go to a new Agent Fleet MCP tool, `approve_tool_use`. The runner passes it with `--permission-prompts host --permission-prompt-tool mcp__agent-fleet__approve_tool_use`.

The tool does this:

- For `curl` and `wget`, it checks the rules from section 2. A safe read is allowed at once. It also adds `--max-filesize 52428800` to the command, so a larger download stops.
- All other commands (Git changes, delete commands, unknown commands) become an approval request in the database. The tool then waits for your answer. It reads the database every second.
- After 1 hour without an answer, it denies the command and gives the reason to the agent.

The runner pauses the timeout clock while a request waits. The run status changes to `awaiting_approval` and back to `running`.

New endpoints:

- `GET /runs/{id}/approvals`
- `POST /approvals/{id}/approve`
- `POST /approvals/{id}/deny` with an optional note

Dashboard:

- A banner at the top of the run page shows the command, the agent, the reason, and Allow and Deny buttons.
- A browser notification appears. The first time, the browser asks you to allow notifications.
- The tab title flashes ("(1) Approval needed").

### 4.5 Planning phase and plan review

- New MCP tools for the orchestrator: `propose_plan(run_id, summary, steps)` and `define_agent(run_id, name, base_role, model, tools, skills, owned_files, brief_markdown)`.
- `define_agent` refuses these:
  - `opus` as the model
  - tools that the base role does not allow
  - skills that are not in the allowed list
  - two coders that own the same file
- The planning session runs read-only (Read, Grep, Glob, web tools). It ends after `propose_plan`.
- The briefs are saved in `data/runs/<run id>/briefs/<agent>.md`.
- Endpoints:
  - `GET /runs/{id}/plan`
  - `POST /runs/{id}/plan/approve`
  - `POST /runs/{id}/plan/revise {message}`
- Dashboard: a new "Plan" view shows the steps, a card for each agent (role, model, skills, owned files), and each brief as formatted text. It has Approve and Ask for changes buttons, plus "Copy briefs into project".
- On approve, the runner:
  1. makes the Git branch
  2. writes `agents.json` with the fixed roles and one definition for each planned agent, where the brief becomes that agent's instructions
  3. builds the skills plugin (see 4.7)
  4. resumes the Opus session for the build phase

### 4.6 Fixed roles and the brief template (`.claude/agents/`, `runner/prompt.py`)

- New fixed roles:
  - `designer` (Sonnet): writes `design-spec.md`. No code.
  - `coder` (Sonnet): edits only its own files and runs the allowed commands.
  - `tester` (Sonnet): writes and runs tests, and reports failures with the exact output.
- The current roles stay: researcher (Haiku), analyst (Haiku), executor (Sonnet) and reviewer (Sonnet).
- Each brief must have these sections. The prompt gives Opus the template, and `define_agent` refuses a brief that misses a section:
  1. Goal and why it matters
  2. Project context (stack, conventions, the important files)
  3. Files you own, and files you must not touch
  4. Step-by-step instructions
  5. The commands to run, and their expected results
  6. Acceptance checks ("done" means ...)
  7. What to report back, and in which format
  8. What to do when blocked
- The prompt rules for the build phase:
  - Start independent agents together.
  - Run at most 2 fix rounds after the tests.
  - The reviewer checks that no coder changed another coder's files.
  - Ask before the final commit.

### 4.7 Skills

- Runs keep `--setting-sources ""`, so your 329 skills do not load.
- For each run, the runner builds a small plugin folder, `data/runs/<id>/plugin/`, with links to the skills that Opus picked. It passes this folder with `--plugin-dir`.
- Each agent definition lists its skills (the `skills` field), so the agent loads them at start.
- `--disable-slash-commands` blocks all skills, so the runner removes it from coding runs.
- The dashboard shows the skills of each agent.

### 4.8 Saved custom agents

- "Save this agent" writes the definition to `data/agents/<name>.md`.
- The runner loads `.claude/agents/` (the built-in roles) and `data/agents/` (your saved agents). Saved agents are not in the repository.

## 5. Steps (one commit or more each)

0. **Check Claude Code first (short real tests with Haiku, low cost).** Confirm these four things:
   - (a) `--permission-prompt-tool` is called in `-p` mode, also for subagent commands
   - (b) `--resume` accepts a new `--agents` file
   - (c) `--plugin-dir` skills load with `--setting-sources ""`
   - (d) the `opus` alias works with your login

   If (b) fails, the build phase starts a new session with the approved plan in the prompt. If (a) fails, a `PreToolUse` hook does the approval instead.
1. Settings, the `opus` model, migration `0005`, 6 agents and the 3-hour timeout.
2. Folder check: the endpoint, the blocklist, Git init, and the dashboard field with green and red, recent folders and the warnings.
3. Command rules: the new allow and deny lists in `runner/policy.py`, the `approve_tool_use` tool, the curl rules, and the timeout pause.
4. Approvals in the dashboard: the banner, Allow and Deny, the notification and the title flash.
5. Planning phase: `propose_plan`, `define_agent`, the brief template check, the run phases, and resuming the session.
6. Plan review in the dashboard: the Plan view, Approve, Ask for changes, and Copy briefs.
7. Fixed roles (designer, coder, tester) and the build-phase prompt rules.
8. Skills: the allowed list, the plugin folder for each run, and the skills shown for each agent.
9. Save custom agents.
10. Tests:
    - backend: the folder check, the command classifier, approvals with timeout, `define_agent` checks, and a fake CLI planning and build flow
    - dashboard: the folder field, the approval banner and the Plan view (Vitest)
    - one Playwright flow
11. Real end-to-end test: build a small web app in a new test folder (for example `D:\Projects\af-coding-test`) with Opus and Sonnet. You approve the plan and the commands. I record the result and the usage.
12. Documentation: README, `docs/SECURITY.md`, `docs/DESIGN.md`, `.env.example` and `CLAUDE.md`.

## 6. Risks and limits (please read)

- **Tests run code.** When agents can run `npm test`, `npm run ...` or `python script.py`, they can run any code that they write. The command rules stop clear dangers, but they are not a sandbox. Use local coding only in projects that you trust, and keep Git on. The New Run form will show this warning.
  - Extra protection: if an agent changes the `scripts` in `package.json` during the run, the next `npm run` of a changed script asks you first.
- **Usage.** Opus plus up to 6 Sonnet agents for up to 3 hours can use a large part of your 5-hour limit. The usage card shows the share of each run. The optional usage limit switch still works.
- **Windows shells.** Claude Code runs commands in Git Bash. The rules match Bash command text. PowerShell-only commands may ask for approval more often.
- **Parallel coders** follow the file ownership in their briefs. Claude Code cannot force it. The reviewer checks for it after the work.
- Step 0 can change parts of sections 4.4, 4.5 or 4.7. If it does, I will tell you before I continue.

## 7. Not in this plan

- A desktop app window.
- Git worktrees for each coder.
- Pushing to GitHub. You push yourself.
