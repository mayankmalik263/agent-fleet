# Plan: use fewer tokens per run, and make run files easy to find

Date: 2026-12-16. Status: approved and built on branch `feat/token-diet` (see section 7 for the results).

## 1. The honest target

The user asked for "1000x fewer tokens". That is not possible:

- Every Claude Code call starts with a fixed base: its own system prompt and built-in tools, about 15-18k tokens.
- A run that does real work needs at least a few calls. So a tiny run cannot go below about 20-40k tokens.
- The last tiny run (`3d1bceb5`, one function and 14 tests) used about 460k tokens.

Realistic targets:

| Task size | Today | Target | Factor |
|---|---|---|---|
| Tiny (one file, a few tests) | about 460k tokens, 3% of the 5-hour limit | 25-45k tokens, under 1% | 10-20x |
| Medium (a feature, 3-5 files) | about 1M tokens, 15-20% | 150-250k tokens | 4-6x |
| Large (many agents) | many millions | 3-4x fewer | 3-4x |

## 2. What we measured (run `3d1bceb5`)

- Opus (orchestrator): 294k input tokens (mostly cache reads), 7k output. 80% of the run's cost.
- Sonnet (2 agents): 139k input tokens, 4k output.
- The first call already had 30k tokens of context. Every later call reads all of it again.
- Tool schemas that every agent gets (agents have `tools: None`, so they get all tools):
  - `agent-fleet` MCP server: 17 tools, 34k characters, about 8.5k tokens.
    `get_run_snapshot` alone is 10k characters and `get_agent_details` 7k (large output schemas).
  - `scrapling` MCP server (runs with web access): 17 tools, 50k characters, about 12k tokens.
- Bookkeeping turns: the prompt asks the orchestrator to call `register_agent`, `create_task`,
  `update_*_status`, `send_agent_message`. Each call is one more turn that reads the full context again.
- Briefs: Opus wrote 6.3k and 5.8k characters for a 10-line function (the rule says "1,200+ characters").

## 3. Changes, biggest saving first

### Step 1. Fast path for small tasks (saving: 5-10x on small tasks)

1. Add a "size" decision before the run starts: `quick` or `planned`.
   - The New Run form gets a choice: "Quick (one agent)" / "Plan first (Opus + team)" / "Decide for me".
   - "Decide for me" uses simple rules (prompt length, words such as "app", "feature", "refactor").
     No model call is needed for this.
2. A `quick` run: one Sonnet session (Haiku for a pure question), no planning phase, no subagents.
   It still uses the same folder check, command rules, approvals and Git branch.
3. A `planned` run stays as it is today.

### Step 2. Give each agent only the tools it needs (saving: 8-20k tokens per agent per call)

1. Set `tools` in `agents.json` for every agent. Examples:
   - coder: `Read, Edit, Write, Glob, Grep, Bash`.
   - tester: `Read, Glob, Grep, Bash`.
   - researcher: `WebSearch, WebFetch` plus 2-3 Scrapling tools.
   - No agent gets the `agent-fleet` MCP tools. The runner records their work from the stream.
2. The orchestrator gets only the MCP tools of its phase:
   - Planning: `define_agent`, `remove_agent`, `propose_plan`, `complete_run`, `fail_run`.
   - Build: `complete_run`, `fail_run` (and `approve_tool_use`, which is not shown to the model).
   - Use Claude Code's `--allowedTools` / `--disallowedTools` and a per-phase server flag.
3. Remove the output schemas from the MCP tools (return short plain text). This cuts
   `get_run_snapshot` and `get_agent_details` from 17k characters to about 1k.
4. Scrapling: expose only `make_request`, `browser_fetch_once` and `download_file` (from 50k to about
   8k characters). Keep the guard on every URL tool.

### Step 3. The runner does the bookkeeping (saving: 5-15 turns per run)

1. Remove the "register_agent / create_task / update status / send message" steps from the prompts.
2. The runner already sees every Agent tool call and result in the stream (`parent_tool_use_id`).
   It creates the agents, tasks, status changes and results itself.
3. The dashboard keeps showing the same graph, lanes and story.

### Step 4. Exact briefs, so agents do not search (user's idea, 2026-12-16)

The orchestrator does the thinking once. Each agent gets a brief that tells it exactly what to do, so it does
not spend turns on reading and searching.

1. Every brief must contain:
   - The exact files to create or change (full paths), and files it must not touch.
   - For each file: the functions or components, their signatures, and the behavior (inputs, outputs, errors).
   - The code it needs to know, pasted as short snippets (for example an interface or a function it calls),
     so it does not read whole files.
   - The exact commands to run (test, build) and what "done" looks like.
   - A turn budget, for example "finish in about 6 tool calls; do not explore the project".
2. The orchestrator does NOT write the full code into the brief:
   - Opus output tokens are the most expensive kind, and the agent would then write the same code a second time.
   - When the orchestrator could write the whole code itself in a few lines, the task is too small for agents:
     use the quick path (Step 1) instead.
3. Briefs are exact, not long: about 1,000-3,000 characters. The brief is read again on every agent turn.
4. Measured in run `3d1bceb5`: the coder used 7 tool calls (2 Write, 1 Bash, 4 bookkeeping), the tester 8
   (2 Read, 1 Write, 1 Bash, 4 bookkeeping). So for small tasks most agent turns are bookkeeping (Step 3).
   Exact briefs help most on bigger tasks, where agents now search the project before they work.

### Step 4b. Shorter prompts (saving: 2-5k tokens per call)

1. Cut the run prompt (`runner/prompt.py`) to the rules the model really needs. Target: under 1.5k tokens.
2. Load the fixed roles (`designer`, `coder`, `tester`) only when the plan uses them.

### Step 5. Cheaper models where they are enough (saving: about 2x on those agents)

1. Tester: Haiku by default (it runs commands and reads output).
2. Orchestrator: Opus only for `planned` runs. The user can still pick Sonnet.

### Step 6. Measure every run

1. Store tokens per agent and per call (the data is already in `model_usage` and `iterations`).
2. Panel D "Technical details": a small table "who used what" (orchestrator, each agent).
3. Add a test with the fake Claude CLI: the prompt and the tool list must stay under a size limit,
   so the savings do not slowly come back.

## 4. Make run files easy to find

Today the files exist, but the dashboard does not say where:

- The agents' code is in the project folder (for `3d1bceb5`: `D:\Projects\af-coding-test2`, branch
  `agent-fleet/3d1bceb5`, files `text_tools/word_count.py`, `text_tools/__init__.py`, `tests/test_word_count.py`).
- The briefs (the MD file per agent) are in `data/runs/<run id>/briefs/`, not in the project.

Changes:

1. Panel D shows a "Where your files are" box: the full folder path, the Git branch, and the changed files.
2. Buttons: "Copy path" and "Open folder" (the API opens Windows Explorer; local address only, and only for
   the run's own folder or project folder).
3. The briefs get their own list with "View" and "Copy into project" (decision J of the coding plan).
4. Each file row shows its full path on hover.

## 5. Order of work and checks

1. Step 2 and Step 3 first (largest saving for every run, no new UI).
2. Then Step 1 (fast path) and the files box (section 4).
3. Then Steps 4, 5 and 6.
4. After each step: backend tests, web tests, and one real tiny run to compare tokens with `3d1bceb5`.
5. Commits on a new branch `feat/token-diet`. No push.

## 6. Questions for the user (no answer; defaults chosen)

1. Is "10-20x fewer tokens on small tasks, 3-6x on big tasks" acceptable as the target?
2. Fast path: should "Decide for me" be the default, or "Quick"?
3. Is Haiku acceptable as the default tester?

Chosen defaults: "Decide for me" is the default size, and Haiku is the default tester.

## 7. Results (real runs, same word_count task)

| Run | Kind | Tokens | Cost (estimate) | Time |
|---|---|---|---|---|
| `3d1bceb5` | before: Opus plan + Sonnet coder + Sonnet tester | 444k | $0.55 | 63 s build |
| `5a8d4e06` | after: Opus plan + Sonnet coder + Haiku tester | 241k | $0.30 | about 2 min with plan |
| `ba8b1c5b` | after: quick run, one Sonnet session | 49k | $0.06 | 17 s |

- Quick run: 9x fewer tokens and 8.6x lower cost. It wrote the code and 4 tests; all pass.
- Planned run: 1.8x fewer tokens. Each agent now uses about 15k tokens (was 44-60k), and the briefs are
  1,500-1,800 characters (were 4-6k). The orchestrator still uses about 110k, because the build resumes the
  whole planning session. That is the next place to save (open item).
- The first call of the quick run had 12.6k tokens of context (was 30k).

## 8. Quality check (user request: cheaper must not mean worse code)

Added after the token diet: shared coding rules (`runner/coding_rules.py`, adapted from ponytail and the
Karpathy guidelines, see `docs/THIRD_PARTY.md`), an automatic `code-reviewer` in planned runs, plan
assumptions and questions, and "change files only with Edit and Write".

Test: one task in a small shop project (fix `Cart.remove`, add discount codes with rounding and a floor at
0.00). Each run got a fresh copy. 13 hidden tests (`D:\Projects\af-quality-hidden\test_hidden.py`) graded
the result; the agents never saw them. The "old prompts" run used the code before the token diet.

| Run | Hidden tests | Own tests | Lint | Tokens | Cost | Time |
|---|---|---|---|---|---|---|
| `795f6c1d` old prompts: Opus + coder + tester + reviewer | 13/13 | 24 pass | clean | 605k | $0.86 | 13 min (2 approvals) |
| `64bf9d24` new, planned: Opus + coder + code-reviewer | 13/13 | 13 pass | clean | 226k | $0.42 | 50 s |
| `4b635aad` new, quick: one Sonnet session | 13/13 | 13 pass | clean | 75k | $0.08 | 27 s |

- Correctness is the same: every run passes every hidden test, including rounding at .5 and the 0.00 floor.
- All three wrote almost the same `cart.py` change (about 23 lines); nothing extra was added.
- The old prompts wrote more tests (24 against 13). They do not catch more bugs here, but they cover more.
- Cost: the new planned run is 2.7x cheaper, the quick run 8x fewer tokens and 11x cheaper.
- Seen in the old run: the tester wrote files with here-documents, which waited for the user's approval.
  The new rules prevent that. Seen in the new planned run: the coder used an absolute import where the
  project uses relative imports; the reviewer did not flag it (style, not a bug).
