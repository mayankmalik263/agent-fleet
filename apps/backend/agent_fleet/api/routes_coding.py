"""Local coding mode: app settings, the folder check, plan review, saved agents and command approvals."""

from typing import Any

from fastapi import APIRouter
from sqlalchemy import select

from ..core.config import get_settings
from ..core.enums import ApprovalStatus, EventSource
from ..models import ApprovalRequest, Run
from ..schemas import (
    AccountSwitch,
    AppConfigRead,
    ApprovalDecision,
    ApprovalRead,
    FolderCheckRead,
    FolderCheckRequest,
    PlanApprove,
    PlanRead,
    PlanRevise,
    RunRead,
)
from ..services import skills as skill_service
from ..services.approvals import ANSWERABLE, ApprovalService
from ..services.plans import PlanService
from ..services.runs import RunService
from ..services.workspace_paths import check_folder, git_init
from .deps import DB, WorkspaceId, WriteDB

router = APIRouter(prefix="/api/v1", tags=["coding"])


@router.get("/config", response_model=AppConfigRead)
def app_config() -> dict[str, Any]:
    """Settings that the dashboard needs (no secrets)."""
    settings = get_settings()
    return {
        "local_coding": settings.local_coding,
        "default_orchestrator_model": settings.default_orchestrator_model,
        "max_concurrent_agents": settings.max_concurrent_agents,
        "run_timeout_seconds": settings.run_timeout_seconds,
        "approval_timeout_seconds": settings.approval_timeout_seconds,
        "allowed_skills": [s.name for s in skill_service.available_skills(settings)],
    }


# ---------- folders ----------
@router.post("/workspace/check", response_model=FolderCheckRead)
def workspace_check(body: FolderCheckRequest) -> dict[str, Any]:
    """Can Agent Fleet use this folder? Green (ok) or red (with the reason) in the New Run form."""
    return check_folder(body.path).as_dict()


@router.post("/workspace/git-init", response_model=FolderCheckRead)
def workspace_git_init(body: FolderCheckRequest) -> dict[str, Any]:
    """The "Start Git here" button: git init in a folder that passes the check."""
    return git_init(body.path).as_dict()


@router.get("/workspace/recent", response_model=list[str])
def recent_workspaces(db: DB, workspace_id: WorkspaceId, limit: int = 8) -> list[str]:
    """Folders of recent runs (newest first, no duplicates, no run-own folders)."""
    rows = db.scalars(
        select(Run.workspace_path)
        .where(Run.workspace_id == workspace_id, Run.workspace_path.is_not(None))
        .order_by(Run.created_at.desc())
        .limit(200)
    ).all()
    data_dir = str(get_settings().data_dir.resolve())
    seen: list[str] = []
    for path in rows:
        if path and path not in seen and not path.startswith(data_dir):
            seen.append(path)
        if len(seen) >= max(1, min(limit, 20)):
            break
    return seen


# ---------- plan review ----------
@router.get("/runs/{run_id}/plan", response_model=PlanRead)
def get_plan(run_id: str, db: DB, workspace_id: WorkspaceId) -> dict[str, Any]:
    return PlanService(db, workspace_id, EventSource.API).read(run_id)


@router.post("/runs/{run_id}/plan/approve", response_model=RunRead)
def approve_plan(run_id: str, db: WriteDB, workspace_id: WorkspaceId, body: PlanApprove | None = None) -> Run:
    body = body or PlanApprove()
    routing = {name: route.model_dump() for name, route in body.routing.items()}
    run = RunService(db, workspace_id, EventSource.API).approve_plan(run_id, body.second_opinion_model, routing)
    db.commit()
    return run


@router.post("/runs/{run_id}/plan/revise", response_model=RunRead)
def revise_plan(run_id: str, body: PlanRevise, db: WriteDB, workspace_id: WorkspaceId) -> Run:
    run = RunService(db, workspace_id, EventSource.API).revise_plan(run_id, body.message)
    db.commit()
    return run


@router.post("/runs/{run_id}/plan/copy-briefs")
def copy_briefs(run_id: str, db: DB, workspace_id: WorkspaceId) -> dict[str, str]:
    return {"path": PlanService(db, workspace_id, EventSource.API).copy_briefs(run_id)}


@router.post("/runs/{run_id}/agents/{name}/save")
def save_agent(run_id: str, name: str, db: DB, workspace_id: WorkspaceId) -> dict[str, str]:
    """ "Save this agent": keep a planned agent as a reusable role for later runs."""
    return {"path": PlanService(db, workspace_id, EventSource.API).save_agent(run_id, name)}


# ---------- command approvals ----------
@router.get("/approvals/pending", response_model=list[ApprovalRead])
def pending_approvals(db: DB, workspace_id: WorkspaceId) -> list[ApprovalRequest]:
    """All command approvals that wait for the user, oldest first (all runs)."""
    return list(
        db.scalars(
            select(ApprovalRequest)
            .where(
                ApprovalRequest.workspace_id == workspace_id,
                ApprovalRequest.status == ApprovalStatus.PENDING,
                ApprovalRequest.action_type.in_(ANSWERABLE),
            )
            .order_by(ApprovalRequest.created_at)
        )
    )


@router.post("/approvals/{approval_id}/approve", response_model=ApprovalRead)
def approve(approval_id: str, body: ApprovalDecision, db: WriteDB, workspace_id: WorkspaceId) -> ApprovalRequest:
    approval = ApprovalService(db, workspace_id, EventSource.API).decide(approval_id, True, body.note)
    db.commit()
    return approval


@router.post("/approvals/{approval_id}/switch", response_model=ApprovalRead)
def switch_account(approval_id: str, body: AccountSwitch, db: WriteDB, workspace_id: WorkspaceId) -> ApprovalRequest:
    """An account has no room left: the run goes on with this account."""
    approval = ApprovalService(db, workspace_id, EventSource.API).switch(approval_id, body.account_id, body.model)
    db.commit()
    return approval


@router.post("/approvals/{approval_id}/deny", response_model=ApprovalRead)
def deny(approval_id: str, body: ApprovalDecision, db: WriteDB, workspace_id: WorkspaceId) -> ApprovalRequest:
    approval = ApprovalService(db, workspace_id, EventSource.API).decide(approval_id, False, body.note)
    db.commit()
    return approval
