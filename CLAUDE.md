# Agent Fleet — project instructions

## Using the Agent Fleet MCP tools (orchestration)

The `agent-fleet` MCP server (see `.mcp.json`) records multi-agent work. The dashboard shows it live.
Report real activity only. Do not invent progress, counts or results.

When the user asks you to run or record an orchestration:

1. Call `create_run(task_description, source="claude_code", session_id=<your session id>)`.
   A SessionStart hook gives you the session id. Skip this step if you already have a run_id.
2. Register yourself: `register_agent(run_id, name="orchestrator", role="orchestrator", model_alias=<your model alias>)`.
3. For simple requests, do the work yourself. Do not delegate only to make the graph bigger.
4. For complex requests, split the work into independent tasks. For each subagent:
   - `register_agent(..., parent_agent_id=<your agent_id>)`, then `create_task(..., assigned_agent_id=<its id>)`.
   - Start the subagent with the Agent tool (`researcher`, `analyst`, `executor` or `reviewer`, see `.claude/agents/`).
   - Put these lines at the top of its prompt: `AGENT_FLEET_RUN_ID: ...`, `AGENT_FLEET_AGENT_ID: ...`, `AGENT_FLEET_TASK_ID: ...`.
   - Start independent subagents in the same message. Keep at most 4 active at the same time.
5. Record coordination with `send_agent_message`. Report progress percentages only when you can measure them.
6. Make sure every task has a result: subagents return their report as their final answer (they do not call
   MCP tools), and you store it with `submit_task_result`. Ask the reviewer to check important results.
7. Finish with `complete_run(run_id, final_summary)`, or `fail_run(run_id, error_message)`.
8. Never put secrets or hidden reasoning in tool arguments.

## Current state

- **What it is:** Agent Fleet, a local-first multi-agent orchestration and observability platform (MVP).
- **Repository:** public at https://github.com/mayankmalik263/agent-fleet (MIT license, branch `master`,
  tags `v0.1.0` = milestone-1 prototype, `v0.2.0` = local MVP).
- **Stack:** Python 3.12 + uv (FastAPI 0.165, SQLAlchemy 2.1, Alembic 1.20, Pydantic 2, MCP SDK 2.3), SQLite (WAL);
  dashboard in `apps/web`: Next.js 16.4, React 19.3, @xyflow/react 13, TanStack Query 5, Tailwind 4, Vitest 5
  (pnpm 11, Node 22+). `apps/web/CLAUDE.md` has the dashboard details.
- **Run everything:** `pnpm dev` (API on 127.0.0.1:8420, runner, dashboard on localhost:3000).
  Setup: `powershell -ExecutionPolicy Bypass -File scripts\setup.ps1`. All checks: `scripts\test.ps1`.
- **Main folders:**
  - `apps/backend/agent_fleet/` — `core/` (config, enums, errors, state machine, redaction), `models/` (ORM),
    `database/` (engine, migrations runner), `repositories/` (workspace-scoped lookups), `services/`
    (runs, agents, tasks, messages, events, queue, hooks), `api/` (REST + SSE), `mcp/` (stdio MCP server),
    `scraping/` (Scrapling MCP server with the public-URL guard),
    `runner/` (worker, stream parser, event mapper, prompt, policy, process), `providers/` (interfaces,
    Claude Code detection and runtime, Anthropic API design stub), `integrations/` (Graphify, hook relay).
  - `apps/backend/migrations/` — Alembic. `apps/backend/tests/` — pytest (fake Claude CLI in `tests/fixtures`).
  - `apps/web/` — dashboard (`app/` routes, `features/` panels, `lib/` API client, SSE client, layout, timeline).
  - `.claude/agents/` — subagent definitions. `docs/` — 9 documents (architecture, design, spec, database, MCP,
    execution engine, Graphify, security, development).
  - `legacy/milestone1/` — the first milestone (single-file MCP store), kept for reference only.
- **Decisions:**
  - REST API, MCP server and runner share one service layer. EventService is the only writer of run_events
    (per-run sequence numbers, idempotency keys). SSE polls persisted events (works across processes).
  - SQLite: write sessions use `BEGIN IMMEDIATE`, read sessions `BEGIN DEFERRED`.
  - Runner: database queue with conditional-UPDATE claims, leases, recovery, retry only before a session
    starts. Claude Code runs as `claude -p --output-format stream-json --verbose --model <alias>
    --mcp-config <run file> --strict-mcp-config --agents <run file> --permission-prompts none
    --setting-sources "" --disable-slash-commands` plus policy flags. Empty setting sources: no workspace or
    user settings, so the user's plugins (43 agents, 329 skills here) do not enter runs; the login still works.
    Prompt goes on stdin. API keys are removed from the child env.
  - Default policy is `workspace_edit` (`AGENT_FLEET_DEFAULT_PERMISSION_POLICY`): `acceptEdits`, Bash allowlist,
    destructive commands denied. Without a workspace path the run edits only its own folder
    `data/workspaces/<run id>` (auto-approved, event `approval.approved`); a user folder needs
    `confirm_workspace_edit`. Read-only: `--tools Read,Grep,Glob,Agent`, `dontAsk`. Never `bypassPermissions`.
  - Web access is on by default (`AGENT_FLEET_ALLOW_WEB_TOOLS=true`, also in the local `.env`). It adds
    `WebSearch,WebFetch` and a second run MCP server `scrapling` (`python -I -m agent_fleet.scraping`): Scrapling
    0.5.2's own MCP server (17 tools, `mcp__scrapling__*`) used as a package, not copied. `GuardedScraplingServer`
    wraps the URL tools and refuses localhost, private networks, non-http schemes and `cdp_url`; tool schemas stay
    identical (`functools.wraps`). Chromium for the stealth browser comes from `scrapling install` (setup script).
    The prompt says: retry blocked/empty/JavaScript pages with `browser_fetch_once`; never fetch large files.
  - `download_file` (our tool on the scrapling server, `scraping/download.py`): public URLs only, every redirect
    re-checked, saves into `downloads/` of the run folder, limit `AGENT_FLEET_DOWNLOAD_MAX_MB` (1024). Only
    `workspace_edit` runs with web access get it (env `AGENT_FLEET_DOWNLOADS=1`).
  - Run files: `GET /runs/{id}/files` (own folder: all files; user folder: changed since start) and
    `/files/content?path=` (path must stay in the run folder). Panel D lists them with download links.
  - Follow-ups: `POST /runs/{id}/continue {message}` makes a new run with `continued_from_run_id`, the same
    folder and settings; `GET /runs/{id}/thread`; the prompt gets the earlier turns (max about 18,000 chars).
  - Optional usage limit: `usage_limit_pct` (New Run switch, 10%, off by default). The mapper sets
    `usage_limit_reached`; the runner's keep_going check stops Claude Code; the run fails with a clear message;
    retry can pass `remove_usage_limit`.
  - Migrations 0003/0004 use plain `ADD COLUMN` (no table rebuild, no foreign key). Back up the DB first.
  - Agent hierarchy comes from `parent_tool_use_id` of the Agent tool, linked to MCP-registered agents by the
    `AGENT_FLEET_AGENT_ID` marker. Thinking blocks are never stored.
  - The runner's Claude session gets `AGENT_FLEET_RUN_ID`: its MCP tools are confined to that run.
    The run MCP server starts with `python -I` so workspace files cannot shadow modules.
  - The lease check stops Claude Code only on cancel or lost ownership; a run completed via MCP exits normally.
  - The API rejects non-local Host headers (DNS rebinding). The SSE stream ends after `runner.disconnected`.
  - Runs have `web_access` (New Run form, default on; API default `AGENT_FLEET_ALLOW_WEB_TOOLS`) and
    `retry_of_run_id`. `POST /runs/{id}/retry` (optional `task_id`) queues a new run; a session cannot resume.
  - The runner sets `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`: subagents run in the foreground, so the
    orchestrator gets their results and the dashboard sees their real end.
  - The prompt asks the orchestrator to deliver the thing the user wants (datasets, links, repos, files), not a
    report about it, and to write `final_summary` as a chat reply (answer first, inline source links, short note
    on gaps). The researcher returns `resources` (name, url, details, access) and checks every link.
  - Claude usage per run: the mapper reads Claude Code's `rate_limit_event` (`unifiedWindows.five_hour` /
    `seven_day` `utilization`, 0..1, whole percents) into `run.usage_json.plan_usage`
    (`runner/plan_usage.py`): first value = start, latest value, `used` = difference (+ carry-over when a
    window resets). No event per update. The dashboard shows it in plain words ("about 3% of your 5-hour
    limit") in the header card, Panel D and the Runs list (`apps/web/lib/planUsage.ts`,
    `features/usage/ClaudeUsage.tsx`). Other Claude use at the same time is counted too (said in the UI).
    The UI shows only the run's own share: no "used now" level and no reset times (the user saw wrong
    reset days and prefers Claude's own Settings > Usage for those). The backend still stores them.
  - Migrations on SQLite run with `PRAGMA foreign_keys=OFF` (set in `migrations/env.py`): a batch table
    rebuild with checks on cascade-deletes child rows. `foreign_key_check` runs before commit.
  - Dashboard: Simple view (default, saved in localStorage) shows only Panel D and the usage card; Detailed shows
    everything. Header: "Runs use: Claude Pro · <email>" from `claude auth status`. Panel B has "Story" and
    "Lanes"; Panel D "Final Answer" is a chat (earlier turns, request, answer, files, follow-up box, folded
    agents' work). New Run: starting points, workspace edit and web access on, usage limit off.
  - Audience: people with their own Claude Pro/Max subscription and no API key; each person runs it locally.
  - CI: `.github/workflows/ci.yml` (backend on Ubuntu + Windows; web lint, types, tests, build, Playwright).
  - **Local coding mode** (branch `feat/local-coding-mode`, plan `docs/plans/2026-12-16-local-coding-mode.md`).
    Off unless `AGENT_FLEET_LOCAL_CODING=true` (the user's `.env` has it on, with Opus as default orchestrator,
    8 allowed skills and `SKILL_MAX_MB=64` because `design-taste-frontend` is 39 MB). Flow: New Run "Coding mode"
    -> phase `planning` (read-only session; the orchestrator calls `define_agent` per agent with a brief of
    1,200+ chars and required sections, then `propose_plan`) -> phase `plan_review` (run `awaiting_approval`,
    lease cleared; Panel D "Approve and start building" / "Ask for changes") -> phase `build` (resumes the same
    session with `--resume`, a new agents.json with the planned agents, skills copied into
    `data/runs/<id>/plugin` via `--plugin-dir`, Git branch `agent-fleet/<id8>`). Key files:
    `services/workspace_paths.py` (`check_folder`), `runner/commands.py` (allow/ask/deny rules for every Bash
    command), `services/approvals.py`, `services/plans.py`, `services/skills.py`, `mcp/server.py`
    (`define_agent`, `remove_agent`, `propose_plan`, `approve_tool_use`), `runner/worker.py`
    (`_prepare_coding`, `_make_branch`, plan_review in `_finish`), `api/routes_coding.py`, migration 0005.
    The build uses `--permission-prompts host --permission-prompt-tool mcp__agent-fleet__approve_tool_use`;
    the tool must return plain text JSON (`structured_output=False`); `MCP_TOOL_TIMEOUT` covers the 1-hour wait.
    Paused time (`paused_seconds`, `waiting_since`) is not counted toward the 3-hour timeout. Fixed roles
    `designer`, `coder`, `tester` are `codingOnly: true` (not loaded in normal runs). Saved agents live in
    `data/agents/` and load only for coding runs. Dashboard: `features/runs/FolderField.tsx`,
    `features/approvals/ApprovalsBanner.tsx` (in `app/layout.tsx`), `features/report/PlanReview.tsx`.
    Tests read safe defaults from `tests/conftest.py`, not the user's `.env`.
- **Plans:** `docs/plans/2026-12-16-local-coding-mode.md` (built) and `docs/plans/2026-12-16-token-diet.md`
  (built on branch `feat/token-diet`, results in its section 7).
  - **Token diet:** MCP tool profiles per phase (`run` / `planning` / `build`, env `AGENT_FLEET_MCP_PROFILE`,
    `mcp/server.py` `apply_profile`); lean Scrapling (env `AGENT_FLEET_SCRAPLING_TOOLS`, 2-3 tools, main
    arguments only); agents get a `tools:` allowlist in `.claude/agents/*.md` and no longer report with MCP:
    the runner turns each `Agent` tool call into a task and the subagent's answer into its result
    (`runner/event_mapper.py`, also when `complete_run` comes first). Coding size `auto` / `quick` / `plan`
    (`services/runs.py` `choose_coding_size`; quick = phase `build` at once, one Sonnet session,
    `build_quick_prompt`, `run.quick_run`). Briefs are exact and short (400-12,000 chars, aim 1-3k; template
    in `runner/prompt.py`). The tester uses Haiku. Panel D: "Where your files are" (`RunLocation.tsx`,
    `GET /runs/{id}/location`, `POST /runs/{id}/open-folder`) and "Who used the tokens" (`AgentTokens.tsx`).
    The runner checks Claude Code a second time before it fails a run as "not ready".
  - **Quality rules** (user request 2026-12-16; sources and MIT notices in `docs/THIRD_PARTY.md`: ponytail,
    LearnPrompt karpathy skills; multica-ai has no license, ideas only): `runner/coding_rules.py`
    (`CODING_RULES`, `TEST_RULES`, `REVIEW_RULES`, `QUICK_CHECK`). Agent files opt in with
    `rules: coding|testing|review` (added in `agent_defs.load_definitions`; interactive Claude Code does not
    get them). `CUSTOM_BASE_PROMPT` and the quick prompt include `CODING_RULES`. New codingOnly role
    `code-reviewer` (Sonnet; Read, Grep, Glob, Bash): the build prompt ALWAYS runs it last; Must fix goes back
    to the coder once. `propose_plan` takes `assumptions` and up to 3 `questions` (stored in `plan_json`,
    shown in PlanReview). User choices: reviewer for planned runs only, "ask in the plan review", ponytail
    level "full".
  - Quality test project: `D:\Projects\af-quality-seed` (shop cart, bug + discount feature), copies
    `af-q-old` / `af-q-quick` / `af-q-plan`, hidden tests `D:\Projects\af-quality-hidden\test_hidden.py`
    (13 tests). Results in `docs/plans/2026-12-16-token-diet.md` section 8: all three runs 13/13; old
    prompts 605k tokens / $0.86, new planned 226k / $0.42, new quick 75k / $0.08.
  - Approvals banner: long commands show an outline (here-document text folded to "[N lines of text]",
    `outlineCommand`), Allow/Deny sit above the command, "Show the full command" opens all of it, and the
    banner is at most 60% of the screen high.
- **Checks:** backend ruff + format clean, mypy, 199 pytest tests (198 pass, 1 opt-in real test skipped); web lint,
  typecheck, 83 Vitest tests, 4 Playwright browser tests (`pnpm build && pnpm --filter @agent-fleet/web test:e2e`),
  production build. Real Claude Code runs:
  three on 2026-11-24/25, the web-research retry `ef58a8db` on 2026-11-25, and on 2026-12-01 a one-prompt Haiku
  check that called `mcp__scrapling__make_request` (example.com worked, 127.0.0.1 was blocked), and the real
  retest `e199c8ad` of the friend's dataset task (completed in 4 min, about $0.56, 13 datasets + 6 repos,
  all 15 checked links return HTTP 200). Later on 2026-12-01: `4e27503a` (download_file saved iris.csv, only 11
  agents loaded, limit 10% on) and follow-up `e89b65c4` (same folder, remembered the conversation).

## Change log

- 2026-12-16 — Approvals banner folds long commands (the user could not find Allow/Deny under a 100-line
  here-document). `apps/web/features/approvals/ApprovalsBanner.tsx`, 2 tests. Old-prompt baseline
  `795f6c1d` finished after the user allowed its 2 commands: 13/13 hidden tests, 605k tokens, $0.86. Results
  table in the token plan, section 8. Removed the temporary worktree `af-baseline`.

- 2026-12-16 — Coding quality rules (ponytail + Karpathy guidelines), `code-reviewer` step, plan assumptions
  and questions, Edit/Write-only file changes, clearer Claude Code check error. Commit `fc62168` on
  `feat/token-diet`. Quality test on a shop task with 13 hidden tests: quick `4b635aad` 13/13, 75k tokens,
  $0.08; planned `64bf9d24` 13/13, 226k tokens, $0.42 (Opus 175k), reviewer verdict Ship. Old-prompt baseline
  `795f6c1d` waited on a here-document approval (finished later, see the entry above). Found the cause of the false "Claude Code is not ready"
  failures: orphaned runner processes from stopped `pnpm dev:runner` tasks (stopped them).

- 2026-12-16 — Built the token plan on branch `feat/token-diet` (the user approved it; the 3 questions had no
  answer, so "Decide for me" is the default and the tester uses Haiku). Backend: tool profiles, lean Scrapling,
  runner bookkeeping, quick runs, exact briefs, shorter prompts, location and open-folder API, `quick_run`
  field, second Claude Code check. Dashboard: size choice in New Run, files box, tokens per agent. Tests:
  `tests/test_token_diet.py` (11), updated fake CLI and runner tests, web tests. Real runs on the word_count
  task: quick `ba8b1c5b` 49k tokens / $0.06 (was `3d1bceb5` 444k / $0.55); planned `5a8d4e06` 241k / $0.30.
  The first try `4631d391` failed: one Claude Code check returned empty output (now checked twice).

- 2026-12-16 — Wrote the plan to cut token use and to show where run files are:
  `docs/plans/2026-12-16-token-diet.md`. Measured run `3d1bceb5`: about 460k tokens, Opus 80% of the cost;
  MCP tool schemas are about 8.5k tokens (agent-fleet) + 12k (scrapling) in every agent. No code change yet.
  Added the user's idea (Step 4): exact briefs with files, signatures, snippets, commands and a turn budget, but
  no full code from Opus. In `3d1bceb5` half of the agents' tool calls were bookkeeping.

- 2026-12-16 — Built local coding mode on branch `feat/local-coding-mode` (5 commits, not pushed): backend
  (folder check, command rules, approvals, plan service, skills plugin, two-phase worker, API, migration 0005),
  dashboard (coding switch, folder field, approvals banner, plan view), tests, docs (README, SECURITY 3.13,
  DESIGN 5c). Local DB migrated 0004 -> 0005 with equal row counts (backup in
  `D:\Orchestrator\af-recovery\before-0005`). `.env`: local coding on, Opus default, 3-hour timeout, 6 agents.
  Real run `9dc75965` in `D:\Projects\af-coding-test`: Opus planned 2 agents with 4-5k-character briefs
  (about 3% of the 5-hour limit); the build made the branch and stopped at 2 approval requests. Fixes from it:
  shell loops, build tools outside the project, here-document reason, Markdown underscores, step numbers.
  Later in that run: nobody answered, so the coder's and tester's requests expired after 1 hour (works as
  designed), and the orchestrator asked twice to commit untested code. The build prompt
  (`runner/prompt.py`) now says: commit only after a real passing test run, once, and never repeat a waiting
  or denied command. The run then ended as "failed": `complete_run` came while a commit request still waited,
  and the state machine did not allow awaiting_approval -> completed. Fixed in `core/state_machine.py`
  (test `test_run_completes_while_an_approval_waits`). The agents' work is real: slugify, 23 tests (all pass
  when run by hand), README section; uncommitted on `agent-fleet/9dc75965`.
  Second real run `3d1bceb5` (word_count, `D:\Projects\af-coding-test2`, told not to commit) with the fixes:
  plan (coder + tester) -> plan approved -> build on `agent-fleet/3d1bceb5` -> completed in about 2 minutes, 14
  tests pass (checked by hand), each agent changed only its own folder, no command approval was needed, about
  3% of the 5-hour limit.

- 2026-12-16 — Wrote the plan for local coding mode (Opus plans and writes agent briefs, Sonnet builds,
  approvals in the dashboard, folder check, skills): `docs/plans/2026-12-16-local-coding-mode.md`. The user
  answered 24 design questions; the answers are in the plan. No code change yet. Waiting for approval.

- 2026-12-01 — Six improvements, 15 commits: own agents only (`--setting-sources ""`), Scrapling stealth-browser
  retry rule, `download_file` tool and run files API + list, follow-ups (`/continue`, `/thread`, migration 0003),
  optional usage limit (migration 0004, New Run switch, "Retry without the limit"), Simple view (default) and
  starting points, Claude account chip and "Who can use it" docs, ruff fix in 0001, Playwright tests, GitHub
  Actions CI. Local DB migrated 0002 -> 0004 with equal row counts (backup in
  `D:\Orchestrator\af-recovery\before-0003-0004`). Why: the user's six-point feedback.

- 2026-12-01 — Fast-forward merged `feat/scraping-chat-answer-usage` into `master` and pushed `master`. Git now
  uses the `gh` login (`gh auth setup-git`, account `mayankmalik263`), so plain `git push` works.

- 2026-12-01 — Committed all 2026-12-01 work as 5 commits on branch `feat/scraping-chat-answer-usage` and pushed it
  to GitHub (not merged into `master`). The saved Git login belongs to another account (`Kasa-Traders`), so the
  push used the active `gh` account `mayankmalik263` for that one command.

- 2026-12-01 — Removed the "used now" bars and reset times from the Claude usage card. Why: the shown reset
  days and times did not match the user's account, and the user asked to show only the run's share.
  Files: `apps/web/features/usage/ClaudeUsage.tsx`, `apps/web/lib/planUsage.ts`, `apps/web/tests/planUsage.test.tsx`.

- 2026-12-01 — Added a plain-language Claude usage counter per run (share of the 5-hour and weekly plan
  limits), because tokens mean nothing to non-technical users. Backend: `runner/plan_usage.py` (new),
  `runner/event_mapper.py`, fake CLI scenario `plan_usage`, `tests/test_plan_usage.py`. Dashboard:
  `lib/planUsage.ts`, `features/usage/ClaudeUsage.tsx` (new), header card, Panel D line, Runs column
  "Claude usage" (tokens folded under "Technical details"), `tests/planUsage.test.tsx`. Checked with real
  run `e34c3fe5` ("less than 1%"). Runs before this change show "Not recorded".

- 2026-12-01 — Real retest run `e199c8ad` of the friend's dataset task with the new defaults (workspace edit,
  web on). Result: a chat-style answer with direct dataset links (TCIA, Hugging Face, AWS, Synapse), access
  rules and code repos, instead of paper links. Tools: 35 WebFetch, 19 `mcp__scrapling__make_request`
  (2 failed: TLS error; a 7.6 GB file fetch timed out), 14 WebSearch. No code change. Files: CLAUDE.md.

- 2026-12-01 — A friend's "Dataset" run (`0908af31`, brain tumor segmentation) gave a report with paper links, not
  dataset download pages: runs were read-only, and BraTS/Synapse pages did not load. Changes: web access and
  workspace edit are now the defaults (`core/config.py`, `schemas/models.py`, `services/runs.py`, `.env`,
  `.env.example`, New Run form); Scrapling integrated as a run MCP server (`agent_fleet/scraping/`,
  `runner/worker.py`, `runner/policy.py`, `pyproject.toml` + `uv.lock`, `scripts/setup.ps1`); the prompt and the
  researcher/executor agents now ask for real deliverables and a chat-style answer (`runner/prompt.py`,
  `.claude/agents/`); Panel D is a chat view (`apps/web/features/report/ReportPanel.tsx`). Tests:
  `tests/test_scraping.py` (new), updated API/service/runner/research tests and web tests. Docs: README,
  AGENTS.md, docs/DESIGN.md, DEVELOPMENT.md, SECURITY.md.

- 2026-11-25 — Fixed the failed "MCP research papers" run (`3803a288`). Causes: no web tools; Claude Code
  started subagents in the background, so their "Async agent launched" result closed them too early.
  Added per-run `web_access`, foreground subagents, the retry endpoint (run or task), report rules in the
  prompt and migration `0002`. Dashboard: Panel B Story view, Panel D Final Report, Retry run / task, web
  toggle in New Run. Migration `0002` first cascade-deleted all agents, tasks, messages and events of the
  local database; they were restored from the WAL (backup in `D:\Orchestrator\af-recovery`), and
  `migrations/env.py` now turns foreign keys off for migrations. Tests: `test_research_fixes.py`,
  `test_migrations.py`, `apps/web/tests/report.test.tsx`. Committed as 7 commits and pushed. Subagent results now drop Claude Code hand-back
  metadata (`clean_subagent_result`). Real retry run `ef58a8db` completed with web research (about 33 papers).

- 2026-11-25 — Published the repository on GitHub (public, MIT, topics, tags v0.1.0 and v0.2.0). Fixed the
  README contents links (heading emoji changed the anchors). Files: README.md, CLAUDE.md. Why: user request.
- 2026-11-25 — Rewrote README.md as the public project page (diagrams, screenshots, usage, API, security,
  roadmap). Added the MIT LICENSE and production-build screenshots in docs/images/. Why: publish on GitHub.
- 2026-11-25 — Fixed 13 findings of an independent backend review (process kill on runner shutdown, stderr
  reader limit, long/blank result text, Host header check, lease recovery and run ownership, safer Bash allowlist,
  SSE end timing, typed task filter, result on cancelled task, hook root agent, permissionMode pass-through,
  redaction patterns) plus the agent-limit default. Tests: `tests/test_review_fixes.py`. Added `docs/DESIGN.md`.
- 2026-11-25 — Real Claude Code tests found and fixed two bugs: workspace `mcp/` folder shadowed the MCP SDK
  (now `python -I`), and the runner killed Claude Code after `complete_run` (lost usage). Regression tests added.
- 2026-11-25 — Built the full MVP: monorepo (`apps/backend`, `apps/web`), relational schema with Alembic,
  services, REST API + SSE, 13 MCP tools, local runner with Claude Code runtime, 4 subagent definitions,
  hooks, Graphify adapter, scripts and docs. Moved milestone-1 code to `legacy/milestone1/`. Why: the
  user's MVP specification.
- 2026-11-19 — Milestone 1: single MCP server with `runs` / `run_events` in SQLite (now in `legacy/`).

## Open items

- Token diet: branch `feat/token-diet` (from `feat/local-coding-mode`) is committed, not merged or pushed.
  Next saving: a planned run's Opus orchestrator still uses about 110k tokens, because the build resumes the
  whole planning session. Option: start the build as a new, short session with only the plan and the briefs.
- Opus still costs most in planned runs (175k tokens on the shop task). Idea: start the build as a new short
  session instead of resuming the planning session.
- Test projects `D:\Projects\af-coding-test3` (quick run) and `af-coding-test4` (planned run) hold
  uncommitted agent work on their run branches.
- Local coding mode: real run `3d1bceb5` completed end to end. Not yet seen in a real run: a command that the
  user approves (for example the final commit), "Ask for changes", the designer with skills, parallel coders.
  Auto mode does not let Claude approve agent commands; the user must do that test. The test projects
  `D:\Projects\af-coding-test` and `af-coding-test2` hold uncommitted agent work on their run branches.
- Coding mode runs project tests and builds with the user's rights; a malicious project can do harm.
- The approvals banner showed "Denied in 61 min" for a 60-minute limit (browser and server clocks differ).
- Branch `feat/local-coding-mode` is not merged or pushed. Merge only when the user asks.
- The runner is stopped. Start everything with `pnpm dev` before the next run.
- The merged branch `feat/scraping-chat-answer-usage` is kept on purpose (user's choice). Do not delete it.
- Plan usage is account-wide: parallel Claude use (chats, other sessions) inflates a run's number.
- The stealth-browser retry rule is in the prompts but not yet seen in a real run (no blocked page since).
- CI run 46707492399 (2026-12-01) passed: backend Ubuntu + Windows, dashboard with browser tests. GitHub warns
  that actions/checkout@v4, setup-node@v4, setup-uv@v6 and pnpm/action-setup@v4 run on deprecated Node.js 20;
  move them to newer major versions.
- The Scrapling guard and `download_file` check the URLs an agent gives (DNS is checked, then fetched again,
  so DNS rebinding is not fully covered). A browser session page can still load local addresses with JavaScript.
- Outside coding mode, shell commands stay limited (Bash allowlist: git status/diff/log). Such runs cannot run
  Python on downloaded data; in run `e89b65c4` the agent computed averages by hand after a denied command.
- `D:\Orchestrator\.claude\launch.json` starts the API and dashboard for the app's browser pane (session folder).

- `next dev` listens on all network interfaces (it prints a Network URL). The API stays on 127.0.0.1.
- Retry starts a new run; it cannot reuse the results of tasks that already succeeded.
- `D:\Orchestrator\af-recovery` holds database backups from the recovery; delete it when no longer needed.

- If a live runner cannot write to the database when it fails a run, recovery waits until its heartbeat is stale.
- `pnpm setup` runs pnpm's own built-in command; use `scripts\setup.ps1` or `pnpm run setup`.
- The Graphify integration is untested with a real Graphify installation (not installed here).
- Dashboard: graph nodes cannot open the inspector with the keyboard. Browser tests cover only 3 flows.
- The Anthropic API (BYOK) provider is a documented design only; it does not execute.
- Concurrency limits for subagents are enforced for MCP-registered agents and passed to Claude Code
  (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`); agents seen only in the stream are recorded, not refused.
- Local mode has no authentication. Do not expose the API beyond 127.0.0.1 (see `docs/SECURITY.md`).
