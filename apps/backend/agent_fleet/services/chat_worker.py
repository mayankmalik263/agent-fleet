"""Runs the chat messages inside the API process: one task for each answer."""

import asyncio
import logging
import time
from functools import partial
from typing import Any

from sqlalchemy import select, update

from ..core.config import get_settings
from ..core.redaction import redact_text
from ..core.time import utcnow
from ..database import session_scope
from ..engines import AccountRef, Mode, SessionRequest, get_engine
from ..engines.base import SessionEvent
from ..engines.session import SessionResult, run_session
from ..models import Account, Chat, ChatTurn
from .accounts import refresh_later, to_ref
from .chats import ChatService, folder_of, start_due, told

log = logging.getLogger(__name__)

TICK_SECONDS = 1.0
SCHEDULE_SECONDS = 20.0
SAVE_SECONDS = 0.7
MAX_ITEMS = 400
CUT_OFF = "Agent Fleet was closed during this answer. Send the message again."


class LiveAnswer:
    """The steps of one answer. Writes to the database at most every SAVE_SECONDS."""

    def __init__(self, turn_id: str):
        self.turn_id = turn_id
        self.items: list[dict[str, Any]] = []
        self.calls: dict[str, dict[str, Any]] = {}
        self.writing = ""  # the text that comes in now
        self.tokens = (0, 0)
        self.saved = 0.0
        self.changed = False

    def add(self, event: SessionEvent) -> None:
        self.changed = True
        if event.kind == "delta":
            self.writing += event.text
        elif event.kind == "text":
            self.writing = ""
            self.items.append({"kind": "text", "text": event.text})
        elif event.kind == "tool":
            known = self.calls.get(event.call_id)
            if known:
                known["status"] = event.status
                known["detail"] = event.detail or known["detail"]
            elif event.tool:
                item = {"kind": "tool", "tool": event.tool, "detail": event.detail, "status": event.status}
                if event.path:
                    item["path"] = event.path
                self.items.append(item)
                if event.call_id:
                    self.calls[event.call_id] = item
        elif event.kind == "usage":
            self.tokens = (event.input_tokens, event.output_tokens)
        else:
            self.changed = False
        del self.items[:-MAX_ITEMS]

    def shown(self) -> list[dict[str, Any]]:
        items = [dict(i) for i in self.items]
        if self.writing.strip():
            items.append({"kind": "text", "text": redact_text(self.writing, 60_000), "writing": True})
        return items

    def save(self) -> None:
        self.saved, self.changed = time.monotonic(), False
        with session_scope() as session:
            session.execute(
                update(ChatTurn)
                .where(ChatTurn.id == self.turn_id, ChatTurn.status == "running")
                .values(items_json=self.shown(), input_tokens=self.tokens[0], output_tokens=self.tokens[1])
            )


class ChatWorker:
    def __init__(self) -> None:
        self.tasks: dict[str, asyncio.Task[None]] = {}
        self.stops: set[str] = set()
        self._wake = asyncio.Event()

    def wake(self) -> None:
        self._wake.set()

    def stop(self, turn_id: str) -> bool:
        if turn_id not in self.tasks:
            return False
        self.stops.add(turn_id)
        return True

    # ---------- the loop ----------
    @staticmethod
    def recover() -> None:
        """Answers that ran when Agent Fleet was closed are cut off."""
        with session_scope() as session:
            session.execute(
                update(ChatTurn)
                .where(ChatTurn.status == "running")
                .values(status="failed", error=CUT_OFF, completed_at=utcnow())
            )

    async def run(self) -> None:
        await asyncio.to_thread(self.recover)
        next_schedule = 0.0
        while True:
            try:
                if time.monotonic() >= next_schedule:
                    next_schedule = time.monotonic() + SCHEDULE_SECONDS
                    await asyncio.to_thread(self._start_schedules)
                room = get_settings().max_concurrent_chats - len(self.tasks)
                for turn_id in await asyncio.to_thread(self._next, room):
                    if turn_id not in self.tasks:
                        task = asyncio.create_task(self._answer(turn_id), name=f"chat-{turn_id[:8]}")
                        self.tasks[turn_id] = task
                        task.add_done_callback(partial(self._ended, turn_id))
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("the chat worker had a problem")
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=TICK_SECONDS)
            except TimeoutError:
                pass
            self._wake.clear()

    async def close(self) -> None:
        for task in list(self.tasks.values()):
            task.cancel()
        await asyncio.gather(*self.tasks.values(), return_exceptions=True)

    def _ended(self, turn_id: str, _task: asyncio.Task[None]) -> None:
        self.tasks.pop(turn_id, None)
        self.stops.discard(turn_id)
        self.wake()

    @staticmethod
    def _start_schedules() -> None:
        with session_scope() as session:
            start_due(session)

    @staticmethod
    def _next(room: int) -> list[str]:
        with session_scope(readonly=True) as session:
            return ChatService(session, "").next_turns(room)

    # ---------- one answer ----------
    @staticmethod
    def _begin(turn_id: str) -> tuple[AccountRef, SessionRequest] | None:
        with session_scope() as session:
            turn = session.get(ChatTurn, turn_id)
            if turn is None or turn.status != "queued":
                return None
            chat = session.get_one(Chat, turn.chat_id)
            account = session.get(Account, turn.account_id)
            turn.started_at = utcnow()
            if account is None or account.removed_at is not None or not account.enabled:
                turn.status, turn.completed_at = "failed", utcnow()
                turn.error = "This account is not in Agent Fleet any more. Choose another one."
                return None
            known = (chat.sessions_json or {}).get(account.id) or {}
            earlier = session.scalars(
                select(ChatTurn)
                .where(
                    ChatTurn.chat_id == chat.id,
                    ChatTurn.position < turn.position,
                    ChatTurn.position > int(known.get("turn") or 0),
                )
                .order_by(ChatTurn.position)
            ).all()
            others = [t for t in earlier if t.answer or t.error]
            before = told(others) if others else ""
            turn.status, turn.handed_over = "running", bool(before)
            request = SessionRequest(
                prompt=before + turn.message,
                cwd=folder_of(chat),
                mode=Mode(turn.mode),
                model=turn.model,
                session_id=known.get("session"),
                allow=list(chat.allow_json or []),
                web=get_settings().allow_web_tools,
                timeout_seconds=get_settings().run_timeout_seconds,
            )
            return to_ref(account), request

    async def _answer(self, turn_id: str) -> None:
        begun = await asyncio.to_thread(self._begin, turn_id)
        if begun is None:
            return
        ref, request = begun
        live = LiveAnswer(turn_id)

        async def on_event(event: SessionEvent) -> None:
            live.add(event)
            if live.changed and time.monotonic() - live.saved > SAVE_SECONDS:
                await asyncio.to_thread(live.save)

        async def keep_going() -> bool:
            if live.changed:
                await asyncio.to_thread(live.save)
            return turn_id not in self.stops

        try:
            result = await run_session(get_engine(ref.engine), ref, request, on_event, keep_going)
        except asyncio.CancelledError:
            await asyncio.shield(asyncio.to_thread(self._finish, turn_id, live, SessionResult(error=CUT_OFF)))
            raise
        except Exception as exc:
            log.exception("a chat answer failed")
            result = SessionResult(error=f"Agent Fleet had a problem: {type(exc).__name__}")
        await asyncio.to_thread(self._finish, turn_id, live, result)

    @staticmethod
    def _finish(turn_id: str, live: LiveAnswer, result: SessionResult) -> None:
        with session_scope() as session:
            turn = session.get(ChatTurn, turn_id)
            if turn is None or turn.status != "running":
                return
            chat = session.get_one(Chat, turn.chat_id)
            if result.ok:
                turn.status = "done"
            elif result.stopped:
                turn.status = "stopped"
            else:
                turn.status = "limit" if result.limited else "failed"
            live.writing = ""
            turn.items_json = live.shown()
            turn.answer = result.text or None
            turn.error = None if result.ok else result.error
            turn.input_tokens, turn.output_tokens = result.input_tokens, result.output_tokens
            turn.denied_json = [{"tool": d.tool, "detail": d.detail, "rule": d.call_id or None} for d in result.denied]
            turn.completed_at = utcnow()
            chat.updated_at = utcnow()
            if result.session_id and turn.account_id and (result.ok or result.stopped):
                chat.sessions_json = {
                    **(chat.sessions_json or {}),
                    turn.account_id: {"session": result.session_id, "turn": turn.position},
                }
            account = session.get(Account, turn.account_id) if turn.account_id else None
            if account is not None and not result.stopped:
                refresh_later([account], force=result.limited)
