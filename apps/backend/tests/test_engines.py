"""The event formats and commands of the four tools. The samples are from real sessions on 2026-12-31."""

import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest

from agent_fleet.core.config import get_settings
from agent_fleet.core.user_env import user_env
from agent_fleet.engines import AccountRef, Mode, SessionRequest, get_engine
from agent_fleet.engines.antigravity import AntigravityReader, parse_models, read_usage
from agent_fleet.engines.claude import ClaudeEngine, ClaudeReader, parse_reset, parse_usage
from agent_fleet.engines.codex import CodexReader, clean_command, read_limits
from agent_fleet.engines.deepseek import DeepSeekEngine, DeepSeekReader, read_providers


def feed(reader, *messages):
    return [event for message in messages for event in reader.feed(message)]


# ---------- Claude Code ----------
USAGE = """Current session: 21% used · 2h 55m of 5h · resets Jan 1, 2027, 1:40am (Asia/Kolkata)
Current week (all models): 32% used · day 2 of 7 · resets Jan 6, 2027, 11:30am (Asia/Kolkata)
Current week (Opus): 7.5% used"""


def test_claude_limits_are_read_from_the_usage_text():
    five, week, opus = parse_usage(USAGE)
    assert (five.key, five.used_pct, five.minutes, five.main) == ("five_hour", 21.0, 300, True)
    assert (week.key, week.used_pct, week.main) == ("seven_day", 32.0, True)
    assert (opus.used_pct, opus.main, opus.resets_at) == (7.5, False, None)
    assert parse_usage("Sorry, I cannot help with that.") == []


def test_reset_time_uses_the_time_of_this_computer():
    now = datetime(2026, 12, 31, 20, 0, tzinfo=UTC)
    assert parse_reset("Jan 1, 2027, 1:40am ", now) == "2027-01-01T01:40:00+00:00"
    assert parse_reset("Jan 2 at 3pm", now) == "2027-01-02T15:00:00+00:00"
    assert parse_reset("1am", now) == "2027-01-01T01:00:00+00:00"
    assert parse_reset("some day", now) is None


def test_claude_stream_counts_each_message_once_and_keeps_refused_calls():
    usage = {"input_tokens": 10, "cache_read_input_tokens": 90, "output_tokens": 1}
    first = {"id": "m1", "usage": usage, "content": [{"type": "thinking", "thinking": "secret thoughts"}]}
    second = {**first, "usage": {**usage, "output_tokens": 20}, "content": [{"type": "text", "text": "Hi"}]}
    events = feed(
        ClaudeReader(),
        {"type": "system", "subtype": "init", "session_id": "abc"},
        {"type": "assistant", "message": first},
        {"type": "assistant", "message": second},
        {
            "type": "result",
            "subtype": "success",
            "result": "Hi",
            "permission_denials": [{"tool_name": "Bash", "tool_input": {"command": "npm publish"}}],
        },
    )
    assert events[0].text == "abc"
    assert "secret" not in str(events)
    counts = [(e.input_tokens, e.output_tokens) for e in events if e.kind == "usage"]
    assert counts[-1] == (100, 20)
    denied = next(e for e in events if e.kind == "denied")
    assert denied.call_id == "Bash(npm publish)"
    assert events[-1].kind == "final"


def test_claude_limit_is_told_apart_from_a_failure():
    message = {"type": "result", "subtype": "success", "is_error": True, "result": "You've hit your limit · resets 3pm"}
    assert feed(ClaudeReader(), message)[-1].status == "limit"
    message["result"] = "API Error: 500"
    assert feed(ClaudeReader(), message)[-1].status == ""


@pytest.fixture
def fake_tools(tmp_path, monkeypatch):
    exe = tmp_path / "tool.exe"
    exe.write_bytes(b"")
    monkeypatch.setattr(ClaudeEngine, "find", lambda self: str(exe))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-not-real")
    monkeypatch.setenv("AGENT_FLEET_DATA_DIR", str(tmp_path / "data"))
    get_settings.cache_clear()
    yield str(exe)
    get_settings.cache_clear()


def test_claude_command_keeps_keys_out_and_names_the_second_sign_in(fake_tools, tmp_path):
    engine = get_engine("claude")
    work = AccountRef("1", "claude", "Work", home=str(tmp_path / ".claude-work"))
    launch = engine.launch(work, SessionRequest("hello", tmp_path, mode=Mode.EDIT, session_id="s1", allow=["Bash(x)"]))
    assert launch.env["CLAUDE_CONFIG_DIR"] == str(tmp_path / ".claude-work")
    assert "ANTHROPIC_API_KEY" not in launch.env
    assert launch.stdin == "hello" and "hello" not in launch.args
    assert launch.args[launch.args.index("--resume") + 1] == "s1"
    assert "Bash(x)" in launch.args and "bypassPermissions" not in launch.args
    usual = engine.launch(AccountRef("2", "claude", "Me"), SessionRequest("hello", tmp_path, mode=Mode.READ))
    assert "CLAUDE_CONFIG_DIR" not in usual.env
    assert "Edit" not in usual.args[usual.args.index("--tools") + 1]


# ---------- Codex ----------
def test_codex_limits():
    later = datetime.now(UTC).timestamp() + 3_600
    rate = {
        "rateLimits": {
            "planType": "plus",
            "primary": {"usedPercent": 2, "windowDurationMins": 300, "resetsAt": later},
            "secondary": {"usedPercent": 51, "windowDurationMins": 10_080, "resetsAt": 1},
        }
    }
    said = read_limits(rate)
    assert [(w.key, w.used_pct) for w in said.windows] == [("five_hour", 2.0), ("seven_day", 0.0)]
    assert said.plan == "Plus"


def test_codex_stream():
    command = '"C:\\\\Program Files\\\\PowerShell\\\\7\\\\pwsh.exe" -Command "git status"'
    events = feed(
        CodexReader(),
        {"type": "thread.started", "thread_id": "t1"},
        {"type": "item.completed", "item": {"id": "a", "type": "reasoning", "text": "secret thoughts"}},
        {
            "type": "item.completed",
            "item": {"id": "b", "type": "command_execution", "command": command, "exit_code": 1},
        },
        {
            "type": "item.completed",
            "item": {"id": "c", "type": "file_change", "changes": [{"path": "a.py", "kind": "add"}]},
        },
        {"type": "item.completed", "item": {"id": "d", "type": "agent_message", "text": "Done"}},
        {"type": "turn.completed", "usage": {"input_tokens": 50, "cached_input_tokens": 40, "output_tokens": 5}},
    )
    assert "secret" not in str(events)
    assert (events[1].detail, events[1].status) == ("git status", "failed")
    assert (events[2].tool, events[2].path) == ("Write", "a.py")
    assert (events[-2].input_tokens, events[-1].text) == (50, "Done")
    failed = feed(CodexReader(), {"type": "turn.failed", "error": {"message": "You've hit your usage limit."}})
    assert failed[0].status == "limit"
    assert clean_command("git status") == "git status"


# ---------- Antigravity ----------
def test_antigravity_stream_and_models():
    step = {"step_index": 1, "step_type": "agent_response"}
    events = feed(
        AntigravityReader(),
        {"event": "init", "conversation_id": "c1"},
        {"event": "step_update", "step_update": {**step, "state": "ACTIVE", "text_delta": "Hel"}},
        {"event": "step_update", "step_update": {**step, "state": "DONE", "text_delta": "lo"}},
        {
            "event": "result",
            "result": {
                "status": "SUCCESS",
                "response": "Hello",
                "usage": {"input_tokens": 9, "output_tokens": 2},
                "denied_actions": [{"action": "run_command", "display_name": "Run command"}],
            },
        },
    )
    assert events[0].text == "c1"
    assert next(e for e in events if e.kind == "text").text == "Hello"
    assert [e.kind for e in events[-2:]] == ["denied", "final"]
    models = parse_models("Fetching available models...\ngemini-4-hydrogen-low\tGemini Hydrogen (Low)\n")
    assert models == [{"id": "gemini-4-hydrogen-low", "label": "Gemini Hydrogen (Low)"}]


# ---------- DeepSeek Harness ----------
SETTINGS = """
- id: ui-chat
  config:
    view: standard
- id: llm
  config:
    providers:
      openrouter-free:
        displayName: OpenRouter Free
        apiKeyEnv: SOME_NAME
        baseURL: https://openrouter.ai/api/v1
        models:
          - id: "@preset/free-models"
            name: free-models
      local-gate:
        baseURL: http://localhost:20128/v1
        models:
          - id: auto
- id: other
  config:
    providers: none
"""


def test_deepseek_providers_without_their_keys():
    first, second = read_providers(SETTINGS)
    assert (first.id, first.label, first.local) == ("openrouter-free", "OpenRouter Free", False)
    assert first.models == [{"id": "@preset/free-models", "label": "free-models"}]
    assert (second.id, second.local) == ("local-gate", True)
    assert "SOME_NAME" not in str((first, second))


def test_deepseek_command(tmp_path, monkeypatch, fake_tools):
    monkeypatch.setattr(DeepSeekEngine, "_program", lambda self: (Path("dsh.exe"), Path("cli.js")))
    monkeypatch.setattr(DeepSeekEngine, "providers", lambda self: read_providers(SETTINGS))
    ref = AccountRef("1", "deepseek", "Free", options={"provider": "openrouter-free"})
    launch = get_engine("deepseek").launch(ref, SessionRequest("hello", tmp_path, mode=Mode.READ))
    assert launch.args[launch.args.index("--permission-mode") + 1] == "read-only"
    choice = [launch.args[i + 1] for i, a in enumerate(launch.args) if a == "--patch"][1]
    assert 'model: "@preset/free-models"' in Path(choice).read_text(encoding="utf-8")
    with pytest.raises(OSError):
        get_engine("deepseek").launch(ref, SessionRequest("x", tmp_path, model='a"\n- id: evil'))


def test_deepseek_stream():
    events = feed(
        DeepSeekReader(),
        {"type": "session", "sessionId": "d1"},
        {"type": "thinking", "text": "secret thoughts"},
        {"type": "tool_call", "callId": "1", "tool": "write", "input": {"file_path": "a.txt", "content": "x"}},
        {"type": "tool_result", "callId": "1", "status": "completed"},
        {"type": "status", "phase": "step_end", "usage": {"inputTokens": 5, "cacheReadTokens": 5, "outputTokens": 2}},
        {"type": "final", "reason": {"kind": "completed"}, "text": "Done"},
    )
    assert "secret" not in str(events)
    assert (events[1].tool, events[1].path, events[2].status) == ("Write", "a.txt", "done")
    assert (events[3].input_tokens, events[-1].text) == (10, "Done")
    assert json.dumps([e.kind for e in events])


def test_antigravity_limits_say_what_is_used():
    buckets = [
        {"window": "weekly", "remaining_fraction": 0.75, "reset_time": "2027-01-07T10:00:00Z"},
        {"window": "5h", "remaining_fraction": 0.9, "reset_time": "2027-01-01T15:00:00+05:30"},
        {"window": "yearly", "remaining_fraction": 0.1},
    ]
    other = {"name": "Claude models", "buckets": [{"window": "5h", "remaining_fraction": 0}]}
    said = json.dumps({"command": {"data": {"groups": [{"name": "Gemini", "buckets": buckets}, other]}}})
    limits = read_usage(said)
    assert limits.problem is None
    week, hours, extra = limits.windows
    assert (week.key, week.used_pct, week.main) == ("seven_day", 25.0, True)
    assert (hours.used_pct, hours.minutes, hours.resets_at) == (10.0, 300, "2027-01-01T09:30:00+00:00")
    # The other models have their own limit. It does not stop the account.
    assert (extra.label, extra.used_pct, extra.main) == ("5 hours, Claude models", 100.0, False)
    assert read_usage("Please sign in").problem


def test_agents_do_not_get_agent_fleets_own_python(monkeypatch, tmp_path):
    own, other = tmp_path / "venv", tmp_path / "tools"
    path = os.pathsep.join([str(own / "Scripts"), str(other)])
    monkeypatch.setattr(sys, "prefix", str(own))
    monkeypatch.setattr(sys, "base_prefix", str(other))
    monkeypatch.setenv("PATH", path)
    monkeypatch.setenv("VIRTUAL_ENV", str(own))
    env = user_env()
    assert env["PATH"] == str(other)
    assert "VIRTUAL_ENV" not in env
    monkeypatch.setenv("VIRTUAL_ENV", str(other))  # the user's own environment stays
    assert user_env()["VIRTUAL_ENV"] == str(other)
