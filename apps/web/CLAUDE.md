# apps/web — Agent Fleet dashboard

## Current state

- **What it is:** the dark monitoring console for Agent Fleet (package `@agent-fleet/web`).
  Home page `/` is the "Multi-Agent Fleet" dashboard with a Simple / Detailed switch (`hooks/useViewMode.ts`,
  Simple is the default: only Panel D and the usage card). Detailed: Agent Network (React Flow), Cross-Agent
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
  - `styles/globals.css` palette tokens (`--af-*`) and Tailwind theme. `tests/` Vitest suites.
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

- `next dev` writes `AGENTS.md` here (Next.js agent rules); set `agentRules: false` in `next.config.ts` to stop it.
- ESLint 10 gives peer warnings for `eslint-plugin-import`, `-react`, `-jsx-a11y` (documented by Next.js).
- Keyboard users open the inspector from the timeline lanes, the agent search (Enter) or the Agents page;
  React Flow node focus + Enter does not open it.
- Browser tests cover 4 flows only (test data, no real API).
