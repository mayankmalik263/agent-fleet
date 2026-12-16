"""Load the project subagent definitions from .claude/agents/*.md (official Claude Code format) and turn
them into the JSON object that `claude --agents <file>` accepts. One source of truth for both modes:
interactive Claude Code in this repository reads the .md files; the runner passes the same definitions."""

import json
from dataclasses import dataclass
from pathlib import Path

from ..core.config import REPO_ROOT, get_settings
from .coding_rules import RULES

AGENTS_DIR = REPO_ROOT / ".claude" / "agents"
_LIST_FIELDS = {"tools", "disallowedTools", "skills"}
# permissionMode is never passed: the run's permission policy decides, and bypass must stay impossible.
_PASS_FIELDS = ("description", "tools", "disallowedTools", "model", "maxTurns", "effort", "skills")


def saved_agents_dir() -> Path:
    """Agents that the user saved from a coding run ("Save this agent"). Not in the repository."""
    return get_settings().data_dir / "agents"


@dataclass
class AgentDefinition:
    name: str
    description: str
    model: str
    prompt: str
    fields: dict[str, object]


def parse_markdown(text: str) -> AgentDefinition:
    if not text.startswith("---"):
        raise ValueError("agent file must start with YAML frontmatter")
    _, front, body = text.split("---", 2)
    fields: dict[str, object] = {}
    for raw in front.strip().splitlines():
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        key, _, value = raw.partition(":")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key in _LIST_FIELDS:
            fields[key] = [v.strip() for v in value.split(",") if v.strip()]
        elif key == "maxTurns" and value.isdigit():
            fields[key] = int(value)
        else:
            fields[key] = value
    name = str(fields.get("name") or "")
    if not name or not fields.get("description"):
        raise ValueError("agent frontmatter needs name and description")
    return AgentDefinition(
        name=name,
        description=str(fields["description"]),
        model=str(fields.get("model", "inherit")),
        prompt=body.strip(),
        fields=fields,
    )


def load_definitions(
    directory: Path = AGENTS_DIR, *, include_saved: bool = True, coding: bool = False
) -> dict[str, AgentDefinition]:
    """The built-in roles, plus the user's saved agents (a saved agent never replaces a built-in role).
    Roles marked `codingOnly: true` (designer, coder, tester) and saved agents load only for coding runs."""
    defs: dict[str, AgentDefinition] = {}
    for path in sorted(directory.glob("*.md")):
        definition = parse_markdown(path.read_text(encoding="utf-8"))
        if str(definition.fields.get("codingOnly", "")).lower() == "true" and not coding:
            continue
        rules = RULES.get(str(definition.fields.get("rules", "")))
        if rules:  # `rules: coding|testing|review` adds the shared quality rules (runner/coding_rules.py)
            definition.prompt = f"{definition.prompt}\n\n{rules}"
        defs[definition.name] = definition
    saved = saved_agents_dir()
    if coding and include_saved and directory == AGENTS_DIR and saved.is_dir():
        for path in sorted(saved.glob("*.md")):
            try:
                definition = parse_markdown(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if definition.name not in defs and definition.model != "opus":
                defs[definition.name] = definition
    return defs


def agents_payload(defs: dict[str, AgentDefinition]) -> dict[str, dict[str, object]]:
    return {
        name: {"prompt": d.prompt, **{k: d.fields[k] for k in _PASS_FIELDS if k in d.fields}}
        for name, d in defs.items()
    }


def agents_json(defs: dict[str, AgentDefinition]) -> str:
    return json.dumps(agents_payload(defs), indent=2)


def to_markdown(definition: AgentDefinition) -> str:
    """The .md file of an agent definition (for saved agents)."""
    lines = ["---", f"name: {definition.name}"]
    for key in _PASS_FIELDS:
        if key not in definition.fields:
            continue
        value = definition.fields[key]
        if isinstance(value, list):
            value = ", ".join(str(v) for v in value)
        text = str(value).replace("\n", " ")
        lines.append(f"{key}: {text}")
    lines += ["---", "", definition.prompt.strip(), ""]
    return "\n".join(lines)
