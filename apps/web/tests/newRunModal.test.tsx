import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NewRunModal, parseBudget } from "@/features/runs/NewRunModal";
import { makeRun, makeSystemStatus } from "./fixtures";
import { mockFetch, renderWithClient } from "./helpers";

function renderModal(routes: Record<string, unknown>) {
  const fetchMock = mockFetch(routes);
  const onCreated = vi.fn();
  const onClose = vi.fn();
  renderWithClient(<NewRunModal open onClose={onClose} onCreated={onCreated} />);
  return { fetchMock, onCreated, onClose };
}

const postBody = (fetchMock: ReturnType<typeof mockFetch>) => {
  const call = fetchMock.mock.calls.find(([input, init]) => init?.method === "POST" && String(input).includes("/api/v1/runs"));
  return call ? JSON.parse(String(call[1]?.body)) : null;
};

describe("New Run modal", () => {
  it("submits the default run (workspace edit in its own folder, web on) with Local Claude Code", async () => {
    const user = userEvent.setup();
    const { fetchMock, onCreated } = renderModal({
      "GET /api/v1/system/status": makeSystemStatus(),
      "POST /api/v1/runs": () => ({ status: 201, body: makeRun({ id: "new-run", status: "queued" }) }),
    });
    expect(await screen.findByText(/Local Claude Code is connected and a runner is online/)).toBeInTheDocument();
    expect(screen.getByLabelText("Execution provider")).toHaveValue("claude_code_local");
    expect(screen.getByRole("option", { name: "Anthropic API (unavailable)" })).toBeDisabled();
    expect(screen.getByText("Anthropic API: Planned extension point.")).toBeInTheDocument();

    const submit = screen.getByRole("button", { name: "Start run" });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText("Task description"), "Audit the error handling");
    await user.type(screen.getByLabelText("Run title"), "Audit");
    // The token budget has no default: the run cannot start until the user picks one.
    expect(screen.getByText("Pick a token budget.")).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "100k" }));
    expect(screen.getByRole("button", { name: "100k" })).toHaveAttribute("aria-pressed", "true");
    await user.click(submit);

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "new-run" })));
    expect(postBody(fetchMock)).toEqual({
      title: "Audit",
      task_description: "Audit the error handling",
      execution_provider: "claude_code_local",
      workspace_path: null,
      orchestrator_model: "sonnet",
      permission_policy: "workspace_edit",
      max_concurrent_agents: 4,
      confirm_workspace_edit: false,
      web_access: true,
      usage_limit_pct: null,
      token_budget: 100_000,
      coding_mode: false,
    });
  });

  it("requires a confirmation for workspace edit in your own folder", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderModal({
      "GET /api/v1/system/status": makeSystemStatus(),
      "POST /api/v1/runs": () => ({ status: 201, body: makeRun({ id: "edit-run" }) }),
    });
    await user.type(screen.getByLabelText("Task description"), "Fix the bug");
    await user.click(screen.getByRole("button", { name: "50k" }));
    expect(screen.getByLabelText("Permission policy")).toHaveValue("workspace_edit");
    const submit = await screen.findByRole("button", { name: "Start run" });
    // Without a path the run uses its own new folder: no confirmation is needed.
    expect(submit).toBeEnabled();
    expect(screen.queryByText("Workspace edit lets agents change files in the workspace path.")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Workspace path (optional)"), "D:\\repo");
    expect(screen.getByText("Workspace edit lets agents change files in the workspace path.")).toBeInTheDocument();
    expect(screen.getByText("Confirm that agents may edit files in your folder.")).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await user.click(screen.getByLabelText("I allow agents to edit files in this workspace."));
    expect(submit).toBeEnabled();
    await user.click(submit);

    await waitFor(() => expect(postBody(fetchMock)).not.toBeNull());
    expect(postBody(fetchMock)).toMatchObject({ permission_policy: "workspace_edit", confirm_workspace_edit: true, workspace_path: "D:\\repo" });
  });

  it("fills the task from a starting point", async () => {
    const user = userEvent.setup();
    renderModal({ "GET /api/v1/system/status": makeSystemStatus() });
    const starters = screen.getByRole("group", { name: "Starting points" });
    await user.click(within(starters).getByRole("button", { name: "Find a dataset" }));
    const box = screen.getByLabelText("Task description") as HTMLTextAreaElement;
    expect(box.value).toMatch(/^Find public datasets for \[your topic\]\./);
    expect(document.activeElement).toBe(box);
    expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("[your topic]");
  });

  it("sends the optional usage limit only when it is switched on", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderModal({
      "GET /api/v1/system/status": makeSystemStatus(),
      "POST /api/v1/runs": () => ({ status: 201, body: makeRun({ id: "limited" }) }),
    });
    const limit = screen.getByLabelText(/Limit Claude usage/);
    expect(limit).not.toBeChecked();
    expect(screen.getByText(/Off: the run can use as much/)).toBeInTheDocument();
    await user.click(limit);
    expect(screen.getByText(/On: the run stops when it has used about 10%/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Task description"), "Find data");
    await user.click(screen.getByRole("button", { name: "200k" }));
    await user.click(await screen.findByRole("button", { name: "Start run" }));
    await waitFor(() => expect(postBody(fetchMock)).not.toBeNull());
    expect(postBody(fetchMock)).toMatchObject({ usage_limit_pct: 10 });
  });

  it("warns when the runtime is not ready but still allows queueing", async () => {
    renderModal({
      "GET /api/v1/system/status": makeSystemStatus({
        status: "degraded",
        providers: [
          { provider: "claude_code_local", label: "Local Claude Code", status: "authentication_required", message: "Run claude auth login.", local_mode_supported: true, details: {} },
        ],
        runner: { runners: [], any_online: false, queued_runs: 0, active_runs: 0 },
      }),
    });
    const warning = await screen.findByTestId("runtime-warning");
    expect(warning).toHaveTextContent("Local Claude Code is authentication required: Run claude auth login.");
    expect(warning).toHaveTextContent("Start the runner: pnpm dev:runner");
    fireEvent.change(screen.getByLabelText("Task description"), { target: { value: "Plan" } });
    fireEvent.click(screen.getByRole("button", { name: "500k" }));
    expect(screen.getByRole("button", { name: "Queue run" })).toBeEnabled();
  });

  it("shows API validation errors", async () => {
    const user = userEvent.setup();
    renderModal({
      "GET /api/v1/system/status": makeSystemStatus(),
      "POST /api/v1/runs": () => ({
        status: 422,
        body: {
          error: {
            code: "validation_failed",
            message: "workspace path is outside the allowed roots",
            details: { errors: [{ loc: ["body", "workspace_path"], msg: "not allowed", type: "value_error" }] },
          },
        },
      }),
    });
    await user.type(screen.getByLabelText("Task description"), "Do it");
    await user.click(screen.getByRole("button", { name: "50k" }));
    await user.click(await screen.findByRole("button", { name: "Start run" }));
    const error = await screen.findByTestId("run-error");
    expect(error).toHaveTextContent("workspace path is outside the allowed roots");
    expect(error).toHaveTextContent("workspace_path: not allowed");
  });

  it("takes a token budget of your own and refuses a wrong one", async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderModal({
      "GET /api/v1/system/status": makeSystemStatus(),
      "POST /api/v1/runs": () => ({ status: 201, body: makeRun({ id: "budget" }) }),
    });
    await user.type(screen.getByLabelText("Task description"), "Build a site");
    const other = screen.getByLabelText("Other");
    await user.type(other, "12");
    expect(screen.getByText("Enter 1k to 100m tokens, for example 150k.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start run" })).toBeDisabled();
    await user.clear(other);
    await user.type(other, "150k");
    await user.click(screen.getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(postBody(fetchMock)).toMatchObject({ token_budget: 150_000 }));
  });

  it("reads budgets like 150k, 1.5m and 2000", () => {
    expect(parseBudget("150k")).toBe(150_000);
    expect(parseBudget(" 1.5M ")).toBe(1_500_000);
    expect(parseBudget("2000")).toBe(2_000);
    expect(parseBudget("999")).toBeNull();
    expect(parseBudget("lots")).toBeNull();
    expect(parseBudget("200m")).toBeNull();
  });

  it("closes with Escape", async () => {
    const { onClose } = renderModal({ "GET /api/v1/system/status": makeSystemStatus() });
    await screen.findByRole("dialog", { name: "New Run" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
