// A stand-in for the Agent Fleet API: every request to it is answered in the browser with test data.
import type { Page, Request } from "@playwright/test";
import type { RunRead } from "@/lib/types";
import { workbenchRoutes } from "../tests/workbench.fixtures";
import { makeRun, makeRunListItem, makeSnapshot, makeSystemStatus, messages, RUN_ID } from "../tests/fixtures";

export const API = "http://127.0.0.1:8420";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
};

export const finishedRun: RunRead = makeRun({
  source: "dashboard",
  status: "completed",
  title: "Brain tumor datasets",
  task_description: "Find public brain tumor MRI datasets",
  final_summary:
    "Here are two datasets.\n\n| Dataset | Link |\n|---|---|\n| UCSF-PDGM | [TCIA](https://www.cancerimagingarchive.net/collection/ucsf-pdgm/) |\n| MU-Glioma-Post | [TCIA](https://www.cancerimagingarchive.net/collection/mu-glioma-post/) |",
  completed_at: "2026-12-01T16:04:00Z",
  web_access: true,
  permission_policy: "workspace_edit",
  usage_json: {
    estimated_cost_usd: 0.56,
    plan_usage: {
      samples: 9,
      windows: {
        five_hour: { start: 0.4, latest: 0.43, carried: 0, used: 0.03, resets_at: 1_800_000_000, reset_during_run: false },
        seven_day: { start: 0.1, latest: 0.11, carried: 0, used: 0.01, resets_at: 1_900_000_000, reset_during_run: false },
      },
    },
  },
});

export interface ApiLog {
  posts: { path: string; body: unknown }[];
}

/** Answer all API calls of the page. Returns the POST bodies that the page sent. */
export async function mockApi(page: Page, run: RunRead = finishedRun, extra: Record<string, unknown> = {}): Promise<ApiLog> {
  const log: ApiLog = { posts: [] };
  const status = makeSystemStatus();
  status.providers = status.providers.map((p) =>
    p.provider === "claude_code_local"
      ? { ...p, details: { ...p.details, auth: { loggedIn: true, subscriptionType: "pro", email: "tester@example.com" } } }
      : p,
  );
  const routes: Record<string, unknown> = {
    ...workbenchRoutes(),
    "GET /api/v1/runs": { items: [makeRunListItem({ ...run })], total: 1, limit: 50, offset: 0 },
    [`GET /api/v1/runs/${RUN_ID}/snapshot`]: makeSnapshot({ run }),
    [`GET /api/v1/runs/${RUN_ID}/messages`]: { items: messages, total: messages.length, limit: 500, offset: 0 },
    [`GET /api/v1/runs/${RUN_ID}/files`]: [{ path: "downloads/ucsf_pdgm_metadata.csv", size: 48_213, modified_at: "2026-12-01T16:03:00Z" }],
    [`GET /api/v1/runs/${RUN_ID}/thread`]: [run],
    "GET /api/v1/system/status": status,
    "GET /api/v1/overview": { runs: 1 },
    ...extra,
  };
  await page.route(`${API}/**`, async (route) => {
    const request: Request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname.endsWith("/events/stream")) {
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "text/event-stream" }, body: "event: end\ndata: {}\n\n" });
    }
    const key = `${request.method()} ${url.pathname}`;
    if (request.method() === "POST" && url.pathname !== "/api/v1/accounts/seed") {
      log.posts.push({ path: url.pathname, body: request.postDataJSON() });
      if (key in extra) {
        return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(extra[key]) });
      }
      const created = makeRun({ id: "run-new", status: "queued", task_description: String((request.postDataJSON() ?? {}).message ?? "") });
      return route.fulfill({ status: 201, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(created) });
    }
    if (key in routes) {
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(routes[key]) });
    }
    return route.fulfill({
      status: 404,
      headers: { ...CORS, "content-type": "application/json" },
      body: JSON.stringify({ error: { code: "not_found", message: `no test data for ${key}`, details: {} } }),
    });
  });
  return log;
}
