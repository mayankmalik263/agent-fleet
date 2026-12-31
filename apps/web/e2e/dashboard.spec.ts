// End-to-end: the dashboard in a real browser, with the API answered by test data (e2e/api.ts).
import { expect, test } from "@playwright/test";
import { makeRun, RUN_ID } from "../tests/fixtures";
import { makeChat } from "../tests/workbench.fixtures";
import { mockApi } from "./api";

// Each test gets a new browser context with empty storage, so it starts in the default (simple) view.

test("simple view shows the answer, the files, the usage and the account", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/?run=${RUN_ID}`);
  await expect(page.getByRole("heading", { name: "Final Answer" })).toBeVisible();
  const answer = page.getByLabel("Answer", { exact: true });
  await expect(answer.getByRole("link", { name: "TCIA" }).first()).toHaveAttribute("href", /cancerimagingarchive/);
  await expect(page.getByLabel("Files from this run")).toContainText("downloads/ucsf_pdgm_metadata.csv");
  await expect(page.getByLabel("This run used about 3% of your 5-hour limit and about 1% of your weekly limit")).toBeVisible();
  await expect(page.getByLabel("Runs use Claude Pro of tester@example.com")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agent Network" })).toHaveCount(0);

  await page.getByRole("button", { name: "Detailed" }).click();
  await expect(page.getByRole("heading", { name: "Agent Network" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Agent Network" })).toBeVisible(); // the choice is remembered
});

test("a follow-up starts a new run for the conversation", async ({ page }) => {
  const log = await mockApi(page);
  await page.goto(`/?run=${RUN_ID}`);
  const box = page.getByRole("form", { name: "Follow-up" });
  await box.getByLabel("Ask a follow-up question").fill("Write a download script for both");
  await box.getByRole("button", { name: /Send/ }).click();
  await expect(page).toHaveURL(/run=run-new/);
  expect(log.posts).toContainEqual({ path: "/api/v1/runs/run-1/continue", body: { message: "Write a download script for both" } });
});

test("New Run: a starting point fills the task and the usage limit is optional", async ({ page }) => {
  const log = await mockApi(page);
  await page.goto(`/?run=${RUN_ID}`);
  await page.getByRole("button", { name: "New Run" }).click();
  const dialog = page.getByRole("dialog", { name: "New Run" });
  await dialog.getByRole("button", { name: "Find a dataset" }).click();
  const task = dialog.getByLabel("Task description");
  await expect(task).toHaveValue(/^Find public datasets for \[your topic\]/);
  await page.keyboard.type("lung CT scans"); // types over the selected [your topic]
  await expect(task).toHaveValue(/^Find public datasets for lung CT scans\./);
  await expect(dialog.getByLabel(/Limit Claude usage/)).not.toBeChecked();
  await dialog.getByLabel(/Limit Claude usage/).check();
  await dialog.getByRole("button", { name: "200k" }).click();
  await dialog.getByRole("button", { name: /Start run|Queue run/ }).click();
  await expect.poll(() => log.posts.length).toBe(1);
  expect(log.posts[0]).toMatchObject({
    path: "/api/v1/runs",
    body: { permission_policy: "workspace_edit", web_access: true, usage_limit_pct: 10, token_budget: 200_000 },
  });
});

test("coding run: the approval banner and the plan review", async ({ page }) => {
  const run = makeRun({
    source: "dashboard",
    status: "awaiting_approval",
    coding_mode: true,
    phase: "plan_review",
    workspace_path: "D:\\code\\app",
    title: "Add login",
    task_description: "Add login to the app",
  });
  const approval = {
    id: "ap-1",
    run_id: RUN_ID,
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
    expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    decision_note: null,
  };
  const log = await mockApi(page, run, {
    "GET /api/v1/config": {
      local_coding: true,
      default_orchestrator_model: "opus",
      max_concurrent_agents: 6,
      run_timeout_seconds: 10800,
      approval_timeout_seconds: 3600,
      allowed_skills: [],
    },
    "GET /api/v1/approvals/pending": [approval],
    [`GET /api/v1/runs/${RUN_ID}/plan`]: {
      run_id: RUN_ID,
      phase: "plan_review",
      status: "awaiting_approval",
      summary: "One coder builds the login page.",
      steps: ["Code", "Test"],
      revisions: [],
      git_branch: null,
      agents: [
        {
          id: "s1",
          run_id: RUN_ID,
          name: "coder-api",
          base_role: "coder",
          model: "sonnet",
          description: "Builds the login API.",
          tools: null,
          skills: [],
          owned_files: ["src/api/"],
          created_at: "2026-12-16T10:00:00Z",
          brief_markdown: "# Goal\nBuild the login API.",
        },
      ],
    },
    "POST /api/v1/approvals/ap-1/approve": { ...approval, status: "approved" },
    [`POST /api/v1/runs/${RUN_ID}/plan/approve`]: { ...run, status: "queued", phase: "build" },
  });
  await page.goto(`/?run=${RUN_ID}`);
  const banner = page.getByRole("region", { name: "Approvals" });
  await expect(banner).toContainText("git add -A");
  // A tall dashboard must not squeeze the banner: its whole content and the Allow button stay in view.
  await expect.poll(() => banner.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await expect(banner.getByRole("button", { name: "Allow" })).toBeInViewport({ ratio: 1 });
  await banner.getByRole("button", { name: "Allow" }).click();
  await expect.poll(() => log.posts.map((p) => p.path)).toContain("/api/v1/approvals/ap-1/approve");

  const plan = page.getByRole("region", { name: "Plan" });
  await expect(plan).toContainText("One coder builds the login page.");
  await expect(plan).toContainText("src/api/");
  await plan.getByRole("button", { name: "Approve and start building" }).click();
  await expect.poll(() => log.posts.map((p) => p.path)).toContain(`/api/v1/runs/${RUN_ID}/plan/approve`);
});

test("home: a message goes to the account that the user picks", async ({ page }) => {
  const log = await mockApi(page, undefined, {
    "POST /api/v1/chats": { ...makeChat({ id: "c-9", account_id: "a-codex", engine: "codex" }), archived: false, turns: [] },
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /What do you want to do/ })).toBeVisible();
  await page.getByRole("button", { name: /^Account: Personal/ }).click();
  await page.getByRole("group", { name: /account/i }).getByRole("button", { name: /ChatGPT/ }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Your message").fill("Explain this project");
  await page.getByRole("button", { name: "Start the chat" }).click();
  await expect(page).toHaveURL(/chats\?chat=c-9/);
  expect(log.posts).toContainEqual({
    path: "/api/v1/chats",
    body: { account_id: "a-codex", model: "", message: "Explain this project", folder: null, mode: "edit" },
  });
});

test("the finder and the shortcuts open the pages, also on a phone", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Account: Personal/ })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: /Find a chat/ }).fill("accounts");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/accounts/);
  await expect(page.getByTestId("account-card")).toHaveCount(4);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 812 });
    for (const path of ["/", "/accounts", "/usage", "/now", "/chats", "/projects", "/schedules", "/settings"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});
