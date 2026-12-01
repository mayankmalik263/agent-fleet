// End-to-end: the dashboard in a real browser, with the API answered by test data (e2e/api.ts).
import { expect, test } from "@playwright/test";
import { mockApi } from "./api";

// Each test gets a new browser context with empty storage, so it starts in the default (simple) view.

test("simple view shows the answer, the files, the usage and the account", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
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
  await page.goto("/");
  const box = page.getByRole("form", { name: "Follow-up" });
  await box.getByLabel("Ask a follow-up question").fill("Write a download script for both");
  await box.getByRole("button", { name: /Send/ }).click();
  await expect(page).toHaveURL(/run=run-new/);
  expect(log.posts).toContainEqual({ path: "/api/v1/runs/run-1/continue", body: { message: "Write a download script for both" } });
});

test("New Run: a starting point fills the task and the usage limit is optional", async ({ page }) => {
  const log = await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "New Run" }).click();
  const dialog = page.getByRole("dialog", { name: "New Run" });
  await dialog.getByRole("button", { name: "Find a dataset" }).click();
  const task = dialog.getByLabel("Task description");
  await expect(task).toHaveValue(/^Find public datasets for \[your topic\]/);
  await page.keyboard.type("lung CT scans"); // types over the selected [your topic]
  await expect(task).toHaveValue(/^Find public datasets for lung CT scans\./);
  await expect(dialog.getByLabel(/Limit Claude usage/)).not.toBeChecked();
  await dialog.getByLabel(/Limit Claude usage/).check();
  await dialog.getByRole("button", { name: /Start run|Queue run/ }).click();
  await expect.poll(() => log.posts.length).toBe(1);
  expect(log.posts[0]).toMatchObject({
    path: "/api/v1/runs",
    body: { permission_policy: "workspace_edit", web_access: true, usage_limit_pct: 10 },
  });
});
