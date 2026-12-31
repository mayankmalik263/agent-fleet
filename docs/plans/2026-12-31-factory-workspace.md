# Plan: one workspace for all accounts (OpenFactory features in Agent Fleet)

Date: 2026-12-31. Branch: `feat/factory-workspace`. Target version: 2.0.0.

## 1. Goal

Agent Fleet connects all AI plans of the user in one workspace: two Claude accounts, ChatGPT (Codex),
Antigravity, and free models through DeepSeek Harness. It gets the features and the layout of OpenFactory
(MIT, https://github.com/AgentlyLabs/OpenFactory), drawn in the style of the Agently website.

## 2. The user's decisions

| Question | Answer |
|---|---|
| UI | OpenFactory's layout and account cards, in the Agently website style: Inter, dark grey cards, round buttons, pink accent |
| An account reaches its limit | Ask first. The job pauses, shows the accounts with room, and goes on after one click |
| DeepSeek | Through the installed DeepSeek Harness, with its free models from OpenRouter |
| Who does what | The user chooses per role. Default: Claude plans and builds, ChatGPT reviews, Antigravity and DeepSeek help |

## 3. How each account connects

Agent Fleet uses only the official command of each tool. It never reads a sign-in file.

| Account | Command | Second account | Limits | Tokens |
|---|---|---|---|---|
| Claude | `claude -p` | own folder in `CLAUDE_CONFIG_DIR` | `claude -p /usage` (no tokens) | counts in its session records |
| ChatGPT | `codex exec --json` | own folder in `CODEX_HOME` | `codex app-server` | counts in its session records |
| Antigravity | `agy --output-format stream-json` | not supported by the tool | `agy usage --json` | counted by Agent Fleet |
| DeepSeek Harness | `dsh headless --json` | one account per free provider | not reported by the tool | counted by Agent Fleet |

The OpenRouter preset chooses the free model itself. The answer can come from a model that is not DeepSeek.
The dashboard says this.

## 4. Parts

1. **Engines** (`agent_fleet/engines/`): one adapter per tool. Each adapter finds the tool, checks the sign-in,
   reads the limits, lists the models, and runs a session with one common event format.
2. **Accounts**: table `accounts`, found on this computer, add, rename, remove, sign in (the user signs in).
3. **Usage**: limits, run-out estimate, tokens by day, account, project and model (7 or 30 days).
4. **Chats**: a chat in any folder with any account and model, messages written ahead, hand over to another
   account, permission modes (read, edit, auto), stop.
5. **Runs with any account**: a run has an account. Quick runs work with each engine. A planned run needs Claude
   for the plan; the user can give each planned agent another account. At a limit the run asks first.
6. **Factories**: each project folder with its check (9 rows of the OpenFactory standard), pace, work, roles,
   workflows and schedules. The check and the pace come from a copy of OpenFactory in `vendor/openfactory/`.
7. **Who is doing what**: each agent that works now, in Agent Fleet and in open Claude Code or Codex sessions.
8. **New dashboard**: sidebar with chats, usage, accounts and factories; home prompt; Ctrl+K finder; shortcuts.
   The live formation graph, plan review, approvals, Stop and the token budget stay.

## 5. Rules

- Work never moves to another account without the user's click.
- A sign-in belongs to the user. Agent Fleet opens the official sign-in window and does not see the password.
- API keys are removed from the environment of each tool, so the plan is used and not paid API billing.
- An engine without Agent Fleet's approval tool works in its own sandbox: files in the project only.
- No feature shows a number that its tool did not report. "Not reported" is the honest text.

## 6. Tests

Fake command line tools for each engine, unit tests for each reader, API tests, web tests, browser tests, and one
small real prompt for each account.
