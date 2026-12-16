"""Skills for the agents of local coding runs.

The user allows a short list of skills (AGENT_FLEET_ALLOWED_SKILLS, folder names found in
AGENT_FLEET_SKILL_DIRS). In the planning phase the orchestrator picks skills for each agent from this list.
For the build phase the runner copies the picked skills into a small plugin in the run folder
(data/runs/<run id>/plugin) and passes it with --plugin-dir. Copies, not links: an agent cannot change the
user's own skills. Each agent definition lists its skills, so Claude Code loads them when the agent starts.
"""

import json
import shutil
from dataclasses import dataclass
from pathlib import Path

from ..core.config import Settings, get_settings

PLUGIN_NAME = "af-skills"
IGNORE = shutil.ignore_patterns(".git", "node_modules", "__pycache__", ".venv", "*.pyc")


@dataclass
class SkillInfo:
    name: str
    description: str
    path: Path


def _frontmatter_description(skill_md: Path) -> str:
    try:
        text = skill_md.read_text(encoding="utf-8")
    except OSError:
        return ""
    if not text.startswith("---"):
        return ""
    front = text.split("---", 2)[1] if text.count("---") >= 2 else ""
    for line in front.splitlines():
        key, _, value = line.partition(":")
        if key.strip() == "description":
            return value.strip().strip('"').strip("'")[:400]
    return ""


def find_skill(name: str, settings: Settings | None = None) -> SkillInfo | None:
    settings = settings or get_settings()
    if not name or "/" in name or "\\" in name or name.startswith("."):
        return None
    for folder in settings.skill_search_dirs:
        candidate = folder / name
        if (candidate / "SKILL.md").is_file():
            return SkillInfo(name, _frontmatter_description(candidate / "SKILL.md"), candidate)
    return None


def available_skills(settings: Settings | None = None) -> list[SkillInfo]:
    """The allowed skills that exist on this computer."""
    settings = settings or get_settings()
    found = [find_skill(name, settings) for name in settings.allowed_skill_names]
    return [s for s in found if s is not None]


def _size_mb(folder: Path) -> float:
    total = 0
    for path in folder.rglob("*"):
        if any(part in ("node_modules", ".git", ".venv", "__pycache__") for part in path.parts):
            continue
        if path.is_file():
            total += path.stat().st_size
    return total / (1024 * 1024)


def build_plugin(run_dir: Path, names: list[str], settings: Settings | None = None) -> tuple[Path | None, list[str]]:
    """Copy the picked skills into run_dir/plugin. Returns (plugin folder or None, problems)."""
    settings = settings or get_settings()
    wanted = sorted({n for n in names if n})
    if not wanted:
        return None, []
    plugin = run_dir / "plugin"
    if plugin.exists():
        shutil.rmtree(plugin)
    (plugin / ".claude-plugin").mkdir(parents=True)
    (plugin / ".claude-plugin" / "plugin.json").write_text(
        json.dumps({"name": PLUGIN_NAME, "version": "1.0.0", "description": "Skills picked for this Agent Fleet run"}),
        encoding="utf-8",
    )
    problems: list[str] = []
    copied = 0
    for name in wanted:
        if name not in settings.allowed_skill_names:
            problems.append(f"{name}: not in the allowed list")
            continue
        info = find_skill(name, settings)
        if info is None:
            problems.append(f"{name}: not found")
            continue
        if _size_mb(info.path) > settings.skill_max_mb:
            problems.append(f"{name}: larger than {settings.skill_max_mb} MB")
            continue
        shutil.copytree(info.path, plugin / "skills" / name, ignore=IGNORE, symlinks=False)
        copied += 1
    return (plugin if copied else None), problems


def qualified(name: str) -> str:
    """The skill name as an agent definition lists it."""
    return f"{PLUGIN_NAME}:{name}"
