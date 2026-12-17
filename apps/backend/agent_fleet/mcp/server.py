"""Agent Fleet MCP server (stdio by default).

The tools are thin adapters over the same services the REST API uses; no business rules live here.
stdout carries only MCP JSON-RPC messages; all diagnostics go to stderr.

Scope rules:
- The server is bound to one workspace (AGENT_FLEET_WORKSPACE_ID, default: the local workspace).
  Records of other workspaces are reported as "not found".
- When the local runner starts Claude Code for a run, it sets AGENT_FLEET_RUN_ID. The session can then
  touch only that run and cannot create new runs (this prevents runaway recursive runs).
"""

import json
import logging
import os
import sys
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from functools import wraps
from pathlib import Path
from typing import Any, Literal, ParamSpec, TypeVar

import anyio
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel
from sqlalchemy.orm import Session, sessionmaker

from ..core.config import get_settings
from ..core.enums import (
    AgentStatus,
    ApprovalStatus,
    EventSource,
    MessageType,
    PermissionPolicy,
    RunSource,
    TaskPriority,
    TaskStatus,
)
from ..core.errors import AgentFleetError
from ..core.logging import configure_logging
from ..core.state_machine import RUN_TERMINAL
from ..core.time import utcnow
from ..database import get_session_factory, session_scope
from ..database.migrate import upgrade
from ..integrations import graphify
from ..models import LOCAL_WORKSPACE_ID, ApprovalRequest, Run
from ..repositories import scoped
from ..runner.commands import Decision, decide_tool_use, summarize_tool_use
from ..schemas import AgentDetails, EventRead, RunSnapshot, TaskRead
from ..services.agents import AgentService
from ..services.approvals import ApprovalService
from ..services.messages import MessageService
from ..services.plans import PlanService
from ..services.runs import NewRun, RunService
from ..services.tasks import TaskService
from ..services.workspace_paths import run_folder

log = logging.getLogger("agent_fleet.mcp")

P = ParamSpec("P")
R = TypeVar("R")

INSTRUCTIONS = """\
Agent Fleet records multi-agent work so people can watch it live in the dashboard.
Use these tools to report REAL activity only. Never invent progress, counts or results.
Typical flow: create_run (skip if you were given a run_id) -> register_agent for yourself (no parent)
-> register_agent for each subagent you delegate to (parent_agent_id = your agent_id) -> create_task
-> update_task_status / send_agent_message while work happens -> submit_task_result -> complete_run
(or fail_run). Progress percentages are optional: report them only when you can measure them.
"""

# Runs started by the Agent Fleet runner see only the tools of their phase. Every tool schema costs input
# tokens on every model call, and the runner records agents, tasks and results from the stream itself.
# No profile (interactive Claude Code with .mcp.json): all tools.
TOOL_PROFILES: dict[str, frozenset[str]] = {
    "run": frozenset({"complete_run", "fail_run"}),
    "planning": frozenset({"define_agent", "remove_agent", "propose_plan", "complete_run", "fail_run"}),
    "build": frozenset({"complete_run", "fail_run", "approve_tool_use"}),
    # One planned agent in the build pipeline: only the permission prompt tool, never complete_run.
    "agent": frozenset({"approve_tool_use"}),
}
PROFILE_INSTRUCTIONS = "Agent Fleet run tools. Report real results only."


def apply_profile(mcp: MCPServer, profile: str | None) -> MCPServer:
    """Keep only the tools of a run profile and leave out their output schemas (short text results are
    enough for the model). Unknown or empty profile: no change."""
    keep = TOOL_PROFILES.get(profile or "")
    if keep is None:
        return mcp
    for info in list(mcp._tool_manager.list_tools()):
        if info.name not in keep:
            mcp.remove_tool(info.name)
    mcp._lowlevel_server.instructions = PROFILE_INSTRUCTIONS
    full_list = mcp.list_tools

    async def lean_list() -> list[Any]:
        return [tool.model_copy(update={"output_schema": None}) for tool in await full_list()]

    mcp.list_tools = lean_list  # type: ignore[method-assign]
    return mcp


class RunCreated(BaseModel):
    run_id: str
    status: str
    created_at: datetime


class AgentRef(BaseModel):
    agent_id: str
    status: str


class TaskRef(BaseModel):
    task_id: str
    status: str
    progress_percentage: int | None


class MessageRef(BaseModel):
    message_id: str
    timestamp: datetime


class RunRef(BaseModel):
    run_id: str
    status: str
    completed_at: datetime | None


class ToolContext:
    def __init__(self, workspace_id: str, bound_run_id: str | None, factory: sessionmaker[Session] | None = None):
        self.workspace_id = workspace_id
        self.bound_run_id = bound_run_id
        self.factory = factory

    @contextmanager
    def session(self) -> Iterator[Session]:
        with session_scope(self.factory or get_session_factory()) as session:
            yield session

    def check_run(self, run_id: str) -> str:
        run_id = scoped.parse_id(run_id, "run_id")
        if self.bound_run_id and run_id != self.bound_run_id:
            raise ToolError(f"not_found: this session may only access run {self.bound_run_id}")
        return run_id


def _tool_errors(fn: Callable[P, R]) -> Callable[P, R]:
    @wraps(fn)
    def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
        try:
            return fn(*args, **kwargs)
        except AgentFleetError as exc:
            log.info("%s rejected: %s %s", fn.__name__, exc.code, exc.message)
            raise ToolError(f"{exc.code}: {exc.message}") from exc

    return wrapper


def build_server(ctx: ToolContext) -> MCPServer:
    mcp = MCPServer("agent-fleet", instructions=INSTRUCTIONS)
    src = EventSource.MCP

    @mcp.tool()
    @_tool_errors
    def create_run(
        task_description: str,
        source: Literal["claude_code", "dashboard", "api"] = "claude_code",
        workspace_id: str | None = None,
        title: str | None = None,
        session_id: str | None = None,
    ) -> RunCreated:
        """Create a run. source=claude_code (default) starts a run that this Claude Code session reports on
        itself. source=dashboard or api queues the run for the local runner instead.
        session_id: optional Claude Code session id, so Claude Code hooks can attach lifecycle events."""
        if ctx.bound_run_id:
            raise ToolError(f"conflict: this session already belongs to run {ctx.bound_run_id}; do not create runs")
        if workspace_id and scoped.parse_id(workspace_id, "workspace_id") != ctx.workspace_id:
            raise ToolError("not_found: cross-workspace access is not allowed")
        with ctx.session() as s:
            run = RunService(s, ctx.workspace_id, src).create(
                NewRun(
                    task_description=task_description,
                    title=title,
                    source=RunSource(source),
                    permission_policy=PermissionPolicy.READ_ONLY,
                    session_id=session_id,
                )
            )
            return RunCreated(run_id=run.id, status=run.status.value, created_at=run.created_at)

    @mcp.tool()
    @_tool_errors
    def register_agent(
        run_id: str, name: str, role: str, model_alias: str, parent_agent_id: str | None = None
    ) -> AgentRef:
        """Register an agent in a run. Without parent_agent_id the agent is a root (normally the orchestrator)
        and starts as running. With a parent it starts as queued; set it to running when it starts work.
        model_alias: the Claude model alias in use, for example sonnet or haiku."""
        with ctx.session() as s:
            agent = AgentService(s, ctx.workspace_id, src).register(
                ctx.check_run(run_id), name, role, model_alias, parent_agent_id
            )
            return AgentRef(agent_id=agent.id, status=agent.status.value)

    @mcp.tool()
    @_tool_errors
    def update_agent_status(run_id: str, agent_id: str, status: AgentStatus) -> AgentRef:
        """Change an agent's status (idle, queued, running, waiting, reviewing, completed, failed, cancelled).
        Completed, failed and cancelled are final."""
        with ctx.session() as s:
            agent = AgentService(s, ctx.workspace_id, src).update_status(ctx.check_run(run_id), agent_id, status)
            return AgentRef(agent_id=agent.id, status=agent.status.value)

    @mcp.tool()
    @_tool_errors
    def create_task(
        run_id: str,
        title: str,
        description: str,
        assigned_agent_id: str,
        parent_task_id: str | None = None,
        priority: TaskPriority = TaskPriority.NORMAL,
        created_by_agent_id: str | None = None,
    ) -> TaskRef:
        """Record a delegated task. created_by_agent_id defaults to the assigned agent's parent."""
        with ctx.session() as s:
            task = TaskService(s, ctx.workspace_id, src).create(
                ctx.check_run(run_id),
                title,
                description,
                assigned_agent_id,
                created_by_agent_id=created_by_agent_id,
                parent_task_id=parent_task_id,
                priority=priority,
            )
            return TaskRef(task_id=task.id, status=task.status.value, progress_percentage=task.progress_percentage)

    @mcp.tool()
    @_tool_errors
    def update_task_status(
        run_id: str, task_id: str, status: TaskStatus, progress_percentage: int | None = None
    ) -> TaskRef:
        """Change a task's status (pending, in_progress, blocked, review, completed, failed, cancelled).
        progress_percentage (0-100) is optional: give it only when you can measure progress."""
        with ctx.session() as s:
            task = TaskService(s, ctx.workspace_id, src).update_status(
                ctx.check_run(run_id), task_id, status, progress_percentage
            )
            return TaskRef(task_id=task.id, status=task.status.value, progress_percentage=task.progress_percentage)

    @mcp.tool()
    @_tool_errors
    def submit_task_result(
        run_id: str, task_id: str, agent_id: str, result_summary: str, result_payload: dict[str, Any] | None = None
    ) -> TaskRead:
        """Submit the public result of a task and mark it completed. Put structured findings in
        result_payload (a JSON object). Do not include hidden reasoning or secrets."""
        with ctx.session() as s:
            task = TaskService(s, ctx.workspace_id, src).submit_result(
                ctx.check_run(run_id), task_id, agent_id, result_summary, result_payload
            )
            return TaskRead.model_validate(task)

    @mcp.tool()
    @_tool_errors
    def send_agent_message(
        run_id: str,
        sender_agent_id: str,
        content: str,
        message_type: MessageType = MessageType.NOTE,
        receiver_agent_id: str | None = None,
        task_id: str | None = None,
    ) -> MessageRef:
        """Record a message from one agent to another (or to the whole run when receiver is omitted)."""
        with ctx.session() as s:
            msg = MessageService(s, ctx.workspace_id, src).send(
                ctx.check_run(run_id),
                sender_agent_id,
                content,
                message_type=message_type,
                receiver_agent_id=receiver_agent_id,
                task_id=task_id,
            )
            return MessageRef(message_id=msg.id, timestamp=msg.timestamp)

    @mcp.tool()
    @_tool_errors
    def append_run_event(
        run_id: str,
        event_type: str,
        message: str,
        agent_id: str | None = None,
        task_id: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> EventRead:
        """Append an observational event. Allowed event_type values: agent.waiting, task.progress,
        message.received, tool.started, tool.completed, tool.failed, execution.notice.
        State changes have dedicated tools (register_agent, update_task_status, complete_run, ...)."""
        with ctx.session() as s:
            event = MessageService(s, ctx.workspace_id, src).append_event(
                ctx.check_run(run_id), event_type, message, agent_id=agent_id, task_id=task_id, payload=payload
            )
            return EventRead.model_validate(event)

    @mcp.tool()
    @_tool_errors
    def get_run_snapshot(run_id: str) -> RunSnapshot:
        """Current run state: run details, agents, agent hierarchy, tasks, recent messages, event counts
        and status counts."""
        with ctx.session() as s:
            return RunSnapshot.model_validate(RunService(s, ctx.workspace_id, src).snapshot(ctx.check_run(run_id)))

    @mcp.tool()
    @_tool_errors
    def get_agent_details(run_id: str, agent_id: str) -> AgentDetails:
        """One agent with its parent, current task, children, recent messages, tool activity and tasks."""
        with ctx.session() as s:
            return AgentDetails.model_validate(
                AgentService(s, ctx.workspace_id, src).details(ctx.check_run(run_id), agent_id)
            )

    @mcp.tool()
    @_tool_errors
    def complete_run(run_id: str, final_summary: str) -> RunRef:
        """Mark the run completed with its final public summary. Call this once, at the end."""
        with ctx.session() as s:
            run = RunService(s, ctx.workspace_id, src).complete(ctx.check_run(run_id), final_summary)
            return RunRef(run_id=run.id, status=run.status.value, completed_at=run.completed_at)

    @mcp.tool()
    @_tool_errors
    def fail_run(run_id: str, error_message: str) -> RunRef:
        """Mark the run failed with a short, public error description."""
        with ctx.session() as s:
            run = RunService(s, ctx.workspace_id, src).fail(ctx.check_run(run_id), error_message)
            return RunRef(run_id=run.id, status=run.status.value, completed_at=run.completed_at)

    @mcp.tool()
    @_tool_errors
    def query_code_graph(
        run_id: str, command: Literal["query", "path", "explain"], arguments: list[str]
    ) -> dict[str, Any]:
        """Optional: ask the local Graphify code knowledge graph of the run's workspace (read-only).
        query: ["question"]; path: ["A", "B"]; explain: ["Name"]. Fails clearly if Graphify or its graph
        (graphify-out/graph.json) is not available."""
        with ctx.session() as s:
            run = scoped.get_run(s, ctx.workspace_id, ctx.check_run(run_id))
            workspace = run.workspace_path
        if not workspace:
            raise ToolError("unavailable: this run has no workspace_path")
        try:
            return graphify.run_query(Path(workspace), command, arguments)
        except (ValueError, RuntimeError) as exc:
            raise ToolError(f"unavailable: {exc}") from exc

    # ------------------------------------------------------------------ local coding mode
    @mcp.tool()
    @_tool_errors
    def define_agent(
        run_id: str,
        name: str,
        base_role: str,
        model: Literal["sonnet", "haiku"],
        description: str,
        brief_markdown: str,
        owned_files: list[str] | None = None,
        tools: list[str] | None = None,
        skills: list[str] | None = None,
    ) -> dict[str, Any]:
        """Planning phase of a coding run: plan one agent for the build phase. Call again with the same
        name to change it. base_role: a fixed role (designer, coder, tester, reviewer, researcher, analyst,
        executor) or "custom" for a new kind of agent (then give tools). model: sonnet or haiku (never opus).
        brief_markdown: the agent's exact instructions (Markdown, 400-12,000 characters, aim for 1,000-3,000,
        with the sections Goal, Context, Files you own, Steps, Commands, Acceptance checks). owned_files: files
        or folders that only this agent may edit (required for coders).
        skills: names from the allowed skills list in your prompt."""
        with ctx.session() as s:
            spec = PlanService(s, ctx.workspace_id, src).define_agent(
                ctx.check_run(run_id), name, base_role, model, description, brief_markdown, owned_files, tools, skills
            )
            return {"name": spec.name, "base_role": spec.base_role, "model": spec.model, "brief_path": spec.brief_path}

    @mcp.tool()
    @_tool_errors
    def remove_agent(run_id: str, name: str) -> dict[str, str]:
        """Planning phase of a coding run: remove a planned agent."""
        with ctx.session() as s:
            PlanService(s, ctx.workspace_id, src).remove_agent(ctx.check_run(run_id), name)
            return {"removed": name}

    @mcp.tool()
    @_tool_errors
    def propose_plan(
        run_id: str,
        summary: str,
        steps: list[str],
        stages: list[list[str]] | None = None,
        review: bool = True,
        assumptions: list[str] | None = None,
        questions: list[str] | None = None,
    ) -> dict[str, Any]:
        """Planning phase of a coding run: give the plan to the user for review. Define all agents first.
        stages: build order, e.g. [["coder-a","coder-b"],["tester"]]; stages run in turn, agents of a stage in
        parallel, each agent once. review: true adds a code-reviewer at the end (false for websites).
        questions: at most 3. Then stop; the build starts after the user approves."""
        with ctx.session() as s:
            run = PlanService(s, ctx.workspace_id, src).propose(
                ctx.check_run(run_id), summary, steps, assumptions, questions, stages, review
            )
            return {"status": "waiting_for_user_review", "phase": run.phase}

    @mcp.tool(structured_output=False)
    async def approve_tool_use(tool_name: str, input: dict[str, Any], tool_use_id: str | None = None) -> str:
        """Internal: Claude Code calls this tool to decide permission prompts of a coding run. Agents must
        not call it."""
        run_id = ctx.bound_run_id
        if not run_id:
            return json.dumps({"behavior": "deny", "message": "Agent Fleet: no run is bound to this session."})
        try:
            decision, approval_id = await anyio.to_thread.run_sync(
                _decide_and_request, ctx, run_id, tool_name, input, tool_use_id
            )
        except Exception as exc:  # never leave Claude Code without an answer
            log.exception("approve_tool_use failed")
            return json.dumps({"behavior": "deny", "message": f"Agent Fleet could not check this call: {exc}"})
        if decision.action == "allow":
            updated = dict(input)
            if tool_name == "Bash" and decision.command:
                updated["command"] = decision.command
            return json.dumps({"behavior": "allow", "updatedInput": updated})
        if decision.action == "deny":
            return json.dumps({"behavior": "deny", "message": f"Blocked by Agent Fleet: {decision.reason}."})
        assert approval_id is not None
        while True:
            await anyio.sleep(1.0)
            status, note, expired = await anyio.to_thread.run_sync(_poll_approval, ctx, approval_id)
            if status == ApprovalStatus.APPROVED:
                return json.dumps({"behavior": "allow", "updatedInput": dict(input)})
            if status == ApprovalStatus.REJECTED:
                if expired:
                    text = "No answer from the user within the time limit, so this was denied."
                else:
                    text = "The user denied this."
                if note:
                    text += f" The user's note: {note}"
                return json.dumps({"behavior": "deny", "message": text + " Do not try to work around it."})

    return mcp


def _decide_and_request(
    ctx: "ToolContext", run_id: str, tool_name: str, tool_input: dict[str, Any], tool_use_id: str | None
) -> tuple[Decision, str | None]:
    """Decide a tool call. For "ask", create the approval request. Runs in a worker thread."""
    settings = get_settings()
    with ctx.session() as s:
        run = s.get(Run, run_id)
        if run is None or run.status in RUN_TERMINAL:
            return Decision("deny", "the run has ended"), None
        root = run_folder(run.workspace_path, run.id, settings)
        run_dir = settings.data_dir / "runs" / run.id
        snapshot = None
        snapshot_file = run_dir / "scripts_snapshot.json"
        if snapshot_file.is_file():
            try:
                snapshot = json.loads(snapshot_file.read_text(encoding="utf-8"))
            except ValueError:
                snapshot = None
        decision = decide_tool_use(tool_name, tool_input, root, snapshot, extra_read_dirs=[run_dir])
        if decision.action != "ask":
            return decision, None
        approval = ApprovalService(s, ctx.workspace_id, EventSource.MCP).request(
            run.id,
            tool_name,
            tool_input,
            summarize_tool_use(tool_name, tool_input),
            decision.reason,
            tool_use_id,
        )
        return decision, approval.id


def _poll_approval(ctx: "ToolContext", approval_id: str) -> tuple[ApprovalStatus, str | None, bool]:
    """Status of an approval. Expires it (denied) when the time is over or the run has ended."""
    with ctx.session() as s:
        approval = s.get(ApprovalRequest, approval_id, populate_existing=True)
        if approval is None:
            return ApprovalStatus.REJECTED, None, False
        if approval.status != ApprovalStatus.PENDING:
            return approval.status, approval.decision_note, approval.decision_note == "No answer in time"
        run = s.get(Run, approval.run_id, populate_existing=True)
        if run is None or run.status in RUN_TERMINAL:
            return ApprovalStatus.REJECTED, "The run ended", False
        if approval.expires_at is not None and utcnow() >= approval.expires_at:
            ApprovalService(s, ctx.workspace_id, EventSource.MCP).decide(approval.id, False, expired=True)
            return ApprovalStatus.REJECTED, None, True
        return ApprovalStatus.PENDING, None, False


def context_from_env() -> ToolContext:
    workspace_id = os.environ.get("AGENT_FLEET_WORKSPACE_ID") or LOCAL_WORKSPACE_ID
    bound = os.environ.get("AGENT_FLEET_RUN_ID") or None
    return ToolContext(workspace_id=workspace_id, bound_run_id=bound)


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    transport = os.environ.get("AGENT_FLEET_MCP_TRANSPORT", "stdio")
    if transport != "stdio":
        # A remote transport needs real authentication first (see docs/MCP_INTEGRATION.md).
        sys.exit("Only the local stdio transport is enabled. Remote MCP needs authentication and is not enabled.")
    upgrade()
    ctx = context_from_env()
    log.info("agent-fleet MCP server starting (stdio), workspace=%s bound_run=%s", ctx.workspace_id, ctx.bound_run_id)
    apply_profile(build_server(ctx), os.environ.get("AGENT_FLEET_MCP_PROFILE")).run("stdio")


if __name__ == "__main__":
    main()
