"""Validate workspace directories.

Without local coding mode, runs may only use directories inside the configured roots. With local coding
mode (AGENT_FLEET_LOCAL_CODING=true), any folder that passes check_folder() is allowed: it must exist, be
readable and writable, and not be a system folder. AGENT_FLEET_ALLOWED_WORKSPACE_ROOTS still limits the
folders when it is set.
"""

import os
import shutil
import subprocess
import uuid
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from ..core.config import Settings, get_settings
from ..core.errors import ValidationFailedError


def git_executable() -> str:
    """The full path of git (a bare name would be looked up in the working folder on Windows)."""
    return shutil.which("git") or "git"


def run_folder(workspace_path: str | None, run_id: str, settings: Settings | None = None) -> Path:
    """The folder a run works in: its workspace_path, or its own folder in data/workspaces."""
    settings = settings or get_settings()
    return Path(workspace_path) if workspace_path else settings.data_dir / "workspaces" / run_id


@dataclass
class FolderCheck:
    ok: bool
    path: str
    reason: str
    is_git: bool = False
    branch: str | None = None
    has_uncommitted_changes: bool = False

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _system_folders() -> list[Path]:
    """Folders that agents must never work in. Their subfolders are blocked too."""
    names: list[Path] = []
    if os.name == "nt":
        for var in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"):
            value = os.environ.get(var)
            if value:
                names.append(Path(value))
        names += [Path("C:/Windows"), Path("C:/Program Files"), Path("C:/Program Files (x86)"), Path("C:/ProgramData")]
    else:
        names += [Path(p) for p in ("/bin", "/boot", "/dev", "/etc", "/lib", "/proc", "/sbin", "/sys", "/usr", "/var")]
        names += [Path("/System"), Path("/Library"), Path("/Applications")]
    return names


def _blocked_reason(path: Path, settings: Settings) -> str | None:
    if path.parent == path:
        return "The root of a drive cannot be used. Choose a project folder."
    home = Path.home().resolve()
    if path == home:
        return "Your whole user folder cannot be used. Choose a project folder inside it."
    for folder in _system_folders():
        try:
            folder = folder.resolve()
        except OSError:
            continue
        if path == folder or path.is_relative_to(folder):
            return "System folders cannot be used."
    # The sign-in folders of the AI tools, also those of extra accounts (~/.claude-work).
    if path.is_relative_to(home):
        first = path.relative_to(home).parts[0].lower()
        if first == ".claude" or first.startswith(".claude-"):
            return "The Claude settings folder cannot be used."
        if first in (".codex", ".gemini", ".dsh", ".ssh") or first.startswith(".codex-"):
            return "The folder of a sign-in cannot be used."
    data_dir = settings.data_dir.resolve()
    if (path == data_dir or path.is_relative_to(data_dir)) and not path.is_relative_to(data_dir / "workspaces"):
        return "The Agent Fleet data folder cannot be used."
    return None


def _git_info(path: Path) -> tuple[bool, str | None, bool]:
    """(is a Git work tree, current branch, has uncommitted changes). Never raises."""
    try:
        inside = subprocess.run(
            [git_executable(), "rev-parse", "--is-inside-work-tree"],
            cwd=path,
            capture_output=True,
            text=True,
            timeout=10,
        )
        if inside.returncode != 0 or inside.stdout.strip() != "true":
            return False, None, False
        branch = subprocess.run(
            [git_executable(), "branch", "--show-current"], cwd=path, capture_output=True, text=True, timeout=10
        ).stdout.strip()
        status = subprocess.run(
            [git_executable(), "status", "--porcelain"], cwd=path, capture_output=True, text=True, timeout=20
        ).stdout.strip()
        return True, branch or None, bool(status)
    except (OSError, subprocess.SubprocessError):
        return False, None, False


def _can_write(path: Path) -> bool:
    probe = path / f".agent-fleet-write-check-{uuid.uuid4().hex[:8]}"
    try:
        probe.write_bytes(b"")
        probe.unlink()
        return True
    except OSError:
        return False


def _in_roots(path: Path, settings: Settings) -> bool:
    return any(path == root.resolve() or path.is_relative_to(root.resolve()) for root in settings.workspace_roots)


def check_folder(raw: str | None, settings: Settings | None = None, *, with_git: bool = True) -> FolderCheck:
    """Can Agent Fleet use this folder? The reason is a short sentence for the user."""
    settings = settings or get_settings()
    text = (raw or "").strip().strip('"')
    if not text:
        return FolderCheck(False, "", "Type the full path of a folder.")
    candidate = Path(text).expanduser()
    if not candidate.is_absolute():
        return FolderCheck(False, text, "Type the full path, for example D:\\Projects\\my-app.")
    # resolve() follows symlinks and removes "..", so a link or traversal cannot escape the checks.
    resolved = candidate.resolve(strict=False)
    shown = str(resolved)
    if not resolved.exists():
        return FolderCheck(False, shown, "This folder does not exist.")
    if not resolved.is_dir():
        return FolderCheck(False, shown, "This is a file, not a folder.")
    blocked = _blocked_reason(resolved, settings)
    if blocked:
        return FolderCheck(False, shown, blocked)
    restricted = bool(settings.allowed_workspace_roots.strip()) or not settings.local_coding
    if restricted and not _in_roots(resolved, settings):
        return FolderCheck(
            False,
            shown,
            "This folder is outside the allowed folders. Add its parent folder to "
            "AGENT_FLEET_ALLOWED_WORKSPACE_ROOTS in .env, or turn on AGENT_FLEET_LOCAL_CODING.",
        )
    if not os.access(resolved, os.R_OK):
        return FolderCheck(False, shown, "Agent Fleet cannot read this folder (no read permission).")
    if not _can_write(resolved):
        return FolderCheck(False, shown, "Agent Fleet cannot write to this folder (no write permission).")
    is_git, branch, dirty = _git_info(resolved) if with_git else (False, None, False)
    return FolderCheck(True, shown, "Agent Fleet can use this folder.", is_git, branch, dirty)


def resolve_workspace_path(raw: str | None, settings: Settings | None = None) -> str | None:
    """Return the canonical path, or raise if the folder cannot be used."""
    if raw is None or not raw.strip():
        return None
    settings = settings or get_settings()
    result = check_folder(raw, settings, with_git=False)
    if not result.ok:
        raise ValidationFailedError(result.reason, details={"field": "workspace_path"})
    return result.path


def git_init(raw: str, settings: Settings | None = None) -> FolderCheck:
    """Start a Git repository in a folder that passes the check (the dashboard's "Start Git here")."""
    settings = settings or get_settings()
    result = check_folder(raw, settings)
    if not result.ok:
        raise ValidationFailedError(result.reason, details={"field": "path"})
    if result.is_git:
        return result
    try:
        done = subprocess.run([git_executable(), "init"], cwd=result.path, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValidationFailedError(f"git init failed: {exc}") from exc
    if done.returncode != 0:
        raise ValidationFailedError(f"git init failed: {done.stderr.strip()[:300]}")
    return check_folder(result.path, settings)
