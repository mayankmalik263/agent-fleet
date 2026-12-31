"""Team runs with more accounts: each agent uses its own account, and the user decides at a limit."""

import asyncio
import json
import threading
import time

import pytest
from sqlalchemy import select

from agent_fleet.core.enums import AgentStatus, EventSource, RunPhase, RunStatus
from agent_fleet.core.errors import ValidationFailedError
from agent_fleet.database import session_scope
from agent_fleet.models import Account, Agent, ApprovalRequest, Run, RunEvent
from agent_fleet.services.approvals import SWITCH_ACCOUNT, TOOL_USE, ApprovalService
from agent_fleet.services.runs import RunService

from .test_local_coding import agent_rows, coding_on, coding_run, starts  # noqa: F401
from .test_runner import claim_and_execute, get_run, make_runner
from .test_workbench import ids, tools  # noqa: F401


@pytest.fixture
def ready(client, ids, monkeypatch):  # noqa: F811
    """Three accounts that are signed in: Claude (usual), Work (second Claude) and Codex."""
    for account_id in ids.values():
        client.post(f"/api/v1/accounts/{account_id}/check")
    monkeypatch.setattr("agent_fleet.runner.switching.refresh_later", lambda *a, **k: None)
    return ids


def answer_when_asked(client, factory, answers: dict[str, dict]) -> threading.Thread:
    """answers: {action type: the body for it}. A command gets a yes, an account question gets this account."""

    def work() -> None:
        end = time.time() + 50
        while time.time() < end:
            for row in client.get("/api/v1/approvals/pending").json():
                if row["action_type"] == SWITCH_ACCOUNT:
                    seen.append(row)
                    client.post(f"/api/v1/approvals/{row['id']}/switch", json=answers[SWITCH_ACCOUNT])
                elif row["action_type"] == TOOL_USE:
                    client.post(f"/api/v1/approvals/{row['id']}/approve", json={})
            time.sleep(0.2)
            if stop.is_set():
                return

    seen: list[dict] = []
    stop = threading.Event()
    thread = threading.Thread(target=work, daemon=True)
    thread.seen, thread.stop = seen, stop  # type: ignore[attr-defined]
    thread.start()
    return thread


def plan(client, factory, ws, monkeypatch, tmp_path, **kw):
    project = tmp_path / "workspaces" / "project"
    project.mkdir(parents=True)
    args_file = tmp_path / "args.jsonl"
    monkeypatch.setenv("FAKE_CLAUDE_SCENARIO", "coding")
    monkeypatch.setenv("FAKE_CLAUDE_ARGS_FILE", str(args_file))
    run_id = coding_run(factory, ws, project, **kw)
    runner = make_runner(factory)
    asyncio.run(claim_and_execute(runner))
    run = get_run(factory, run_id)
    assert run.phase == RunPhase.PLAN_REVIEW.value, run.error_message
    return run_id, args_file, runner


def test_each_agent_uses_its_own_account(
    coding_on,  # noqa: F811
    client,
    ready,
    session_factory,
    workspace_id,
    monkeypatch,
    tmp_path,
):
    client.post("/api/v1/roles", json={"roles": {"planner": {"account_id": ready["Work"]}}})
    run_id, args_file, runner = plan(client, session_factory, workspace_id, monkeypatch, tmp_path)
    assert starts(args_file)[0]["home"].endswith(".claude-work")  # the planner's account

    routing = client.get(f"/api/v1/runs/{run_id}/plan").json()["routing"]
    assert {n: r["label"] for n, r in routing.items()} == {
        "coder-app": "Claude",
        "tester-1": "Claude",
        "code-reviewer": "Codex",
    }
    wrong = client.post(f"/api/v1/runs/{run_id}/plan/approve", json={"routing": {"nobody": {"account_id": "x"}}})
    assert wrong.status_code == 422
    picks = {"tester-1": {"account_id": ready["Work"], "model": "opus"}, "coder-app": {"account_id": ready["Codex"]}}
    said = client.post(f"/api/v1/runs/{run_id}/plan/approve", json={"routing": picks})
    assert said.status_code == 200, said.text

    monkeypatch.setenv("FAKE_REFUSES", "1")
    helper = answer_when_asked(client, session_factory, {})
    asyncio.run(claim_and_execute(runner))
    helper.stop.set()
    run = get_run(session_factory, run_id)
    assert run.status == RunStatus.COMPLETED, run.error_message
    first = (run.final_summary or "").splitlines()[0]  # a refused step is not hidden in a long report
    assert first.startswith("**Check this first:**") and "coder-app (npm publish)" in first
    rows = agent_rows(session_factory, run_id)
    assert {n: (a.provider, a.account_label) for n, a in rows.items()} == {
        "orchestrator": ("claude_code_local", "Work"),
        "coder-app": ("engine_codex", "Codex"),
        "tester-1": ("claude_code_local", "Work"),
        "code-reviewer": ("engine_codex", "Codex"),
    }
    assert (rows["coder-app"].input_tokens, rows["coder-app"].tool_call_count) == (100, 1)
    tester = starts(args_file)[1]
    assert tester["home"].endswith(".claude-work")
    assert tester["args"][tester["args"].index("--model") + 1] != "opus"  # agents never run on Opus
    assert run.tokens_used == sum((a.input_tokens or 0) + (a.output_tokens or 0) for a in rows.values())
    with session_scope(session_factory) as s:
        texts = s.scalars(select(RunEvent.message).where(RunEvent.run_id == run_id)).all()
    assert "Codex session started (Codex)" in texts


def test_a_full_account_waits_for_the_users_choice(
    coding_on,  # noqa: F811
    client,
    ready,
    session_factory,
    workspace_id,
    monkeypatch,
    tmp_path,
):
    client.post("/api/v1/roles", json={"roles": {"builder": {"account_id": ready["Work"]}}})
    run_id, args_file, runner = plan(client, session_factory, workspace_id, monkeypatch, tmp_path)
    assert client.post(f"/api/v1/runs/{run_id}/plan/approve", json={}).status_code == 200
    monkeypatch.setenv("FAKE_FULL_HOME", ".claude-work")
    helper = answer_when_asked(client, session_factory, {SWITCH_ACCOUNT: {"account_id": ready["Codex"]}})
    asyncio.run(claim_and_execute(runner))
    helper.stop.set()

    run = get_run(session_factory, run_id)
    assert run.status == RunStatus.COMPLETED, run.error_message
    assert len(helper.seen) == 1
    asked = helper.seen[0]
    assert asked["description"] == "Work has no room left. Which account goes on?"
    assert {o["label"] for o in asked["tool_input_json"]["others"]} == {"Claude", "Codex"}
    rows = agent_rows(session_factory, run_id)
    assert rows["coder-app"].status == AgentStatus.FAILED and rows["coder-app"].account_label == "Work"
    assert rows["coder-app-2"].status == AgentStatus.COMPLETED and rows["coder-app-2"].account_label == "Codex"
    assert "**coder-app-2**" in (run.final_summary or "")


def test_no_account_ends_the_run_and_the_planner_must_be_claude(
    coding_on,  # noqa: F811
    client,
    ready,
    session_factory,
    workspace_id,
    monkeypatch,
    tmp_path,
):
    monkeypatch.setenv("FAKE_CLAUDE_SCENARIO", "coding")
    monkeypatch.setenv("FAKE_FULL_HOME", ".claude-work")
    run_id = coding_run(session_factory, workspace_id, account_id=ready["Work"])

    def deny() -> None:
        for _ in range(200):
            with session_scope(session_factory) as s:
                row = s.scalar(select(ApprovalRequest).where(ApprovalRequest.action_type == SWITCH_ACCOUNT))
                if row is not None:
                    offered.extend(o["label"] for o in row.tool_input_json["others"])
                    approvals = ApprovalService(s, workspace_id, EventSource.API)
                    with pytest.raises(ValidationFailedError):
                        approvals.switch(row.id, ready["Codex"])
                    approvals.decide(row.id, False)
                    return
            time.sleep(0.2)

    offered: list[str] = []
    helper = threading.Thread(target=deny, daemon=True)
    helper.start()
    asyncio.run(claim_and_execute(make_runner(session_factory)))
    helper.join(5)
    assert offered == ["Claude"]
    run = get_run(session_factory, run_id)
    assert run.status == RunStatus.FAILED and "limit" in (run.error_message or "")


def test_quick_run_on_another_tool(coding_on, client, ready, session_factory, workspace_id):  # noqa: F811
    body = {
        "task_description": "Fix the typo",
        "coding_mode": True,
        "coding_size": "quick",
        "account_id": ready["Codex"],
        "orchestrator_model": "gpt-6.1-sol",
        "token_budget": 50_000,
    }
    made = client.post("/api/v1/runs", json=body)
    assert made.status_code == 201, made.text
    asyncio.run(claim_and_execute(make_runner(session_factory)))
    run = client.get(f"/api/v1/runs/{made.json()['id']}").json()
    assert (run["status"], run["final_summary"]) == ("completed", "Codex answers (fresh, new)"), run["error_message"]
    assert run["tokens_used"] == 107
    plan_only = client.post("/api/v1/runs", json={**body, "coding_size": "plan", "orchestrator_model": None})
    assert plan_only.status_code == 422


def test_a_removed_account_is_never_replaced_in_silence(client, ready, session_factory, workspace_id):
    made = client.post("/api/v1/runs", json={"task_description": "x", "account_id": ready["Work"]}).json()
    with session_scope(session_factory) as s:
        s.get(Account, ready["Work"]).enabled = False
    asyncio.run(claim_and_execute(make_runner(session_factory)))
    run = get_run(session_factory, made["id"])
    assert run.status == RunStatus.FAILED and "switched off" in (run.error_message or "")
    with session_scope(session_factory) as s:
        again = RunService(s, workspace_id, EventSource.API).retry(run.id)
        assert again.account_id == ready["Claude"]  # a new run asks the roles again
        assert s.scalar(select(Agent.id).where(Agent.run_id == run.id)) is None
        assert s.get(Run, run.id).account_id == ready["Work"]
    assert json.dumps(made)
