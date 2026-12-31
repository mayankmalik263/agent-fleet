"""Tokens per day, model and project.

Claude Code and Codex write a record of each session below their sign-in folder. This file reads only the counts,
the model, the time and the folder name of each answer, never the words. The counts go into a small cache database,
and each later read continues where the last one stopped.

"New" tokens are what a model read for the first time and what it wrote. Text that it read again from the cache
is counted apart: a long session reads the same text many times.
"""

import json
import logging
import sqlite3
import threading
import time
from collections import defaultdict
from collections.abc import Callable
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path, PureWindowsPath
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.time import utcnow
from ..engines import get_engine
from ..engines.base import number
from ..models import Account, Agent, Chat, ChatTurn, Run
from .accounts import to_ref

log = logging.getLogger(__name__)

KEEP_DAYS = 60
SCAN_EVERY_SECONDS = 60
_scan_lock = threading.Lock()
_last_scan: dict[str, float] = {}

SCHEMA = """
CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, offset INTEGER NOT NULL, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS answers (
  home TEXT NOT NULL, id TEXT NOT NULL, at TEXT NOT NULL, day TEXT NOT NULL, model TEXT NOT NULL,
  project TEXT NOT NULL, input INTEGER NOT NULL, cached INTEGER NOT NULL, output INTEGER NOT NULL,
  PRIMARY KEY (home, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ix_answers_day ON answers (home, day);
"""


def _open() -> sqlite3.Connection:
    folder = get_settings().data_dir
    folder.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(folder / "usage-cache.sqlite3", timeout=30)
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript(SCHEMA)
    return db


def project_name(cwd: str) -> str:
    """The last part of a folder path, on every system."""
    return PureWindowsPath(cwd).name[:80] or "-"


# (id, time, day, model, project, new input, cached input, output) of one answer.
Row = tuple[str, str, str, str, str, int, int, int]


def _day(at: datetime) -> str:
    return at.astimezone().date().isoformat()  # the day of this computer


def read_claude(line: bytes, _state: dict[str, str]) -> Row | None:
    if b'"type":"assistant"' not in line or b'"usage":{' not in line:
        return None
    try:
        data = json.loads(line)
        message = data["message"]
        usage = message["usage"]
        at = datetime.fromisoformat(str(data["timestamp"]).replace("Z", "+00:00"))
    except (ValueError, KeyError, TypeError):
        return None
    model = str(message.get("model") or "")
    if not message.get("id") or not isinstance(usage, dict) or not model or model.startswith("<"):
        return None
    new = number(usage.get("input_tokens")) + number(usage.get("cache_creation_input_tokens"))
    cached, written = number(usage.get("cache_read_input_tokens")), number(usage.get("output_tokens"))
    project = project_name(str(data.get("cwd") or ""))
    return str(message["id"]), at.isoformat(), _day(at), model[:80], project, new, cached, written


def read_codex(line: bytes, state: dict[str, str]) -> Row | None:
    """Codex says the session, the folder and the model in earlier lines. `state` keeps them."""
    if not any(kind in line for kind in (b'"session_meta"', b'"turn_context"', b'"token_count"')):
        return None
    try:
        data = json.loads(line)
        said = data["payload"]
        if data["type"] in ("session_meta", "turn_context"):
            for key in ("id", "cwd", "model"):
                if said.get(key) and (key != "id" or data["type"] == "session_meta"):
                    state[key] = str(said[key])
            return None
        if said.get("type") != "token_count" or not said.get("info"):
            return None
        last, total = said["info"]["last_token_usage"], said["info"]["total_token_usage"]
        at = datetime.fromisoformat(str(data["timestamp"]).replace("Z", "+00:00"))
    except (ValueError, KeyError, TypeError, AttributeError):
        return None
    cached = number(last.get("cached_input_tokens"))
    new = max(0, number(last.get("input_tokens")) - cached)
    # Codex can repeat a count. The total of the session tells the answers apart.
    answer = f"{state.get('id', '')}:{number(total.get('total_tokens'))}"
    project = project_name(state.get("cwd", ""))
    model = state.get("model", "default")[:80]
    return answer, at.isoformat(), _day(at), model, project, new, cached, number(last.get("output_tokens"))


# engine: (folder of the records, how to read one line, the name for the user)
RECORDS: dict[str, tuple[str, Callable[[bytes, dict[str, str]], Row | None], str]] = {
    "claude": ("projects", read_claude, "Claude Code"),
    "codex": ("sessions", read_codex, "Codex"),
}


def scan(home: Path, engine: str = "claude") -> None:
    """Read what is new in the session records of one sign-in."""
    name = str(home)
    folder, read_line, _ = RECORDS[engine]
    oldest = time.time() - KEEP_DAYS * 86_400
    with _scan_lock, closing(_open()) as db:
        if time.monotonic() - _last_scan.get(name, float("-inf")) < SCAN_EVERY_SECONDS:
            return
        known = {path: (offset, state) for path, offset, state in db.execute("SELECT path, offset, state FROM files")}
        for path in (home / folder).rglob("*.jsonl"):
            try:
                stat = path.stat()
                start, before = known.get(str(path), (0, "{}"))
                state: dict[str, str] = json.loads(before)
                if stat.st_mtime < oldest or stat.st_size == start:
                    continue
                if stat.st_size < start:
                    start, state = 0, {}  # the file was written again
                rows = []
                with path.open("rb") as handle:
                    handle.seek(start)
                    for line in handle:
                        if not line.endswith(b"\n"):
                            break  # the tool writes this line now: read it the next time
                        start += len(line)
                        row = read_line(line, state)
                        if row:
                            rows.append((name, *row))
            except OSError:
                continue
            db.executemany(
                "INSERT INTO answers VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (home, id) DO UPDATE SET"
                " input = max(input, excluded.input), cached = max(cached, excluded.cached),"
                " output = max(output, excluded.output)",
                rows,
            )
            db.execute("INSERT OR REPLACE INTO files VALUES (?, ?, ?)", (str(path), start, json.dumps(state)))
            db.commit()
        limit = (utcnow() - timedelta(days=KEEP_DAYS + 1)).date().isoformat()
        db.execute("DELETE FROM answers WHERE home = ? AND day < ?", (name, limit))
        # This row says that all records of the sign-in were read one time.
        db.execute("INSERT OR REPLACE INTO files VALUES (?, 0, '{}')", (f"home:{name}",))
        db.commit()
        _last_scan[name] = time.monotonic()


def scan_later(homes: list[tuple[Path, str]]) -> None:
    def work() -> None:
        for home, engine in homes:
            try:
                scan(home, engine)
            except Exception:
                log.exception("reading the token counts failed")

    due = [h for h, _ in homes if time.monotonic() - _last_scan.get(str(h), float("-inf")) > SCAN_EVERY_SECONDS]
    if due and not _scan_lock.locked():
        threading.Thread(target=work, name="usage-scan", daemon=True).start()


def _own_records(
    session: Session, workspace_id: str, since: datetime
) -> dict[str, list[tuple[str, str, str, int, int]]]:
    """{account id: [(day, model, project, tokens, 0)]} from Agent Fleet's own chats."""
    rows = session.execute(
        select(ChatTurn, Chat.folder)
        .join(Chat, Chat.id == ChatTurn.chat_id)
        .where(Chat.workspace_id == workspace_id, ChatTurn.created_at >= since, ChatTurn.account_id.is_not(None))
    )
    out: dict[str, list[tuple[str, str, str, int, int]]] = defaultdict(list)
    for turn, folder in rows:
        day = turn.created_at.astimezone().date().isoformat()
        project = project_name(folder) if folder else "No project"
        out[turn.account_id or ""].append(
            (day, turn.model or "default", project, turn.input_tokens + turn.output_tokens, 0)
        )
    return out


def summary(session: Session, workspace_id: str, accounts: list[Account], days: int = 30) -> dict[str, Any]:
    """Tokens per day, account, model and project. Only totals."""
    today = utcnow().astimezone().date()
    names = [(today - timedelta(days=n)).isoformat() for n in range(days - 1, -1, -1)]
    first = names[0]
    index = {day: i for i, day in enumerate(names)}
    own = _own_records(session, workspace_id, utcnow() - timedelta(days=days + 1))
    models: dict[tuple[str, str], int] = defaultdict(int)
    projects: dict[str, int] = defaultdict(int)
    series: list[dict[str, Any]] = []
    homes: list[tuple[Path, str]] = []
    cached_total = 0
    done_homes: set[str] = set()
    with closing(_open()) as db:
        for account in accounts:
            engine = get_engine(account.engine)
            per_day = [0] * days
            cached = 0
            source = "Agent Fleet"
            home = engine.home_of(to_ref(account))
            if engine.id in RECORDS and home is not None:
                source = RECORDS[engine.id][2]
                homes.append((home, engine.id))
                if str(home) in done_homes:
                    continue  # two accounts must not count one folder twice
                done_homes.add(str(home))
                rows = db.execute(
                    "SELECT day, model, project, sum(input + output), sum(cached) FROM answers"
                    " WHERE home = ? AND day >= ?"
                    " GROUP BY day, model, project",
                    (str(home), first),
                ).fetchall()
            else:
                rows = [r for r in own.get(account.id, []) if r[0] >= first]
            for day, model, project, tokens, again in rows:
                if day in index:
                    per_day[index[day]] += tokens
                    cached += again
                    models[(engine.id, model)] += tokens
                    projects[project] += tokens
            cached_total += cached
            series.append(
                {
                    "account_id": account.id,
                    "label": account.label,
                    "engine": engine.id,
                    "days": per_day,
                    "total": sum(per_day),
                    "cached": cached,
                    "source": source,
                }
            )
        read = {path for (path,) in db.execute("SELECT path FROM files WHERE path LIKE 'home:%'")}
        ready = all(f"home:{home}" in read for home, _ in homes)
    runs = session.scalars(
        select(Run).where(Run.workspace_id == workspace_id, Run.created_at >= utcnow() - timedelta(days=days))
    ).all()
    agents = session.execute(
        select(Agent.model_alias, Agent.input_tokens, Agent.output_tokens)
        .join(Run, Run.id == Agent.run_id)
        .where(Run.workspace_id == workspace_id, Run.created_at >= utcnow() - timedelta(days=days))
    ).all()
    return {
        "days": names,
        "accounts": series,
        "total": sum(s["total"] for s in series),
        "cached": cached_total,
        "today": sum(s["days"][-1] for s in series),
        "models": [
            {"engine": engine_id, "model": model, "tokens": tokens}
            for (engine_id, model), tokens in sorted(models.items(), key=lambda kv: -kv[1])[:12]
        ],
        "projects": [
            {"project": name, "tokens": tokens} for name, tokens in sorted(projects.items(), key=lambda kv: -kv[1])[:12]
        ],
        "runs": {"count": len(runs), "agents": len(agents), "tokens": sum(r.tokens_used or 0 for r in runs)},
        "ready": ready,
        "homes": homes,
    }
