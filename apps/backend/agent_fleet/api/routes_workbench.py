"""Accounts, usage, chats, schedules and projects."""

from typing import Any

from fastapi import APIRouter, Query, Request
from sqlalchemy.orm import Session

from ..core.errors import ConflictError
from ..engines import all_engines
from ..models import Chat, ChatTurn, Schedule
from ..schemas.workbench import (
    AccountCreate,
    AccountOrder,
    AccountUpdate,
    ChatAllow,
    ChatCreate,
    ChatGoOn,
    ChatRead,
    ChatRow,
    ChatSend,
    ChatTurnRead,
    ChatUpdate,
    ProjectFolder,
    ProjectSetup,
    RolesUpdate,
    ScheduleCreate,
    ScheduleRead,
    ScheduleUpdate,
    WorkflowStart,
)
from ..services import factories, live, token_usage
from ..services.accounts import AccountService, as_dict, open_sign_in, refresh, refresh_later, to_ref
from ..services.chat_worker import ChatWorker
from ..services.chats import ChatService, ScheduleService
from .deps import DB, WorkspaceId, WriteDB

router = APIRouter(prefix="/api/v1", tags=["workbench"])


def _worker(request: Request) -> ChatWorker | None:
    return getattr(request.app.state, "chat_worker", None)


def _wake(request: Request) -> None:
    worker = _worker(request)
    if worker is not None:
        worker.wake()


def _accounts(db: Session, workspace_id: str) -> dict[str, Any]:
    service = AccountService(db, workspace_id)
    return {
        "accounts": [as_dict(a) for a in service.all()],
        "roles": service.roles(),
        "found": service.found(),
        "tools": [
            {
                "id": e.id,
                "name": e.name,
                "brand": e.brand,
                "installed": e.find() is not None,
                "many_accounts": e.many_accounts,
                "can_plan": e.can_plan,
                "install_hint": e.install_hint,
                "note": e.note,
            }
            for e in all_engines()
        ],
    }


# ---------- accounts ----------
@router.get("/accounts")
def list_accounts(db: DB, workspace_id: WorkspaceId) -> dict[str, Any]:
    """All accounts with what we know now. Old facts are asked again in the background."""
    service = AccountService(db, workspace_id)
    refresh_later([a for a in service.all() if a.enabled])
    return _accounts(db, workspace_id)


@router.post("/accounts/seed")
def seed_accounts(db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    """Add the usual sign-in of each installed tool (one time only)."""
    AccountService(db, workspace_id).seed()
    db.commit()
    refresh_later(AccountService(db, workspace_id).all())
    return _accounts(db, workspace_id)


@router.post("/accounts", status_code=201)
def add_account(body: AccountCreate, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    account = AccountService(db, workspace_id).add(body.engine, body.label, home=body.home, provider=body.provider)
    db.commit()
    refresh_later([account], force=True)
    return as_dict(account)


@router.post("/accounts/order")
def order_accounts(body: AccountOrder, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    AccountService(db, workspace_id).move(body.ids)
    db.commit()
    return _accounts(db, workspace_id)


@router.patch("/accounts/{account_id}")
def update_account(account_id: str, body: AccountUpdate, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    account = AccountService(db, workspace_id).update(account_id, label=body.label, enabled=body.enabled)
    db.commit()
    return as_dict(account)


@router.post("/accounts/{account_id}/remove")
def remove_account(account_id: str, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    AccountService(db, workspace_id).remove(account_id)
    db.commit()
    return _accounts(db, workspace_id)


@router.post("/accounts/{account_id}/check")
def check_account(account_id: str, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    """Ask the tool now, and wait for the answer."""
    AccountService(db, workspace_id).get(account_id)
    db.rollback()  # no open transaction while the tool answers
    refresh(account_id)
    return as_dict(AccountService(db, workspace_id).get(account_id))


@router.post("/accounts/{account_id}/sign-in")
def sign_in(account_id: str, db: DB, workspace_id: WorkspaceId) -> dict[str, Any]:
    """Open the tool's own sign-in in a new window."""
    return open_sign_in(to_ref(AccountService(db, workspace_id).get(account_id)))


@router.post("/roles")
def set_roles(body: RolesUpdate, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    service = AccountService(db, workspace_id)
    service.set_roles({k: v.model_dump() if v else None for k, v in body.roles.items()})
    db.commit()
    return service.roles()


@router.get("/usage")
def usage(db: DB, workspace_id: WorkspaceId, days: int = Query(default=30, ge=7, le=60)) -> dict[str, Any]:
    """Tokens per day, account, model and project. Totals only."""
    service = AccountService(db, workspace_id)
    said = token_usage.summary(db, workspace_id, service.all(), days)
    token_usage.scan_later(said.pop("homes"))
    return said


@router.get("/now")
def who_works_now(db: DB, workspace_id: WorkspaceId) -> dict[str, Any]:
    """Who works now, and what waits for the person."""
    return live.now(db, workspace_id, AccountService(db, workspace_id).all())


# ---------- chats ----------
@router.get("/chats", response_model=list[ChatRow])
def list_chats(db: DB, workspace_id: WorkspaceId, archived: bool = False) -> list[dict[str, Any]]:
    return ChatService(db, workspace_id).listing(archived=archived)


@router.post("/chats", response_model=ChatRead, status_code=201)
def create_chat(body: ChatCreate, request: Request, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    service = ChatService(db, workspace_id)
    chat = service.create(body.message, body.account_id, folder=body.folder, model=body.model, mode=body.mode)
    db.commit()
    _wake(request)
    return service.read(chat.id)


@router.get("/chats/{chat_id}", response_model=ChatRead)
def read_chat(chat_id: str, db: DB, workspace_id: WorkspaceId) -> dict[str, Any]:
    return ChatService(db, workspace_id).read(chat_id)


@router.patch("/chats/{chat_id}", response_model=ChatRead)
def update_chat(chat_id: str, body: ChatUpdate, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    service = ChatService(db, workspace_id)
    service.update(chat_id, title=body.title, archived=body.archived, seen=body.seen)
    db.commit()
    return service.read(chat_id)


@router.post("/chats/{chat_id}/messages", response_model=ChatTurnRead, status_code=201)
def send_message(chat_id: str, body: ChatSend, request: Request, db: WriteDB, workspace_id: WorkspaceId) -> ChatTurn:
    turn = ChatService(db, workspace_id).send(
        chat_id, body.message, account_id=body.account_id, model=body.model, mode=body.mode
    )
    db.commit()
    _wake(request)
    return turn


@router.post("/chats/{chat_id}/messages/{turn_id}/take-back", response_model=ChatRead)
def take_back(chat_id: str, turn_id: str, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    service = ChatService(db, workspace_id)
    service.take_back(chat_id, turn_id)
    db.commit()
    return service.read(chat_id)


@router.post("/chats/{chat_id}/messages/{turn_id}/go-on", response_model=ChatTurnRead)
def go_on(
    chat_id: str, turn_id: str, body: ChatGoOn, request: Request, db: WriteDB, workspace_id: WorkspaceId
) -> ChatTurn:
    turn = ChatService(db, workspace_id).go_on(chat_id, turn_id, body.account_id, body.model)
    db.commit()
    _wake(request)
    return turn


@router.post("/chats/{chat_id}/messages/{turn_id}/allow", response_model=ChatTurnRead)
def allow(
    chat_id: str, turn_id: str, body: ChatAllow, request: Request, db: WriteDB, workspace_id: WorkspaceId
) -> ChatTurn:
    turn = ChatService(db, workspace_id).allow(chat_id, turn_id, body.rule)
    db.commit()
    _wake(request)
    return turn


@router.post("/chats/{chat_id}/stop")
def stop_chat(chat_id: str, request: Request, db: DB, workspace_id: WorkspaceId) -> dict[str, bool]:
    worker = _worker(request)
    turns = [t for t in ChatService(db, workspace_id).read(chat_id)["turns"] if t.status == "running"]
    if worker is None or not turns or not worker.stop(turns[-1].id):
        raise ConflictError("Nothing runs in this chat.")
    return {"stopping": True}


# ---------- schedules ----------
@router.get("/schedules", response_model=list[ScheduleRead])
def list_schedules(db: DB, workspace_id: WorkspaceId) -> list[Schedule]:
    return ScheduleService(db, workspace_id).all()


@router.post("/schedules", response_model=ScheduleRead, status_code=201)
def create_schedule(body: ScheduleCreate, db: WriteDB, workspace_id: WorkspaceId) -> Schedule:
    row = ScheduleService(db, workspace_id).create(**body.model_dump())
    db.commit()
    return row


@router.patch("/schedules/{schedule_id}", response_model=ScheduleRead)
def update_schedule(schedule_id: str, body: ScheduleUpdate, db: WriteDB, workspace_id: WorkspaceId) -> Schedule:
    row = ScheduleService(db, workspace_id).get(schedule_id)
    row.enabled = body.enabled
    db.commit()
    return row


@router.post("/schedules/{schedule_id}/start", response_model=ChatRead)
def start_schedule(schedule_id: str, request: Request, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    service = ScheduleService(db, workspace_id)
    chat: Chat = service.start(service.get(schedule_id))
    db.commit()
    _wake(request)
    return ChatService(db, workspace_id).read(chat.id)


@router.post("/schedules/{schedule_id}/remove", response_model=list[ScheduleRead])
def remove_schedule(schedule_id: str, db: WriteDB, workspace_id: WorkspaceId) -> list[Schedule]:
    service = ScheduleService(db, workspace_id)
    db.delete(service.get(schedule_id))
    db.commit()
    return service.all()


# ---------- projects ----------
@router.get("/projects")
def list_projects(db: DB, workspace_id: WorkspaceId) -> list[dict[str, Any]]:
    return factories.ProjectService(db, workspace_id).all()


@router.post("/projects", status_code=201)
def add_project(body: ProjectFolder, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, str]:
    folder = factories.ProjectService(db, workspace_id).add(body.folder)
    db.commit()
    return {"folder": folder}


@router.post("/projects/hide")
def hide_project(body: ProjectFolder, db: WriteDB, workspace_id: WorkspaceId) -> list[dict[str, Any]]:
    service = factories.ProjectService(db, workspace_id)
    service.hide(body.folder)
    db.commit()
    return service.all()


@router.get("/projects/detail")
def project_detail(
    db: DB, workspace_id: WorkspaceId, folder: str = Query(max_length=1_000), refresh: bool = False
) -> dict[str, Any]:
    """The check, the pace, the roles and the workflows of one project. It only reads."""
    service = factories.ProjectService(db, workspace_id)
    folder = service.known(folder)
    db.rollback()
    item = next(p for p in service.all() if p["folder"] == folder)
    return {
        **item,
        "check": factories.check(folder, refresh=refresh),
        "pace": factories.pace(folder),
        "team": factories.team(folder),
    }


@router.post("/projects/setup")
def project_setup(body: ProjectSetup, db: DB, workspace_id: WorkspaceId) -> dict[str, Any]:
    folder = factories.ProjectService(db, workspace_id).known(body.folder)
    return {"written": body.write, "text": factories.setup(folder, write=body.write)}


@router.get("/workflows")
def built_in_workflows() -> dict[str, Any]:
    return factories.team(None)


@router.post("/workflows/start", response_model=ChatRead, status_code=201)
def start_workflow(body: WorkflowStart, request: Request, db: WriteDB, workspace_id: WorkspaceId) -> dict[str, Any]:
    if body.folder:
        factories.ProjectService(db, workspace_id).known(body.folder)
    title, message = factories.workflow_message(body.folder, body.factory, body.workflow, body.subject)
    service = ChatService(db, workspace_id)
    chat = service.create(message, body.account_id, folder=body.folder, model=body.model, mode=body.mode)
    chat.title = f"{title}: {body.subject.strip()[:100]}" if body.subject.strip() else title
    db.commit()
    _wake(request)
    return service.read(chat.id)
