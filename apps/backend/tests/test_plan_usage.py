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
