# apps/web — Agent Fleet dashboard

## Current state

- **What it is:** the monitoring console for Agent Fleet (package `@agent-fleet/web`), dark by default with a
  light theme (sidebar switch, `hooks/useTheme.ts`, localStorage `agent-fleet.theme`, set before paint by
  `THEME_SCRIPT` in `app/layout.tsx`). Brand: logo B Formation (`components/brand/FormationMark.tsx`). Style since v2:
  OpenFactory's layout in the look of the Agently website: Inter + Geist Mono, grey cards, round buttons, pink accent; tokens in `styles/globals.css` (`:root` dark,
  `[data-theme="light"]`). The centre of the dashboard is the live formation graph: the orchestrator at the top,
  agents fly out of it when they start, lines draw, pulses run while agents work (`lib/formation.ts`,
  `lib/graph.ts`, `features/network/`, `features/formation/`).
  Home page `/` is the prompt (`features/home/HomeView.tsx`); `/?run=<id>` is one team run (`FleetDashboard`).
  Workspace pages: `/chats`, `/accounts`, `/usage`, `/now`, `/projects`, `/schedules` (views in `features/`, shared parts
  in `components/workbench/`, API and types in `lib/workbench.ts`, queries in `hooks/workbench.ts`). `features/shell/TopBar.tsx`
  has "at work", "for you", the finder (Ctrl+K) and the shortcuts. Each tool has its own colour, mark and name.
  A plan that waits stands above the graph; `PlanReview` picks the account and model per agent; `AccountQuestion` asks at a limit.
  A team run has a Simple / Detailed switch (`hooks/useViewMode.ts`,
  Simple is the default: run steps, "Agents at work" graph, "What is happening" story, answer). Detailed: run
  steps, Agent Network (formation) + agent side panel (Activity / Files), tokens strip, Cross-Agent
  Collaboration (Story / Lanes), Teamwork Tasks (Retry task). Final Answer (Panel D, `features/report/`):
  earlier turns, request bubble, Markdown answer, run files (`RunFiles.tsx`), follow-up box
  (`Conversation.tsx`), folded agents' work; Retry run / with web access / without the limit. Header: Claude
  account chip and usage card (`features/usage/`). New Run: starting points, usage limit switch (off).
  Local coding mode (only when `GET /api/v1/config` says `local_coding`): New Run "Coding mode" switch and
  `features/runs/FolderField.tsx` (debounced folder check, Git status, "Start Git here", recent folders);
  `features/approvals/ApprovalsBanner.tsx` on every page (in `app/layout.tsx`; polls every 2 s, Allow/Deny,
  tab title flash, browser notifications); `features/report/PlanReview.tsx` in Panel D (plan, agents, briefs,
  Approve / Ask for changes / Copy briefs / Save this agent).
- **Stack:** Next.js 16.4.6 (App Router, Turbopack), React 19.3.1, TypeScript 6.0.3 (strict),
  Tailwind CSS 4.3.5, `@xyflow/react` 13.0.3, TanStack React Query 5.108.4, lucide-react 1.78.0.
  Tests: Vitest 5.1.1 + Testing Library + jsdom 31; Playwright 1.65.1 browser tests in `e2e/` (API answered
  with test data). ESLint 10 with `eslint-config-next` 16.4.6.
- **Run:** `pnpm dev` (port 3000), `pnpm build`, `pnpm start`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
  `pnpm test:e2e` (after `pnpm build`; serves on port 3100).
  API URL: `NEXT_PUBLIC_AGENT_FLEET_API_URL` (default `http://127.0.0.1:8420`).
- **Folders:**
  - `app/` routes: `/`, `/network`, `/runs`, `/tasks`, `/messages`, `/agents`, `/providers`, `/settings`.
    Views that read `?run=` render inside `<Suspense>`.
  - `components/` shared UI (`ui/`) and the shell (`shell/` sidebar, page header).
  - `features/` dashboard, network, timeline, tasks, inspector, runs, providers, messages, agents, settings.
  - `hooks/` React Query hooks, SSE hook (`useRunStream`), live run (`useLiveRun`), selection, dialog focus.
  - `lib/` types (mirror backend schemas), API client + `ApiError`, SSE client, event merge and
    categories, live-state overlay, tree layout, timeline geometry, graph builder, formatters.
  - `styles/globals.css` palette tokens (`--af-*`, dark and light), Tailwind theme, formation motion
    (`af-spawn`, `af-beamring`, `af-edge-draw`, `af-edge-pulse`, reduced-motion fallback). `tests/` Vitest suites.
- **Decisions:**
  - The snapshot is the source of truth. Events newer than `snapshot.run.event_count` update it in
    memory (`lib/liveState.ts`); a debounced refetch (400 ms, max wait 2.5 s) refreshes the snapshot.
  - SSE: own reconnect with exponential backoff, resume with `?after=<last sequence>`, dedup by
    sequence number, batch window 50 ms, stop on `event: end`.
  - Timeline x axis: strict time order with a minimum gap; idle gaps are shortened (labelled in the UI).
  - No demo data and no invented numbers: missing values show "Not available"; costs are labelled
    "Estimated cost (client-side)".
  - Our CSS loads before React Flow CSS so the `@layer` order puts `xyflow` above Tailwind base.

## Change log

- 2027-01-01 — Version 2.0.0: the workspace dashboard (see "Current state"). Tests: `tests/workbench.test.tsx` with
  `tests/workbench.fixtures.ts`, 2 new browser tests (home, finder + all pages at 1440 and 375 px). The graph uses `FIT_SPACE`
  (px) because a plain number left no space at the sides. Checks: lint, types, 113 tests, build, 6 browser tests.

- 2026-12-24 — `PlanReview.tsx` `SecondOpinionField`: a select for the ChatGPT model (suggested one preselected, or
  "No second opinion in this run") above "Approve and start building"; `api.approvePlan(id, model)` sends it.

- 2026-12-24 — `features/report/PlanReview.tsx`: "Build order" shows `chatgpt-reviewer` and says that the task and
  the diff go to OpenAI when the plan has `second_opinion: true`. Type in `lib/types.ts`, one test.

- 2026-12-17 — Committed all dashboard work and merged it into `master` (version 1.0.0). README screenshots of
  the new dashboard in `docs/images/v1/` (dark, light, Simple). No dashboard code changed.

- 2026-12-17 — Plan review shows the "Build order" (lean swarm part 2): each stage as a numbered line, "(at the
  same time)" for parallel agents, and the code-reviewer line when `review` is on. `PlanRead.stages`,
  `review` in `lib/types.ts`; `BuildOrder` in `features/report/PlanReview.tsx`; 1 test in
  `tests/localCoding.test.tsx`. Checks: lint, typecheck, 102 tests, build, 4 browser tests.

- 2026-12-17 — Stop button and token budget (lean swarm part 1). `features/runs/ActiveRunBar.tsx` in
  `app/layout.tsx` above the approvals banner: each active run (polls every 3 s) with its tokens against the
  budget (meter) and Stop -> confirm "Stop this run? All agents stop now. Files already written stay." ->
  `api.cancelRun`. `.af-btn-stop` (red) in `globals.css`. New Run: required "Token budget" (50k / 100k /
  200k / 500k or "Other", `parseBudget` reads 150k / 1.5m). `RunRead.token_budget`, `tokens_used`; Panel D
  "Retry without the limit or budget". Tests: `tests/activeRunBar.test.tsx` (3), 2 budget tests, updated
  New Run, coding and report tests, e2e picks a budget. Checks: lint, typecheck, 101 tests, build, 4 browser
  tests; Stop clicked live on run `72f63bb4`.

- 2026-12-17 — Graph size: a wide team (5 agents in one row) was zoomed to about 0.4 and unreadable.
  `lib/layout.ts` takes `maxPerRow` / `rowGap`: leaf children of one parent wrap into rows. `lib/graph.ts`
  `cardsPerRow(panelWidth, simple)` picks the row size for a readable zoom (0.7, at least 2).
  `AgentNetworkPanel.tsx` measures its width (callback ref + ResizeObserver) and draws the graph only once the
  width is known (no slide on load). Found and fixed: `useNodesInitialized` stays false in React Flow 13 here,
  so "Follow live" never re-fit; the fit now runs on each change and once more after 600 ms. Test setup:
  the ResizeObserver mock reports 800 x 600. Tests: 3 new layout tests (96 pass), build, 4 browser tests.
  Seen on run `67286d03`: zoom 0.92 (Simple) and 1.0 (Detailed), all cards in view, live beam and pulses.

- 2026-12-17 — Fix: the approvals banner shrank to about 17 px on the tall new dashboard (a flex column
  shrinks children that scroll), so the user saw no Allow/Deny. `ApprovalsBanner.tsx` now has `shrink-0`;
  the Playwright test checks that the banner is not clipped and Allow is in view. `waitingAgentIds` maps an
  approval without an agent ID to the agent with that name, else the orchestrator, so the graph shows
  "Waits for you". Checks: lint, typecheck, 93 tests, build, 4 browser tests.

- 2026-12-16 — Built the round 3 design into the app. Formation graph: `lib/graph.ts` rewritten (custom node
  types `agent` / `planned` / `final`, edge type `formation` with draw and pulse), `lib/formation.ts` (node
  state, current action, run steps, file changes, agent steps, plain story), `features/network/AgentNode.tsx`,
  `AgentNetworkPanel.tsx` (spawn from parent, follow live, theme colour mode), `NetworkLegend.tsx` (states).
  New `features/formation/`: `AgentActivityPanel` (Activity / Files with diff preview), `RunStrip` (steps +
  status), `TokenStrip` (tokens per agent + folder), `StoryPanel` (Simple view), `useFormation` (waiting
  approvals, planned agents, final node, followed agent). Dashboard: Detailed = run strip, graph + side panel
  (plan review there during `plan_review`), token strip, timeline + tasks, answer; Simple = run strip,
  "Agents at work" graph + "What is happening", answer. Node click selects; "Details" opens the inspector.
  Panel titles have no eyebrow label. Tests: `tests/formation.test.ts` (6), graph and dashboard tests updated.
  Checks: lint, typecheck, 93 tests, build, 4 browser tests; seen in the browser pane (dark, light, phone).

- 2026-12-16 — Tab and app icons from logo B Formation: `app/icon.svg` (drawn on a 16 px grid),
  `app/favicon.ico` (16/32/48), `app/apple-icon.png` (180, square). Next.js finds them by file name; no
  `metadata.icons` entry is needed. Source files and rules: `docs/brand/`.

- 2026-12-16 — ApprovalsBanner: `outlineCommand()` folds here-document text in long commands, Allow/Deny
  come before the command, "Show the full command (N lines)" toggles the full text, the command box and the
  banner have a height limit. 2 tests; 86 tests pass. Not seen live: no approval waited at that time.

- 2026-12-16 — PlanReview shows "Questions for you" (yellow note) and "Assumptions" from the plan
  (`PlanRead.questions`, `assumptions`). Test in `tests/localCoding.test.tsx`. 84 tests pass.

- 2026-12-16 — Token diet screens: New Run "How big is the job?" (Decide for me / Quick / Plan first; sends
  `coding_size`, and `orchestrator_model: null` when the user did not pick a model), Panel D "Where your
  files are" (`features/report/RunLocation.tsx`: folder, branch, briefs, Copy path, Open folder) and "Who
  used the tokens" (`features/report/AgentTokens.tsx`), quick-run label instead of the plan view. Checks:
  lint, typecheck, 83 tests, 4 browser tests, build; seen with real runs in the browser pane.

- 2026-12-16 — Local coding mode screens: coding switch and folder field in New Run, approvals banner, plan view
  in Panel D, phase and Git branch in the run line, Opus in the model list (defaults from `/config`). Markdown
  no longer turns underscores inside words into italics. Tests: `tests/localCoding.test.tsx`, one more
  Playwright flow. Checks: lint, typecheck, 82 tests, 4 browser tests, build.

- 2026-12-01 — Run files list, follow-up box and earlier turns, usage limit switch and "Retry without the
  limit", Simple view (default) and starting points, Claude account chip, Playwright tests (`e2e/`,
  `playwright.config.ts`). Why: the user's six-point feedback. Checks: lint, typecheck, 72 tests, 3 browser
  tests, build.

- 2026-12-01 — Claude usage card shows only the run's share; the limit bars and reset times were removed
  (they did not match the user's account). Checks: lint, typecheck, 64 tests.
- 2026-12-01 — Claude usage counter: `lib/planUsage.ts`, `features/usage/ClaudeUsage.tsx` (header card,
  Panel D line, Runs column; tokens moved under "Technical details"). Panel B milestone text now points to
  "Final Answer". Tests: `tests/planUsage.test.tsx`.

- 2026-12-01 — Panel D became a chat view ("Final Answer": request bubble, answer like a Claude chat reply,
  "Show the agents' work" folded; copy gives the answer). New Run defaults to workspace edit and web access;
  confirmation only when a workspace path is given. Files: `features/report/ReportPanel.tsx`,
  `features/runs/NewRunModal.tsx`, `tests/report.test.tsx`, `tests/newRunModal.test.tsx`. Why: the user wants
  results as in Claude chat and no read-only default. Checks: lint, typecheck, 60 tests, build.

- 2026-11-25 — Added Panel D Final Report (`features/report/`, `lib/report.ts`), the safe Markdown renderer
  (`components/ui/Markdown.tsx`), the Story view of Panel B (`lib/activity.ts`, `ActivityFeed.tsx`),
  retry (`hooks/useRetryRun.ts`, TaskCard) and the web access toggle. The dashboard body scrolls; the
  grid no longer shrinks under the report. Why: the timeline was hard to read, and there was no report
  and no retry. Checks: lint, typecheck, 60 tests, build.

- 2026-11-25 — Built the dashboard from scratch (all files in `apps/web`). Why: frontend for the
  Agent Fleet MVP. Checks: typecheck, lint, 49 Vitest tests and `next build` pass.

## Open items

- The beam ring and pulses were seen in a real live run (2026-12-17); the spawn flight itself not yet.
- Wrapped rows: lines to the second row pass behind the first-row cards. Children that lead their own team
  never wrap, so a wide team of sub-leads can still be small.
- The Next.js dev badge covers the theme switch at the bottom of the sidebar in `pnpm dev` (not in builds).
- Runs from before 2026-12-16 have no `file_change` payload: the Files tab shows paths without line counts.

- `next dev` writes `AGENTS.md` here (Next.js agent rules); set `agentRules: false` in `next.config.ts` to stop it.
- ESLint 10 gives peer warnings for `eslint-plugin-import`, `-react`, `-jsx-a11y` (documented by Next.js).
- Keyboard users open the inspector from the timeline lanes, the agent search (Enter) or the Agents page;
  React Flow node focus + Enter does not open it.
- Browser tests cover 4 flows only (test data, no real API).
