# Lean swarm: about 20x fewer tokens, better websites, a real Stop button

Date: 2026-12-17. Status: part 1 built; parts 2-5 planned.

## 1. Why

Run `67286d03` ("FoodVibes" restaurant website, coding mode, planned) used about 2.5M tokens and 38% of the
user's 5-hour Claude limit. The site works, but it looks like a template: stock photos by link, flat blocks,
almost no motion. There was no Stop button anywhere in the dashboard.

Measured from the run (run `usage_json` and events):

| Who | Tokens (input incl. cache) | What it did |
| --- | --- | --- |
| orchestrator (Opus) | 1.12M | 43 turns; 20 `Read`, 6 `Bash`, 3 `Grep` itself; re-read its whole history each turn |
| coder-site (Sonnet), 2 rounds | 329k + 159k | built the page; second round after QA |
| qa-browser (Haiku), 2 rounds | 281k + 101k | 6 `Bash`, 7 `Edit`: it changed code, which QA must not do |
| code-reviewer (Sonnet) | 238k | 9 `Bash`, read files again |
| coder-interactions (Sonnet), 2 rounds | 110k + 99k | JavaScript |
| ref-scout (Haiku) | 105k | 10 web searches, 10 full-page fetches |
| art-director (Sonnet) | 49k | one `Write`: a 53 KB `DESIGN.md` that every coder then read |

Other causes:

- 6 design skills were preloaded into the art director and the site coder. They are long and mostly
  restraint rules ("no fade-in on every section"), so the result was calm and static.
- The "Who used the tokens" table showed the orchestrator's output as 214 tokens. Claude Code reported 26k.
  The stream sends early `usage` values per message; we kept them. (Fixed in part 1, see 3.4.)

"10,000x less" would be about 250 tokens for a whole run. That is less than Claude Code's own start-up text,
so it cannot be done. The user chose a target of about 20x less: 100k-150k tokens for a website run like this.

## 2. Decisions (the user's answers, 2026-12-17)

| Topic | Decision |
| --- | --- |
| Token target | About 20x less: 100k-150k tokens for a website run, with better design than today |
| Orchestration | Code runs the plan. Opus writes one plan in 1-2 turns; the backend starts each agent itself, in parallel where it can. No LLM waits for agents |
| Stop button | In the top bar on every page while a run is active. One confirm, then stop the orchestrator and every agent. Files on disk stay |
| Design style | Bold and animated: a real art direction per brand, GSAP scroll motion, reveals, hover states, a moving hero. Remove the anti-motion rules for websites |
| Web research | Our own `fleet-web` MCP tool: Scrapling + Agent Reach + a disk cache; returns a short summary, not the full page |
| References | Public design galleries (Awwwards, Godly, Land-book and similar), no login. No Pinterest |
| QA | A script (no AI) takes desktop and phone screenshots and console errors; one Haiku or Sonnet look writes a short bug list. QA never edits code. No code-reviewer for websites |
| Fix rounds | At most one |
| Images | Free stock photos (Unsplash, Pexels) picked to fit the art direction, saved into the project |
| Token budget | The user sets it for each run in the New Run form (no default) |
| Models | Opus writes the plan and the art direction in so much detail that Sonnet's build matches Opus's design almost exactly. Sonnet writes code. Haiku for research summaries and screenshot checks |
| Order | Part 1 (Stop, meter, budget) first, then the pipeline, then fleet-web, then the design pack |

## 3. Part 1: Stop button, live token meter, per-run budget (built 2026-12-17)

### 3.1 Stop button

- `apps/web/features/runs/ActiveRunBar.tsx` in `app/layout.tsx`, above the approvals banner, on every page.
- Shows each active run (queued, planning, running, awaiting approval): title, tokens used / budget, Stop.
- Stop opens a short confirm ("Stop this run? All agents stop now. Files already written stay."), then calls
  `POST /runs/{id}/cancel`. The runner already checks for a cancel on each lease renewal and kills the Claude
  Code process tree (`runner/worker.py` `_keep_going`).

### 3.2 Token budget

- New run field `token_budget` (integer, tokens; migration `0006`, plain `ADD COLUMN`).
- New Run form: "Token budget" is required. Choices 50k, 100k, 200k, 500k, or your own number.
- The mapper adds up every agent's tokens (input incl. cache + output, the same number the dashboard shows).
  When the total reaches the budget, it sets `usage_limit_reached`; the runner stops Claude Code and the run
  fails with "Stopped at your token budget". Retry can raise or remove the budget.

### 3.3 Live meter

- `RunRead.tokens_used` (sum over the run's agents). The top bar and the run strip show "412k of 500k tokens".

### 3.4 Correct output counts

- Per message id, keep the highest value seen for each count, not the latest early value.

## 4. Part 2: code runs the plan (built 2026-12-17)

1. Planning session (Opus, read-only, 1-2 turns, no file reads beyond a project listing the backend gives it):
   it returns one JSON plan through `propose_plan`: agents, their order (a small graph), and for each agent an
   exact brief. For websites it also writes the art direction (see part 4).
2. The user reviews the plan (as today).
3. The backend runs the graph: each agent is its own short `claude -p` session with only its brief, its
   tools and its slice of the spec. Independent agents run at the same time (limit `max_concurrent_agents`).
   Agents hand work over through files on disk, never through a long chat history.
4. Each agent's final answer becomes its task result. The backend (not Opus) writes the final summary from
   the results; Opus is called again only if an agent fails and a new brief is needed.
5. The Stop button and the budget work the same way: the backend kills every running session.

Expected: Opus about 25k tokens per run (was 1.12M).

### 4.1 Built (2026-12-17)

- `propose_plan` takes `stages` (the build order: stages run in turn, the agents of one stage in parallel,
  each agent once; checked in `services/plans.py`) and `review` (true adds a code-reviewer at the end).
  Without stages the order comes from the roles (designer/research, then builders, then testers).
- The planning prompt gets the project's file list from the backend (`pipeline.project_listing`, at most
  150 files) and asks for about 8 file reads. It says that the planner is not called again.
- `runner/pipeline.py` (`prepare_pipeline`, `BuildPipeline`) runs the build: one `claude -p` session per
  agent (its model, its tools without `Agent`, its skills via the plugin, MCP profile `agent` = only the
  approval tool, no `--resume`). Each prompt (`prompt.build_agent_prompt`) has the task, the plan summary, the
  short reports of the agents before it (1,500 characters each, 8,000 in total) and the role + brief.
- A failed agent stops the build (the run fails with its name; the files stay). Stop, budget and usage limit
  stop every session (`_keep_going`, lease renewed at most every 2 s for all sessions).
- After the code-reviewer: "Verdict: fix" starts one fix round (writers, then testers once more).
- The backend writes the final answer from the reports, the review verdict and `git status`. Nothing is
  committed: the user commits.
- Usage: each session's report adds to `run.usage_json` (`event_mapper.add_usage`). A session without
  subagents now takes its agent's exact token counts from Claude Code's final result (the stream's output
  counts were too low: 188 instead of 1,964 for Opus).
- Not built yet: Opus is not called again when an agent fails (the run fails instead).

Real run `e64fabae` (stats module, `D:\Projects\af-pipeline-test`): Opus planned in one turn (3 file reads,
one coder, review off), one Sonnet session built it, 11 tests pass. 88.5k tokens in total (Opus 65.5k input,
mostly cached prompt), about $0.25. A similar planned run before part 2 (`5a8d4e06`) used 241k tokens.

## 5. Part 3: `fleet-web` research tool (planned)

- A local MCP server in `apps/backend/agent_fleet/scraping/` with 3 tools:
  - `search(query)`: web search, returns 5-8 results (title, URL, one line).
  - `read(url, question)`: fetch with Scrapling (plain request, then the stealth browser when blocked), cut
    to the main content, and return an extract of at most about 1,500 tokens that answers `question`.
    Pages are cached on disk (`data/web-cache/`, 7 days), so the same page is never fetched twice.
  - `platform(url)`: Reddit, X, YouTube transcripts and GitHub through Agent Reach, same size limit.
- `gallery(query)`: public design galleries (Awwwards, Godly, Land-book); returns screenshot files and a
  short note per site for the art director.
- Keeps the public-URL guard of the Scrapling wrapper.

## 6. Part 4: design pack for websites (built 2026-12-17: `skills/website-craft`, see CLAUDE.md)

- Replace the 6 preloaded skills with one short "website craft" pack (about 3-4k tokens) written for bold,
  animated sites: art direction, type scale, colour, layout, GSAP + ScrollTrigger recipes, hover and press
  states, reduced-motion fallbacks, image treatment.
- Opus writes a compact spec, not 53 KB: design tokens, each section's layout and content, and a motion table
  (element, trigger, from, to, duration, easing). Each coder gets only its own slice.
- Stock photos are picked to fit the art direction and saved into the project (`assets/img/`).

## 7. Part 5: QA by script (planned)

- A Playwright script (no AI) opens the site at 1440 and 390 wide, takes full-page screenshots, records
  console errors and broken links and images.
- One Haiku look (Sonnet if Haiku misses things) at the screenshots returns at most 15 lines of bugs.
- QA never edits code. The coders fix the list once. Then the run ends and shows the user the screenshots.

## 8. Budget per website run (target)

| Step | Model | Tokens |
| --- | --- | --- |
| Plan + art direction | Opus | about 25k |
| References (fleet-web) | Haiku | about 10k |
| Site coder | Sonnet | about 40k |
| Motion coder | Sonnet | about 25k |
| QA look | Haiku | about 10k |
| One fix round | Sonnet | about 20k |
| Total | | about 130k (was 2.5M) |
