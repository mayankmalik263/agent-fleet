import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApprovalsBanner, approvalCommand, outlineCommand, timeLeft } from "@/features/approvals/ApprovalsBanner";
import { Markdown } from "@/components/ui/Markdown";
import { phaseLabel, PlanReview, stepText } from "@/features/report/PlanReview";
import { NewRunModal } from "@/features/runs/NewRunModal";
import type { AppConfig, ApprovalRead, FolderCheck, PlanRead } from "@/lib/types";
import { makeRun, makeSystemStatus } from "./fixtures";
import { mockFetch, renderWithClient } from "./helpers";

const CONFIG: AppConfig = {
  local_coding: true,
  default_orchestrator_model: "opus",
  max_concurrent_agents: 6,
  run_timeout_seconds: 10_800,
  approval_timeout_seconds: 3_600,
  allowed_skills: ["frontend-design"],
};

const folder = (overrides: Partial<FolderCheck> = {}): FolderCheck => ({
  ok: true,
  path: "D:\\code\\app",
  reason: "Agent Fleet can use this folder.",
  is_git: true,
  branch: "main",
  has_uncommitted_changes: false,
  ...overrides,
});

const approval = (overrides: Partial<ApprovalRead> = {}): ApprovalRead => ({
  id: "ap-1",
  run_id: "run-1",
  requested_by_agent_id: null,
  action_type: "tool_use",
  description: "Bash: git add -A",
  status: "pending",
  created_at: "2026-12-16T10:00:00Z",
  resolved_at: null,
  tool_name: "Bash",
  tool_input_json: { command: "git add -A" },
  agent_name: "coder-api",
  reason: "git add changes the repository",
  expires_at: new Date(Date.now() + 40 * 60_000).toISOString(),
  decision_note: null,
  ...overrides,
});

const plan = (overrides: Partial<PlanRead> = {}): PlanRead => ({
  run_id: "run-1",
  phase: "plan_review",
  status: "awaiting_approval",
  summary: "Build the API first, then the UI.",
  steps: ["Design", "Code", "Test"],
  revisions: [],
  git_branch: null,
  agents: [
    {
      id: "s1",
      run_id: "run-1",
      name: "db-expert",
      base_role: "custom",
      model: "sonnet",
      description: "Designs the database schema.",
      tools: ["Read", "Edit"],
      skills: ["frontend-design"],
      owned_files: ["db/"],
      created_at: "2026-12-16T10:00:00Z",
      brief_markdown: "# Goal\nMake the **schema**.",
    },
  ],
  ...overrides,
});

const bodyOf = (fetchMock: ReturnType<typeof mockFetch>, path: string) => {
  const call = fetchMock.mock.calls.find(([input, init]) => init?.method === "POST" && String(input).endsWith(path));
  return call ? JSON.parse(String(call[1]?.body ?? "null")) : undefined;
};

describe("New Run in coding mode", () => {
  it("checks the folder, offers Git and sends coding_mode with the API defaults", async () => {
    const user = userEvent.setup();
    let check = folder({ ok: false, reason: "The folder does not exist." });
    const fetchMock = mockFetch({
      "GET /api/v1/system/status": makeSystemStatus(),
      "GET /api/v1/config": CONFIG,
      "GET /api/v1/workspace/recent": ["D:\\code\\old"],
      "POST /api/v1/workspace/check": () => ({ body: check }),
      "POST /api/v1/workspace/git-init": () => ({ body: folder({ is_git: true }) }),
      "POST /api/v1/runs": () => ({ status: 201, body: makeRun({ id: "code-run" }) }),
    });
    const onCreated = vi.fn();
    renderWithClient(<NewRunModal open onClose={() => {}} onCreated={onCreated} />);

    await user.click(await screen.findByLabelText(/Coding mode/));
    expect(screen.getByRole("button", { name: "Build a feature" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Model (orchestrator)")).toHaveValue("opus"));
    expect(screen.getByLabelText("Max concurrent agents")).toHaveValue(6);
    expect(screen.getByLabelText("Permission policy")).toBeDisabled();

    await user.type(screen.getByLabelText("Task description"), "Add login");
    expect(screen.getByText("Enter the project folder for the coding run.")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "D:\\code\\old" }));
    expect(await screen.findByText(/Cannot access: The folder does not exist/)).toBeInTheDocument();
    expect(screen.getByText("Pick a folder that Agent Fleet can access.")).toBeInTheDocument();

    check = folder({ is_git: false, branch: null });
    await user.clear(screen.getByLabelText("Project folder"));
    await user.type(screen.getByLabelText("Project folder"), "D:\\code\\app");
    expect(await screen.findByText(/Can access: Agent Fleet can use this folder/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start Git here" }));
    expect(await screen.findByText(/Git repository on branch main/)).toBeInTheDocument();
    expect(screen.getByText(/Tests run the project's own code/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("I allow agents to edit files in this workspace."));
    expect(screen.getByRole("radio", { name: /Decide for me/ })).toBeChecked();
    expect(screen.getByText("Quick runs use Sonnet unless you pick a model here.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /Plan first/ }));
    await user.click(screen.getByRole("button", { name: "200k" }));
    await user.click(screen.getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(bodyOf(fetchMock, "/api/v1/runs")).toMatchObject({
      coding_mode: true,
      coding_size: "plan",
      // Not picked by the user: the API chooses (Sonnet for quick runs, the default for planned runs).
      orchestrator_model: null,
      max_concurrent_agents: 6,
      permission_policy: "workspace_edit",
      workspace_path: "D:\\code\\app",
      confirm_workspace_edit: true,
    });
  });

  it("hides coding mode when the API has it off", async () => {
    mockFetch({
      "GET /api/v1/system/status": makeSystemStatus(),
      "GET /api/v1/config": { ...CONFIG, local_coding: false, default_orchestrator_model: "sonnet" },
    });
    renderWithClient(<NewRunModal open onClose={() => {}} onCreated={() => {}} />);
    await waitFor(() => expect(screen.getByLabelText("Model (orchestrator)")).toHaveValue("sonnet"));
    expect(screen.queryByLabelText(/Coding mode/)).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Opus/ })).toBeInTheDocument();
  });
});

describe("Approvals banner", () => {
  it("shows the command and sends Allow with the note", async () => {
    const user = userEvent.setup();
    let pending = [approval()];
    const fetchMock = mockFetch({
      "GET /api/v1/config": CONFIG,
      "GET /api/v1/approvals/pending": () => ({ body: pending }),
      "POST /api/v1/approvals/ap-1/approve": () => {
        pending = [];
        return { body: approval({ status: "approved" }) };
      },
    });
    renderWithClient(<ApprovalsBanner />);
    expect(await screen.findByText("1 command waits for your approval")).toBeInTheDocument();
    expect(screen.getByText("git add -A")).toBeInTheDocument();
    expect(screen.getByText("Why it asks: git add changes the repository")).toBeInTheDocument();
    expect(screen.getByText(/Denied in 40 min if you do not answer/)).toBeInTheDocument();
    await waitFor(() => expect(document.title).toMatch(/Approval needed|Agent Fleet/));

    await user.type(screen.getByLabelText("Note for the agent (optional)"), "Only src/");
    await user.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => expect(bodyOf(fetchMock, "/approvals/ap-1/approve")).toEqual({ note: "Only src/" }));
    await waitFor(() => expect(screen.queryByTestId("approvals-banner")).not.toBeInTheDocument());
  });

  it("stays hidden when local coding is off", async () => {
    const fetchMock = mockFetch({ "GET /api/v1/config": { ...CONFIG, local_coding: false } });
    renderWithClient(<ApprovalsBanner />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("approvals/pending"))).toBe(false);
    expect(screen.queryByTestId("approvals-banner")).not.toBeInTheDocument();
  });

  it("folds the text of here-documents in long commands", () => {
    const body = Array.from({ length: 40 }, (_, i) => `def test_${i}(): pass`).join("\n");
    const command = `cat >> tests/test_cart.py <<'EOF'\n${body}\nEOF\ncd D:/app && python -m pytest -q`;
    const outline = outlineCommand(command);
    expect(outline.folded).toBe(true);
    expect(outline.lines).toBe(43);
    expect(outline.text).toBe("cat >> tests/test_cart.py <<'EOF'\n    [40 lines of text]\nEOF\ncd D:/app && python -m pytest -q");
    expect(outlineCommand("git add -A")).toEqual({ text: "git add -A", folded: false, lines: 1 });
  });

  it("shows a long command as an outline, with the buttons first and the full command on request", async () => {
    const user = userEvent.setup();
    const body = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const command = `cat > tests/test_x.py <<'EOF'\n${body}\nEOF`;
    mockFetch({
      "GET /api/v1/config": CONFIG,
      "GET /api/v1/approvals/pending": [approval({ tool_input_json: { command } })],
    });
    renderWithClient(<ApprovalsBanner />);
    const outline = await screen.findByLabelText("Command outline");
    expect(outline).toHaveTextContent("[30 lines of text]");
    expect(outline).not.toHaveTextContent("line 29");
    const allow = screen.getByRole("button", { name: "Allow" });
    expect(allow.compareDocumentPosition(outline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show the full command (32 lines)" }));
    expect(screen.getByLabelText("Command")).toHaveTextContent("line 29");
  });

  it("formats commands and time left", () => {
    expect(approvalCommand(approval())).toBe("git add -A");
    expect(approvalCommand(approval({ tool_name: "Write", tool_input_json: { file_path: "a.txt" } }))).toBe("Write a.txt");
    const now = Date.parse("2026-12-16T10:00:00Z");
    expect(timeLeft("2026-12-16T10:00:30Z", now)).toBe("in 30 s");
    expect(timeLeft("2026-12-16T10:30:00Z", now)).toBe("in 30 min");
    expect(timeLeft("2026-12-16T09:00:00Z", now)).toBe("now");
    expect(timeLeft(null, now)).toBeNull();
  });
});

describe("Plan review", () => {
  const reviewRun = makeRun({ id: "run-1", status: "awaiting_approval", coding_mode: true, phase: "plan_review", workspace_path: "D:\\code\\app" });

  it("shows the orchestrator's questions and assumptions", async () => {
    mockFetch({
      "GET /api/v1/runs/run-1/plan": plan({ questions: ["Should codes stack?"], assumptions: ["Prices are Decimal"] }),
    });
    renderWithClient(<PlanReview run={reviewRun} />);
    const questions = await screen.findByRole("note", { name: "Questions for you" });
    expect(within(questions).getByText("Should codes stack?")).toBeInTheDocument();
    expect(screen.getByText("Prices are Decimal")).toBeInTheDocument();
  });

  it("shows the build order with parallel stages and the review", async () => {
    mockFetch({
      "GET /api/v1/runs/run-1/plan": plan({ stages: [["db-expert", "coder-ui"], ["tester-1"]], review: true }),
    });
    renderWithClient(<PlanReview run={reviewRun} />);
    const order = await screen.findByLabelText("Build order");
    const items = within(order).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "db-expert, coder-ui (at the same time)",
      "tester-1",
      "code-reviewer (one fix round if it finds a real bug)",
    ]);
  });

  it("says that the second opinion sends the diff to OpenAI", async () => {
    mockFetch({ "GET /api/v1/runs/run-1/plan": plan({ stages: [["coder-ui"]], review: true, second_opinion: true }) });
    renderWithClient(<PlanReview run={reviewRun} />);
    const order = await screen.findByLabelText("Build order");
    expect(within(order).getByText(/sends the task and the diff to OpenAI/)).toBeInTheDocument();
  });

  it("shows the agents and briefs, saves a custom agent and approves", async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch({
      "GET /api/v1/runs/run-1/plan": plan(),
      "POST /api/v1/runs/run-1/plan/approve": makeRun({ id: "run-1", status: "queued", coding_mode: true, phase: "build" }),
      "POST /api/v1/runs/run-1/agents/db-expert/save": { path: "data/agents/db-expert.md" },
      "POST /api/v1/runs/run-1/plan/copy-briefs": { path: "D:\\code\\app\\.agent-fleet\\briefs\\run-1" },
    });
    renderWithClient(<PlanReview run={reviewRun} />);
    expect(await screen.findByText("The plan is ready. Review it before the agents start.")).toBeInTheDocument();
    expect(await screen.findByText("Build the API first, then the UI.")).toBeInTheDocument();
    expect(screen.getByText("db-expert")).toBeInTheDocument();
    expect(screen.getByText("custom agent")).toBeInTheDocument();
    expect(screen.getByText("db/")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Read the brief/ }));
    expect(screen.getByText("schema")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save this agent" }));
    expect(await screen.findByText("Saved for later runs")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Copy briefs into the project/ }));
    expect(await screen.findByText(/Copied to/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Approve and start building" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/plan/approve") && i?.method === "POST")).toBe(true));
  });

  it("asks which ChatGPT model reviews the build, with a suggestion and a way to skip", async () => {
    const user = userEvent.setup();
    const models = { stages: [["coder-ui"]], second_opinion: true, second_opinion_model: "gpt-b", second_opinion_models: ["gpt-a", "gpt-b"] };
    const fetchMock = mockFetch({
      "GET /api/v1/runs/run-1/plan": plan(models),
      "POST /api/v1/runs/run-1/plan/approve": makeRun({ id: "run-1", status: "queued", coding_mode: true, phase: "build" }),
    });
    renderWithClient(<PlanReview run={reviewRun} />);
    const select = await screen.findByLabelText("Which ChatGPT model gives the second opinion?");
    expect(select).toHaveValue("gpt-b");
    await user.selectOptions(select, "off");
    expect(screen.getByText(/Nothing goes to OpenAI/)).toBeInTheDocument();
    expect(screen.queryByText("chatgpt-reviewer")).not.toBeInTheDocument();
    await user.selectOptions(select, "gpt-a");
    await user.click(screen.getByRole("button", { name: "Approve and start building" }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith("/plan/approve"));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ second_opinion_model: "gpt-a" });
    });
  });

  it("asks for changes", async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch({
      "GET /api/v1/runs/run-1/plan": plan(),
      "POST /api/v1/runs/run-1/plan/revise": makeRun({ id: "run-1", status: "queued", coding_mode: true, phase: "planning" }),
    });
    renderWithClient(<PlanReview run={reviewRun} />);
    await user.click(await screen.findByRole("button", { name: "Ask for changes" }));
    const send = screen.getByRole("button", { name: "Send the changes" });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText("What must the orchestrator change in the plan?"), "Use two coders");
    await user.click(send);
    await waitFor(() => expect(bodyOf(fetchMock, "/plan/revise")).toEqual({ message: "Use two coders" }));
  });

  it("does not number the steps twice", () => {
    expect(stepText("1. In parallel: code")).toBe("In parallel: code");
    expect(stepText("Step 2) Test")).toBe("Test");
    expect(stepText("3 - Review")).toBe("Review");
    expect(stepText("Use Python 3.12")).toBe("Use Python 3.12");
  });

  it("keeps underscores inside words in Markdown", () => {
    renderWithClient(<Markdown text={"Add text_tools/slugify.py and my_var_name, but _this_ is italic."} />);
    expect(screen.getByText(/Add text_tools\/slugify\.py and my_var_name, but/)).toBeInTheDocument();
    expect(screen.getByText("this").tagName).toBe("EM");
  });

  it("says what happens in each phase", () => {
    expect(phaseLabel({ phase: "planning", status: "running" })).toMatch(/Planning/);
    expect(phaseLabel({ phase: "plan_review", status: "awaiting_approval" })).toBe("Plan ready: waiting for your review");
    expect(phaseLabel({ phase: "build", status: "running" })).toMatch(/Building/);
    expect(phaseLabel({ phase: null, status: "running" })).toBeNull();
  });
});
