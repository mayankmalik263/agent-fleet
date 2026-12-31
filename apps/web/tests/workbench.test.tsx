// Accounts, chats and the home page: what the user sees and what goes to the API.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { firstAccount } from "@/components/workbench/AccountPicker";
import { AccountsView } from "@/features/accounts/AccountsView";
import { AccountQuestion } from "@/features/approvals/AccountQuestion";
import { groupItems, shortPath } from "@/features/chats/ChatView";
import { HomeView } from "@/features/home/HomeView";
import type { ApprovalRead } from "@/lib/types";
import { everyText, fullest, isUsable, longFirst, until, weekOf } from "@/lib/workbench";
import { mockFetch, renderWithClient } from "./helpers";
import { navigation } from "./navigation";
import { antigravity, chatgpt, makeAccount, makeAccounts, makeChat, personal, work, workbenchRoutes } from "./workbench.fixtures";

const sent = (mock: ReturnType<typeof mockFetch>, path: string) => {
  const call = mock.mock.calls.find(([u, i]) => i?.method === "POST" && String(u).endsWith(path));
  return call ? JSON.parse(String(call[1]?.body)) : null;
};

beforeEach(() => {
  localStorage.clear();
  navigation.push.mockClear();
});

describe("limits and times", () => {
  it("finds the limit that stops an account first", () => {
    expect(fullest(personal)?.key).toBe("seven_day");
    expect(weekOf(makeAccount({ windows: [personal.windows[0]] }))?.key).toBe("five_hour");
    expect(fullest(makeAccount({ windows: [{ ...personal.windows[0], main: false }] }))).toBeNull();
    expect(longFirst(personal.windows).map((w) => w.key)).toEqual(["seven_day", "five_hour"]);
  });

  it("starts with an account that can work", () => {
    expect(isUsable(work)).toBe(false);
    expect(firstAccount([work, chatgpt])?.id).toBe("a-codex");
  });

  it("says times in plain words", () => {
    expect(until("2027-01-01T02:00:00Z", Date.parse("2027-01-01T00:00:00Z"))).toBe("in 2 h");
    expect(until("2027-01-01T00:00:00Z", Date.parse("2027-01-01T00:00:00Z"))).toBeNull();
    expect([60, 1_440, 10_080, 30].map(everyText)).toEqual(["Every hour", "Every day", "Every week", "Every 30 minutes"]);
  });
});

describe("chat steps", () => {
  it("groups tool steps between texts", () => {
    const parts = groupItems([{ kind: "text", text: "a" }, { kind: "tool", tool: "Read" }, { kind: "tool", tool: "Edit" }, { kind: "text", text: "b" }]);
    expect(parts.map((p) => (p.kind === "steps" ? p.items.length : p.text))).toEqual(["a", 2, "b"]);
  });

  it("shows paths below the folder of the chat", () => {
    expect(shortPath("D:\\code\\Shop\\src\\a.ts", "D:/code/shop")).toBe("src\\a.ts");
    expect(shortPath("D:\\code\\shopping\\a.ts", "D:\\code\\shop")).toBe("D:\\code\\shopping\\a.ts");
  });
});

describe("home page", () => {
  it("starts a chat with the first account that can work", async () => {
    const user = userEvent.setup();
    const mock = mockFetch({
      ...workbenchRoutes(makeAccounts([work, chatgpt])),
      "POST /api/v1/chats": { ...makeChat({ id: "c-9" }), archived: false, turns: [] },
    });
    renderWithClient(<HomeView />);
    await screen.findByRole("button", { name: /Account: ChatGPT/ });
    await user.type(screen.getByLabelText("Your message"), "Say hello");
    await user.click(screen.getByRole("button", { name: "Start the chat" }));
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/chats?chat=c-9"));
    expect(sent(mock, "/chats")).toEqual({ account_id: "a-codex", model: "", message: "Say hello", folder: null, mode: "edit" });
  });

  it("sends the user to Accounts when none is connected", async () => {
    mockFetch(workbenchRoutes(makeAccounts([])));
    renderWithClient(<HomeView />);
    expect(await screen.findByRole("link", { name: "Connect one" })).toHaveAttribute("href", "/accounts");
  });
});

describe("accounts page", () => {
  it("shows two Claude accounts as two sign-ins", async () => {
    mockFetch(workbenchRoutes());
    renderWithClient(<AccountsView />);
    const cards = await screen.findAllByTestId("account-card");
    expect(cards).toHaveLength(4);
    expect(within(cards[0]).getByRole("heading", { name: "Personal" })).toBeInTheDocument();
    expect(within(cards[1]).getByRole("heading", { name: "Work" })).toBeInTheDocument();
    expect(within(cards[1]).getByText("No room left")).toBeInTheDocument();
    expect(screen.getByText("4 connected")).toBeInTheDocument();
  });
});

describe("an account has no room left", () => {
  const approval = {
    id: "ap-1",
    run_id: "run-1",
    action_type: "switch_account",
    description: "Work has no room left. Which account goes on?",
    status: "pending",
    agent_name: "coder-1",
    tool_input_json: { account_id: "a-work", label: "Work", others: [{ id: "a-codex", label: "ChatGPT", engine: "codex" }] },
  } as unknown as ApprovalRead;

  it("moves the work only to the account that the user clicks", async () => {
    const user = userEvent.setup();
    const mock = mockFetch({ ...workbenchRoutes(makeAccounts([work, chatgpt, antigravity])), "POST /api/v1/approvals/ap-1/switch": { ...approval, status: "approved" } });
    renderWithClient(<AccountQuestion approval={approval} />);
    expect(screen.getByText(/Nothing moves to another account until you choose/)).toBeInTheDocument();
    expect(sent(mock, "/switch")).toBeNull();
    await user.click(await screen.findByRole("button", { name: /ChatGPT.*71% used/ }));
    await waitFor(() => expect(sent(mock, "/switch")).toEqual({ account_id: "a-codex", model: "" }));
  });
});
