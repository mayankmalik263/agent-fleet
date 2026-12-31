"""Command approvals of local coding runs.

An agent's tool call that needs the user becomes a pending ApprovalRequest. The run shows
"awaiting_approval" while any request waits, and the waiting time does not count toward the run timeout.
The user answers in the dashboard (approve or deny). A request without an answer expires after
AGENT_FLEET_APPROVAL_TIMEOUT_SECONDS and counts as denied.
"""

from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.enums import ApprovalStatus, EventSource, EventType, RunPhase, RunStatus
from ..core.errors import NotFoundError, ValidationFailedError
from ..core.redaction import redact_text
from ..core.state_machine import RUN_TERMINAL
from ..core.time import utcnow
from ..engines import get_engine
from ..models import Agent, ApprovalRequest, Run, RunEvent
from ..repositories import scoped
from .accounts import AccountService
from .events import EventService
from .runs import RunService

TOOL_USE = "tool_use"
SWITCH_ACCOUNT = "switch_account"
ANSWERABLE = (TOOL_USE, SWITCH_ACCOUNT)
SWITCH_SECONDS = 12 * 3600  # a full account can need hours, so this question waits longer than a command


class ApprovalService:
    def __init__(self, session: Session, workspace_id: str, source: EventSource):
        self.session = session
        self.workspace_id = workspace_id
        self.source = source
        self.events = EventService(session)

    def _agent_name(self, run: Run, tool_use_id: str | None) -> str | None:
        """The agent that made the tool call (the stream mapper records each tool start)."""
        if not tool_use_id:
            return None
        event = self.session.scalar(
            select(RunEvent).where(
                RunEvent.run_id == run.id, RunEvent.idempotency_key == f"stream:tool:{tool_use_id}:start"
            )
        )
        if event is None or not event.agent_id:
            return None
        agent = self.session.get(Agent, event.agent_id)
        return agent.name if agent else None

    def request(
        self,
        run_id: str,
        tool_name: str,
        tool_input: dict[str, Any],
        summary: str,
        reason: str,
        tool_use_id: str | None = None,
    ) -> ApprovalRequest:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        if run.status in RUN_TERMINAL:
            raise ValidationFailedError("The run has ended")
        now = utcnow()
        approval = ApprovalRequest(
            workspace_id=self.workspace_id,
            run_id=run.id,
            action_type=TOOL_USE,
            description=redact_text(summary, 2_000),
            status=ApprovalStatus.PENDING,
            tool_name=tool_name[:64],
            tool_input_json={k: redact_text(str(v), 4_000) for k, v in tool_input.items()},
            tool_use_id=(tool_use_id or "")[:64] or None,
            agent_name=self._agent_name(run, tool_use_id),
            reason=reason[:1_000],
            expires_at=now + timedelta(seconds=get_settings().approval_timeout_seconds),
        )
        self.session.add(approval)
        self.session.flush()
        if run.waiting_since is None:
            run.waiting_since = now
        if run.status == RunStatus.RUNNING:
            RunService(self.session, self.workspace_id, self.source).transition(
                run, RunStatus.AWAITING_APPROVAL, "Waiting for your approval"
            )
        self.events.emit(
            run,
            EventType.APPROVAL_REQUESTED,
            f"Approval needed: {approval.description[:200]}",
            source=self.source,
            payload={
                "approval_id": approval.id,
                "tool_name": approval.tool_name,
                "agent_name": approval.agent_name,
                "reason": approval.reason,
            },
        )
        return approval

    def request_switch(
        self, run_id: str, account_id: str, label: str, agent_name: str, *, must_plan: bool = False
    ) -> ApprovalRequest:
        """An account has no room left: ask the user which account goes on with the run."""
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        if run.status in RUN_TERMINAL:
            raise ValidationFailedError("The run has ended")
        now = utcnow()
        others = [
            {"id": a.id, "label": a.label, "engine": a.engine}
            for a in AccountService(self.session, self.workspace_id).with_room(besides=account_id)
            if not must_plan or get_engine(a.engine).can_plan
        ]
        approval = ApprovalRequest(
            workspace_id=self.workspace_id,
            run_id=run.id,
            action_type=SWITCH_ACCOUNT,
            description=f"{label} has no room left. Which account goes on?",
            status=ApprovalStatus.PENDING,
            tool_name=SWITCH_ACCOUNT,
            tool_input_json={"account_id": account_id, "label": label, "others": others, "must_plan": must_plan},
            agent_name=agent_name[:120],
            reason="Your work moves to another account only when you say so.",
            expires_at=now + timedelta(seconds=SWITCH_SECONDS),
        )
        self.session.add(approval)
        self.session.flush()
        if run.waiting_since is None:
            run.waiting_since = now
        runs = RunService(self.session, self.workspace_id, self.source)
        if run.status == RunStatus.PLANNING:
            runs.transition(run, RunStatus.RUNNING, "The session started")
        if run.status == RunStatus.RUNNING:
            runs.transition(run, RunStatus.AWAITING_APPROVAL, "Waiting for your choice of account")
        self.events.emit(
            run,
            EventType.APPROVAL_REQUESTED,
            approval.description,
            source=self.source,
            payload={"approval_id": approval.id, "kind": SWITCH_ACCOUNT, "agent_name": approval.agent_name},
        )
        return approval

    def switch(self, approval_id: str, account_id: str, model: str = "") -> ApprovalRequest:
        """The user chose the account that goes on (it can be the same account again)."""
        approval = self.get(approval_id)
        if approval.action_type != SWITCH_ACCOUNT:
            raise ValidationFailedError("This request does not ask for an account")
        account = AccountService(self.session, self.workspace_id).usable(account_id)
        asked = approval.tool_input_json or {}
        if asked.get("must_plan") and not get_engine(account.engine).can_plan:
            raise ValidationFailedError("Only a Claude account can plan a team run.")
        approval.tool_input_json = {**asked, "chosen": {"account_id": account.id, "model": model.strip()[:120]}}
        return self.decide(approval_id, True, f"Goes on with {account.label}")

    def get(self, approval_id: str) -> ApprovalRequest:
        approval = self.session.get(ApprovalRequest, scoped.parse_id(approval_id, "approval_id"))
        if approval is None or approval.workspace_id != self.workspace_id:
            raise NotFoundError("approval not found")
        return approval

    def decide(
        self, approval_id: str, approve: bool, note: str | None = None, *, expired: bool = False
    ) -> ApprovalRequest:
        approval = self.get(approval_id)
        if approval.status != ApprovalStatus.PENDING:
            raise ValidationFailedError("This request was already answered")
        if approval.action_type not in ANSWERABLE:
            raise ValidationFailedError("This request cannot be answered here")
        run = scoped.get_run(self.session, self.workspace_id, approval.run_id)
        now = utcnow()
        approval.status = ApprovalStatus.APPROVED if approve else ApprovalStatus.REJECTED
        approval.resolved_at = now
        approval.decision_note = (note or ("No answer in time" if expired else None) or "")[:2_000] or None
        if expired:
            message = f"No answer in time, denied: {approval.description[:160]}"
        else:
            message = f"{'Allowed' if approve else 'Denied'} by the user: {approval.description[:160]}"
        self.events.emit(
            run,
            EventType.APPROVAL_APPROVED if approve else EventType.APPROVAL_REJECTED,
            message,
            source=self.source,
            payload={"approval_id": approval.id, "expired": expired, "note": approval.decision_note},
        )
        self.session.flush()
        self._resume_if_done(run)
        return approval

    def _resume_if_done(self, run: Run) -> None:
        still_waiting = self.session.scalar(
            select(ApprovalRequest.id).where(
                ApprovalRequest.run_id == run.id,
                ApprovalRequest.status == ApprovalStatus.PENDING,
                ApprovalRequest.action_type.in_(ANSWERABLE),
            )
        )
        if still_waiting:
            return
        if run.waiting_since is not None:
            waited = utcnow() - run.waiting_since
            run.paused_seconds = (run.paused_seconds or 0) + max(0, int(waited.total_seconds()))
            run.waiting_since = None
        if run.status == RunStatus.AWAITING_APPROVAL and run.phase != RunPhase.PLAN_REVIEW.value:
            RunService(self.session, self.workspace_id, self.source).transition(
                run, RunStatus.RUNNING, "Approval answered; the run continues"
            )

    def pending(self, run_id: str) -> list[ApprovalRequest]:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        return list(
            self.session.scalars(
                select(ApprovalRequest)
                .where(ApprovalRequest.run_id == run.id, ApprovalRequest.status == ApprovalStatus.PENDING)
                .order_by(ApprovalRequest.created_at)
            )
        )


def paused_seconds(run: Run) -> float:
    """Time that the run waited for the user's approvals, including a wait that is still open."""
    total = float(run.paused_seconds or 0)
    if run.waiting_since is not None:
        total += max(0.0, (utcnow() - run.waiting_since).total_seconds())
    return total
