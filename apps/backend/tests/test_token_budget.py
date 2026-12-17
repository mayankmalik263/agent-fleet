"""The per-run token budget (lean swarm plan, part 1): live total, stop at the budget, retry rules."""

import asyncio
import time

from sqlalchemy import select

from agent_fleet.database import session_scope
from agent_fleet.models import Agent, Run, RunEvent
from agent_fleet.runner.agent_defs import load_definitions
from agent_fleet.runner.prompt import build_prompt
from tests.test_runner import claim_and_execute, get_run, make_runner, queue_run


def test_runner_stops_a_run_at_its_token_budget(session_factory, workspace_id, monkeypatch, client):
    monkeypatch.setenv("FAKE_CLAUDE_SCENARIO", "token_budget")
    run_id = queue_run(session_factory, workspace_id, token_budget=50_000)
    with session_scope(session_factory) as s:
        assert "token budget: this run stops when all agents together used 50,000 tokens" in build_prompt(
            s.get(Run, run_id), "root", load_definitions()
        )
    started = time.monotonic()
    asyncio.run(claim_and_execute(make_runner(session_factory)))
    assert time.monotonic() - started < 30  # stopped, not the 60 s sleep of the fake

    run = get_run(session_factory, run_id)
    assert run.status.value == "failed"
    # Two full messages (20,004 in + 800 out each) and the early part of the third (20,004 + 1) pass 50,000.
    assert run.error_message.startswith("Stopped at your token budget: this run used 61,613 tokens (budget: 50,000)")
    assert run.tokens_used in (61_613, 62_412)  # the third message's full count may still arrive
    with session_scope(session_factory) as s:
        root = s.scalars(select(Agent).where(Agent.run_id == run_id, Agent.parent_agent_id.is_(None))).one()
        # The full output count wins over the early one (800, not 1), per message.
        assert root.output_tokens >= 2 * 800
        notices = s.scalars(
            select(RunEvent).where(RunEvent.run_id == run_id, RunEvent.event_type == "execution.notice")
        )
        assert any("token budget" in e.message for e in notices)

    api_run = client.get(f"/api/v1/runs/{run_id}").json()
    assert api_run["token_budget"] == 50_000 and api_run["tokens_used"] == run.tokens_used
    kept = client.post(f"/api/v1/runs/{run_id}/retry", json={}).json()
    removed = client.post(f"/api/v1/runs/{run_id}/retry", json={"remove_usage_limit": True}).json()
    assert kept["token_budget"] == 50_000 and removed["token_budget"] is None
    assert client.post("/api/v1/runs", json={"task_description": "x", "token_budget": 10}).status_code == 422
