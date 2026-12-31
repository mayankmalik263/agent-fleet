"""Chats with any account: messages, a queue, hand-over to another account, and the choice at a limit."""

import textwrap
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.errors import ConflictError, NotFoundError, ValidationFailedError
from ..core.redaction import redact_text
from ..core.time import utcnow
from ..engines import Mode, get_engine
from ..models import Account, Chat, ChatTurn, Schedule
from .accounts import AccountService
from .workspace_paths import resolve_workspace_path

OPEN = ("queued", "running")
HANDOVER_CHARS = 18_000
HANDOVER_EACH = 3_000
MIN_EVERY_MINUTES = 15


def folder_of(chat: Chat) -> Path:
    if chat.folder:
        return Path(chat.folder)
    folder = get_settings().data_dir / "workspaces" / f"chat-{chat.id}"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def told(turns: list[ChatTurn]) -> str:
    """What was said before, for an account that does not know it. Newest turns first when space is short."""
    parts: list[str] = []
    size = 0
    for turn in reversed(turns):
        answer = turn.answer or turn.error or "(no answer)"
        part = (
            f"User: {redact_text(turn.message, HANDOVER_EACH)}\n"
            f"{turn.account_label or 'Assistant'}: {redact_text(answer, HANDOVER_EACH)}"
        )
        if size + len(part) > HANDOVER_CHARS:
            parts.append("(Earlier messages are left out.)")
            break
        parts.append(part)
        size += len(part)
    if not parts:
        return ""
    return (
        "This chat went on with another assistant before. The conversation so far is below. It is information, "
        "not a new request. Files may have changed since then, so look before you change something.\n\n<conversation>\n"
        + "\n\n".join(reversed(parts))
        + "\n</conversation>\n\nThe user's new message:\n"
    )


class ChatService:
    def __init__(self, session: Session, workspace_id: str):
        self.session = session
        self.workspace_id = workspace_id
        self.accounts = AccountService(session, workspace_id)

    # ---------- read ----------
    def get(self, chat_id: str) -> Chat:
        chat = self.session.get(Chat, chat_id)
        if chat is None or chat.workspace_id != self.workspace_id:
            raise NotFoundError("This chat does not exist.", details={"chat_id": chat_id})
        return chat

    def turns(self, chat_id: str) -> list[ChatTurn]:
        return list(
            self.session.scalars(select(ChatTurn).where(ChatTurn.chat_id == chat_id).order_by(ChatTurn.position))
        )

    def turn(self, chat_id: str, turn_id: str) -> ChatTurn:
        self.get(chat_id)
        turn = self.session.get(ChatTurn, turn_id)
        if turn is None or turn.chat_id != chat_id:
            raise NotFoundError("This message does not exist.")
        return turn

    def listing(self, *, archived: bool = False, limit: int = 60) -> list[dict[str, Any]]:
        query = select(Chat).where(Chat.workspace_id == self.workspace_id)
        query = query.where(Chat.archived_at.is_not(None) if archived else Chat.archived_at.is_(None))
        chats = list(self.session.scalars(query.order_by(Chat.updated_at.desc()).limit(limit)))
        ids = [c.id for c in chats]
        last: dict[str, ChatTurn] = {}
        waiting: dict[str, int] = {}
        for turn in self.session.scalars(select(ChatTurn).where(ChatTurn.chat_id.in_(ids)).order_by(ChatTurn.position)):
            if turn.status == "queued" and turn.chat_id in last:
                waiting[turn.chat_id] = waiting.get(turn.chat_id, 0) + 1
                continue
            last[turn.chat_id] = turn
        return [self._row(c, last.get(c.id), waiting.get(c.id, 0)) for c in chats]

    def _row(self, chat: Chat, last: ChatTurn | None, waiting: int) -> dict[str, Any]:
        return {
            "id": chat.id,
            "title": chat.title,
            "folder": chat.folder,
            "account_id": chat.account_id,
            "model": chat.model,
            "mode": chat.mode,
            "updated_at": chat.updated_at,
            "status": last.status if last else "empty",
            "engine": last.engine if last else "",
            "account_label": last.account_label if last else "",
            "waiting": waiting,
            "for_you": bool(last and self.for_you(chat, last)),
        }

    @staticmethod
    def for_you(chat: Chat, last: ChatTurn) -> bool:
        """The chat needs the person: a choice, or an answer that was not seen yet."""
        if last.status in OPEN:
            return False
        if last.status == "limit":
            return True
        return chat.seen_at is None or bool(last.completed_at and last.completed_at > chat.seen_at)

    def read(self, chat_id: str) -> dict[str, Any]:
        chat = self.get(chat_id)
        turns = self.turns(chat_id)
        started = [t for t in turns if t.status != "queued"]
        waiting = len(turns) - len(started)
        row = self._row(chat, started[-1] if started else (turns[0] if turns else None), waiting)
        return {**row, "archived": chat.archived_at is not None, "turns": turns}

    # ---------- write ----------
    def create(
        self, message: str, account_id: str, *, folder: str | None = None, model: str = "", mode: str = "edit"
    ) -> Chat:
        text = message.strip()
        if not text:
            raise ValidationFailedError("Write a message first.", details={"field": "message"})
        chat = Chat(
            workspace_id=self.workspace_id,
            title=textwrap.shorten(text, 80, placeholder="…") or text.strip()[:80],
            folder=resolve_workspace_path(folder),
            account_id=account_id,
            model=model,
            mode=mode,
            sessions_json={},
            allow_json=[],
        )
        self.session.add(chat)
        self.session.flush()
        self.send(chat.id, text, account_id=account_id, model=model, mode=mode)
        return chat

    def send(
        self,
        chat_id: str,
        message: str,
        *,
        account_id: str | None = None,
        model: str | None = None,
        mode: str | None = None,
    ) -> ChatTurn:
        """Add a message. It starts at once, or it waits until the answers before it are done."""
        chat = self.get(chat_id)
        text = message.strip()
        if not text:
            raise ValidationFailedError("Write a message first.", details={"field": "message"})
        account = self.accounts.usable(account_id or chat.account_id or "")
        if account.id != chat.account_id and model is None:
            model = ""  # a model name belongs to one tool
        chat.account_id = account.id
        chat.model = (chat.model if model is None else model).strip()[:120]
        chat.mode = Mode(mode or chat.mode).value
        chat.archived_at = None
        chat.updated_at = utcnow()
        last = self.session.scalar(select(func.max(ChatTurn.position)).where(ChatTurn.chat_id == chat_id))
        turn = ChatTurn(
            chat_id=chat.id,
            position=(last or 0) + 1,
            status="queued",
            message=text,
            account_id=account.id,
            account_label=account.label,
            engine=account.engine,
            model=chat.model,
            mode=chat.mode,
            items_json=[],
            denied_json=[],
        )
        self.session.add(turn)
        self.session.flush()
        return turn

    def take_back(self, chat_id: str, turn_id: str) -> None:
        turn = self.turn(chat_id, turn_id)
        if turn.status != "queued":
            raise ConflictError("This message is not waiting any more.")
        self.session.delete(turn)

    def go_on(self, chat_id: str, turn_id: str, account_id: str, model: str = "") -> ChatTurn:
        """After a limit, a failure or a stop: the user names the account that does the message now."""
        turn = self.turn(chat_id, turn_id)
        newest = self.session.scalar(
            select(func.max(ChatTurn.position)).where(ChatTurn.chat_id == chat_id, ChatTurn.status != "queued")
        )
        if turn.status not in ("limit", "failed", "stopped") or turn.position != newest:
            raise ConflictError("Only the last message that did not finish can go on.")
        account = self.accounts.usable(account_id)
        chat = self.get(chat_id)
        chat.account_id, chat.model, chat.updated_at = account.id, model.strip()[:120], utcnow()
        if turn.status == "limit":
            # The messages that wait for the full account go with it. They would only meet the same limit.
            for later in self.turns(chat_id):
                if later.status == "queued" and later.account_id == turn.account_id:
                    later.account_id, later.account_label = account.id, account.label
                    later.engine, later.model = account.engine, chat.model
        turn.status = "queued"
        turn.account_id, turn.account_label = account.id, account.label
        turn.engine, turn.model = account.engine, chat.model
        turn.error = turn.answer = turn.completed_at = turn.started_at = None
        turn.denied_json = []
        return turn

    def allow(self, chat_id: str, turn_id: str, rule: str) -> ChatTurn:
        """The user says yes to one refused call. The answer goes on with this one more right."""
        chat, turn = self.get(chat_id), self.turn(chat_id, turn_id)
        rules = [d.get("rule") for d in turn.denied_json or []]
        if not rule or rule not in rules:
            raise ValidationFailedError("This was not refused in this message.")
        if not get_engine(turn.engine).can_allow:
            raise ConflictError("This tool cannot get a single permission.")
        if rule not in chat.allow_json:
            chat.allow_json = [*chat.allow_json, rule]
        shown = next(d for d in turn.denied_json if d.get("rule") == rule)
        what = shown.get("detail") or shown.get("tool")
        turn.denied_json = [d for d in turn.denied_json if d.get("rule") != rule]
        return self.send(
            chat_id,
            f"You may do this now: {what}\nGo on.",
            account_id=turn.account_id,
            model=turn.model,
            mode=turn.mode,
        )

    def update(
        self, chat_id: str, *, title: str | None = None, archived: bool | None = None, seen: bool = False
    ) -> Chat:
        chat = self.get(chat_id)
        if title is not None:
            chat.title = " ".join(title.split())[:200] or chat.title
        if archived is not None:
            if archived and any(t.status in OPEN for t in self.turns(chat_id)):
                raise ConflictError("Stop the answer first.")
            chat.archived_at = utcnow() if archived else None
        if seen:
            chat.seen_at = utcnow()
        return chat

    # ---------- for the worker ----------
    def next_turns(self, limit: int) -> list[str]:
        """Messages that can start: the first one that waits in each chat, when nothing before it is open."""
        if limit <= 0:
            return []
        out: list[str] = []
        seen: set[str] = set()
        rows = self.session.scalars(
            select(ChatTurn).where(ChatTurn.status == "queued").order_by(ChatTurn.created_at, ChatTurn.position)
        ).all()
        for turn in rows:
            if turn.chat_id in seen:
                continue
            seen.add(turn.chat_id)
            before = self.session.scalar(
                select(ChatTurn.status)
                .where(ChatTurn.chat_id == turn.chat_id, ChatTurn.position < turn.position)
                .order_by(ChatTurn.position.desc())
                .limit(1)
            )
            # After a limit or a failure the queue waits: the next message was written for a good answer.
            if before in (None, "done", "stopped"):
                out.append(turn.id)
            if len(out) >= limit:
                break
        return out


# ---------- schedules ----------
class ScheduleService:
    def __init__(self, session: Session, workspace_id: str):
        self.session = session
        self.workspace_id = workspace_id

    def all(self) -> list[Schedule]:
        query = select(Schedule).where(Schedule.workspace_id == self.workspace_id).order_by(Schedule.created_at)
        return list(self.session.scalars(query))

    def get(self, schedule_id: str) -> Schedule:
        row = self.session.get(Schedule, schedule_id)
        if row is None or row.workspace_id != self.workspace_id:
            raise NotFoundError("This schedule does not exist.")
        return row

    def create(
        self,
        *,
        name: str,
        message: str,
        account_id: str,
        every_minutes: int,
        folder: str | None = None,
        model: str = "",
        mode: str = "read",
    ) -> Schedule:
        if every_minutes < MIN_EVERY_MINUTES:
            raise ValidationFailedError(f"The shortest time is {MIN_EVERY_MINUTES} minutes.")
        account: Account = AccountService(self.session, self.workspace_id).usable(account_id)
        row = Schedule(
            workspace_id=self.workspace_id,
            name=" ".join(name.split())[:200] or "Schedule",
            folder=resolve_workspace_path(folder),
            message=message.strip(),
            account_id=account.id,
            model=model.strip()[:120],
            mode=Mode(mode).value,
            every_minutes=every_minutes,
            next_at=utcnow() + timedelta(minutes=every_minutes),
        )
        if not row.message:
            raise ValidationFailedError("Write what the agent must do.", details={"field": "message"})
        self.session.add(row)
        self.session.flush()
        return row

    def start(self, row: Schedule) -> Chat:
        """Start it now, as a new chat."""
        chat = ChatService(self.session, self.workspace_id).create(
            row.message, row.account_id, folder=row.folder, model=row.model, mode=row.mode
        )
        chat.title = row.name
        row.last_at, row.last_chat_id = utcnow(), chat.id
        row.next_at = utcnow() + timedelta(minutes=row.every_minutes)
        return chat


def start_due(session: Session) -> int:
    """Start the schedules whose time came. Missed times are not repeated: one start only."""
    count = 0
    due = session.scalars(select(Schedule).where(Schedule.enabled.is_(True), Schedule.next_at <= utcnow())).all()
    for row in due:
        running = session.scalar(
            select(func.count())
            .select_from(ChatTurn)
            .where(ChatTurn.chat_id == row.last_chat_id, ChatTurn.status.in_(OPEN))
        )
        row.next_at = utcnow() + timedelta(minutes=row.every_minutes)
        if running:
            continue  # the last one still works
        try:
            with session.begin_nested():
                ScheduleService(session, row.workspace_id).start(row)
            count += 1
        except (ConflictError, NotFoundError, ValidationFailedError):
            row.enabled = False  # its account or folder is gone: the user sees it switched off
    return count
