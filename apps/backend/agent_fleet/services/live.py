"""Who works on this computer now: chats, runs, and Claude Code sessions that the user opened elsewhere.

Claude Code keeps a small file for each open session in its sign-in folder. This reads the folder, the name and the
state from it, never what was said.
"""

import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.enums import ApprovalStatus, RunStatus
from ..core.redaction import redact_text
from ..core.state_machine import AGENT_TERMINAL
from ..engines import get_engine
from ..models import Account, Agent, ApprovalRequest, Chat, ChatTurn, Run
from .accounts import to_ref
from .chats import ChatService
from .queue import ACTIVE_RUN_STATUSES
from .token_usage import project_name

MAX_FILE = 100_000


def _process_start(pid: int) -> int | None:
    """When a process started: Windows FILETIME, or 0 where it cannot be read. None: no such process."""
    if sys.platform != "win32":
        try:
            os.kill(pid, 0)  # signal 0 only asks (never do this on Windows: there it ends the process)
        except ProcessLookupError:
            return None
        except PermissionError:
            return 0
        return 0
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.GetProcessTimes.argtypes = [wintypes.HANDLE, *[ctypes.POINTER(wintypes.FILETIME)] * 4]
    kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.OpenProcess(0x1000 | 0x00100000, False, pid)  # read a few facts, and wait
    if not handle:
        return None
    try:
        if kernel.WaitForSingleObject(handle, 0) == 0:
            return None  # it ended, only its number is still there
        times = [wintypes.FILETIME() for _ in range(4)]
        if not kernel.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
            return 0
        return (times[0].dwHighDateTime << 32) + times[0].dwLowDateTime
    finally:
        kernel.CloseHandle(handle)


def outside_sessions(accounts: list[Account], own: set[str]) -> list[dict[str, Any]]:
    """Open Claude Code sessions that Agent Fleet did not start."""
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for account in accounts:
        if account.engine != "claude":
            continue
        home = get_engine("claude").home_of(to_ref(account))
        if home is None or str(home) in seen:
            continue
        seen.add(str(home))
        for path in (home / "sessions").glob("*.json"):
            try:
                if not path.stem.isdigit() or path.stat().st_size > MAX_FILE:
                    continue
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if not isinstance(data, dict) or not isinstance(data.get("cwd"), str) or data.get("sessionId") in own:
                continue
            started = _process_start(int(path.stem))
            if started is None:
                continue
            said = str(data.get("procStart") or "")
            if started and said.isdigit() and abs(started - int(said)) > 50_000_000:  # 5 seconds
                continue  # another program has this number now
            at = data.get("statusUpdatedAt") or data.get("updatedAt") or data.get("startedAt")
            since = datetime.fromtimestamp(at / 1000, UTC).isoformat() if isinstance(at, int | float) else None
            out.append(
                {
                    "kind": "session",
                    "id": str(data.get("sessionId") or path.stem),
                    "engine": "claude",
                    "account": account.label,
                    "title": redact_text(str(data.get("name") or "Claude Code session"), 120),
                    "project": project_name(data["cwd"]),
                    "folder": data["cwd"],
                    "status": "working" if data.get("status") in ("busy", "shell") else "open",
                    "since": since,
                }
            )
    return out


def now(session: Session, workspace_id: str, accounts: list[Account]) -> dict[str, Any]:
    """Everything that works now, and everything that waits for the person."""
    labels = {a.id: a.label for a in accounts}
    items: list[dict[str, Any]] = []
    for_you: list[dict[str, Any]] = []
    own: set[str] = set()
    chats = ChatService(session, workspace_id)
    for row in chats.listing():
        if row["status"] == "running":
            items.append(
                {
                    "kind": "chat",
                    "id": row["id"],
                    "engine": row["engine"],
                    "account": row["account_label"],
                    "title": row["title"],
                    "project": project_name(row["folder"]) if row["folder"] else None,
                    "folder": row["folder"],
                    "status": "working",
                    "since": row["updated_at"],
                }
            )
        elif row["for_you"]:
            words = {"limit": "No room left: choose an account", "failed": "It did not finish", "stopped": "Stopped"}
            for_you.append(
                {"kind": "chat", "id": row["id"], "title": row["title"], "why": words.get(row["status"], "New answer")}
            )
    for sessions in session.scalars(select(Chat.sessions_json).where(Chat.workspace_id == workspace_id)):
        own.update(str(v.get("session")) for v in (sessions or {}).values() if isinstance(v, dict))
    running = session.scalars(select(ChatTurn.id).where(ChatTurn.status == "running")).all()
    folders = {row["folder"] for row in chats.listing() if row["status"] == "running"}

    runs = session.scalars(
        select(Run).where(Run.workspace_id == workspace_id, Run.status.in_((*ACTIVE_RUN_STATUSES, RunStatus.QUEUED)))
    ).all()
    for run in runs:
        if run.session_id:
            own.add(run.session_id)
        if run.status == RunStatus.AWAITING_APPROVAL:
            why = "Check the plan" if run.phase == "plan_review" else "A command waits for you"
            waiting = session.scalar(
                select(ApprovalRequest.action_type).where(
                    ApprovalRequest.run_id == run.id, ApprovalRequest.status == ApprovalStatus.PENDING
                )
            )
            if waiting == "switch_account":
                why = "No room left: choose an account"
            for_you.append({"kind": "run", "id": run.id, "title": run.title, "why": why})
        agents = session.scalars(select(Agent).where(Agent.run_id == run.id, Agent.status.not_in(AGENT_TERMINAL)))
        names = [a.name for a in agents]
        items.append(
            {
                "kind": "run",
                "id": run.id,
                "engine": "claude",
                "account": labels.get(run.account_id or "", ""),
                "title": run.title,
                "project": project_name(run.workspace_path) if run.workspace_path else None,
                "folder": run.workspace_path,
                "status": "waiting" if run.status == RunStatus.AWAITING_APPROVAL else "working",
                "since": run.started_at or run.created_at,
                "agents": names,
            }
        )
    for entry in outside_sessions(accounts, own):
        # A first answer has no saved session yet, so its own Claude Code would show a second time.
        if running and any(f and Path(f) == Path(entry["folder"]) for f in folders):
            continue
        if any(r.workspace_path and Path(r.workspace_path) == Path(entry["folder"]) for r in runs):
            continue
        items.append(entry)
    return {"at_work": sum(i["status"] == "working" for i in items), "items": items, "for_you": for_you}
