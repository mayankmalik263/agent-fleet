> [!IMPORTANT]
> **Agent Fleet is now [Hecaton Agent](https://github.com/mayankmalik263/hecaton-agent).** New versions, the Windows app and all
> new work are in the new repository. This one stays at v2.0.0 and gets no more updates.

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/mark-lime.svg">
  <img src="docs/brand/mark-black.svg" alt="Agent Fleet logo: three chevrons flying in formation" width="88">
</picture>

# Agent Fleet

### An orchestration harness for AI agents

**Claude, ChatGPT, Antigravity and free DeepSeek models in one workspace, with the plans you already have.<br/>
One agent plans, a team builds, another model reviews. You approve the plan and the risky commands, and you can watch every agent while it works.**

[![Version](https://img.shields.io/badge/version-2.0.0-C6F432?labelColor=0b0c0f)](#-versions)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white&labelColor=0b0c0f)](apps/backend/pyproject.toml)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.165-009688?logo=fastapi&logoColor=white&labelColor=0b0c0f)](apps/backend/agent_fleet/main.py)
[![Next.js](https://img.shields.io/badge/Next.js-16-white?logo=nextdotjs&logoColor=white&labelColor=0b0c0f)](apps/web)
[![MCP](https://img.shields.io/badge/MCP-17_tools-A855F7?labelColor=0b0c0f)](docs/MCP_INTEGRATION.md)
[![Tests](https://img.shields.io/badge/tests-397_passing-22C55E?labelColor=0b0c0f)](#-quality-and-testing)
[![License: MIT](https://img.shields.io/badge/License-MIT-EAB308?labelColor=0b0c0f)](LICENSE)

<br/>

<img src="docs/images/v1/dashboard-dark.png" alt="Agent Fleet v1 dashboard: the orchestrator at the top of a live formation graph with nine agents below it, run steps from Plan to Done, Claude usage, and the side panel with the orchestrator's live steps" width="100%"/>

<sub><i>A real coding run: the Opus orchestrator and nine Haiku and Sonnet agents in the live formation graph. Every number comes from recorded events.</i></sub>

<br/><br/>

[**Quick start**](#-quick-start) · [**Coding mode**](#-local-coding-mode) · [**Website pack**](#-the-website-design-pack) · [**Dashboard**](#-the-dashboard) · [**How it works**](#-how-it-works) · [**Versions**](#-versions)

</div>

---

## 🆕 What is new in v2

**All your AI plans in one workspace.** Agent Fleet now works with four tools, and each one uses the plan that you
already have. No API key is needed.

| Account | Through | More than one account |
|---|---|---|
| Claude | Claude Code | Yes: for example work and personal, each with its own sign-in |
| ChatGPT | Codex | Yes |
| Antigravity | Antigravity CLI | No, the tool keeps one sign-in |
| DeepSeek and other free models | DeepSeek Harness | One for each free provider |

- **Accounts:** how much of each limit is used, when it resets, and when it runs out at the present speed.
- **Chats:** talk to any account in any folder. Give the chat to another account in the middle; it gets the history.
- **Team runs with mixed accounts:** you choose the account and the model for each agent on the plan screen.
- **You decide at a limit:** the run waits and shows which accounts have room. Work never moves by itself.
- **Projects:** a check of how ready a folder is for agents, workflows to start with one click, and schedules.
- **Usage and Now:** tokens by day, account, model and project, and who works on what at this moment.
- **New dashboard:** home prompt, dark and light, `Ctrl K` finder, and one-letter shortcuts (`?` lists them).

The workspace follows [OpenFactory](https://github.com/AgentlyLabs/OpenFactory) (MIT). The project check uses its code
from `vendor/openfactory/`; see [THIRD_PARTY](docs/THIRD_PARTY.md).

**Good to know:** Antigravity cannot run commands in a team run, so it is not a good tester. DeepSeek Harness does not
report limits, and its OpenRouter preset can answer with a free model that is not DeepSeek. Text and code that you give
to an account go to the company behind it.

---

## What came with v1.1

**A second opinion from another company's model.** In v1.0, Claude planned the code, wrote it and reviewed it. In
v1.1 a ChatGPT model reviews it too, through your own Codex login and without an API key.

- The review is blind. ChatGPT gets your task and the Git diff. It does not get the agents' reports, so a
  confident "all done" from a coder cannot influence it.
- It is on by default for planned coding runs. You pick the ChatGPT model on the plan screen, or choose "No second
  opinion in this run" when the code must not go to OpenAI.
- If it finds a real bug, the agents get one round to fix it. If Codex is missing or signed out, the run continues
  without it and tells you.
- The same review is an MCP server, so you can also ask for it from any Claude Code session
  ([setup](#second-opinion-from-chatgpt)).

In our first check, it found a bug that we had planted in a small diff in 8 seconds, for about 16k ChatGPT tokens.

---

## 🚀 What came with v1

Version 0 showed you what a team of Claude Code agents did. **Version 1 lets that team write code in your own
projects, safely and with far fewer tokens.**

<table>
<tr>
<td width="33%" valign="top">

### 🧑‍💻 Coding agents
Point Agent Fleet at a project folder. **Opus plans** the change and writes an exact brief for each agent.
**You approve the plan.** Then Sonnet coders and a Haiku tester build it on a new Git branch.

</td>
<td width="33%" valign="top">

### 🛡️ You stay in control
Install, build and test commands run at once. **Git changes and deletes wait for you**: Allow or Deny in the
dashboard. `git push` is never allowed. A **Stop** button ends every agent with one click.

</td>
<td width="33%" valign="top">

### ⚡ Lean by design
Agent Fleet runs the approved plan **itself**. No model waits while agents work. A planned run went from
**241k to 88k tokens**; a quick run uses about **49k**. Each run has a **token budget**.

</td>
</tr>
<tr>
<td width="33%" valign="top">

### 🕸️ Live formation graph
Agents **fly out of the orchestrator** when they start, lines draw, pulses run while they work. Open any agent
to see its **live steps and file diffs**. Dark and light themes.

</td>
<td width="33%" valign="top">

### 🎨 Website design pack
Website builders get **`website-craft`**: art direction rules, a motion system (GSAP, Lenis, Motion,
anime.js, Lottie, three.js), tested recipes and **84 ready-made effects**.

</td>
<td width="33%" valign="top">

### ✅ Quality built in
Shared coding rules for every agent, exact briefs with checkable acceptance tests, an optional
**code-reviewer** with one fix round, and plan **questions and assumptions** before any code.

</td>
</tr>
</table>

---

## 📑 Contents

- [What is Agent Fleet?](#-what-is-agent-fleet)
- [Why a harness?](#-why-a-harness)
- [Quick start](#-quick-start)
- [Local coding mode](#-local-coding-mode)
- [The website design pack](#-the-website-design-pack)
- [Runs, research and follow-ups](#-runs-research-and-follow-ups)
- [The dashboard](#-the-dashboard)
- [How it works](#-how-it-works)
- [Tokens and Claude usage](#-tokens-and-claude-usage)
- [The agent team](#-the-agent-team)
- [MCP tools](#-mcp-tools)
- [REST API and live stream](#-rest-api-and-live-stream)
- [Security model](#-security-model)
- [Configuration](#-configuration)
- [Project structure](#-project-structure)
- [Quality and testing](#-quality-and-testing)
- [Versions](#-versions)
- [Roadmap](#-roadmap)
- [Documentation](#-documentation)
- [License and acknowledgements](#-license-and-acknowledgements)

---

## 🧭 What is Agent Fleet?

Agent Fleet is an **orchestration harness**: the code around the models. It decides which model does which job, what
each one gets to read, which commands it can run, who checks the result, and when to stop.

Claude Code is the engine that runs the agents today, and Codex runs the ChatGPT reviewer. The plan, the approvals,
the token budget and the event log belong to Agent Fleet.

- **For research and questions**, an orchestrator splits the task, delegates it to subagents (researcher,
  analyst, executor, reviewer), checks the results and writes one answer, like a Claude chat reply, with
  real links and files.
- **For code**, Opus reads your project, plans the smallest complete change, and writes a brief for each
  agent. After your approval, Agent Fleet starts each agent as its own short Claude Code session, stage by
  stage, in parallel where it can. Agents hand over work through files, not through a long chat.

Every step goes into a local database and appears **live** in the dashboard: which agent runs, which model it
uses, who delegated what to whom, which tools it calls, which files it changes, and how many tokens it uses.

It runs on **your own computer** with **your installed, signed-in Claude Code**. With a Claude Pro or Max
subscription you need **no API key**.

> **Honest by rule.** The dashboard shows only what really happened. When a value is not reported, it says
> "Not available" instead of a guess. Agents never invent numbers, quotes or reviews for you.

---

## 🎯 Why a harness?

A long chat with one model has a few habits that cost you. Agent Fleet handles each of them in code, so it does not
depend on a prompt that the model may ignore.

| What goes wrong | What Agent Fleet does |
|---|---|
| The strongest model does everything, also the simple work | Opus only plans. Sonnet writes the code and Haiku runs the tests |
| Agents read a long chat history that they do not need | Each agent gets a fresh session with its own brief and short reports from earlier agents |
| The lead model waits, and uses tokens, while others work | Python code runs the approved plan. No model waits |
| The model that wrote the code says that the code is good | A separate Claude reviewer and a ChatGPT model read the diff |
| An agent deletes files or changes Git history | Each shell command is allowed, sent to you, or denied. `git push` is always denied |
| A run uses your whole limit overnight | Each run has a token budget and a Stop button |

The numbers so far: a planned run went from 241k to 88k tokens. On a small shop project, the old and the new version
both passed 13 of 13 hidden tests, and the new one used 63% fewer tokens for the planned run. We have no benchmark
against a plain Claude Code session yet, so we do not claim that the code itself is better.

---

## ⚡ Quick start

### Prerequisites

| Tool | Version | Check |
|---|---|---|
| Windows 10/11 (macOS and Linux also work) | — | — |
| [Node.js](https://nodejs.org) | 22 or newer | `node --version` |
| [pnpm](https://pnpm.io) | 11 or newer | `pnpm --version` |
| [Python](https://www.python.org) | 3.12 | `python --version` |
| [uv](https://docs.astral.sh/uv/) | recent | `uv --version` |
| [Claude Code](https://code.claude.com/docs/en/setup) | 2.1.281 or newer, signed in | `claude auth status` |
| [Git](https://git-scm.com) | any recent | `git --version` (for coding mode) |
| [Codex](https://openai.com/codex/) | optional, signed in with ChatGPT | the **Providers** page (for the second opinion) |

### 1. Clone and set up

```powershell
git clone https://github.com/mayankmalik263/agent-fleet.git
```

```powershell
cd agent-fleet
```

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

The setup script checks your tools, creates `.env` from `.env.example`, installs the Python and Node packages,
creates the SQLite database, installs the browser for the scraping tools, and shows your Claude Code sign-in.

<details>
<summary><b>macOS / Linux / Git Bash</b></summary>

```bash
git clone https://github.com/mayankmalik263/agent-fleet.git
cd agent-fleet
./scripts/setup.sh
```

</details>

### 2. Turn on coding mode (optional)

Add these lines to `.env`:

```env
AGENT_FLEET_LOCAL_CODING=true
AGENT_FLEET_DEFAULT_ORCHESTRATOR_MODEL=opus
```

### 3. Start everything

```powershell
pnpm dev
```

| Process | Address | Purpose |
|---|---|---|
| **API** | http://127.0.0.1:8420 (docs at `/docs`) | REST API, live stream, approvals |
| **Runner** | — | Claims queued runs and starts Claude Code sessions |
| **Dashboard** | http://localhost:3000 | The console |

Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to stop all three. Open http://localhost:3000 and click **New Run**.

---

## 🧑‍💻 Local coding mode

```mermaid
flowchart LR
    T["📝 Your task<br/>+ project folder"] --> P["🧠 Opus plans<br/>reads ~8 files<br/>writes exact briefs"]
    P --> R{"👀 You review<br/>the plan"}
    R -- "Ask for changes" --> P
    R -- "Approve" --> S1["Stage 1<br/>🎨 designer"]
    S1 --> S2["Stage 2<br/>⚙️ coder-api · 🖥️ coder-ui<br/>(at the same time)"]
    S2 --> S3["Stage 3<br/>🧪 tester (Haiku)"]
    S3 --> CR["🔍 code-reviewer (Claude)"]
    S3 --> GP["🧾 chatgpt-reviewer<br/>(task + diff only)"]
    CR --> F["🔧 one fix round<br/>if a real bug is found"]
    GP --> F
    F --> D["✅ Final answer<br/>changed files · branch<br/>nothing committed"]
    S2 -. "git commit? delete?" .-> A["🟠 Allow / Deny<br/>in the dashboard"]
```

1. Click **New Run**, switch on **Coding mode** and type your project's folder. A green line says Agent Fleet
   can use it; for a folder without Git, click **Start Git here**.
2. Pick the size of the job:

   | Size | What happens | Typical tokens |
   |---|---|---|
   | **Quick** | One Sonnet agent does it now, no plan | ~49k |
   | **Plan first** | Opus plans, you approve, agents build in stages | ~88k |
   | **Decide for me** | Quick for a short, clear change, else a plan | — |

3. Set a **token budget** (50k, 100k, 200k, 500k or your own number). The run stops when it reaches it.
4. **Plan.** Opus gets the project's file list, reads only what the task touches, and calls `propose_plan`:
   the agents, the **build order** in stages, the files each agent owns, an exact brief for each one (real
   paths, signatures, commands and acceptance checks), its assumptions, and up to three questions.
5. **Review.** Panel D shows the plan and the build order. Pick the ChatGPT model for the second opinion, or skip it. Click **Approve and start building**, or **Ask for
   changes** (also to answer the questions).
6. **Build.** Agent Fleet runs each agent as its own short Claude Code session on the branch
   `agent-fleet/<run id>`, with only its brief, its tools and its skills. A failed agent, the budget or **Stop**
   ends every session. Commands that change Git or delete files wait for your **Allow** or **Deny**.
7. **Result.** The final answer lists what each agent did, the review verdict and the changed files.
   **Nothing is committed**: check the branch with `git diff` and commit it yourself. "Where your files are"
   opens the folder; "Who used the tokens" shows each agent's share.

Security details: [docs/SECURITY.md, section 3.13](docs/SECURITY.md).

---

## 🎨 The website design pack

When the task is a website, Opus becomes the **art director**. It writes the full design into the builder's
brief (colour and type tokens, sections with real copy, a motion table, effects and photo subjects), so the
Sonnet builder builds **that** design instead of a generic template. Every website builder gets Agent Fleet's
own skill [`skills/website-craft`](skills/website-craft) and no other design skill.

| Part | What is inside |
|---|---|
| [`SKILL.md`](skills/website-craft/SKILL.md) | Art direction by kind of business, tokens, type, layout, images and copy rules, the motion system, and the checks before finishing |
| [`references/motion.md`](skills/website-craft/references/motion.md) | Tested recipes: GSAP + ScrollTrigger + SplitText + Lenis setup, hero entrance, scroll reveals, pinned steps, horizontal gallery, word highlight, count-up, Motion, anime.js, Lottie |
| [`references/three.md`](skills/website-craft/references/three.md) | A three.js hero scene with pmndrs/postprocessing (bloom, grain, vignette), pointer parallax and scroll link |
| [`references/gsap/`](skills/website-craft/references/gsap) | The official GSAP skills from GreenSock (MIT) |
| [`effects/`](skills/website-craft/effects/INDEX.md) | **84 ready-made effects** from motion-anything (Apache-2.0): shader backgrounds, text effects, cursors, card hovers, magnetic buttons, plain JS/CSS |

Every page gets a hero entrance, scroll reveals, one or two big moments, hover and press states, and a
reduced-motion fallback. Shaders and 3D only where the brand fits (tech, gaming, music, creative); food, shops
and local places get real photographs. The recipes are checked: a Vite build of them runs in headless Chromium
with no console errors.

---

## 🔎 Runs, research and follow-ups

Not every task is code. A normal run answers questions and delivers things:

- **Web access** (on by default): WebSearch, WebFetch and [Scrapling](https://github.com/D4Vinci/Scrapling)
  tools with a stealth browser for pages that block bots. Local and private addresses are refused.
- **Real deliverables**: dataset links, repositories and files, not a report about them. `download_file` saves
  files into the run's folder; Panel D lists them with download links.
- **Follow-ups**: type under the answer to continue the conversation in the same folder.
- **Retry**: a failed run or task can run again, also with web access, or without the limit or budget.
- **Starting points**: "Find a dataset", "Build a feature", "Fix a bug" and more fill the form for you.

---

## 📊 The dashboard

<table>
<tr>
<td width="50%"><img src="docs/images/v1/dashboard-light.png" alt="The Detailed view in the light theme: run steps, the formation graph, and the orchestrator's side panel"/></td>
<td width="50%"><img src="docs/images/v1/simple-dark.png" alt="The Simple view in the dark theme: run steps, the agents at work and a plain story of what happens"/></td>
</tr>
<tr>
<td align="center"><b>Detailed view, light theme</b>: graph, side panel, tokens, timeline, tasks</td>
<td align="center"><b>Simple view</b>: the run steps, the agents at work and a plain story</td>
</tr>
</table>

| Part | What you see |
|---|---|
| **Top bar** | Every active run with its tokens against the budget, and **Stop** (one confirm; files stay). |
| **Approvals banner** | A command that waits for you, folded to a short outline, with **Allow** and **Deny** first. |
| **Run steps** | Plan → Approve → Build → Review → Done, with the run's status. |
| **Formation graph** | The orchestrator on top; agents spawn from it, lines draw, pulses run while they work, planned agents show as ghosts, the final answer closes the graph. Wide teams wrap into rows. |
| **Agent side panel** | The selected agent's live steps (reads, searches, commands) and its file changes with a diff preview. |
| **Tokens strip** | Tokens per agent and where the files are. |
| **Collaboration** | **Story** (plain sentences in time order) or **Lanes** (a timeline with one lane per agent). |
| **Final Answer** | A chat view: your request, the answer in Markdown, files, the plan review in coding runs, the follow-up box, and the agents' work folded below. |
| **Header** | Simple / Detailed switch, the Claude account that runs use, and the run's share of your Claude limits. |

---

## 🧱 How it works

Agent Fleet has five parts. They share **one service layer** and **one event log**.

```mermaid
flowchart LR
    subgraph User["👤 You"]
        UI["🖥️ Dashboard<br/>Next.js · React Flow<br/>localhost:3000"]
        CC["⌨️ Claude Code<br/>(interactive session)"]
    end

    subgraph ControlPlane["Control plane (Python)"]
        API["⚙️ REST API + SSE<br/>FastAPI · 127.0.0.1:8420"]
        MCP["🔌 MCP server<br/>stdio · 17 tools"]
        SVC["🧱 Services<br/>runs · agents · tasks · plans<br/>approvals · messages · queue"]
        EVT["📜 EventService<br/>ordered, idempotent"]
    end

    subgraph Execution["Execution plane"]
        RUN["🏃 Runner<br/>claims runs · runs the plan"]
        CLI["🤖 claude -p sessions<br/>one per agent"]
        RMCP["🔌 MCP server<br/>(bound to one run)"]
    end

    DB[("🗄️ SQLite<br/>WAL mode")]

    UI -- "REST + SSE" --> API
    CC -- "stdio MCP" --> MCP
    API --> SVC
    MCP --> SVC
    SVC --> EVT
    EVT --> DB
    RUN -- "claim / lease" --> DB
    RUN -- "starts, stage by stage" --> CLI
    CLI -- "stdio MCP" --> RMCP
    RMCP --> SVC
    CLI -- "stream-json events" --> RUN
    RUN --> SVC
```

**The key idea:** every state change goes through the same services and writes an ordered event in the same
transaction. The live stream reads those stored events, so the dashboard sees work from **any** process.

<details>
<summary><b>A planned coding run, step by step</b></summary>

```mermaid
sequenceDiagram
    autonumber
    participant U as You (dashboard)
    participant A as API
    participant R as Runner
    participant O as Opus (planning session)
    participant G as Agent sessions (Sonnet / Haiku)

    U->>A: POST /runs (coding_mode, folder, budget)
    R->>O: read-only session + project file list
    O->>A: define_agent × N, propose_plan(stages, review)
    A-->>U: plan_review: plan, briefs, build order
    U->>A: POST /runs/{id}/plan/approve
    loop each stage (agents of one stage in parallel)
        R->>G: claude -p with brief, tools, skills, earlier reports
        G->>A: approve_tool_use (risky command)
        A-->>U: Allow / Deny banner
        G-->>R: stream-json: tools, file changes, usage
    end
    R->>A: final answer from the reports + git status
    A-->>U: SSE: every event, in order, live
```

</details>

---

## 🪙 Tokens and Claude usage

People with a subscription do not think in tokens, so Agent Fleet shows both:

- **Claude usage**: the run's share of your 5-hour and weekly limits, in plain words ("about 3% of your 5-hour
  limit"), read from Claude Code's own rate-limit events.
- **Token budget**: required for each run in New Run. The live meter in the top bar fills up; at the budget,
  the run stops.
- **Tokens per agent**: exact counts from each session's final result.

| Run (same kind of task) | Before v1 | v1 |
|---|---|---|
| Quick coding run (word_count) | 444k | **49k** |
| Planned coding run | 241k | **88k** |
| Quality test, 13 hidden tests, all passed | 605k (old prompts) | **75k** quick · 226k planned |

---

## 🤖 The agent team

Agent definitions live in [`.claude/agents/`](.claude/agents). Coding roles load only in coding runs.

| Agent | Model | Role |
|---|---|---|
| 🎯 **Orchestrator** | Opus (coding) · Sonnet | Plans, splits, delegates, writes briefs and the final answer |
| 🔎 **Researcher** | Haiku | Finds sources and real resources; checks every link |
| 📊 **Analyst** | Haiku | Extracts data, patterns and contradictions |
| 🛠️ **Executor** | Sonnet | Builds deliverables in research runs |
| ✅ **Reviewer** | Sonnet | Checks results and returns a verdict |
| 🎨 **Designer** | Sonnet | Coding runs: design and front-end structure |
| ⚙️ **Coder** | Sonnet | Coding runs: owns its files, follows the shared coding rules |
| 🧪 **Tester** | Haiku | Coding runs: writes and runs the tests |
| 🔍 **Code-reviewer** | Sonnet | Coding runs: reviews the diff, `Verdict: fix` starts one fix round |
| 🧾 **ChatGPT-reviewer** | Your choice of ChatGPT model | Coding runs: blind review of the task and the diff through Codex |
| 🧩 **Custom** | Sonnet / Haiku | Coding runs: any role the plan needs; save good ones for later runs |

Agents never use Opus. The Claude agents run inside **your own** Claude Code login and share its limits. The
ChatGPT-reviewer uses your ChatGPT plan, so its tokens do not count in the run's budget.

---

## 🔌 MCP tools

| Tool | Purpose |
|---|---|
| `create_run` · `complete_run` · `fail_run` | Start and finish a run |
| `register_agent` · `update_agent_status` | Add agents and move them through their states |
| `create_task` · `update_task_status` · `submit_task_result` | Delegated work and its results |
| `send_agent_message` · `append_run_event` | Messages between agents and observations |
| `get_run_snapshot` · `get_agent_details` | Read the state of a run or an agent |
| `query_code_graph` | Optional: ask a local Graphify code graph |
| `define_agent` · `remove_agent` · `propose_plan` | Coding runs: the planner's agents, briefs and build order |
| `approve_tool_use` | Coding runs: allow, ask you, or deny a command |

Each run phase sees only the tools it needs (tool profiles), which keeps prompts small. A server that the runner
starts is bound to one run and cannot start new runs. Details: [docs/MCP_INTEGRATION.md](docs/MCP_INTEGRATION.md).

To use Agent Fleet from Claude Code in any project:

```powershell
claude mcp add agent-fleet --scope user -- uv run --quiet --directory C:/path/to/agent-fleet/apps/backend agent-fleet-mcp
```

### Second opinion from ChatGPT

A second MCP server, `second-opinion`, asks a ChatGPT model through **your own Codex login** (a ChatGPT plan with
Codex; no API key). The model gets only the text that you send: it runs read-only, in an empty folder, with its
command tools off.

| Tool | Purpose |
|---|---|
| `second_opinion_status` | Is Codex ready, and which models does your account have |
| `ask_second_opinion` | One question with its context |
| `review_changes` | Blind code review: the task and the Git diff, not the agents' reports |

Setup: install the Codex app (or CLI) and sign in with ChatGPT. Agent Fleet finds it. For every project:

```powershell
claude mcp add second-opinion --scope user -- uv run --quiet --directory C:/path/to/agent-fleet/apps/backend agent-fleet-second-opinion
```

Planned coding runs get this blind review by default when Codex is signed in. You pick the ChatGPT model, or skip
the review, when you approve the plan. It runs beside the `code-reviewer`; both can start the one fix round. The
task and the diff then go to OpenAI. To turn it off for all runs: `AGENT_FLEET_SECOND_OPINION=false`.

---

## 🌐 REST API and live stream

All endpoints live under `/api/v1` (interactive docs at http://127.0.0.1:8420/docs).

| Area | Endpoints |
|---|---|
| System | `GET /health` · `/config` · `/system/status` · `/system/providers` · `/runner/status` · `/overview` |
| Runs | `POST /runs` · `GET /runs` · `GET /runs/{id}` · `/snapshot` · `POST /cancel` · `/retry` · `/continue` · `GET /thread` |
| Files | `GET /runs/{id}/files` · `/files/content` · `/location` · `POST /open-folder` |
| Coding | `GET /runs/{id}/plan` · `POST /plan/approve` · `/plan/revise` · `/plan/copy-briefs` · `/agents/{name}/save` |
| Approvals | `GET /approvals/pending` · `POST /approvals/{id}/approve` · `/deny` · `GET /runs/{id}/approvals` |
| Folders | `POST /workspace/check` · `/workspace/git-init` · `GET /workspace/recent` |
| Activity | `GET /runs/{id}/events` · `/events/stream` (SSE) · `/agents` · `/tasks` · `/messages` |

The SSE stream sends `id: <sequence>` plus `data: <event JSON>`, resumes with `Last-Event-ID` or `?after=`
without gaps or duplicates, and ends with `event: end`. Contract:
[docs/TECHNICAL_SPECIFICATION.md](docs/TECHNICAL_SPECIFICATION.md).

---

## 🔒 Security model

Agent Fleet is a **local, single-user** tool.

- **Local only.** The API binds to `127.0.0.1` and rejects non-local `Host` headers (DNS rebinding).
- **No permission bypass.** Never `--dangerously-skip-permissions` or `bypassPermissions`.
- **Every command is checked.** In coding runs each shell command is allowed, sent to you, or denied
  ([`runner/commands.py`](apps/backend/agent_fleet/runner/commands.py)). Git changes and deletes need your
  approval; `git push` is always denied; an unanswered approval is denied after one hour.
- **Confined runs.** Folder checks refuse system folders; symlinks and `..` cannot escape. Runs ignore the
  project's own `.mcp.json` and settings, and the run's MCP server starts in Python isolated mode.
- **Safe web access.** Scraping and downloads refuse local and private addresses and re-check every redirect.
- **Your subscription, not API billing.** The runner removes `ANTHROPIC_API_KEY` from Claude Code's
  environment. Agent Fleet reads only your sign-in status, never your credentials.
- **You decide what goes to OpenAI.** Only the second opinion sends your task and diff there. The plan screen says so
  before you approve. Files that look like secrets are left out of the diff.
- **Nothing hidden stored.** Thinking blocks are never stored; secrets are redacted from payloads and logs.

Coding runs build and test with your rights, so only use folders you trust. Full model:
[docs/SECURITY.md](docs/SECURITY.md).

---

## 🔧 Configuration

All settings are environment variables with the `AGENT_FLEET_` prefix, read from `.env`.

| Variable | Default | Purpose |
|---|---|---|
| `AGENT_FLEET_LOCAL_CODING` | `false` | Turn on coding mode |
| `AGENT_FLEET_DEFAULT_ORCHESTRATOR_MODEL` | `sonnet` | Orchestrator model (`opus` is best for planning) |
| `AGENT_FLEET_ALLOWED_SKILLS` | *(empty)* | Extra skills from `~/.claude/skills` the planner may give to agents (`website-craft` is always allowed) |
| `AGENT_FLEET_SKILL_MAX_MB` | `20` | Size limit of one copied skill |
| `AGENT_FLEET_APPROVAL_TIMEOUT_SECONDS` | `3600` | An unanswered approval is denied after this time |
| `AGENT_FLEET_MAX_CONCURRENT_AGENTS` | `6` | Agents that work at the same time |
| `AGENT_FLEET_RUN_TIMEOUT_SECONDS` | `10800` | Hard limit per run (waiting for you is not counted) |
| `AGENT_FLEET_ALLOW_WEB_TOOLS` | `true` | Default web access for runs |
| `AGENT_FLEET_DEFAULT_PERMISSION_POLICY` | `workspace_edit` | `workspace_edit` or `read_only` for normal runs |
| `AGENT_FLEET_ALLOWED_WORKSPACE_ROOTS` | *(empty)* | Folders normal runs may use (`;`-separated) |
| `AGENT_FLEET_DOWNLOAD_MAX_MB` | `1024` | Size limit of `download_file` |
| `AGENT_FLEET_CLAUDE_PATH` | *(auto)* | Path to the `claude` executable |
| `AGENT_FLEET_SECOND_OPINION` | `true` | Planned coding runs also get a blind review by a ChatGPT model (you pick it with the plan) |
| `AGENT_FLEET_SECOND_OPINION_MODEL` | *(newest "sol" model)* | Suggested ChatGPT model for second opinions |
| `AGENT_FLEET_SECOND_OPINION_EFFORT` | `medium` | `low` to `ultra`; higher uses more of your plan |
| `AGENT_FLEET_CODEX_PATH` | *(auto)* | Path to the `codex` executable |

The full list is in [`.env.example`](.env.example) and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

---

## 📁 Project structure

```text
agent-fleet/
├── apps/
│   ├── backend/                    Python control plane (uv project)
│   │   ├── agent_fleet/
│   │   │   ├── api/                REST routes, SSE, coding and approval routes
│   │   │   ├── core/               settings, enums, state machine, redaction
│   │   │   ├── models/ schemas/    SQLAlchemy tables and API schemas
│   │   │   ├── services/           runs, agents, tasks, plans, approvals, skills, folders
│   │   │   ├── mcp/                stdio MCP server (17 tools, tool profiles)
│   │   │   ├── runner/             worker, pipeline, prompts, website rules, command rules, event mapper
│   │   │   ├── scraping/           Scrapling MCP server with the address guard, download tool
│   │   │   ├── providers/          Claude Code and Codex detection, Claude Code runtime
│   │   │   └── second_opinion/     blind review and its MCP server
│   │   ├── migrations/             Alembic (0001-0006)
│   │   └── tests/                  pytest + a fake Claude Code CLI
│   └── web/                        Next.js dashboard
│       ├── app/                    routes, icons, layout (top bar, approvals banner)
│       ├── features/               formation, network, report, runs, approvals, usage...
│       └── lib/ hooks/ tests/ e2e/ API client, graph and formation logic, Vitest, Playwright
├── skills/website-craft/           the website design pack
├── .claude/agents/                 agent definitions (research and coding roles)
├── docs/                           guides, plans, brand kit, design boards
└── scripts/                        setup, dev and test scripts
```

---

## 🧪 Quality and testing

```powershell
powershell -ExecutionPolicy Bypass -File scripts\test.ps1
```

| Check | Tool | Result |
|---|---|---|
| Backend lint and format | ruff | ✅ clean |
| Backend types | mypy | ✅ clean (88 files) |
| Backend tests | pytest | ✅ 242 passed, 1 opt-in skipped |
| Dashboard lint and types | ESLint, TypeScript | ✅ clean |
| Dashboard tests | Vitest + Testing Library | ✅ 104 passed |
| Browser tests | Playwright (Chromium) | ✅ 4 passed |
| Production build | `next build` | ✅ succeeds |

**No test calls a real model.** A fake Claude Code executable writes realistic `stream-json`, and a fake Codex answers the reviews: full runs, the
plan → approve → pipeline flow, a fix round, a failed agent, approvals, budgets, crashes and hangs. The
end-to-end test talks to the **real MCP server** over stdio.

**Checked with real Claude Code** on Windows with a Claude Pro login: research runs with web access and
downloads, follow-ups, quick and planned coding runs, a quality test with 13 hidden tests (all passed), the Stop
button and the token budget, and a pipeline run (`88k` tokens, 11 tests pass).

---

## 🏷️ Versions

```mermaid
timeline
    title Agent Fleet
    section v0 · watch the team
        v0.1.0 : Prototype : one MCP server, runs and events in SQLite
        v0.2.0 : Local MVP : runner for Claude Code, REST + SSE, dashboard, 4 subagents
        v0.3.0 : Real work : web access, retry, Story view, Final Report
    section v1 · the team writes code
        v1.0.0 : Coding agents : plan review, approvals, pipeline, token budget, Stop, formation UI, website pack
        v1.1.0 : Second opinion : blind ChatGPT review through Codex, model choice in the plan, MCP server
    section v2 · all your AI plans
        v2.0.0 : Workspace : Claude, ChatGPT, Antigravity, DeepSeek, chats, projects, usage, new dashboard
```

<details open>
<summary><b>v2.0.0: all your AI plans in one workspace</b></summary>

- **Accounts**: Claude (more than one), ChatGPT, Antigravity and DeepSeek Harness, each with its own sign-in and limits.
- **Chats, projects, workflows, schedules, usage, Now**: the features of OpenFactory in the browser.
- **Team runs with mixed accounts**, and a question to you when an account has no room left.
- **New dashboard** with a finder and keyboard shortcuts.

Tried with real accounts: one task on all four tools, a chat that moved from Claude to ChatGPT, a workflow, and a team run
in which four companies' models worked together. Not yet tried with a real account: two Claude sign-ins at the same time,
and a real limit in the middle of a run (both are covered by tests with stand-in tools).

</details>

<details>
<summary><b>v1.1.0: a second opinion from ChatGPT</b></summary>

- **Blind review in planned runs**: a ChatGPT model reads the task and the diff beside the Claude code-reviewer. On by
  default, with a model choice and a way to skip it on the plan screen.
- **MCP server `second-opinion`**: three tools to check the login, ask a question, or review a Git diff.
- **Providers page**: shows if Codex is found and signed in.
- **Research notes**: what people on Reddit ask for and what about 25 papers say, in
  [`docs/research`](docs/research/2026-12-18-findings.md).

The review is tested with a fake Codex, and the MCP server also with a real login. A full planned run with the real
ChatGPT review is still on the to-do list.

</details>

<details>
<summary><b>v1.0.0: coding agents, lean runs, a new face</b></summary>

- **Local coding mode**: Opus plans and writes exact briefs; you review the plan; Sonnet and Haiku agents build
  on a Git branch; every shell command is checked; risky ones wait for your approval in the dashboard.
- **Code runs the plan**: one short Claude Code session per agent, in stages, parallel where possible; the
  backend writes the final answer; agents never commit.
- **Fewer tokens**: tool profiles per phase, lean scraping tools, quick runs, short exact briefs, a Haiku
  tester, the project file list for the planner. Planned runs use about a third of the tokens of before.
- **Control**: Stop button on every page, a token budget per run, a live token meter, tokens per agent.
- **Quality**: shared coding rules, acceptance checks in every brief, plan questions and assumptions, an
  optional code-reviewer with one fix round.
- **Websites**: the `website-craft` design pack with the motion system and 84 effects; Opus writes the art
  direction.
- **New dashboard**: the Formation logo, a live formation graph with spawn motion, agent side panel with file
  diffs, run steps, Simple and Detailed views, dark and light themes.
- **Research runs**: web access and Scrapling by default, real deliverables, downloads, follow-ups, retries,
  starting points and Claude usage in plain words.

</details>

<details>
<summary><b>v0.x: the start</b></summary>

The first versions made a team of Claude Code agents **visible**: a local control plane with an ordered event
log, a REST API with a live stream, an MCP server for Claude Code, a runner that starts `claude -p` and maps its
stream, and a dashboard with the agent network, a timeline, tasks and the final report. Agents could read and
research; they did not change your projects.

</details>

---

## 📍 Roadmap

- [x] Control plane, event log, REST API and live stream
- [x] MCP server and runner for the official Claude Code CLI
- [x] Dashboard with network, timeline, tasks and final answer
- [x] Web access, downloads, follow-ups, retries
- [x] Local coding mode with plan review and command approvals
- [x] Code runs the plan; Stop; token budget; tokens per agent
- [x] Website design pack (`website-craft`)
- [x] Second opinion from a ChatGPT model through Codex
- [ ] Compare Agent Fleet with a plain Claude Code session on the same tasks
- [ ] `fleet-web`: one research tool (Scrapling + Agent Reach + a cache) that returns short summaries
- [ ] QA by script for websites: screenshots and console errors, one short bug list, at most one fix round
- [ ] Opus writes a new brief when an agent fails
- [ ] Bring-your-own-key Anthropic API provider
- [ ] Multi-user authentication and a PostgreSQL profile

---

## 📚 Documentation

| Guide | Contents |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Control, execution and observability planes; event pipeline |
| [Design](docs/DESIGN.md) · [Brand](docs/brand/README.md) | Dashboard design system; logo and its rules |
| [Technical specification](docs/TECHNICAL_SPECIFICATION.md) | API, SSE, MCP tools, state machines, events |
| [Database](docs/DATABASE.md) | Tables, migrations, SQLite concurrency |
| [MCP integration](docs/MCP_INTEGRATION.md) | Connecting Claude Code, hooks, troubleshooting |
| [Execution engine](docs/EXECUTION_ENGINE.md) | Runner, CLI arguments, stream mapping, permissions |
| [Security](docs/SECURITY.md) | Threat model and controls, coding mode in section 3.13 |
| [Development](docs/DEVELOPMENT.md) | Setup, commands, environment |
| Plans | [Local coding mode](docs/plans/2026-12-16-local-coding-mode.md) · [Token diet](docs/plans/2026-12-16-token-diet.md) · [Lean swarm](docs/plans/2026-12-17-lean-swarm.md) |
| [Third-party sources](docs/THIRD_PARTY.md) | Every copied file and idea, with its license |

<details>
<summary><b>🩺 Troubleshooting</b></summary>

| Symptom | Fix |
|---|---|
| "Claude Code was not found" | Install Claude Code, or set `AGENT_FLEET_CLAUDE_PATH` in `.env` |
| "Claude Code is not signed in" | Run `claude auth login` |
| A run stays **queued** | Start everything with `pnpm dev` and check the Providers page |
| "Claude Code is not ready" on a new run | An old runner is still alive: stop all `pnpm dev` windows, then start one |
| A coding run waits | Look for the orange banner and click **Allow** or **Deny** |
| The run stopped at its budget | Retry with **Retry without the limit or budget**, or set a larger budget |
| `pnpm setup` does something else | Use `scripts\setup.ps1` (pnpm has its own `setup`) |

</details>

---

## 📄 License and acknowledgements

Agent Fleet is released under the [MIT License](LICENSE).

Built with [Claude Code](https://code.claude.com), the [Model Context Protocol](https://modelcontextprotocol.io)
Python SDK, [FastAPI](https://fastapi.tiangolo.com), [SQLAlchemy](https://www.sqlalchemy.org),
[Next.js](https://nextjs.org), [React Flow](https://reactflow.dev), [TanStack Query](https://tanstack.com/query),
[Tailwind CSS](https://tailwindcss.com) and [Lucide](https://lucide.dev). Web scraping by
[Scrapling](https://github.com/D4Vinci/Scrapling). The website pack includes effects from
[motion-anything](https://github.com/nexu-io/motion-anything) (Apache-2.0) and the official
[GSAP skills](https://github.com/greensock/gsap-skills) (MIT), and uses ideas from
[taste-skill](https://github.com/Leonxlnx/taste-skill). Details in [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).

> Agent Fleet is an independent project. It is not affiliated with or endorsed by Anthropic or OpenAI. It
> uses your own Claude Code and Codex installations and logins, through their documented interfaces.

<div align="center">
<br/>
<sub>Made by <a href="https://github.com/mayankmalik263">@mayankmalik263</a> · If Agent Fleet helps you, give it a ⭐</sub>
</div>
