"""One agent of a team run on another tool (Codex, Antigravity, DeepSeek Harness).

The tool's events become the same messages that Claude Code streams, so the event mapper writes the same agent
events, token counts and budget stop for every tool.
"""

import asyncio
from collections.abc import Awaitable, Callable
from itertools import count
from typing import Any

from ..core.enums import EventSource, EventType, RunStatus
from ..database import session_scope
from ..engines import SessionRequest
from ..engines.base import SessionEvent
from ..engines.session import run_session
from ..models import Run
from ..providers.base import ExecutionOutcome
from ..services.events import EventService
from ..services.routing import Route
from ..services.runs import RunService
from .event_mapper import DELEGATION_TOOLS, StreamMapper

_sessions = count(1)


class MessageMaker:
    """SessionEvent -> stream messages. Ids carry the agent and the session: tools count from 1 each time."""

    def __init__(self, agent_id: str):
        self.prefix = f"{agent_id[:8]}-{next(_sessions)}"
        self.started: set[str] = set()
        self.number = count(1)

    def _assistant(self, block: dict[str, Any] | None = None, **body: Any) -> dict[str, Any]:
        message = {"id": f"{self.prefix}-m{next(self.number)}", **body, "content": [block] if block else []}
        return {"type": "assistant", "message": message}

    def make(self, event: SessionEvent) -> list[dict[str, Any]]:
        if event.kind == "text" and event.text.strip():
            return [self._assistant({"type": "text", "text": event.text})]
        if event.kind == "usage":
            usage = {"input_tokens": event.input_tokens, "output_tokens": event.output_tokens}
            return [self._assistant(id=f"{self.prefix}-usage", usage=usage)]  # one id: the counts are totals
        if event.kind == "tool":
            return self._tool(event)
        if event.kind == "denied":
            return [
                {
                    "type": "system",
                    "subtype": "permission_denied",
                    "tool_name": event.detail or event.tool or "tool",
                    "tool_use_id": f"{self.prefix}-denied-{next(self.number)}",
                }
            ]
        return []

    def _tool(self, event: SessionEvent) -> list[dict[str, Any]]:
        call = f"{self.prefix}-{event.call_id or next(self.number)}"
        out = []
        if call not in self.started and event.tool:
            self.started.add(call)
            name = f"{event.tool} (own)" if event.tool in DELEGATION_TOOLS else event.tool
            field = "file_path" if event.path else "description"
            data = {field: event.path or event.detail}
            out.append(self._assistant({"type": "tool_use", "id": call, "name": name, "input": data}))
        if event.status in ("done", "failed") and call in self.started:
            block = {"type": "tool_result", "tool_use_id": call, "is_error": event.status == "failed", "content": ""}
            out.append({"type": "user", "message": {"content": [block]}})
        return out


async def run_engine_agent(
    route: Route,
    request: SessionRequest,
    mapper: StreamMapper,
    keep_going: Callable[[], Awaitable[bool]],
    lock: asyncio.Lock,
    paused: Callable[[], float] | None = None,
) -> ExecutionOutcome:
    maker = MessageMaker(mapper.root_agent_id)

    async def on_event(event: SessionEvent) -> None:
        async with lock:
            if event.kind == "session":
                await asyncio.to_thread(_started, route, mapper, event.text)
            for message in maker.make(event):
                await asyncio.to_thread(mapper.handle, message)

    done = await run_session(route.engine, route.ref, request, on_event, keep_going, paused)
    return ExecutionOutcome(
        exit_code=done.exit_code,
        success=done.ok,
        session_id=done.session_id,
        result_text=done.text or None,
        error=done.error,
        timed_out=done.timed_out,
        cancelled=done.stopped,
        limited=done.limited and not done.ok,
        refused=sorted({d.detail or d.tool for d in done.denied}),
    )


def _started(route: Route, mapper: StreamMapper, session_id: str) -> None:
    with session_scope(mapper.factory) as s:
        run = s.get(Run, mapper.run_id)
        if run is None:
            return
        EventService(s).emit(
            run,
            EventType.EXECUTION_SESSION_STARTED,
            f"{route.engine.name} session started ({route.ref.label})",
            source=EventSource.RUNNER,
            agent_id=mapper.root_agent_id,
            idempotency_key=f"stream:init:{route.ref.engine}:{session_id}",
            payload={"engine": route.ref.engine, "account": route.ref.label, "model": route.model or "default"},
        )
        if run.status == RunStatus.PLANNING:
            RunService(s, mapper.workspace_id, EventSource.RUNNER).transition(
                run, RunStatus.RUNNING, f"{route.engine.name} session is running"
            )
