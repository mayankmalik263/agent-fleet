"""The run's share of the Claude plan limit, from Claude Code's rate_limit_event messages."""

import asyncio

import pytest

from agent_fleet.runner.plan_usage import update_plan_usage
from tests.test_runner import claim_and_execute, get_run, make_runner, queue_run

NOW = "2026-12-01T16:00:00+00:00"


def info(five: float, reset: int = 100, week: float | None = None) -> dict:
    windows = {"five_hour": {"utilization": five, "resetsAt": reset, "status": "allowed"}}
    if week is not None:
        windows["seven_day"] = {"utilization": week, "resetsAt": 999, "status": "allowed"}
    return {"status": "allowed", "unifiedWindows": windows}


def test_first_value_is_the_start_and_the_difference_is_the_runs_share():
    usage = update_plan_usage(None, info(0.40, week=0.10), NOW)
    assert usage is not None and usage["samples"] == 1
    assert usage["windows"]["five_hour"] == {
        "start": 0.40,
        "latest": 0.40,
        "carried": 0.0,
        "resets_at": 100,
        "reset_during_run": False,
        "used": 0.0,
        "status": "allowed",
    }
    usage = update_plan_usage(usage, info(0.47, week=0.12), NOW)
    assert usage is not None and usage["samples"] == 2
    assert usage["windows"]["five_hour"]["used"] == pytest.approx(0.07)
    assert usage["windows"]["seven_day"]["used"] == pytest.approx(0.02)


def test_a_window_reset_carries_the_earlier_usage():
    usage = update_plan_usage(None, info(0.40), NOW)
    usage = update_plan_usage(usage, info(0.45), NOW)
    usage = update_plan_usage(usage, info(0.03, reset=200), NOW)  # new window
    five = usage["windows"]["five_hour"]
    assert five["reset_during_run"] is True and five["used"] == pytest.approx(0.08)


def test_odd_input_is_ignored_and_percent_values_are_scaled():
    assert update_plan_usage(None, None, NOW) is None
    assert update_plan_usage(None, {"status": "allowed"}, NOW) is None
    assert update_plan_usage(None, {"unifiedWindows": {"five_hour": {"utilization": "a lot"}}}, NOW) is None
    legacy = update_plan_usage(None, {"rateLimitType": "five_hour", "utilization": 35, "resetsAt": 5}, NOW)
    assert legacy is not None and legacy["windows"]["five_hour"]["latest"] == pytest.approx(0.35)


def test_runner_stops_a_run_at_its_usage_limit(session_factory, workspace_id, monkeypatch, client):
    import time

    from sqlalchemy import select

    from agent_fleet.database import session_scope
    from agent_fleet.models import RunEvent
    from agent_fleet.runner.agent_defs import load_definitions
    from agent_fleet.runner.prompt import build_prompt

    monkeypatch.setenv("FAKE_CLAUDE_SCENARIO", "usage_limit")
    run_id = queue_run(session_factory, workspace_id, usage_limit_pct=10)
    with session_scope(session_factory) as s:
        from agent_fleet.models import Run

        assert "usage limit: this run stops at about" in build_prompt(s.get(Run, run_id), "root", load_definitions())
    started = time.monotonic()
    asyncio.run(claim_and_execute(make_runner(session_factory)))
    assert time.monotonic() - started < 30  # stopped, not the 60 s sleep of the fake
    run = get_run(session_factory, run_id)
    assert run.status.value == "failed"
    assert run.error_message.startswith("Stopped at your usage limit: this run used about 12% of your 5-hour")
    with session_scope(session_factory) as s:
        notices = s.scalars(
            select(RunEvent).where(RunEvent.run_id == run_id, RunEvent.event_type == "execution.notice")
        )
        assert any("usage limit" in e.message for e in notices)

    # Retry without the limit, or keep it.
    kept = client.post(f"/api/v1/runs/{run_id}/retry", json={}).json()
    removed = client.post(f"/api/v1/runs/{run_id}/retry", json={"remove_usage_limit": True}).json()
    assert kept["usage_limit_pct"] == 10 and removed["usage_limit_pct"] is None
    bad = client.post("/api/v1/runs", json={"task_description": "x", "usage_limit_pct": 0})
    assert bad.status_code == 422


def test_runner_records_plan_usage_and_keeps_it_after_the_result(session_factory, workspace_id, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_SCENARIO", "plan_usage")
    run_id = queue_run(session_factory, workspace_id)
    asyncio.run(claim_and_execute(make_runner(session_factory)))
    run = get_run(session_factory, run_id)
    plan = run.usage_json["plan_usage"]
    assert run.usage_json["estimated_cost_usd"] == pytest.approx(0.0123)  # the result did not drop plan_usage
    assert plan["samples"] == 3
    assert plan["windows"]["five_hour"]["used"] == pytest.approx(0.07)  # 0.05 before the reset + 0.02 after
    assert plan["windows"]["five_hour"]["reset_during_run"] is True
    assert plan["windows"]["seven_day"]["used"] == pytest.approx(0.02)


def test_plan_label_names_the_subscription_in_plain_words():
    from agent_fleet.providers.registry import plan_label

    assert plan_label({"authMethod": "claude.ai", "subscriptionType": "pro"}) == "Claude Pro subscription"
    assert plan_label({"subscriptionType": "max"}) == "Claude Max subscription"
    assert plan_label({"authMethod": "claude.ai"}) == "Claude subscription"
    assert plan_label({}) == "Claude account"
