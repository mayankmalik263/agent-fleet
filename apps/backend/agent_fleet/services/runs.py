"""Run lifecycle: creation, state transitions, completion, failure, cancellation and snapshots."""

import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.enums import (
    AgentStatus,
    ApprovalStatus,
    EventSource,
    EventType,
    ExecutionMode,
    PermissionPolicy,
    ProviderName,
    RunPhase,
    RunSource,
    RunStatus,
    TaskStatus,
)
from ..core.errors import RuntimeUnavailableError, ValidationFailedError
from ..core.redaction import redact_text
from ..core.state_machine import AGENT_TERMINAL, RUN_TERMINAL, TASK_TERMINAL, check_run_transition
from ..core.time import utcnow
from ..engines import get_engine
from ..models import Account, Agent, AgentMessage, ApprovalRequest, Run, RunAgentSpec, RunEvent, Task
from ..providers.codex_cli import NO_SECOND_OPINION, cached_codex, choose_model
from ..repositories import scoped
from .accounts import AccountService
from .events import EventService
from .routing import REVIEWER, plan_picks
from .workspace_paths import resolve_workspace_path, run_folder

MODEL_ALIASES = ("opus", "sonnet", "haiku")
# Subagents never use opus (the user's choice): opus only plans and coordinates.
SUBAGENT_MODELS = ("sonnet", "haiku")
MAX_TITLE = 200
MAX_DESCRIPTION = 20_000
# Coding runs: "quick" = one Sonnet session does the task (no planning step, no subagents); "plan" = the
# orchestrator plans agents, the user approves, then they build; "auto" = Agent Fleet picks one.
CODING_SIZES = ("auto", "quick", "plan")
QUICK_MAX_CHARS = 700
_BIG_TASK = re.compile(
    r"\b(apps?|application|website|web ?site|dashboard|landing page|redesign|refactor\w*|from scratch|"
    r"full[- ]stack|frontend|front-end|backend|back-end|database|authentication|login|several|multiple|"
    r"pages|screens|ui|ux|design\w*|migrat\w*|architecture)\b",
    re.IGNORECASE,
)
QUICK_PLAN = {"quick": True, "summary": "Quick run: one agent does the task, without a planning step.", "steps": []}


def choose_coding_size(description: str) -> str:
    """A cheap guess, no model call: short tasks without words of a big job are quick."""
    if len(description) > QUICK_MAX_CHARS or _BIG_TASK.search(description):
        return "plan"
    return "quick"


def is_quick(run: Run) -> bool:
    return run.quick_run


def _clean_text(value: str | None, field: str, limit: int, *, required: bool = True) -> str | None:
    if value is None or not value.strip():
        if required:
            raise ValidationFailedError(f"{field} must not be empty", details={"field": field})
        return None
    value = value.strip()
    if len(value) > limit:
        raise ValidationFailedError(f"{field} exceeds {limit} characters", details={"field": field})
    return value


@dataclass
class NewRun:
    task_description: str
    title: str | None = None
    source: RunSource = RunSource.DASHBOARD
    provider: ProviderName = ProviderName.CLAUDE_CODE_LOCAL
    workspace_path: str | None = None
    # None: AGENT_FLEET_DEFAULT_ORCHESTRATOR_MODEL.
    orchestrator_model: str | None = None
    # Local coding mode: plan first, the user approves, then build (needs AGENT_FLEET_LOCAL_CODING=true).
    coding_mode: bool = False
    # Coding runs only: "auto", "quick" or "plan" (see CODING_SIZES).
    coding_size: str = "auto"
    # None: AGENT_FLEET_DEFAULT_PERMISSION_POLICY.
    permission_policy: PermissionPolicy | None = None
    max_concurrent_agents: int | None = None
    confirm_workspace_edit: bool = False
    session_id: str | None = None
    web_access: bool | None = None
    retry_of_run_id: str | None = None
    continued_from_run_id: str | None = None
    usage_limit_pct: int | None = None
    token_budget: int | None = None
    # The account of the planner, or of the one agent of a quick run. None: the account of that role.
    account_id: str | None = None


class RunService:
    def __init__(self, session: Session, workspace_id: str, source: EventSource):
        self.session = session
        self.workspace_id = workspace_id
        self.source = source
        self.events = EventService(session)

    # ---------- creation ----------
    def create(self, data: NewRun) -> Run:
        scoped.get_workspace(self.session, self.workspace_id)
        description = _clean_text(data.task_description, "task_description", MAX_DESCRIPTION)
        assert description is not None
        title = _clean_text(data.title, "title", MAX_TITLE, required=False) or description.splitlines()[0][:80]
        settings = get_settings()
        if data.coding_size not in CODING_SIZES:
            raise ValidationFailedError(f"coding_size must be one of: {', '.join(CODING_SIZES)}")
        size = None
        if data.coding_mode:
            size = choose_coding_size(description) if data.coding_size == "auto" else data.coding_size
        account: Account | None = None
        account_model = ""
        if data.source != RunSource.CLAUDE_CODE:  # a session of the user already has its own account
            account, account_model = self._account(data.account_id, "builder" if size == "quick" else "planner")
        model = data.orchestrator_model or account_model
        if account is not None and account.engine != "claude":
            # Another tool names its own models. "default": the tool chooses.
            model = " ".join(model.split())[:64] or "default"
        elif not model:
            # A quick run needs no planner: Sonnet does the work (unless the user picked a model).
            model = "sonnet" if size == "quick" else settings.default_orchestrator_model
        if (account is None or account.engine == "claude") and model not in MODEL_ALIASES:
            raise ValidationFailedError(f"orchestrator_model must be one of: {', '.join(MODEL_ALIASES)}")
        if data.coding_mode and not settings.local_coding:
            raise ValidationFailedError(
                "Coding mode is off. Set AGENT_FLEET_LOCAL_CODING=true in .env and restart Agent Fleet.",
                details={"field": "coding_mode"},
            )
        if data.provider != ProviderName.CLAUDE_CODE_LOCAL:
            # Never fall back to a different provider silently.
            raise RuntimeUnavailableError(
                "The Anthropic API provider is not available in local mode. Use the local Claude Code provider."
            )
        max_agents = (
            settings.max_concurrent_agents if data.max_concurrent_agents is None else data.max_concurrent_agents
        )
        if not 1 <= max_agents <= 20:
            raise ValidationFailedError("max_concurrent_agents must be between 1 and 20")
        if data.usage_limit_pct is not None and not 1 <= data.usage_limit_pct <= 100:
            raise ValidationFailedError("usage_limit_pct must be between 1 and 100")
        if data.token_budget is not None and not 1_000 <= data.token_budget <= 100_000_000:
            raise ValidationFailedError("token_budget must be between 1,000 and 100,000,000 tokens")

        workspace_path = resolve_workspace_path(data.workspace_path, settings)
        policy = data.permission_policy or settings.default_permission_policy
        if data.coding_mode and policy != PermissionPolicy.WORKSPACE_EDIT:
            raise ValidationFailedError("Coding mode needs the workspace_edit policy", details={"field": "coding_mode"})
        # Without a workspace_path the runner gives the run its own empty folder in data/workspaces. Edits
        # there cannot touch the user's files, so they need no confirmation. Edits in a folder that the user
        # names need explicit confirmation. For runs started inside Claude Code the policy is informational:
        # Claude Code's own permission settings govern that session.
        runner_managed = data.source != RunSource.CLAUDE_CODE
        own_folder = runner_managed and workspace_path is None
        edit_confirmed = data.confirm_workspace_edit or own_folder
        if policy == PermissionPolicy.WORKSPACE_EDIT and runner_managed and not edit_confirmed:
            raise ValidationFailedError(
                "workspace_edit in your own folder needs explicit confirmation (confirm_workspace_edit=true)",
                details={"field": "confirm_workspace_edit"},
            )

        now = utcnow()
        run = Run(
            workspace_id=self.workspace_id,
            title=title,
            task_description=description,
            source=data.source,
            execution_mode=ExecutionMode.LOCAL_CLAUDE_CODE,
            provider=data.provider,
            status=RunStatus.QUEUED if runner_managed else RunStatus.RUNNING,
            workspace_path=workspace_path,
            permission_policy=policy,
            orchestrator_model=model,
            account_id=account.id if account else None,
            max_concurrent_agents=max_agents,
            coding_mode=data.coding_mode,
            phase=(RunPhase.BUILD.value if size == "quick" else RunPhase.PLANNING.value) if data.coding_mode else None,
            plan_json=dict(QUICK_PLAN) if size == "quick" else None,
            paused_seconds=0,
            web_access=settings.allow_web_tools if data.web_access is None else data.web_access,
            retry_of_run_id=data.retry_of_run_id,
            continued_from_run_id=data.continued_from_run_id,
            usage_limit_pct=data.usage_limit_pct,
            token_budget=data.token_budget,
            session_id=_clean_text(data.session_id, "session_id", 64, required=False),
            started_at=None if runner_managed else now,
            attempt_count=0,
            event_seq=0,
            cancel_requested=False,
        )
        self.session.add(run)
        self.session.flush()
        self.events.emit(
            run,
            EventType.RUN_CREATED,
            f"Run created: {title}",
            source=self.source,
            payload={
                "source": data.source.value,
                "permission_policy": policy.value,
                "orchestrator_model": model,
                "coding_mode": data.coding_mode,
                "coding_size": size,
                "web_access": run.web_access,
                "retry_of_run_id": data.retry_of_run_id,
                "continued_from_run_id": data.continued_from_run_id,
                "usage_limit_pct": data.usage_limit_pct,
                "token_budget": data.token_budget,
            },
        )
        if policy == PermissionPolicy.WORKSPACE_EDIT:
            if own_folder:
                where = "the run's own folder (data/workspaces)"
            else:
                where = workspace_path or "the Claude Code session's folder"
            approval = ApprovalRequest(
                workspace_id=self.workspace_id,
                run_id=run.id,
                action_type="workspace_edit",
                description=f"Allow file edits inside {where}",
                status=ApprovalStatus.APPROVED if edit_confirmed else ApprovalStatus.PENDING,
                resolved_at=now if edit_confirmed else None,
            )
            self.session.add(approval)
            self.session.flush()
            if edit_confirmed:
                self.events.emit(
                    run,
                    EventType.APPROVAL_APPROVED,
                    "Edits allowed in the run's own folder (default)"
                    if own_folder and not data.confirm_workspace_edit
                    else "Workspace edit confirmed by the user",
                    source=self.source,
                    payload={"approval_id": approval.id},
                )
        if runner_managed:
            self.events.emit(run, EventType.RUN_QUEUED, "Run queued for the local runner", source=self.source)
        else:
            self.events.emit(run, EventType.RUN_STARTED, "Run started from Claude Code", source=self.source)
        return run

    def _account(self, account_id: str | None, role: str) -> tuple[Account | None, str]:
        """The account of the run's own session, and the model that the user set for this role."""
        accounts = AccountService(self.session, self.workspace_id)
        if account_id:
            account, model = accounts.usable(account_id), ""
        else:
            pick = accounts.roles()[role]
            if not pick["account_id"]:
                return None, ""
            account, model = accounts.get(pick["account_id"]), pick["model"]
        if role == "planner" and not get_engine(account.engine).can_plan:
            raise ValidationFailedError(
                "Only a Claude account can plan a team run. Choose a quick run for the other accounts.",
                details={"field": "account_id"},
            )
        return account, model

    # ---------- transitions ----------
    def transition(
        self,
        run: Run,
        target: RunStatus,
        message: str,
        *,
        payload: dict[str, Any] | None = None,
        event_type: EventType | None = None,
    ) -> Run:
        check_run_transition(run.status, target)
        previous = run.status
        run.status = target
        now = utcnow()
        if target in (RunStatus.PLANNING, RunStatus.RUNNING) and run.started_at is None:
            run.started_at = now
        if target in RUN_TERMINAL:
            run.completed_at = now
            run.lease_expires_at = None
        etype = event_type or {
            RunStatus.RUNNING: EventType.RUN_STARTED
            if previous in (RunStatus.QUEUED, RunStatus.PLANNING)
            else EventType.RUN_STATUS_CHANGED,
            RunStatus.COMPLETED: EventType.RUN_COMPLETED,
            RunStatus.FAILED: EventType.RUN_FAILED,
            RunStatus.CANCELLED: EventType.RUN_CANCELLED,
            RunStatus.QUEUED: EventType.RUN_QUEUED,
        }.get(target, EventType.RUN_STATUS_CHANGED)
        self.events.emit(
            run,
            etype,
            message,
            source=self.source,
            payload={"from": previous.value, "to": target.value, **(payload or {})},
        )
        return run

    def expire_approvals(self, run: Run, note: str) -> None:
        """Pending approvals of a run that ended can never be answered: close them."""
        pending = self.session.scalars(
            select(ApprovalRequest).where(
                ApprovalRequest.run_id == run.id, ApprovalRequest.status == ApprovalStatus.PENDING
            )
        ).all()
        now = utcnow()
        for approval in pending:
            approval.status = ApprovalStatus.REJECTED
            approval.resolved_at = now
            approval.decision_note = note
        run.waiting_since = None

    # ---------- coding runs: plan review ----------
    def approve_plan(
        self, run_id: str, second_opinion_model: str = "", routing: dict[str, dict[str, Any]] | None = None
    ) -> Run:
        """The user approved the plan: queue the build phase. second_opinion_model: the ChatGPT model
        for the blind review, "off" to skip it, or empty for the default. routing: the account and model of
        each agent that the user changed; the others use the account of their role."""
        run = self._plan_review_run(run_id)
        choice = second_opinion_model.strip().lower()
        plan = dict(run.plan_json or {})
        plan.pop("second_opinion_model", None)
        settings = get_settings()
        specs = self.session.scalars(select(RunAgentSpec).where(RunAgentSpec.run_id == run.id)).all()
        roles = {spec.name: spec.base_role for spec in specs}
        if plan.get("review", True):
            roles[REVIEWER] = REVIEWER
        run.routing_json = plan_picks(self.session, self.workspace_id, roles, routing)
        if not choice and run.routing_json.get(REVIEWER, {}).get("engine") == "codex":
            choice = NO_SECOND_OPINION  # ChatGPT reviews already; a second ChatGPT review adds little
        if choice == NO_SECOND_OPINION:
            plan["second_opinion_model"] = choice
        elif settings.second_opinion and plan.get("review", True):
            info = cached_codex()
            try:
                if info.ready:
                    plan["second_opinion_model"] = choose_model(choice, info, settings)
            except ValueError as exc:
                if choice:
                    raise ValidationFailedError(str(exc), details={"field": "second_opinion_model"}) from exc
        run.plan_json = plan
        run.phase = RunPhase.BUILD.value
        run.attempt_count = 0
        self.events.emit(
            run, EventType.APPROVAL_APPROVED, "Plan approved by the user", source=self.source, payload={"kind": "plan"}
        )
        return self.transition(run, RunStatus.QUEUED, "Build phase queued")

    def revise_plan(self, run_id: str, message: str) -> Run:
        """The user asked for changes: queue the planning phase again with the user's message."""
        run = self._plan_review_run(run_id)
        text = _clean_text(message, "message", 5_000)
        plan = dict(run.plan_json or {})
        revisions = list(plan.get("revisions") or [])
        revisions.append({"message": text, "at": utcnow().isoformat()})
        plan["revisions"] = revisions
        plan["pending_revision"] = text
        run.plan_json = plan
        run.phase = RunPhase.PLANNING.value
        run.attempt_count = 0
        self.events.emit(
            run,
            EventType.APPROVAL_REJECTED,
            "The user asked for changes to the plan",
            source=self.source,
            payload={"kind": "plan", "message": (text or "")[:500]},
        )
        return self.transition(run, RunStatus.QUEUED, "Planning queued again with the user's changes")

    def _plan_review_run(self, run_id: str) -> Run:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        if not run.coding_mode or run.phase != RunPhase.PLAN_REVIEW.value or run.status != RunStatus.AWAITING_APPROVAL:
            raise ValidationFailedError("This run has no plan that waits for your review")
        return run

    def complete(self, run_id: str, final_summary: str) -> Run:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        summary = _clean_text(final_summary, "final_summary", MAX_DESCRIPTION)
        run.final_summary = redact_text(summary or "", MAX_DESCRIPTION)
        self.expire_approvals(run, "The run ended before an answer")
        self.transition(
            run, RunStatus.COMPLETED, "Run completed", payload={"summary_preview": summary[:300] if summary else ""}
        )
        self.close_agents(run, AgentStatus.COMPLETED, "closed when the run completed")
        return run

    def fail(self, run_id: str, error_message: str) -> Run:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        error = _clean_text(error_message, "error_message", MAX_DESCRIPTION)
        run.error_message = redact_text(error or "", MAX_DESCRIPTION)
        self.expire_approvals(run, "The run ended before an answer")
        self.transition(run, RunStatus.FAILED, f"Run failed: {(error or '')[:300]}")
        self.close_agents(run, AgentStatus.CANCELLED, "stopped because the run failed")
        self.close_tasks(run, "stopped because the run failed")
        return run

    def cancel(self, run_id: str, reason: str = "Cancelled by the user") -> Run:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        run.cancel_requested = True
        self.expire_approvals(run, "The run was cancelled")
        self.transition(run, RunStatus.CANCELLED, reason)
        self.close_agents(run, AgentStatus.CANCELLED, "stopped because the run was cancelled")
        self.close_tasks(run, "stopped because the run was cancelled")
        return run

    def retry(
        self,
        run_id: str,
        task_id: str | None = None,
        web_access: bool | None = None,
        remove_usage_limit: bool = False,
    ) -> Run:
        """Queue a new run that repeats a finished run, or only one of its tasks.

        A Claude Code session cannot continue after it ends, so a retry is always a new run. The new run
        keeps the settings of the original run and points back to it with retry_of_run_id.
        """
        old = scoped.get_run(self.session, self.workspace_id, run_id)
        if old.status not in RUN_TERMINAL:
            raise ValidationFailedError("Only a finished run (completed, failed or cancelled) can be retried")
        if old.source == RunSource.CLAUDE_CODE:
            raise ValidationFailedError("Runs started inside Claude Code cannot be retried from Agent Fleet")
        if task_id is None:
            title = f"Retry: {old.title}"
            description = old.task_description
        else:
            task = scoped.get_task(self.session, self.workspace_id, task_id, old.id)
            title = f"Retry task: {task.title}"
            notes = [
                "Retry one task of an earlier Agent Fleet run. Do this task again and give a full result.",
                "",
                f"GOAL OF THE EARLIER RUN:\n{old.task_description}",
                "",
                f"TASK TO RETRY: {task.title}",
            ]
            if task.description:
                notes.append(task.description)
            if task.error_message:
                notes += ["", f"WHY IT FAILED LAST TIME: {task.error_message}"]
            elif task.result_summary:
                notes += ["", f"LAST RESULT (not good enough): {task.result_summary}"]
            description = "\n".join(notes)
        return self.create(
            NewRun(
                task_description=description[:MAX_DESCRIPTION],
                title=title[:MAX_TITLE],
                source=RunSource.DASHBOARD,
                provider=old.provider,
                workspace_path=old.workspace_path,
                orchestrator_model=old.orchestrator_model,
                account_id=self._still_there(old.account_id),
                permission_policy=old.permission_policy,
                max_concurrent_agents=old.max_concurrent_agents,
                coding_mode=old.coding_mode,
                coding_size="quick" if is_quick(old) else "plan",
                # The user confirmed the edit policy for the original run.
                confirm_workspace_edit=old.permission_policy == PermissionPolicy.WORKSPACE_EDIT,
                web_access=old.web_access if web_access is None else web_access,
                usage_limit_pct=None if remove_usage_limit else old.usage_limit_pct,
                token_budget=None if remove_usage_limit else old.token_budget,
                retry_of_run_id=old.id,
            )
        )

    def _still_there(self, account_id: str | None) -> str | None:
        account = self.session.get(Account, account_id) if account_id else None
        return account.id if account and account.enabled and account.removed_at is None else None

    def continue_run(self, run_id: str, message: str, web_access: bool | None = None) -> Run:
        """Queue a new run that answers a follow-up message to a finished run.

        A Claude Code session cannot continue after it ends, so a follow-up is a new run. It works in the
        same folder (earlier files stay available), keeps the settings, and links back with
        continued_from_run_id. The runner puts the earlier turns into its prompt (see thread()).
        """
        old = scoped.get_run(self.session, self.workspace_id, run_id)
        if old.status not in RUN_TERMINAL:
            raise ValidationFailedError("Wait until the run has finished before you send a follow-up")
        if old.source == RunSource.CLAUDE_CODE:
            raise ValidationFailedError("Runs started inside Claude Code cannot be continued from Agent Fleet")
        text = _clean_text(message, "message", MAX_DESCRIPTION)
        assert text is not None
        settings = get_settings()
        folder = run_folder(old.workspace_path, old.id, settings)
        folder.mkdir(parents=True, exist_ok=True)
        first_line = text.splitlines()[0] if text.splitlines() else text
        return self.create(
            NewRun(
                task_description=text,
                title=f"Follow-up: {first_line}"[:MAX_TITLE],
                source=RunSource.DASHBOARD,
                provider=old.provider,
                workspace_path=str(folder),
                orchestrator_model=old.orchestrator_model,
                account_id=self._still_there(old.account_id),
                permission_policy=old.permission_policy,
                max_concurrent_agents=old.max_concurrent_agents,
                coding_mode=old.coding_mode,
                # The same folder as the earlier run: its own folder, or one the user already confirmed.
                confirm_workspace_edit=old.permission_policy == PermissionPolicy.WORKSPACE_EDIT,
                web_access=old.web_access if web_access is None else web_access,
                usage_limit_pct=old.usage_limit_pct,
                token_budget=old.token_budget,
                continued_from_run_id=old.id,
            )
        )

    def thread(self, run_id: str, limit: int = 20) -> list[Run]:
        """The conversation that a run belongs to, oldest run first (the run itself is last)."""
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        chain = [run]
        seen = {run.id}
        while chain[0].continued_from_run_id and len(chain) < limit:
            earlier = self.session.get(Run, chain[0].continued_from_run_id)
            if earlier is None or earlier.workspace_id != self.workspace_id or earlier.id in seen:
                break
            seen.add(earlier.id)
            chain.insert(0, earlier)
        return chain

    def close_agents(self, run: Run, status: AgentStatus, reason: str) -> None:
        """Agents that never reported an end are closed with a flag that says so (no invented outcome)."""
        agents = self.session.scalars(select(Agent).where(Agent.run_id == run.id)).all()
        now = utcnow()
        for agent in agents:
            if agent.status in AGENT_TERMINAL:
                continue
            explicit_root = agent.id == run.root_agent_id and status == AgentStatus.COMPLETED
            previous = agent.status
            agent.status = status
            agent.completed_at = now
            agent.current_task_id = None
            etype = EventType.AGENT_COMPLETED if status == AgentStatus.COMPLETED else EventType.AGENT_STATUS_CHANGED
            self.events.emit(
                run,
                etype,
                f"{agent.name} {reason}",
                source=self.source,
                agent_id=agent.id,
                parent_agent_id=agent.parent_agent_id,
                payload={"from": previous.value, "to": status.value, "implicit": not explicit_root},
            )

    def close_tasks(self, run: Run, reason: str) -> None:
        tasks = self.session.scalars(select(Task).where(Task.run_id == run.id)).all()
        now = utcnow()
        for task in tasks:
            if task.status in TASK_TERMINAL:
                continue
            previous = task.status
            task.status = TaskStatus.CANCELLED
            task.completed_at = now
            self.events.emit(
                run,
                EventType.TASK_STATUS_CHANGED,
                f"Task '{task.title}' {reason}",
                source=self.source,
                task_id=task.id,
                agent_id=task.assigned_agent_id,
                payload={"from": previous.value, "to": TaskStatus.CANCELLED.value, "implicit": True},
            )

    # ---------- reads ----------
    def snapshot(self, run_id: str, *, recent_messages: int = 50) -> dict[str, Any]:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        agents = list(self.session.scalars(select(Agent).where(Agent.run_id == run.id).order_by(Agent.created_at)))
        tasks = list(self.session.scalars(select(Task).where(Task.run_id == run.id).order_by(Task.created_at)))
        messages = list(
            self.session.scalars(
                select(AgentMessage)
                .where(AgentMessage.run_id == run.id)
                .order_by(AgentMessage.timestamp.desc())
                .limit(recent_messages)
            )
        )[::-1]
        event_counts = dict(
            self.session.execute(
                select(RunEvent.event_type, func.count()).where(RunEvent.run_id == run.id).group_by(RunEvent.event_type)
            ).all()
        )
        return {
            "run": run,
            "agents": agents,
            "hierarchy": build_hierarchy(agents),
            "tasks": tasks,
            "recent_messages": messages,
            "event_counts": event_counts,
            "total_events": run.event_seq,
            "agent_status_counts": _count(a.status.value for a in agents),
            "task_status_counts": _count(t.status.value for t in tasks),
        }


def _count(values: Any) -> dict[str, int]:
    out: dict[str, int] = {}
    for v in values:
        out[v] = out.get(v, 0) + 1
    return out


def build_hierarchy(agents: list[Agent]) -> list[dict[str, Any]]:
    """Nested tree of agents by parent_agent_id. Agents whose parent is unknown become roots."""
    ids = {a.id for a in agents}
    children: dict[str | None, list[Agent]] = {}
    for agent in agents:
        key = agent.parent_agent_id if agent.parent_agent_id in ids else None
        children.setdefault(key, []).append(agent)

    def node(agent: Agent, depth: int) -> dict[str, Any]:
        kids = children.get(agent.id, []) if depth < 50 else []
        return {"agent_id": agent.id, "name": agent.name, "children": [node(k, depth + 1) for k in kids]}

    return [node(a, 0) for a in children.get(None, [])]
