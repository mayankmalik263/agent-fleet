"""An account has no room left during a run: ask the user which account goes on, and wait for the answer."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING

from ..core.enums import ApprovalStatus, EventSource
from ..core.errors import AgentFleetError
from ..core.time import utcnow
from ..database import session_scope
from ..engines.base import looks_like_limit
from ..models import Account, ApprovalRequest
from ..providers.base import ExecutionOutcome
from ..services.accounts import refresh_later
from ..services.approvals import ApprovalService
from ..services.routing import Route, load_route

if TYPE_CHECKING:
    from .worker import Runner

log = logging.getLogger("agent_fleet.runner.switching")

ASK_EVERY = 1.0


def out_of_room(outcome: ExecutionOutcome, api_errors: list[str]) -> bool:
    """The session ended because the account reached its limit (not the run's own budget, not Stop)."""
    if outcome.success or outcome.cancelled or outcome.timed_out:
        return False
    return outcome.limited or "rate_limit" in api_errors or looks_like_limit(outcome.error or "")


async def ask_for_account(
    runner: "Runner",
    run_id: str,
    route: Route,
    agent_name: str,
    keep_going: Callable[[], Awaitable[bool]],
    *,
    must_plan: bool = False,
) -> Route | None:
    """The route that the user chose, or None (no, no answer in time, or the run was stopped)."""

    def ask() -> str | None:
        with session_scope(runner.factory) as s:
            account = s.get(Account, route.ref.id)
            if account is not None:
                refresh_later([account], force=True)
            try:
                approval = ApprovalService(s, runner.workspace_id, EventSource.RUNNER).request_switch(
                    run_id, route.ref.id, route.ref.label, agent_name, must_plan=must_plan
                )
            except AgentFleetError:
                return None  # the run ended
            return approval.id

    def answer(approval_id: str) -> tuple[bool, Route | None]:
        with session_scope(runner.factory) as s:
            approval = s.get(ApprovalRequest, approval_id)
            if approval is None:
                return True, None
            if approval.status == ApprovalStatus.PENDING:
                if approval.expires_at and approval.expires_at <= utcnow():
                    ApprovalService(s, runner.workspace_id, EventSource.RUNNER).decide(approval_id, False, expired=True)
                    return True, None
                return False, None
            if approval.status != ApprovalStatus.APPROVED:
                return True, None
            return True, load_route(s, runner.workspace_id, (approval.tool_input_json or {}).get("chosen"))

    approval_id = await asyncio.to_thread(ask)
    if approval_id is None:
        return None
    log.info("run %s waits for an account", run_id)
    while True:
        done, chosen = await asyncio.to_thread(answer, approval_id)
        if done:
            return chosen
        if not await keep_going():
            return None
        await asyncio.sleep(ASK_EVERY)
