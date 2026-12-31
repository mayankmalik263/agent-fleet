// Test data for accounts, chats and the other workspace screens.
import type { AccountRead, AccountsRead, ChatRow, NowRead, UsageRead } from "@/lib/workbench";

export function makeAccount(over: Partial<AccountRead> = {}): AccountRead {
  return {
    id: "a-claude",
    engine: "claude",
    engine_name: "Claude Code",
    brand: "Claude",
    label: "Personal",
    usual: true,
    options: {},
    enabled: true,
    status: "ready",
    problem: null,
    plan: "Pro",
    email: "you@example.com",
    version: "2.0.0",
    models: [
      { id: "opus", label: "Opus" },
      { id: "sonnet", label: "Sonnet" },
    ],
    note: "",
    can_allow: true,
    runs_commands: true,
    can_plan: true,
    limits_reported: true,
    limits_problem: null,
    windows: [
      { key: "five_hour", label: "5 hours", used_pct: 20, minutes: 300, resets_at: null, main: true, runs_out_at: null },
      { key: "seven_day", label: "Week", used_pct: 71, minutes: 10_080, resets_at: null, main: true, runs_out_at: null },
    ],
    checked_at: null,
    limits_at: null,
    sign_in_hint: "",
    checking: false,
    ...over,
  };
}

export const personal = makeAccount();
export const work = makeAccount({ id: "a-work", label: "Work", usual: false, status: "full" });
export const chatgpt = makeAccount({ id: "a-codex", engine: "codex", engine_name: "Codex", brand: "ChatGPT", label: "ChatGPT", can_plan: false, models: [{ id: "gpt-x", label: "GPT-X" }] });
export const antigravity = makeAccount({
  id: "a-agy",
  engine: "antigravity",
  engine_name: "Antigravity",
  brand: "Antigravity",
  label: "Antigravity",
  can_plan: false,
  runs_commands: false,
  models: [],
});

export const makeAccounts = (accounts: AccountRead[] = [personal, work, chatgpt, antigravity]): AccountsRead => ({ accounts, roles: {}, found: [], tools: [] });

export const makeUsage = (): UsageRead => ({ days: [], accounts: [], total: 0, cached: 0, today: 0, models: [], projects: [], runs: { count: 0, agents: 0, tokens: 0 }, ready: true });

export const makeNow = (over: Partial<NowRead> = {}): NowRead => ({ at_work: 0, items: [], for_you: [], ...over });

export const makeChat = (over: Partial<ChatRow> = {}): ChatRow => ({
  id: "c-1",
  title: "Fix the header",
  folder: "D:\\code\\shop",
  account_id: "a-claude",
  model: "",
  mode: "edit",
  updated_at: "2026-12-31T10:00:00Z",
  status: "done",
  engine: "claude",
  account_label: "Personal",
  waiting: 0,
  for_you: false,
  ...over,
});

/** The answers that every page asks for (sidebar and top bar). */
export const workbenchRoutes = (accounts = makeAccounts()): Record<string, unknown> => ({
  "GET /api/v1/accounts": accounts,
  "POST /api/v1/accounts/seed": accounts,
  "GET /api/v1/usage": makeUsage(),
  "GET /api/v1/now": makeNow(),
  "GET /api/v1/chats": [],
  "GET /api/v1/projects": [],
  "GET /api/v1/schedules": [],
});
