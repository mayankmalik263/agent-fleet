import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ActiveRunBar, tokenText } from "@/features/runs/ActiveRunBar";
import { makeRun, makeRunListItem } from "./fixtures";
import { mockFetch, renderWithClient } from "./helpers";

const page = (items: unknown[]) => ({ items, total: items.length, limit: 5, offset: 0 });

describe("Active run bar (Stop button)", () => {
  it("shows each active run with its tokens and stops it after one confirm", async () => {
    const user = userEvent.setup();
    let cancelled = false;
    const fetchMock = mockFetch({
      "GET /api/v1/runs": (url: URL) => {
        // Only active runs are asked for.
        expect(url.searchParams.getAll("status")).toEqual(["queued", "planning", "running", "awaiting_approval"]);
        return {
          body: page(
            cancelled
              ? []
              : [makeRunListItem({ id: "r1", title: "Building a website", status: "running", tokens_used: 412_000, token_budget: 500_000 })],
          ),
        };
      },
      "POST /api/v1/runs/r1/cancel": () => {
        cancelled = true;
        return { body: makeRun({ id: "r1", status: "cancelled" }) };
      },
    });
    renderWithClient(<ActiveRunBar />);
    expect(await screen.findByRole("link", { name: "Building a website" })).toBeInTheDocument();
    expect(screen.getByText("412k of 500k tokens")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Tokens used of the budget" })).toHaveAttribute("aria-valuenow", "412000");

    await user.click(screen.getByRole("button", { name: "Stop the run Building a website" }));
    // Nothing is cancelled before the confirm.
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    expect(screen.getByText("Stop this run? All agents stop now. Files already written stay.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop now" }));
    await waitFor(() => expect(cancelled).toBe(true));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Active runs" })).not.toBeInTheDocument());
  });

  it("can keep the run going and shows nothing without active runs", async () => {
    const user = userEvent.setup();
    mockFetch({ "GET /api/v1/runs": () => ({ body: page([makeRunListItem({ id: "r2", title: "Docs", status: "planning", tokens_used: 9_000 })]) }) });
    renderWithClient(<ActiveRunBar />);
    await user.click(await screen.findByRole("button", { name: "Stop the run Docs" }));
    await user.click(screen.getByRole("button", { name: "Keep running" }));
    expect(screen.getByRole("button", { name: "Stop the run Docs" })).toBeInTheDocument();
    expect(screen.getByText("9k tokens")).toBeInTheDocument();
  });

  it("writes tokens with and without a budget", () => {
    expect(tokenText(61_613, 50_000)).toBe("62k of 50k tokens");
    expect(tokenText(1_200, null)).toBe("1.2k tokens");
  });
});
