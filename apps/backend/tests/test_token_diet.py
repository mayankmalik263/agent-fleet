"""Fewer tokens per run: tool profiles, small Scrapling tool list, quick coding runs, size limits.

The size limits keep the savings from coming back slowly: every tool schema and every prompt line is read
again on every model call of a run.
"""

import asyncio
import json
import subprocess
import sys
import threading
import time
from unittest.mock import MagicMock

from agent_fleet.core.config import get_settings
from agent_fleet.core.enums import EventSource, RunPhase, RunStatus
from agent_fleet.database import session_scope
from agent_fleet.mcp.server import TOOL_PROFILES, apply_profile, build_server
from agent_fleet.models import Run
from agent_fleet.runner.agent_defs import agents_json, load_definitions
from agent_fleet.runner.prompt import build_agent_prompt, build_planning_prompt, build_prompt, build_quick_prompt
from agent_fleet.services.approvals import ApprovalService
from agent_fleet.services.runs import NewRun, RunService, choose_coding_size, is_quick

from .test_local_coding import coding_on, coding_run  # noqa: F401  (fixture)
from .test_runner import claim_and_execute, get_run, make_runner


def _size(tools: list) -> int:
    return sum(len(json.dumps(t.model_dump(exclude_none=True))) for t in tools)


# ---------------------------------------------------------------------- MCP tool profiles
def test_run_profiles_show_only_their_tools_without_output_schemas():
    full = asyncio.run(build_server(MagicMock()).list_tools())
    assert len(full) == 17
    for profile, keep in TOOL_PROFILES.items():
        server = apply_profile(build_server(MagicMock()), profile)
        tools = asyncio.run(server.list_tools())
        assert {t.name for t in tools} == keep, profile
        assert all(t.output_schema is None for t in tools)
        assert len(server.instructions or "") < 100
    # The schemas the model reads on every call: about 34k characters before, a few thousand now.
    assert _size(asyncio.run(apply_profile(build_server(MagicMock()), "run").list_tools())) < 1_500
    assert _size(asyncio.run(apply_profile(build_server(MagicMock()), "planning").list_tools())) < 4_000
    assert _size(asyncio.run(apply_profile(build_server(MagicMock()), "build").list_tools())) < 2_000


def test_no_profile_keeps_every_tool():
    server = apply_profile(build_server(MagicMock()), None)
    assert len(asyncio.run(server.list_tools())) == 17


def test_scrapling_run_tools_are_few_and_small(monkeypatch):
    from agent_fleet.scraping.server import GuardedScraplingServer

    monkeypatch.setenv("AGENT_FLEET_SCRAPLING_TOOLS", "make_request,browser_fetch_once")
    monkeypatch.setenv("AGENT_FLEET_DOWNLOADS", "1")
    server = GuardedScraplingServer()._build_server("127.0.0.1", 0)
    tools = asyncio.run(server.list_tools())
    assert {t.name for t in tools} == {"make_request", "browser_fetch_once", "download_file"}
    assert _size(tools) < 5_000  # about 50k characters with all 17 tools
    make_request = next(t for t in tools if t.name == "make_request")
    assert "url" in make_request.input_schema["properties"] and "proxy" not in make_request.input_schema["properties"]


# ---------------------------------------------------------------------- agents and prompts
def test_every_agent_has_a_small_tool_list_and_short_prompt():
    payload = json.loads(agents_json(load_definitions(coding=True)))
    for name, agent in payload.items():
        assert "Agent" not in agent["tools"], name
        assert not any(tool.startswith("mcp__agent-fleet") for tool in agent["tools"]), name
        assert len(agent["prompt"]) < 4_500, name  # role text + the shared quality rules
    assert payload["tester"]["model"] == "haiku"


def test_prompts_stay_short(coding_on, session_factory, workspace_id):  # noqa: F811
    defs = load_definitions()
    with session_scope(session_factory) as s:
        run = RunService(s, workspace_id, EventSource.API).create(NewRun(task_description="Find a dataset"))
        normal = build_prompt(run, "root", defs)
    run_id = coding_run(session_factory, workspace_id)
    with session_scope(session_factory) as s:
        run = s.get(Run, run_id)
        planning = build_planning_prompt(run, "root", load_definitions(coding=True), [])
        build = build_agent_prompt(run, "coder-a", "ROLE AND BRIEF", [], [])
        quick = build_quick_prompt(run)
    for text in (normal, planning, build, quick):
        assert "register_agent" not in text and "create_task" not in text
        assert "AGENT_FLEET_AGENT_ID" not in text
    assert len(normal) < 4_000
    assert len(planning) < 7_000
    assert len(build) < 4_000
    assert len(quick) < 5_000


# ---------------------------------------------------------------------- quick coding runs
def test_coding_size_guess():
    assert choose_coding_size("Add text_tools/word_count.py with a function word_count(text)") == "quick"
    assert choose_coding_size("Fix the off-by-one bug in utils/date.py") == "quick"
    assert choose_coding_size("Build a landing page for my bakery") == "plan"
    assert choose_coding_size("Refactor the auth module") == "plan"
    assert choose_coding_size("x" * 800) == "plan"


def test_quick_run_skips_planning_and_uses_sonnet(coding_on, session_factory, workspace_id):  # noqa: F811
    with session_scope(session_factory) as s:
        service = RunService(s, workspace_id, EventSource.API)
        quick = service.create(NewRun(task_description="Fix the typo in README.md", coding_mode=True))
        planned = service.create(NewRun(task_description="Build a dashboard", coding_mode=True))
        chosen = service.create(NewRun(task_description="Fix it", coding_mode=True, coding_size="plan"))
        assert quick.phase == RunPhase.BUILD.value and is_quick(quick) and quick.orchestrator_model == "sonnet"
        assert planned.phase == RunPhase.PLANNING.value and not is_quick(planned)
        assert chosen.phase == RunPhase.PLANNING.value
        quick.status = RunStatus.FAILED
        planned.status = RunStatus.FAILED
        s.flush()
        assert is_quick(service.retry(quick.id))  # a retry keeps the size
        assert not is_quick(service.retry(planned.id))


def test_quick_run_through_the_runner(coding_on, session_factory, workspace_id, monkeypatch, tmp_path):  # noqa: F811
    project = tmp_path / "project"
    project.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=project, check=True)  # noqa: S607
    args_file = tmp_path / "args.jsonl"
    monkeypatch.setenv("FAKE_CLAUDE_SCENARIO", "coding")
    monkeypatch.setenv("FAKE_CLAUDE_ARGS_FILE", str(args_file))
    with session_scope(session_factory) as s:
        run_id = (
            RunService(s, workspace_id, EventSource.API)
            .create(
                NewRun(
                    task_description="Fix the typo in README.md",
                    coding_mode=True,
                    workspace_path=str(project),
                    confirm_workspace_edit=True,
                )
            )
            .id
        )

    def approve_when_asked() -> None:
        deadline = time.time() + 60
        while time.time() < deadline:
            with session_scope(session_factory) as s:
                pending = ApprovalService(s, workspace_id, EventSource.API).pending(run_id)
                if pending:
                    ApprovalService(s, workspace_id, EventSource.API).decide(pending[0].id, True)
                    return
            time.sleep(0.2)

    helper = threading.Thread(target=approve_when_asked, daemon=True)
    helper.start()
    runner = make_runner(session_factory)
    runner.python = sys.executable
    asyncio.run(claim_and_execute(runner))
    helper.join(5)

    run = get_run(session_factory, run_id)
    assert run.status == RunStatus.COMPLETED, run.error_message
    assert run.git_branch == f"agent-fleet/{run_id[:8]}"
    (start,) = [json.loads(line)["args"] for line in args_file.read_text(encoding="utf-8").splitlines()]
    assert start[start.index("--model") + 1] == "sonnet"
    assert "--resume" not in start and "--permission-prompt-tool" in start
    run_dir = get_settings().data_dir / "runs" / run_id
    assert json.loads((run_dir / "agents.json").read_text(encoding="utf-8")) == {}
    mcp = json.loads((run_dir / "mcp.json").read_text(encoding="utf-8"))
    assert mcp["mcpServers"]["agent-fleet"]["env"]["AGENT_FLEET_MCP_PROFILE"] == "build"


# ---------------------------------------------------------------------- where the files are
def test_location_and_open_folder(client, session_factory, workspace_id, monkeypatch):
    from agent_fleet.services import run_files

    run_id = client.post("/api/v1/runs", json={"task_description": "Make a file"}).json()["id"]
    where = client.get(f"/api/v1/runs/{run_id}/location").json()
    assert where["own_folder"] is True and run_id in where["folder"]
    assert where["git_branch"] is None and where["briefs_folder"] is None

    opened: list[str] = []
    monkeypatch.setattr(run_files, "open_folder", lambda path: opened.append(path))
    assert client.post(f"/api/v1/runs/{run_id}/open-folder", json={}).status_code == 204
    assert opened == [where["folder"]]
    # Only the run's own folders: no briefs here, and no way to name another path.
    assert client.post(f"/api/v1/runs/{run_id}/open-folder", json={"target": "briefs"}).status_code == 404
    assert client.post(f"/api/v1/runs/{run_id}/open-folder", json={"target": "C:/"}).status_code == 422


# ---------------------------------------------------------------------- the runner records tasks
def test_late_subagent_result_still_closes_its_task(session_factory, workspace_id):
    """complete_run can arrive before the runner has read a subagent's result from the stream."""
    from agent_fleet.core.enums import AgentStatus
    from agent_fleet.models import Task
    from agent_fleet.runner.event_mapper import StreamMapper
    from agent_fleet.services.agents import AgentService

    with session_scope(session_factory) as s:
        service = RunService(s, workspace_id, EventSource.API)
        run = service.create(NewRun(task_description="Find it"))
        service.transition(run, RunStatus.RUNNING, "running")
        root = AgentService(s, workspace_id, EventSource.RUNNER).register(
            run.id, "orchestrator", "orchestrator", "sonnet", None, status=AgentStatus.RUNNING
        )
        run_id, root_id = run.id, root.id
    mapper = StreamMapper(session_factory, workspace_id, run_id, root_id, {"researcher": "haiku"})
    agent_call = {"subagent_type": "researcher", "description": "Find the dataset", "prompt": "Find it."}
    mapper.handle(
        {
            "type": "assistant",
            "message": {
                "id": "m1",
                "content": [{"type": "tool_use", "id": "tu1", "name": "Agent", "input": agent_call}],
            },
        }
    )
    with session_scope(session_factory) as s:
        (task,) = s.query(Task).filter_by(run_id=run_id).all()
        assert task.status.value == "in_progress" and task.title == "Find the dataset"
        RunService(s, workspace_id, EventSource.MCP).complete(run_id, "Done.")
    mapper.handle(
        {
            "type": "user",
            "message": {"content": [{"type": "tool_result", "tool_use_id": "tu1", "content": "The answer."}]},
        }
    )
    with session_scope(session_factory) as s:
        (task,) = s.query(Task).filter_by(run_id=run_id).all()
        assert task.status.value == "completed" and task.result_summary == "The answer."
        # The dashboard and the event log see the end too (this was missing: a flaky end-to-end test).
        from agent_fleet.models import RunEvent

        ends = s.query(RunEvent).filter_by(run_id=run_id, task_id=task.id, event_type="task.completed").all()
        assert len(ends) == 1


def test_runner_checks_claude_code_again_before_it_fails_a_run(session_factory, workspace_id, monkeypatch):
    """One failed Claude Code check (empty output) must not fail the run."""
    from agent_fleet.providers.claude_cli import ClaudeInstallation
    from agent_fleet.runner import worker

    from .test_runner import FAKE, READY, queue_run

    monkeypatch.setattr(worker, "DETECT_RETRY_SECONDS", 0)
    flaky = ClaudeInstallation(found=True, problems=["Claude Code is not signed in."])
    answers = [flaky, READY]
    run_id = queue_run(session_factory, workspace_id)
    runner = worker.Runner(
        get_settings(), factory=session_factory, claude_command=FAKE, detector=lambda: answers.pop(0)
    )
    asyncio.run(claim_and_execute(runner))
    assert answers == []
    assert "not ready" not in (get_run(session_factory, run_id).error_message or "")


# ---------------------------------------------------------------------- quality rules (ponytail, Karpathy)
def test_quality_rules_reach_the_coding_agents():
    from agent_fleet.runner.coding_rules import CODING_RULES, REVIEW_RULES, TEST_RULES
    from agent_fleet.services.plans import CUSTOM_BASE_PROMPT

    payload = json.loads(agents_json(load_definitions(coding=True)))
    assert CODING_RULES in payload["coder"]["prompt"]
    assert TEST_RULES in payload["tester"]["prompt"]
    reviewer = payload["code-reviewer"]
    assert REVIEW_RULES in reviewer["prompt"] and reviewer["model"] == "sonnet"
    assert "Edit" not in reviewer["tools"] and "Write" not in reviewer["tools"]  # reviews, changes nothing
    assert "rules" not in reviewer  # an Agent Fleet field, not passed to Claude Code
    assert CODING_RULES in CUSTOM_BASE_PROMPT
    # Normal runs do not load the coding roles or their rules.
    assert "code-reviewer" not in load_definitions(coding=False)


def test_prompts_ask_for_assumptions_review_and_self_check(coding_on, session_factory, workspace_id):  # noqa: F811
    from agent_fleet.runner.coding_rules import CODING_RULES

    run_id = coding_run(session_factory, workspace_id)
    with session_scope(session_factory) as s:
        run = s.get(Run, run_id)
        planning = build_planning_prompt(run, "root", load_definitions(coding=True), [])
        quick = build_quick_prompt(run)
    assert "assumptions" in planning and "questions" in planning and "Do not define a code-reviewer" in planning
    assert "stages" in planning and "review" in planning and "You are NOT called" in planning
    assert CODING_RULES in quick and "git diff" in quick and "assumptions" in quick


def test_plan_keeps_assumptions_and_at_most_three_questions(coding_on, session_factory, workspace_id):  # noqa: F811
    from agent_fleet.services.plans import PlanService

    from .test_local_coding import BRIEF

    run_id = coding_run(session_factory, workspace_id)
    with session_scope(session_factory) as s:
        plans = PlanService(s, workspace_id, EventSource.MCP)
        plans.define_agent(run_id, "coder-a", "coder", "sonnet", "Builds the thing.", BRIEF, ["src/"])
        plans.propose(
            run_id,
            "A plan of at least twenty characters.",
            ["Code"],
            ["Prices are Decimal"],
            ["Q1", "Q2", "Q3", "Q4", " "],
        )
        plan = plans.read(run_id)
    assert plan["assumptions"] == ["Prices are Decimal"]
    assert plan["questions"] == ["Q1", "Q2", "Q3"]


def test_rules_send_file_changes_through_edit_and_write():
    """A shell append (cat >> file <<EOF) waits for the user; both runs of the shop test stopped on it."""
    from agent_fleet.runner.coding_rules import CODING_RULES, TEST_RULES

    for rules in (CODING_RULES, TEST_RULES):
        assert "only with the Edit and Write tools" in rules
