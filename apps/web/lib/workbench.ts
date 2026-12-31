// Accounts, chats, usage, schedules and projects: types and API calls.
// Source of truth: apps/backend/agent_fleet/api/routes_workbench.py and schemas/workbench.py.
import { apiFetch } from "./api";
import { formatCount, toMs } from "./format";

export type EngineId = "claude" | "codex" | "antigravity" | "deepseek";
export type ChatMode = "read" | "edit" | "auto";
export type RoleId = "planner" | "builder" | "tester" | "reviewer" | "researcher" | "helper";

export interface LimitWindow {
  key: string;
  label: string;
  used_pct: number;
  minutes: number | null;
  resets_at: string | null;
  /** false: a limit of one model only. */
  main: boolean;
  /** When the limit is reached at the present speed. null: it lasts until the reset. */
  runs_out_at: string | null;
  stale?: boolean;
}

export interface AccountRead {
  id: string;
  engine: EngineId;
  engine_name: string;
  brand: string;
  label: string;
  usual: boolean;
  options: Record<string, unknown>;
  enabled: boolean;
  status: "checking" | "not_installed" | "problem" | "signed_out" | "full" | "ready";
  problem: string | null;
  plan: string | null;
  email: string | null;
  version: string | null;
  models: { id: string; label: string }[];
  note: string;
  can_allow: boolean;
  /** It can run commands in a team run, for example the tests. */
  runs_commands: boolean;
  can_plan: boolean;
  limits_reported: boolean;
  limits_problem: string | null;
  windows: LimitWindow[];
  checked_at: string | null;
  limits_at: string | null;
  sign_in_hint: string;
  checking: boolean;
}

export interface RolePick {
  account_id: string | null;
  model: string;
  chosen?: boolean;
}

export interface FoundAccount {
  engine: EngineId;
  label: string;
  home: string | null;
  provider: string | null;
  /** DeepSeek Harness: a gateway on this computer. */
  local?: boolean;
}

export interface ToolRead {
  id: EngineId;
  name: string;
  brand: string;
  installed: boolean;
  many_accounts: boolean;
  can_plan: boolean;
  install_hint: string;
  note: string;
}

export interface AccountsRead {
  accounts: AccountRead[];
  roles: Partial<Record<RoleId, RolePick>>;
  found: FoundAccount[];
  tools: ToolRead[];
}

export interface UsageSeries {
  account_id: string;
  label: string;
  engine: EngineId;
  days: number[];
  total: number;
  /** Tokens that were read again from the cache. They are not in `total`. */
  cached: number;
  source: string;
}

export interface UsageRead {
  days: string[];
  accounts: UsageSeries[];
  total: number;
  cached: number;
  today: number;
  models: { engine: EngineId; model: string; tokens: number }[];
  projects: { project: string; tokens: number }[];
  runs: { count: number; agents: number; tokens: number };
  /** false: the history is read for the first time now. */
  ready: boolean;
}

export interface NowItem {
  kind: "chat" | "run" | "session";
  id: string;
  engine: EngineId;
  account: string;
  title: string;
  project: string | null;
  folder: string | null;
  status: "working" | "waiting" | "open";
  since: string | null;
  agents?: string[];
}

export interface NowRead {
  at_work: number;
  items: NowItem[];
  for_you: { kind: "chat" | "run"; id: string; title: string; why: string }[];
}

export type TurnStatus = "queued" | "running" | "done" | "failed" | "stopped" | "limit";

export interface ChatItem {
  kind: "text" | "tool";
  text?: string;
  tool?: string;
  detail?: string;
  status?: string;
  path?: string;
  writing?: boolean;
}

export interface ChatTurn {
  id: string;
  position: number;
  status: TurnStatus;
  message: string;
  account_id: string | null;
  account_label: string;
  engine: EngineId;
  model: string;
  mode: ChatMode;
  /** The account did not know the chat, so it got the earlier messages. */
  handed_over: boolean;
  items_json: ChatItem[];
  denied_json: { tool: string; detail: string; rule: string | null }[];
  answer: string | null;
  error: string | null;
  input_tokens: number;
  output_tokens: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface ChatRow {
  id: string;
  title: string;
  folder: string | null;
  account_id: string | null;
  model: string;
  mode: ChatMode;
  updated_at: string;
  status: TurnStatus | "empty";
  engine: EngineId | "";
  account_label: string;
  waiting: number;
  for_you: boolean;
}

export interface ChatRead extends ChatRow {
  archived: boolean;
  turns: ChatTurn[];
}

export interface ScheduleRead {
  id: string;
  name: string;
  folder: string | null;
  message: string;
  account_id: string;
  model: string;
  mode: ChatMode;
  every_minutes: number;
  enabled: boolean;
  next_at: string;
  last_at: string | null;
  last_chat_id: string | null;
}

export interface ProjectRow {
  folder: string;
  name: string;
  chats: number;
  runs: number;
  last_at: string | null;
}

export interface WorkflowRead {
  factory: string;
  id: string;
  name: string;
  does: string;
  starts: string;
  done: string;
  every: string | null;
  steps: { title: string; by: string | null; asks: string | null }[];
}

export interface TeamRead {
  own: boolean;
  roles: { factory: string; id: string; name: string; does: string; never: string; edits: boolean }[];
  workflows: WorkflowRead[];
}

export interface ProjectDetail extends ProjectRow {
  check: {
    rows: { id: string; station: string; title: string; state: "pass" | "fail" | "ask" | string; evidence: { what: string; file: string | null; line: number | null }[] }[];
    met: number;
    total: number;
    findings: { level: string | null; text: string; file: string | null }[];
    stacks: string[];
    start: unknown;
  };
  pace: { days?: number[]; now?: { shipped: number; repairs: number }; before?: { shipped: number; repairs: number }; last?: string | null };
  team: TeamRead;
}

const v1 = "/api/v1";
const post = <T>(path: string, body: unknown = {}) => apiFetch<T>(`${v1}${path}`, { method: "POST", body: JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) => apiFetch<T>(`${v1}${path}`, { method: "PATCH", body: JSON.stringify(body) });
const id = encodeURIComponent;

export interface AccountChoice {
  account_id: string;
  model: string;
}

export const wb = {
  accounts: () => apiFetch<AccountsRead>(`${v1}/accounts`),
  seed: () => post<AccountsRead>("/accounts/seed"),
  addAccount: (body: { engine: EngineId; label: string; home?: string | null; provider?: string | null }) => post<AccountRead>("/accounts", body),
  updateAccount: (account: string, body: { label?: string; enabled?: boolean }) => patch<AccountRead>(`/accounts/${id(account)}`, body),
  orderAccounts: (ids: string[]) => post<AccountsRead>("/accounts/order", { ids }),
  removeAccount: (account: string) => post<AccountsRead>(`/accounts/${id(account)}/remove`),
  checkAccount: (account: string) => post<AccountRead>(`/accounts/${id(account)}/check`),
  signIn: (account: string) => post<{ opened: boolean; command: string }>(`/accounts/${id(account)}/sign-in`),
  setRoles: (roles: Partial<Record<RoleId, AccountChoice | null>>) => post<AccountsRead["roles"]>("/roles", { roles }),
  usage: (days: number) => apiFetch<UsageRead>(`${v1}/usage`, { query: { days } }),
  now: () => apiFetch<NowRead>(`${v1}/now`),

  chats: (archived = false) => apiFetch<ChatRow[]>(`${v1}/chats`, { query: { archived: archived || undefined } }),
  chat: (chat: string) => apiFetch<ChatRead>(`${v1}/chats/${id(chat)}`),
  createChat: (body: AccountChoice & { message: string; folder: string | null; mode: ChatMode }) => post<ChatRead>("/chats", body),
  updateChat: (chat: string, body: { title?: string; archived?: boolean; seen?: boolean }) => patch<ChatRead>(`/chats/${id(chat)}`, body),
  send: (chat: string, body: AccountChoice & { message: string; mode: ChatMode }) => post<ChatTurn>(`/chats/${id(chat)}/messages`, body),
  takeBack: (chat: string, turn: string) => post<ChatRead>(`/chats/${id(chat)}/messages/${id(turn)}/take-back`),
  goOn: (chat: string, turn: string, body: AccountChoice) => post<ChatTurn>(`/chats/${id(chat)}/messages/${id(turn)}/go-on`, body),
  allow: (chat: string, turn: string, rule: string) => post<ChatTurn>(`/chats/${id(chat)}/messages/${id(turn)}/allow`, { rule }),
  stopChat: (chat: string) => post<{ stopping: boolean }>(`/chats/${id(chat)}/stop`),

  schedules: () => apiFetch<ScheduleRead[]>(`${v1}/schedules`),
  addSchedule: (body: AccountChoice & { name: string; message: string; every_minutes: number; folder: string | null; mode: ChatMode }) =>
    post<ScheduleRead>("/schedules", body),
  updateSchedule: (schedule: string, enabled: boolean) => patch<ScheduleRead>(`/schedules/${id(schedule)}`, { enabled }),
  startSchedule: (schedule: string) => post<ChatRead>(`/schedules/${id(schedule)}/start`),
  removeSchedule: (schedule: string) => post<ScheduleRead[]>(`/schedules/${id(schedule)}/remove`),

  projects: () => apiFetch<ProjectRow[]>(`${v1}/projects`),
  addProject: (folder: string) => post<{ folder: string }>("/projects", { folder }),
  hideProject: (folder: string) => post<ProjectRow[]>("/projects/hide", { folder }),
  project: (folder: string, refresh = false) => apiFetch<ProjectDetail>(`${v1}/projects/detail`, { query: { folder, refresh: refresh || undefined } }),
  setupProject: (folder: string, write: boolean) => post<{ written: boolean; text: string }>("/projects/setup", { folder, write }),
  startWorkflow: (body: AccountChoice & { folder: string; factory: string; workflow: string; subject: string; mode: ChatMode }) =>
    post<ChatRead>("/workflows/start", body),
};

/** The colour of each tool. The mark and the name always stand beside it. */
export const ENGINE_COLOR: Record<string, string> = {
  claude: "var(--af-claude)",
  codex: "var(--af-codex)",
  antigravity: "var(--af-antigravity)",
  deepseek: "var(--af-deepseek)",
};
export const engineColor = (engine: string) => ENGINE_COLOR[engine] ?? "var(--af-text-3)";

export const MODES: { value: ChatMode; label: string; text: string }[] = [
  { value: "read", label: "Only read", text: "It reads and answers. It changes no file." },
  { value: "edit", label: "Change files", text: "It changes files in the folder. Risky commands are refused." },
  { value: "auto", label: "Work on its own", text: "The tool itself decides which commands are safe to run." },
];

export const ROLES: { id: RoleId; label: string; text: string }[] = [
  { id: "planner", label: "Plan", text: "Reads the project and writes the plan of a team run. Claude only." },
  { id: "builder", label: "Build", text: "Writes the code of the plan." },
  { id: "tester", label: "Test", text: "Writes and runs the tests." },
  { id: "reviewer", label: "Review", text: "Checks the finished work with fresh eyes." },
  { id: "researcher", label: "Research", text: "Looks things up and compares them." },
  { id: "helper", label: "Small tasks", text: "Short, simple jobs." },
];

/** The fullest limit that counts for the whole account (what stops it first). null: not known. */
export function fullest(account: AccountRead): LimitWindow | null {
  const main = account.windows.filter((w) => w.main);
  return main.length ? main.reduce((a, b) => (b.used_pct > a.used_pct ? b : a)) : null;
}

/** The limit for the sidebar: the week when there is one. */
export function weekOf(account: AccountRead): LimitWindow | null {
  return account.windows.find((w) => w.main && w.key === "seven_day") ?? fullest(account);
}

/** The week before the five hours, in every place. */
export const longFirst = (windows: LimitWindow[]) => [...windows].sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0));

export const isUsable = (account: AccountRead) => account.enabled && (account.status === "ready" || account.status === "checking");

export const STATUS_TEXT: Record<AccountRead["status"], string> = {
  checking: "Checking…",
  not_installed: "Not installed",
  problem: "Needs a look",
  signed_out: "Signed out",
  full: "No room left",
  ready: "Ready",
};

function span(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "less than 1 min";
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

/** "in 3 days", "in 2 h". null when there is no time or it is over. */
export function until(iso: string | null | undefined, now: number): string | null {
  const at = toMs(iso);
  return at === null || at <= now ? null : `in ${span(at - now)}`;
}

/** "4 min ago", "just now". */
export function ago(iso: string | null | undefined, now: number): string {
  const at = toMs(iso);
  if (at === null) return "";
  return now - at < 60_000 ? "just now" : `${span(now - at)} ago`;
}

export const tokens = (value: number) => formatCount(value);

/** The last part of a folder path. */
export function folderName(folder: string | null | undefined): string {
  return folder ? (folder.split(/[\\/]/).filter(Boolean).pop() ?? folder) : "";
}

export function everyText(minutes: number): string {
  if (minutes % 10_080 === 0) return minutes === 10_080 ? "Every week" : `Every ${minutes / 10_080} weeks`;
  if (minutes % 1_440 === 0) return minutes === 1_440 ? "Every day" : `Every ${minutes / 1_440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "Every hour" : `Every ${minutes / 60} hours`;
  return `Every ${minutes} minutes`;
}
