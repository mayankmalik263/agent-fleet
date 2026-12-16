"""The files a run created: listed and downloaded from the run's working folder only.

A run's own folder (data/workspaces/<id>) shows every file. A folder that the user chose (for example a code
repository) shows only files changed since the run started, so the list stays about this run.
"""

import os
import subprocess
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from ..core.config import Settings, get_settings
from ..core.errors import NotFoundError
from ..core.time import ensure_utc
from ..models import Run
from .workspace_paths import run_folder

MAX_FILES = 500
SKIP_DIRS = {"node_modules", "__pycache__", ".venv", "venv", ".git"}


@dataclass
class RunFile:
    path: str
    size: int
    modified_at: datetime


def _own_folder(run: Run, settings: Settings) -> bool:
    if run.workspace_path is None:
        return True
    root = (settings.data_dir / "workspaces").resolve()
    return Path(run.workspace_path).resolve().is_relative_to(root)


@dataclass
class RunLocation:
    folder: str
    own_folder: bool
    git_branch: str | None
    briefs_folder: str | None


def location(run: Run, settings: Settings | None = None) -> RunLocation:
    """Where the run's files are: its working folder (and Git branch), and the folder of the agent briefs."""
    settings = settings or get_settings()
    briefs = settings.data_dir / "runs" / run.id / "briefs"
    return RunLocation(
        folder=str(run_folder(run.workspace_path, run.id, settings).resolve()),
        own_folder=_own_folder(run, settings),
        git_branch=run.git_branch,
        briefs_folder=str(briefs.resolve()) if briefs.is_dir() and any(briefs.iterdir()) else None,
    )


def open_folder(path: str) -> None:
    """Show a folder in the computer's file manager (the API listens on 127.0.0.1 only)."""
    folder = Path(path)
    if not folder.is_dir():
        raise NotFoundError("The folder does not exist (any more)")
    if sys.platform == "win32":
        os.startfile(folder)  # noqa: S606
    else:
        opener = "open" if sys.platform == "darwin" else "xdg-open"
        subprocess.Popen([opener, str(folder)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # noqa: S603


def list_files(run: Run, settings: Settings | None = None) -> list[RunFile]:
    settings = settings or get_settings()
    folder = run_folder(run.workspace_path, run.id, settings)
    if not folder.is_dir():
        return []
    started = ensure_utc(run.started_at)
    since = None if _own_folder(run, settings) or started is None else started.timestamp() - 2
    found: list[RunFile] = []
    for current, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS)
        for name in sorted(files):
            if name.startswith("."):
                continue
            path = Path(current) / name
            try:
                stat = path.stat()
            except OSError:
                continue
            if since is not None and stat.st_mtime < since:
                continue
            found.append(
                RunFile(
                    path=path.relative_to(folder).as_posix(),
                    size=stat.st_size,
                    modified_at=datetime.fromtimestamp(stat.st_mtime, UTC),
                )
            )
            if len(found) >= MAX_FILES:
                return found
    return found


def resolve_file(run: Run, relative: str, settings: Settings | None = None) -> Path:
    """The absolute path of one file of the run. Paths outside the run folder are refused."""
    settings = settings or get_settings()
    folder = run_folder(run.workspace_path, run.id, settings).resolve()
    target = (folder / relative).resolve()
    if not target.is_relative_to(folder) or not target.is_file():
        raise NotFoundError("File not found in this run's folder", details={"path": relative})
    return target
