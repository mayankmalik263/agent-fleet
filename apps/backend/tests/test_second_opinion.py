"""Second opinion: the Codex connector, the blind review, the MCP server and the pipeline step."""

import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path

import pytest

from agent_fleet.core.config import get_settings
from agent_fleet.core.enums import AgentStatus, RunPhase, RunStatus
from agent_fleet.database import session_scope
from agent_fleet.models import Run
from agent_fleet.providers import codex_cli
from agent_fleet.providers.codex_cli import CodexInstallation, ask_codex, build_codex_args, read_events
from agent_fleet.second_opinion import server
from agent_fleet.second_opinion.review import ReviewError, collect_change, review_prompt

from .test_local_coding import (
    agent_rows,
    build_with_approvals,
    coding_on,  # noqa: F401 - fixture
    coding_run,
    plan_and_approve,
    starts,
)
from .test_runner import get_run

FAKE_CODEX = str(Path(__file__).parent / "fixtures" / "fake_codex.py")
INFO = CodexInstallation(
    found=True, executable="codex", logged_in=True, models=["gpt-a", "gpt-b"], disable=["shell_tool", "unified_exec"]
)


@pytest.fixture
def codex(db_url, monkeypatch, tmp_path):
    """A signed-in fake Codex. Returns the file with what it received."""
    real = build_codex_args
    monkeypatch.setattr(codex_cli, "build_codex_args", lambda i, m, e: [sys.executable, FAKE_CODEX, *real(i, m, e)[1:]])
    monkeypatch.setattr(codex_cli, "cached_codex", lambda refresh=False: INFO)
    monkeypatch.setattr(server, "cached_codex", lambda refresh=False: INFO)
    for module in ("runner.pipeline", "services.plans", "services.runs"):
        monkeypatch.setattr(f"agent_fleet.{module}.cached_codex", lambda refresh=False: INFO)
    monkeypatch.setenv("AGENT_FLEET_SECOND_OPINION", "true")
    get_settings.cache_clear()
    seen = tmp_path / "codex.json"
    monkeypatch.setenv("FAKE_CODEX_FILE", str(seen))
    monkeypatch.setenv("OPENAI_API_KEY", "not-a-real-key")
    return seen


def git(folder: Path, *args: str) -> None:
    subprocess.run(  # noqa: S603
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args],  # noqa: S607
        cwd=folder,
        check=True,
        capture_output=True,
    )


@pytest.fixture
def repo(tmp_path) -> Path:
    folder = tmp_path / "workspaces" / "repo"
    folder.mkdir(parents=True, exist_ok=True)
    git(folder, "init", "-q", "-b", "main")
    (folder / "app.py").write_text("x = 1\n", encoding="utf-8")
    (folder / ".env").write_text("KEY=old-value\n", encoding="utf-8")
    git(folder, "add", "-A", "-f")
    git(folder, "commit", "-qm", "seed")
    return folder


# ---------------------------------------------------------------------- the connector
def test_codex_runs_read_only_without_tools_or_user_settings():
    args = build_codex_args(INFO, "gpt-a", "low")
    assert args[args.index("--sandbox") + 1] == "read-only"
    for flag in ("--ephemeral", "--ignore-user-config", "--ignore-rules"):
        assert flag in args
    off = [args[i + 1] for i, a in enumerate(args) if a == "--disable"]
    assert {"shell_tool", "unified_exec"} <= set(off)
    assert 'web_search="disabled"' in args and args[-1] == "-"  # the prompt goes on stdin
    assert not any("dangerously" in a or "danger-full" in a for a in args)


def test_answer_tokens_and_no_api_key(codex):
    answer = asyncio.run(ask_codex("Hello"))
    assert answer.ok and answer.text.startswith("It adds a file.")
    assert (answer.model, answer.input_tokens, answer.output_tokens) == ("gpt-a", 9000, 70)
    seen = json.loads(codex.read_text(encoding="utf-8"))
    assert seen["prompt"] == "Hello" and seen["files"] == [] and seen["api_key"] is False


def test_problems_become_clear_messages(codex, monkeypatch):
    assert "Unknown model" in (asyncio.run(ask_codex("x", model="gpt-z")).error or "")
    assert "Unknown effort" in (asyncio.run(ask_codex("x", effort='high" x')).error or "")
    monkeypatch.setenv("FAKE_CODEX_MODE", "limit")
    limited = asyncio.run(ask_codex("x"))
    assert not limited.ok and "reached its Codex limit" in (limited.error or "")
    signed_out = CodexInstallation(found=True, executable="codex", problems=["Codex is not signed in."])
    assert asyncio.run(ask_codex("x", installation=signed_out)).error == "Codex is not signed in."


def test_stop_ends_codex(codex, monkeypatch):
    monkeypatch.setenv("FAKE_CODEX_MODE", "hang")

    async def stop() -> bool:
        return False

    started = time.monotonic()
    answer = asyncio.run(ask_codex("x", keep_going=stop))
    assert answer.cancelled and time.monotonic() - started < 20


def test_a_retried_error_does_not_hide_the_answer():
    lines = [
        {"type": "error", "message": "Reconnecting"},
        {"type": "item.completed", "item": {"type": "agent_message", "text": "Fine"}},
        {"type": "turn.completed", "usage": {"input_tokens": 1, "output_tokens": 2}},
    ]
    assert read_events("\n".join(json.dumps(x) for x in lines)) == ("Fine", None, 1, 2)


@pytest.mark.parametrize(
    ("login", "features", "problem"),
    [
        ("Logged in using ChatGPT", "shell_tool stable true\nunified_exec stable true", None),
        ("Logged in using an API key", "shell_tool stable true\nunified_exec stable true", "API key"),
        ("Not logged in", "shell_tool stable true\nunified_exec stable true", "not signed in"),
        ("Logged in using ChatGPT", "other stable true", "cannot turn off"),
    ],
)
def test_detection(monkeypatch, tmp_path, login, features, problem):
    exe = tmp_path / "codex.exe"
    exe.write_bytes(b"")

    def run(args, timeout):
        out = {"--version": "codex-cli 1", "login": "", "features": features}[args[1]]
        return subprocess.CompletedProcess(args, 0, out, login if args[1] == "login" else "")

    monkeypatch.setattr(codex_cli, "_run", run)
    info = codex_cli.detect_codex(get_settings().model_copy(update={"codex_path": str(exe)}))
    assert info.ready is (problem is None)
    assert problem is None or problem in " ".join(info.problems)


def test_default_model_and_readable_service_error():
    listed = ["gpt-6.1-terra", "gpt-6-sol", "gpt-6.1-sol", "gpt-6-astra"]
    assert codex_cli.default_model(listed) == "gpt-6.1-sol"
    assert codex_cli.default_model(["gpt-a"]) == "gpt-a" and codex_cli.default_model([]) == ""
    assert codex_cli._explain('{"status": 400, "error": {"message": "Not supported."}}') == "Not supported."


# ---------------------------------------------------------------------- what is sent
def test_change_has_the_work_but_no_secret_files(repo):
    (repo / "app.py").write_text("x = 2\n", encoding="utf-8")
    (repo / ".env").write_text("KEY=new-value\n", encoding="utf-8")
    (repo / "new.py").write_text("token = 'sk-ant-abcdefgh12345678'\n", encoding="utf-8")
    (repo / "server.pem").write_text("PRIVATE\n", encoding="utf-8")
    (repo / "pic.bin").write_bytes(b"\0\1")
    change = collect_change(repo)
    assert change.files == ["app.py", "new.py"]
    assert "+x = 2" in change.diff and "+token = '[redacted]'" in change.diff
    for secret in ("old-value", "new-value", "PRIVATE"):
        assert secret not in change.diff
    assert sorted(x.split(" ")[0] for x in change.left_out) == [".env", "pic.bin", "server.pem"]
    prompt = review_prompt("Set x to 2", change)
    assert "Set x to 2" in prompt and "server.pem (may hold secrets)" in prompt


def test_change_since_a_branch(repo):
    git(repo, "switch", "-qc", "work")
    (repo / "app.py").write_text("x = 3\n", encoding="utf-8")
    git(repo, "commit", "-qam", "work")
    assert collect_change(repo).files == []
    assert collect_change(repo, "main").files == ["app.py"]
    for bad in ("--output=x", "nope", "a..b"):
        with pytest.raises(ReviewError):
            collect_change(repo, bad)


def test_new_repo_without_a_commit_and_no_repo(tmp_path):
    folder = tmp_path / "fresh"
    folder.mkdir()
    with pytest.raises(ReviewError, match="not a Git repository"):
        collect_change(folder)
    git(folder, "init", "-q")
    (folder / "a.py").write_text("a = 1\n", encoding="utf-8")
    assert collect_change(folder).files == ["a.py"]


# ---------------------------------------------------------------------- the MCP server
def test_mcp_tools(codex, repo):
    async def names() -> set[str]:
        return {tool.name for tool in await server.mcp.list_tools()}

    assert asyncio.run(names()) == {"second_opinion_status", "ask_second_opinion", "review_changes"}
    assert asyncio.run(server.second_opinion_status())["models"] == ["gpt-a", "gpt-b"]
    assert asyncio.run(server.review_changes(str(repo), "Set x"))["error"] == "There is no change to review."
    (repo / "app.py").write_text("x = 2\n", encoding="utf-8")
    done = asyncio.run(server.review_changes(str(repo), "Set x", model="gpt-b"))
    assert done["ok"] and done["model"] == "gpt-b" and done["files_sent"] == ["app.py"]
    asked = asyncio.run(server.ask_second_opinion("Which one?", context="A or B"))
    assert asked["ok"] and "A or B" in json.loads(codex.read_text(encoding="utf-8"))["prompt"]


# ---------------------------------------------------------------------- the planned run
def names_of(args_file: Path) -> list[str]:
    return [s["prompt"].split("You are ", 1)[1].split(",")[0] for s in starts(args_file)[1:]]


def test_pipeline_blind_review_can_start_the_fix_round(
    coding_on,  # noqa: F811
    codex,
    session_factory,
    workspace_id,
    monkeypatch,
    tmp_path,
):
    run_id, project, args_file, runner = plan_and_approve(session_factory, workspace_id, monkeypatch, tmp_path)
    (project / "feature.py").write_text("done = True\n", encoding="utf-8")  # the fake agents write no code
    monkeypatch.setenv("FAKE_CODEX_VERDICT", "fix 1 first.")
    build_with_approvals(session_factory, workspace_id, runner, run_id)
    run = get_run(session_factory, run_id)
    assert run.status == RunStatus.COMPLETED, run.error_message
    assert "Second opinion (ChatGPT): Verdict: fix 1 first." in (run.final_summary or "")

    prompt = json.loads(codex.read_text(encoding="utf-8"))["prompt"]
    assert "Add a feature" in prompt and "coder-app done" not in prompt  # blind: no agent reports
    assert names_of(args_file)[-2:] == ["coder-app-fix", "tester-1-recheck"]
    fix_prompt = next(s["prompt"] for s in starts(args_file) if "FIX ROUND" in s["prompt"])
    assert "chatgpt-reviewer saw only the diff" in fix_prompt

    rows = agent_rows(session_factory, run_id)
    second = rows["chatgpt-reviewer"]
    assert second.status == AgentStatus.COMPLETED and second.model_alias == "gpt-a"
    assert second.input_tokens == 9000
    claude = sum((a.input_tokens or 0) + (a.output_tokens or 0) for a in rows.values() if a is not second)
    assert run.tokens_used == claude  # ChatGPT tokens do not use up the Claude budget


@pytest.fixture
def waiting_plan(coding_on, codex, session_factory, workspace_id) -> str:  # noqa: F811
    run_id = coding_run(session_factory, workspace_id)
    with session_scope(session_factory) as s:
        run = s.get(Run, run_id)
        run.status, run.phase = RunStatus.AWAITING_APPROVAL, RunPhase.PLAN_REVIEW.value
        run.plan_json = {"review": True}
    return run_id


def test_the_user_picks_the_model_with_the_plan(waiting_plan, client, session_factory):
    url = f"/api/v1/runs/{waiting_plan}/plan"
    offered = client.get(url).json()
    assert offered["second_opinion"] is True and offered["second_opinion_models"] == ["gpt-a", "gpt-b"]
    assert offered["second_opinion_model"] == "gpt-a"
    assert client.post(f"{url}/approve", json={"second_opinion_model": "gpt-z"}).status_code == 422
    assert client.post(f"{url}/approve", json={"second_opinion_model": "gpt-b"}).status_code == 200
    assert client.get(url).json()["second_opinion_model"] == "gpt-b"


@pytest.mark.parametrize(("body", "stored"), [(None, "gpt-a"), ({"second_opinion_model": "off"}, "off")])
def test_default_model_and_skip(waiting_plan, client, body, stored):
    url = f"/api/v1/runs/{waiting_plan}/plan"
    assert client.post(f"{url}/approve", json=body).status_code == 200
    plan = client.get(url).json()
    assert plan["second_opinion_model"] == stored and plan["second_opinion"] is (stored != "off")


def test_without_codex_the_plan_can_still_be_approved(waiting_plan, client, monkeypatch):
    out = CodexInstallation(found=False, problems=["Codex was not found."])
    for module in ("services.plans", "services.runs"):
        monkeypatch.setattr(f"agent_fleet.{module}.cached_codex", lambda refresh=False: out)
    url = f"/api/v1/runs/{waiting_plan}/plan"
    offered = client.get(url).json()
    assert offered["second_opinion"] is False and offered["second_opinion_problem"] == "Codex was not found."
    assert client.post(f"{url}/approve", json={"second_opinion_model": ""}).status_code == 200
    assert client.get(url).json()["second_opinion"] is False


def test_skipped_review_sends_nothing(coding_on, codex, session_factory, workspace_id, monkeypatch, tmp_path):  # noqa: F811
    run_id, project, _args, runner = plan_and_approve(session_factory, workspace_id, monkeypatch, tmp_path)
    (project / "feature.py").write_text("done = True\n", encoding="utf-8")
    with session_scope(session_factory) as s:
        run = s.get(Run, run_id)
        assert run.plan_json["second_opinion_model"] == "gpt-a"  # on by default
        run.plan_json = {**run.plan_json, "second_opinion_model": "off"}
    build_with_approvals(session_factory, workspace_id, runner, run_id)
    assert not codex.exists() and "Second opinion" not in (get_run(session_factory, run_id).final_summary or "")


@pytest.mark.parametrize("signed_in", [True, False])
def test_pipeline_goes_on_without_codex(
    coding_on,  # noqa: F811
    codex,
    session_factory,
    workspace_id,
    monkeypatch,
    tmp_path,
    signed_in,
):
    run_id, project, args_file, runner = plan_and_approve(session_factory, workspace_id, monkeypatch, tmp_path)
    (project / "feature.py").write_text("done = True\n", encoding="utf-8")  # the fake agents write no code
    monkeypatch.setenv("FAKE_CODEX_MODE", "limit")
    if not signed_in:
        out = CodexInstallation(found=True, executable="codex", problems=["Codex is not signed in."])
        monkeypatch.setattr("agent_fleet.runner.pipeline.cached_codex", lambda refresh=False: out)
    build_with_approvals(session_factory, workspace_id, runner, run_id)
    run = get_run(session_factory, run_id)
    assert run.status == RunStatus.COMPLETED, run.error_message
    assert "Second opinion (ChatGPT): not available." in (run.final_summary or "")
    assert "coder-app-fix" not in names_of(args_file)
