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

- **What it is:** Agent Fleet, a local-first orchestration harness for AI agents. Public wording (user request
  2026-12-24): not only about Claude Code; it is about orchestrating for the best result. Since v2 four tools run
  agents: Claude Code, Codex (ChatGPT), Antigravity, DeepSeek Harness. Only Claude can plan a team run.
- **Workspace (v2, branch `feat/factory-workspace`, committed, not pushed; plan with the user's decisions:
  `docs/plans/2026-12-31-factory-workspace.md`):**
  - `engines/`: one adapter per tool (find, check, limits, models, one session) with common `SessionEvent`s;
    `engines/session.py` runs a session. An account = one sign-in folder (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`).
    Antigravity has one sign-in only; DeepSeek has one account per free provider. Never read sign-in files.
  - `services/`: `accounts`, `token_usage` (local records of Claude and Codex; new and cached tokens apart), `chats` +
    `chat_worker` (run in the API process), `live`, `factories` (projects; runs `vendor/openfactory`), `routing`.
    API: `api/routes_workbench.py`. Tables: migration 0007.
  - Team runs: `Run.account_id`, `Run.routing_json` (account and model per agent, chosen on the plan screen).
    `runner/engine_session.py` runs one agent on another tool; `runner/switching.py` asks at a limit
    (`switch_account` approval). Work never moves without the user's click. Agents never use Opus.
  - `core/user_env.py`: agents do not get Agent Fleet's own Python environment (ChatGPT's sandbox could not start it).
  - Antigravity refuses commands without a person (`runs_commands = False`): the plan screen warns, and the final
    answer starts with "Check this first" when a step was refused.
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
  - Dashboard: Simple view (default, saved in localStorage) shows run steps, a calm formation graph, a plain
    story and the answer; Detailed adds the agent side panel, tokens, timeline and tasks. Header: "Runs use: Claude Pro · <email>" from `claude auth status`. Panel B has "Story" and
    "Lanes"; Panel D "Final Answer" is a chat (earlier turns, request, answer, files, follow-up box, folded
    agents' work). New Run: starting points, workspace edit and web access on, usage limit off.
  - Audience: people with their own Claude Pro/Max subscription and no API key; each person runs it locally.
  - CI: `.github/workflows/ci.yml` (backend on Ubuntu + Windows; web lint, types, tests, build, Playwright).
  - **Local coding mode** (branch `feat/local-coding-mode`, plan `docs/plans/2026-12-16-local-coding-mode.md`).
    Off unless `AGENT_FLEET_LOCAL_CODING=true` (the user's `.env` has it on, with Opus as default orchestrator,
    8 allowed skills and `SKILL_MAX_MB=64` because `design-taste-frontend` is 39 MB). Flow: New Run "Coding mode"
    -> phase `planning` (read-only session; the orchestrator calls `define_agent` per agent with a brief of
    1,200+ chars and required sections, then `propose_plan`) -> phase `plan_review` (run `awaiting_approval`,
    lease cleared; Panel D "Approve and start building" / "Ask for changes") -> phase `build` (since lean swarm
    part 2: `runner/pipeline.py` runs one session per planned agent; skills copied into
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
    `code-reviewer` (Sonnet; Read, Grep, Glob, Bash): the pipeline runs it last when the plan has
    `review: true`; "Verdict: fix" starts one fix round. `propose_plan` takes `assumptions` and up to 3 `questions` (stored in `plan_json`,
    shown in PlanReview). User choices: reviewer for planned runs only, "ask in the plan review", ponytail
    level "full".
  - Quality test project: `D:\Projects\af-quality-seed` (shop cart, bug + discount feature), copies
    `af-q-old` / `af-q-quick` / `af-q-plan`, hidden tests `D:\Projects\af-quality-hidden\test_hidden.py`
    (13 tests). Results in `docs/plans/2026-12-16-token-diet.md` section 8: all three runs 13/13; old
    prompts 605k tokens / $0.86, new planned 226k / $0.42, new quick 75k / $0.08.
  - Approvals banner: long commands show an outline (here-document text folded to "[N lines of text]",
    `outlineCommand`), Allow/Deny sit above the command, "Show the full command" opens all of it, and the
    banner is at most 60% of the screen high.
  - **Lean swarm** (`docs/plans/2026-12-17-lean-swarm.md`, the user's answers in its section 2): target about
    20x fewer tokens for a website run (100k-150k, was 2.5M in run `67286d03`), bold animated websites.
    Part 1 built: `features/runs/ActiveRunBar.tsx` (top bar on every page: active runs, tokens against the
    budget, Stop with one confirm -> `POST /runs/{id}/cancel`); `runs.token_budget` (required in New Run:
    50k / 100k / 200k / 500k / own number) and `runs.tokens_used` (migration 0006, backfilled), kept up to
    date by `event_mapper._token_total`, which stops the run at the budget like the usage limit; prompts get a
    budget line (`prompt.budget_text`). The budget is checked after each Claude message, so a run can pass it
    by one message. Output counts per message now keep the highest value seen (they were the early value,
    for example 214 instead of 26k).
    Part 2 built: **code runs the plan.** The planned build no longer resumes the Opus session.
    `propose_plan` takes `stages` (build order; agents of one stage run in parallel) and `review`.
    `runner/pipeline.py` starts one short `claude -p` session per agent (own model, tools without `Agent`,
    skills, MCP profile `agent` = approval tool only), passes the earlier agents' short reports in the prompt
    (`prompt.build_agent_prompt`), stops all sessions on Stop / budget / a failed agent, runs an optional
    code-reviewer with one fix round, and writes the final answer itself (nothing is committed). The planner
    gets the project file list (`pipeline.project_listing`). Quick runs are unchanged.
    Part 4 built: **website design pack** `skills/website-craft/` (Agent Fleet's own skill folder `skills/`,
    `core/config.py` `BUILTIN_SKILLS_DIR`: always allowed, searched first). SKILL.md (art direction, motion
    system, checks), `references/motion.md` + `three.md` (recipes tested in a Vite build in headless
    Chromium), `references/gsap/` (official GSAP skills, MIT), `effects/` (84 motion-anything effects,
    Apache-2.0; nested SKILL.md renamed HOW.md; INDEX.md generated). `runner/website.py`: for a website task
    the planning prompt gets WEBSITE RULES (Opus writes tokens, sections, motion table, effects, photos into
    the brief; builders get only website-craft) and a short effects list. Pipeline agents get `--add-dir` for
    the plugin. Not yet seen in a real website run (the user stopped the test run before it started).
    Parts 3 and 5 are planned: `fleet-web` research tool, QA by script.
  - **Second opinion (ChatGPT through Codex)**: `providers/codex_cli.py` (finds `codex.exe`, also the desktop app's
    copy in `%LOCALAPPDATA%/OpenAI/Codex/bin/<hash>/`; `ask_codex`: `codex exec` read-only, ephemeral, empty temp
    folder, tools off with `--disable`, no user config, API keys removed), `second_opinion/` (`review.py` diff +
    blind prompt, `server.py` MCP server `second-opinion` with 3 tools, in `.mcp.json`). Pipeline:
    `AGENT_FLEET_SECOND_OPINION` (default true) adds agent `chatgpt-reviewer` beside the code-reviewer. The user
    picks the model in the plan review (`POST /runs/{id}/plan/approve {second_opinion_model}`, "off" = skip; stored
    in `plan_json`; no model is stored when Codex is not ready, then there is no ChatGPT review) (task + diff only;
    a failure never fails the run; its tokens do not count in the Claude budget). Default model: newest `-sol`
    in Codex's list (`models_cache.json`; its order is not a quality order).
  - **Version 1.0.0** (2026-12-17): all work merged into `master`, tag `v1.0.0`, both pushed to GitHub. v0.x = the first versions
    (watch the team); v1 = coding agents. The README describes both (section "Versions").
  - **Version 1.1.0** (2026-12-24): second opinion from ChatGPT, tag `v1.1.0`. Package versions now match the tag
    (`pyproject.toml`, `uv.lock`, `main.py`, both `package.json`).
- **Checks (2026-12-16):** backend ruff + format clean, mypy, all pytest tests pass (1 opt-in real test skipped;
  includes `tests/test_file_change.py`); web lint, typecheck, 93 Vitest tests, 4 Playwright browser tests (`pnpm build && pnpm --filter @agent-fleet/web test:e2e`),
  production build. Real Claude Code runs:
  three on 2026-11-24/25, the web-research retry `ef58a8db` on 2026-11-25, and on 2026-12-01 a one-prompt Haiku
  check that called `mcp__scrapling__make_request` (example.com worked, 127.0.0.1 was blocked), and the real
  retest `e199c8ad` of the friend's dataset task (completed in 4 min, about $0.56, 13 datasets + 6 repos,
  all 15 checked links return HTTP 200). Later on 2026-12-01: `4e27503a` (download_file saved iris.csv, only 11
  agents loaded, limit 10% on) and follow-up `e89b65c4` (same folder, remembered the conversation).

## Change log

- 2027-01-01 — Version 2.0.0 (user request: the UI and features of OpenFactory, two Claude accounts,
  ChatGPT, DeepSeek, Antigravity in one workspace). See "Workspace" above for the files; dashboard in
  `apps/web/CLAUDE.md`; new `vendor/openfactory/`; README, SECURITY 3.15, THIRD_PARTY. Checks: ruff, mypy, 277 backend
  tests, `alembic check`, web lint, types, 113 tests, build, 6 browser tests. Real checks on a copy of the data: the same task on
  all four tools, a chat from Claude to ChatGPT, a workflow on Antigravity, team run `0c54f47b` (Claude plans, ChatGPT
  codes, DeepSeek writes, Antigravity tests: 10 tests pass, 279k tokens). It showed two bugs, both fixed: ChatGPT got
  Agent Fleet's own Python, and a refused test command was hidden in the report.

- 2026-12-24 — Version 1.1.0: committed the second-opinion work in parts and tagged `v1.1.0`. README rewritten at the
  top ("An orchestration harness for AI agents", "What is new in v1.1", "Why a harness?"), GitHub About text and
  topics changed to match. Package versions 0.2.0 -> 1.1.0. Checks: 242 backend, 104 web and 4 browser tests pass.

- 2026-12-24 — ChatGPT review on by default, and the plan review asks which ChatGPT model to use (user request).
  Files: `core/config.py`, `services/plans.py` (`_second_opinion`), `services/runs.py` (`approve_plan`),
  `api/routes_coding.py`, `schemas/`, `runner/pipeline.py`, `PlanReview.tsx` (`SecondOpinionField`), `lib/api.ts`,
  tests, docs. All backend and web checks pass; seen in the browser with a demo plan.

- 2026-12-24 — Second opinion from ChatGPT (user request: use the ChatGPT Plus plan, "create an MCP server").
  New: `providers/codex_cli.py`, `second_opinion/`, `tests/test_second_opinion.py`, `tests/fixtures/fake_codex.py`;
  changed: `runner/pipeline.py`, `runner/event_mapper.py`, `core/config.py`, `providers/registry.py` (Providers
  page), plan `second_opinion` flag + `PlanReview.tsx`, `.mcp.json`, `.env.example`, README, SECURITY 3.14, MCP doc.
  Checks: ruff, mypy, all backend tests, web lint, types, 103 tests. Real check through the MCP server: found a
  planted bug in 8 s (16k tokens, `gpt-6.1-sol`). Not yet seen in a real planned run.

- 2026-12-18 — Saved the findings of the Reddit research, about 25 research papers and a short code read in
  `docs/research/2026-12-18-findings.md` (user request: discuss only, no plan, no code). Main code finding:
  `owned_files` is in the plan but not enforced (build edits are pre-allowed with `acceptEdits`).

- 2026-12-17 — CI fixes after the v1.0.0 push. Ubuntu: the command rules test used `D:/Other`, which is a
  relative name on Linux (now `/other` there; the rule is unchanged). Windows: the flaky end-to-end test.
  When `complete_run` arrives before a subagent's result, `_late_task_result` (`runner/event_mapper.py`)
  now writes the `task.completed` / `task.failed` event too; `tests/test_token_diet.py` checks it (fails
  without the fix).

- 2026-12-17 — Version 1.0.0. Committed all work on `feat/token-diet` as separate commits (brand, formation
  dashboard, Stop + budget, plan pipeline, website pack, README), merged `feat/token-diet` (which contains
  `feat/local-coding-mode`) into `master` and tagged `v1.0.0`. Pushed `master` and `v1.0.0` to GitHub (CI run
  50088256470). New README for v1 with fresh
  screenshots in `docs/images/v1/` (account email replaced by you@example.com before the screenshot).

- 2026-12-17 — Lean swarm part 4: website design pack `skills/website-craft/` (user request: use taste-skill,
  GSAP, anime.js, Motion, motion-anything, Lottie, three.js, postprocessing; Blender "not now"; user chose
  "copy the effects", "new pack only"). Files: `skills/`, `core/config.py`, `runner/website.py`,
  `runner/prompt.py`, `runner/pipeline.py` (`add_dirs`), `tests/test_website_pack.py` (7), `docs/THIRD_PARTY.md`.
  Checks: ruff, mypy, all backend tests. The user stopped the real website test before it started
  (`D:\Projects\af-website-test` exists with one seed commit, unused).

- 2026-12-17 — Lean swarm part 2: code runs the plan (no Opus session waits during the build). New
  `runner/pipeline.py`; changed `services/plans.py` (stages, review, `plan_stages`, `writes_files`),
  `mcp/server.py` (`propose_plan` stages/review, profile `agent`), `runner/prompt.py` (planning prompt with
  file list and stages, `build_agent_prompt`; `build_build_prompt` removed), `runner/worker.py` (`mcp_config`
  helper, dispatch to the pipeline), `runner/policy.py` + `providers/` (per-agent `tools`),
  `runner/event_mapper.py` (`agent_session`, `add_usage`, exact counts from the final result),
  `schemas/models.py`; dashboard `PlanReview.tsx` "Build order". Tests: pipeline flow, fix round, failed
  agent, stage checks, tools, usage sum, file list (fake CLI acts as one agent per session); all backend
  tests, ruff, mypy; web lint, typecheck, 102 tests, build, 4 browser tests. Real run `e64fabae`: 88.5k
  tokens, $0.25, 11 tests pass (a planned run before used 241k).

- 2026-12-17 — Lean swarm part 1, after run `67286d03` used 2.5M tokens (Opus orchestrator 1.12M in 43 turns
  with 20 own file reads; a 53 KB DESIGN.md; QA that edited code) and the dashboard had no Stop button.
  Plan with the user's answers: `docs/plans/2026-12-17-lean-swarm.md`. Built: Stop bar (`ActiveRunBar.tsx`
  in `app/layout.tsx`, `.af-btn-stop`), token budget + live total (`models/run.py`, migration 0006,
  `schemas/models.py`, `services/runs.py`, `api/routes_runs.py`, `runner/event_mapper.py`, `runner/prompt.py`),
  New Run budget field, "Retry without the limit or budget", correct output counts. Tests:
  `tests/test_token_budget.py` + fake CLI scenario `token_budget`; web `tests/activeRunBar.test.tsx`, budget
  tests in `newRunModal.test.tsx`; all backend tests, ruff, mypy; web lint, typecheck, 101 tests, build, 4
  browser tests. Local DB migrated 0005 -> 0006 with equal row counts (backup in
  `D:\Orchestrator\af-recovery\before-0006`). Live: Haiku run `72f63bb4` stopped from the top bar (no Claude
  process left); Haiku run `8813c316` with a 5k budget finished in its one message (11k tokens).

- 2026-12-17 — Dashboard graph stays readable: wide teams wrap into rows that fit the panel width, the graph
  waits for the width before it draws, and "Follow live" re-fits again (React Flow 13's
  `useNodesInitialized` never turned true). Files: `apps/web/lib/layout.ts`, `lib/graph.ts`,
  `features/network/AgentNetworkPanel.tsx`, `tests/setup.ts`, `tests/lib.test.ts`. Details in `apps/web/CLAUDE.md`.

- 2026-12-17 — Fix: on the new dashboard the approvals banner shrank to a thin strip, so the user could not
  find Allow/Deny for a waiting command (run `67286d03`). `apps/web/features/approvals/ApprovalsBanner.tsx`
  (`shrink-0`), `lib/formation.ts` (agent-less approvals mark the agent by name or the orchestrator), tests.

- 2026-12-16 — Built the round 3 design (live formation graph) into the dashboard; the user asked
  "Build it in the app". Backend: `runner/event_mapper.py` adds `file_change` to `tool.started` for Edit,
  MultiEdit and Write (path, added, removed, new_file, up to 8 redacted preview lines; never the whole file),
  tests `tests/test_file_change.py`. Dashboard: brand tokens dark + light with a theme switch, Plex + JetBrains
  Mono, Formation logo in the sidebar, formation graph with spawn motion, beam ring, line pulses, planned
  ghosts and final answer node, side panel with the agent's live steps and file diffs, run steps strip, token
  strip, plain story in the Simple view. Details in `apps/web/CLAUDE.md`. Checks: backend ruff, mypy, all
  pytest; web lint, typecheck, 93 tests, build, 4 browser tests; seen in the browser pane. Not committed.

- 2026-12-16 — Design round 3 (no app code changed): the user rejected round 2. It only linted the old
  layouts and dropped the live view of the orchestrator spawning agents. The user answered design
  questions: live node graph, live action stream + files changing, technical and minimal, rich motion, Simple
  and Detailed views, dark and light, approvals / plan review / tokens and files beside the graph.
  New canvas boards (same URL): live run dark and light (an 18 s CSS loop: plan ghosts, agents fly out of the
  orchestrator, lines draw, pulses carry briefs, approval bar, final answer), storyboard with motion rules,
  plan review, Simple view, graph states. Generator and board copies: `docs/design/formation/` (`python gen.py`).
  Checks: Playwright frames at 1440 and 390 and with reduced motion; Hallmark sloplint 0 FAIL, 0 REFLEX.
  Magic UI MCP installed for Claude (`npx @magicuidesign/cli install claude`); it loads after a restart.

- 2026-12-16 — Design round 2: the user chose logo B Formation. New brand files: `docs/brand/` (marks in
  black, white and lime, a heavier small cut, app icon, README with rules) and `apps/web/app/` `icon.svg`
  (drawn on a 16 px grid, because the vector mark blurs at 16 px), `favicon.ico` (16/32/48), `apple-icon.png`.
  The canvas now shows the logo kit, the three UI directions reworked with the Hallmark, Impeccable and
  UI UX Pro Max rules (tokens, focus and hover states, IBM Plex Sans + JetBrains Mono, no caps labels or
  dots, top bar, lime only for actions), and a loading/empty/error states board. Hallmark sloplint: 0 FAIL.

- 2026-12-16 — Design round 1 (no code changed): logo concepts A Lanes (recommended), B Formation, C Shared
  line, and UI directions A Flight deck, B Thread, C Board, on the private canvas
  https://claude.ai/artifact/A7gnuLNPU7UA3NtMWC6Ghp. Process from the logo-design skill
  (kaankiziltug/logo-design-skill, MIT; its scripts were not run). Waits for the user's pick.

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

- v2 is committed on `feat/factory-workspace`; it is not merged, tagged or pushed. The local database moves to 0007 at the next start (backup in
  `D:\Orchestrator\af-recovery\before-0007`).
- Not yet seen with real accounts: a second Claude sign-in (the user must sign in: Accounts > Add an account), a real limit
  in the middle of a run, a schedule that starts by itself.
- README screenshots still show the v1 dashboard. The Settings page is still a technical, read-only page.
- If `next dev` cannot find its own files after an install, delete `apps/web/.next/dev` (old cache).

- Second opinion: on by default; not yet seen in a real planned run. The installed Codex
  (0.162, October) does not offer `gpt-6.2-*` / `gpt-6.3-*` to this account; perhaps a Codex update helps.
  The diff also has changes that were uncommitted before the run.

- Lean swarm parts 3 and 5 (`docs/plans/2026-12-17-lean-swarm.md`): `fleet-web` (Scrapling + Agent Reach +
  cache) and QA by script with at most one fix round. Not started. Part 4 (website pack) is built but not
  yet tried in a real website run. The local `.env` still lists 8 other skills in
  `AGENT_FLEET_ALLOWED_SKILLS`; the planner is told to give website builders only website-craft.
- Pipeline (part 2): a failed agent fails the run; Opus is not asked for a new brief yet. Not yet seen in a
  real run: parallel agents in one stage, the code-reviewer fix round, skills in a pipeline session, a
  command approval during the pipeline. Builds are no longer committed by the agents; the user commits.
- `D:\Projects\af-pipeline-test` holds the uncommitted work of run `e64fabae` on `agent-fleet/e64fabae`.
- The token budget is checked after each Claude message; one long message can pass it.

- Design: the round 3 formation UI is built into the dashboard (committed in v1.0.0). Still to see: the spawn
  motion during a real live run. Brand: draw the wordmark as outlines, trademark search. The old header
  breadcrumb and stat cards are not restyled yet.

- Token diet: branch `feat/token-diet` (from `feat/local-coding-mode`) is merged into `master` (v1.0.0).
  The Opus build session is gone since lean swarm part 2 (Opus now only plans: 65k tokens in run `e64fabae`).
- Test projects `D:\Projects\af-coding-test3` (quick run) and `af-coding-test4` (planned run) hold
  uncommitted agent work on their run branches.
- Local coding mode: real run `3d1bceb5` completed end to end. Not yet seen in a real run: a command that the
  user approves (for example the final commit), "Ask for changes", the designer with skills, parallel coders.
  Auto mode does not let Claude approve agent commands; the user must do that test. The test projects
  `D:\Projects\af-coding-test` and `af-coding-test2` hold uncommitted agent work on their run branches.
- Coding mode runs project tests and builds with the user's rights; a malicious project can do harm.
- The approvals banner showed "Denied in 61 min" for a 60-minute limit (browser and server clocks differ).
- Branches `feat/local-coding-mode` and `feat/token-diet` are merged into `master` and pushed with tag `v1.0.0`.
- Agent Fleet runs with `pnpm dev` in a terminal tab of the desktop app (restarted 2026-12-17); stop it with Ctrl-C.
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
