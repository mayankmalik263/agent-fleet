"""A project as a factory: the check of its agent setup, its pace, its roles and its workflows.

The check is OpenFactory (MIT, vendor/openfactory). It only reads: it runs no code of the project and sends nothing.
Only setup() makes files, only new ones, and only when the user asks for it.
"""

import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.config import REPO_ROOT, get_settings
from ..core.errors import ConflictError, RuntimeUnavailableError, ValidationFailedError
from ..core.redaction import redact_text
from ..engines.base import run_tool, short
from ..models import Chat, Run, WorkspaceSetting
from .token_usage import project_name
from .workspace_paths import resolve_workspace_path

OPENFACTORY = REPO_ROOT / "vendor" / "openfactory"
CLI = OPENFACTORY / "src" / "cli.mjs"
CHECK_SECONDS = 600
MAX_PAGE = 60_000
BUILT_IN = ("software", "seo")
_checks: dict[str, tuple[float, dict[str, Any]]] = {}


def _openfactory(args: list[str], timeout: float = 60) -> subprocess.CompletedProcess[str]:
    node = shutil.which("node")
    if node is None or not CLI.is_file():
        raise RuntimeUnavailableError("The project check needs Node 18 or newer.")
    env = {k: v for k, v in os.environ.items() if not k.upper().endswith(("_API_KEY", "_TOKEN"))}
    try:
        return run_tool([node, str(CLI), *args], env=env, timeout=timeout, cwd=str(OPENFACTORY))
    except subprocess.TimeoutExpired as exc:
        raise RuntimeUnavailableError("The project check took too long.") from exc


def _json(args: list[str]) -> dict[str, Any]:
    done = _openfactory(args)
    try:
        data = json.loads(done.stdout)
    except ValueError:
        raise RuntimeUnavailableError(f"The project check failed. {short(done.stderr, 300)}".strip()) from None
    return data if isinstance(data, dict) else {}


def check(folder: str, *, refresh: bool = False) -> dict[str, Any]:
    """The nine rows of the OpenFactory standard for one project."""
    known = _checks.get(folder)
    if known and not refresh and time.monotonic() - known[0] < CHECK_SECONDS:
        return known[1]
    data = _json([folder, "--json"])
    rows = [
        {
            "id": r.get("id"),
            "station": r.get("station"),
            "title": r.get("title"),
            "state": r.get("state"),
            "evidence": [
                {"what": short(str(e.get("what") or ""), 160), "file": e.get("file"), "line": e.get("line")}
                for e in (r.get("evidence") or [])[:4]
                if isinstance(e, dict)
            ],
        }
        for r in data.get("rows") or []
        if isinstance(r, dict)
    ]
    findings = [
        {
            "level": f.get("level"),
            "text": short(str(f.get("message") or f.get("text") or f.get("title") or ""), 400),
            "file": f.get("file"),
        }
        for f in data.get("findings") or []
        if isinstance(f, dict)
    ]
    facts = data.get("facts") or {}
    result = {
        "rows": rows,
        "met": sum(r["state"] == "pass" for r in rows),
        "total": len(rows),
        "findings": [f for f in findings if f["text"]][:20],
        "stacks": facts.get("stacks") or [],
        "start": facts.get("start"),
    }
    _checks[folder] = (time.monotonic(), result)
    return result


def pace(folder: str) -> dict[str, Any]:
    """What was shipped in the last 14 days, from the Git history."""
    try:
        return _json(["pace", folder, "--json"]).get("pace") or {}
    except RuntimeUnavailableError:
        return {}


def setup(folder: str, *, write: bool) -> str:
    """The files that OpenFactory would add (write=False), or add them. It never changes a file that is there."""
    done = _openfactory(["setup", folder, *([] if write else ["--plan"])])
    if done.returncode not in (0, 1):
        raise RuntimeUnavailableError(short(done.stderr or done.stdout, 400))
    _checks.pop(folder, None)
    return redact_text(done.stdout, 40_000)


# ---------- roles and workflows ----------
def read_page(path: Path) -> tuple[dict[str, str], str]:
    """(front matter, text) of one Markdown page."""
    try:
        text = path.read_text(encoding="utf-8", errors="replace")[:MAX_PAGE]
    except OSError:
        return {}, ""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, text
    fields: dict[str, str] = {}
    for index, line in enumerate(lines[1:], start=1):
        if line.strip() == "---":
            return fields, "\n".join(lines[index + 1 :]).strip()
        name, sep, value = line.partition(":")
        if sep and name.strip():
            fields[name.strip()] = value.strip()
    return {}, text


def _steps(text: str) -> list[dict[str, Any]]:
    steps: list[dict[str, Any]] = []
    for line in text.splitlines():
        if line.startswith("## "):
            steps.append({"title": line[3:].strip().lstrip("0123456789. "), "by": None, "asks": None})
        elif steps and line.startswith("- "):
            name, _, value = line[2:].partition(":")
            if name.strip().lower() in ("by", "asks"):
                steps[-1][name.strip().lower()] = value.strip()
    return steps


def _pages(folder: Path) -> list[Path]:
    root = folder.resolve()
    if not root.is_dir():
        return []
    return [p for p in sorted(root.glob("*.md")) if p.resolve().is_relative_to(root)][:40]


def _factory_dir(folder: str | None, factory: str) -> Path:
    if factory == "own" and folder:
        return Path(folder) / "factory"
    if factory not in BUILT_IN:
        raise ValidationFailedError("There is no such factory.")
    return OPENFACTORY / "factories" / factory


def team(folder: str | None) -> dict[str, Any]:
    """The roles and workflows of a project: its own factory/ folder, or the built-in ones."""
    own = bool(folder) and (Path(folder or "") / "factory" / "workflows").is_dir()
    names = ["own"] if own else list(BUILT_IN)
    roles, workflows = [], []
    for name in names:
        base = _factory_dir(folder, name)
        for page in _pages(base / "roles"):
            fields, _ = read_page(page)
            roles.append(
                {
                    "factory": name,
                    "id": page.stem,
                    "name": fields.get("name") or page.stem,
                    "does": fields.get("does", ""),
                    "never": fields.get("never", ""),
                    "edits": fields.get("edits", "").lower() == "yes",
                }
            )
        for page in _pages(base / "workflows"):
            fields, text = read_page(page)
            workflows.append(
                {
                    "factory": name,
                    "id": page.stem,
                    "name": fields.get("name") or page.stem,
                    "does": fields.get("does", ""),
                    "starts": fields.get("starts", ""),
                    "done": fields.get("done", ""),
                    "every": fields.get("every"),
                    "steps": _steps(text),
                }
            )
    return {"own": own, "roles": roles, "workflows": workflows}


def workflow_message(folder: str | None, factory: str, workflow: str, subject: str) -> tuple[str, str]:
    """(title, message) that gives a workflow to an agent."""
    page = next((p for p in _pages(_factory_dir(folder, factory) / "workflows") if p.stem == workflow), None)
    if page is None:
        raise ValidationFailedError("There is no such workflow.")
    fields, text = read_page(page)
    name = fields.get("name") or workflow
    words = (
        f"{subject.strip() or 'Find what needs this workflow in the project.'}\n\n"
        f'Follow the workflow "{name}" below, step by step. You do all roles in it. Stop and ask before a step that '
        "asks the person. Do not push, merge or publish.\n"
        f"It is done when: {fields.get('done') or 'every step is done'}.\n\n<workflow>\n{text}\n</workflow>"
    )
    return name, words


# ---------- projects ----------
class ProjectService:
    def __init__(self, session: Session, workspace_id: str):
        self.session = session
        self.workspace_id = workspace_id

    def _saved(self) -> dict[str, Any]:
        row = self.session.get(WorkspaceSetting, (self.workspace_id, "projects"))
        return row.value_json if row and isinstance(row.value_json, dict) else {}

    def _save(self, value: dict[str, Any]) -> None:
        row = self.session.get(WorkspaceSetting, (self.workspace_id, "projects"))
        if row is None:
            self.session.add(WorkspaceSetting(workspace_id=self.workspace_id, key="projects", value_json=value))
        else:
            row.value_json = value

    def all(self) -> list[dict[str, Any]]:
        """Folders that the user added, and folders of runs and chats. Newest work first."""
        saved = self._saved()
        hidden = set(saved.get("hidden") or [])
        found: dict[str, dict[str, Any]] = {}

        def entry(folder: str) -> dict[str, Any]:
            return found.setdefault(
                folder, {"folder": folder, "name": project_name(folder), "chats": 0, "runs": 0, "last_at": None}
            )

        for folder in saved.get("added") or []:
            entry(folder)
        own = get_settings().data_dir.resolve()
        for column, table, count in (
            (Chat.folder, Chat, "chats"),
            (Run.workspace_path, Run, "runs"),
        ):
            rows = self.session.execute(
                select(column, table.created_at)
                .where(table.workspace_id == self.workspace_id, column.is_not(None))
                .order_by(table.created_at.desc())
                .limit(500)
            )
            for folder, at in rows:
                if not folder or folder in hidden or Path(folder).is_relative_to(own):
                    continue
                item = entry(folder)
                item[count] += 1
                item["last_at"] = max(filter(None, (item["last_at"], at)))
        listed = [p for p in found.values() if Path(p["folder"]).is_dir()]
        listed.sort(key=lambda p: p["last_at"].timestamp() if p["last_at"] else 0, reverse=True)
        for item in listed:
            known = _checks.get(item["folder"])
            item["met"], item["total"] = (known[1]["met"], known[1]["total"]) if known else (None, None)
        return listed

    def known(self, folder: str) -> str:
        """The folder, when it is one of the user's projects. No other folder is read."""
        if folder not in {p["folder"] for p in self.all()}:
            raise ValidationFailedError("Add this folder as a project first.", details={"field": "folder"})
        return folder

    def add(self, raw: str) -> str:
        folder = resolve_workspace_path(raw)
        if folder is None:
            raise ValidationFailedError("Type the full path of a folder.", details={"field": "folder"})
        saved = self._saved()
        self._save(
            {
                "added": [*[f for f in saved.get("added") or [] if f != folder], folder],
                "hidden": [f for f in saved.get("hidden") or [] if f != folder],
            }
        )
        return folder

    def hide(self, folder: str) -> None:
        """Take a project off the list. The folder is not touched."""
        saved = self._saved()
        if folder not in {p["folder"] for p in self.all()}:
            raise ConflictError("This project is not in the list.")
        self._save(
            {
                "added": [f for f in saved.get("added") or [] if f != folder],
                "hidden": [*(saved.get("hidden") or []), folder],
            }
        )
