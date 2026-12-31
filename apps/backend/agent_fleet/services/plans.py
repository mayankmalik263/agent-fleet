"""The plan of a local coding run: the agents the orchestrator plans, their briefs, and the plan itself.

Planning phase: the orchestrator (normally Opus) reads the project, calls define_agent once for each agent
(a fixed role or a new custom agent, always with a detailed brief), then propose_plan with the order of the
agents (stages). The run then waits for the user's review. In the build phase Agent Fleet itself runs each
planned agent as its own short Claude Code session (runner/pipeline.py): its brief is added to the base
role's instructions. No orchestrator session waits during the build.
"""

import re
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.enums import EventSource, EventType, RunPhase
from ..core.errors import ValidationFailedError
from ..core.redaction import redact_text
from ..core.time import utcnow
from ..models import Run, RunAgentSpec
from ..providers.codex_cli import NO_SECOND_OPINION, cached_codex, choose_model
from ..repositories import scoped
from ..runner.agent_defs import AgentDefinition, load_definitions, saved_agents_dir, to_markdown
from ..runner.coding_rules import CODING_RULES
from . import skills as skill_service
from .events import EventService
from .routing import REVIEWER, plan_picks
from .runs import SUBAGENT_MODELS

NAME_RE = re.compile(r"^[a-z][a-z0-9-]{1,38}[a-z0-9]$")
CUSTOM_ROLE = "custom"
# Tools a custom agent may get. Never Agent (no nested delegation) and never more than the run allows.
CUSTOM_TOOLS = ("Read", "Grep", "Glob", "Edit", "Write", "Bash", "WebSearch", "WebFetch")
# Briefs are exact, not long: the agent reads its brief again on every model call (input tokens).
MIN_BRIEF_CHARS = 400
MAX_BRIEF_CHARS = 12_000
# Each brief needs these sections (a Markdown heading that contains one of the words).
BRIEF_SECTIONS: dict[str, tuple[str, ...]] = {
    "Goal": ("goal",),
    "Project context": ("context",),
    "Files you own / must not touch": ("own", "files"),
    "Steps": ("step",),
    "Commands": ("command",),
    "Acceptance checks": ("acceptance", "done"),
}
CODING_ROLES = ("coder",)

CUSTOM_BASE_PROMPT = (
    """You are a specialist agent in an Agent Fleet coding run. The orchestrator wrote your role
and your brief for this task. Your brief (below) is your main instruction. Follow it exactly.

1. Read only what your brief names. Do not explore the rest of the project.
2. Edit only the files that your brief gives you. Some commands wait for the user's approval; a denied
   command is final, do not work around it.
3. If skills were loaded for you, use them.

Your final answer is your report (Agent Fleet records it): what you did, the changed files, each check you
ran with its real result, and limitations. Never claim a check passed that you did not run.

"""
    + CODING_RULES
)


MAX_PLAN_QUESTIONS = 3


def _clean_list(items: list[str] | None, limit: int) -> list[str]:
    return [redact_text(i.strip(), 1_000) for i in (items or []) if i and i.strip()][:limit]


def briefs_dir(run_id: str) -> Path:
    return get_settings().data_dir / "runs" / run_id / "briefs"


def missing_sections(brief: str) -> list[str]:
    headings = [line.lstrip("#").strip().lower() for line in brief.splitlines() if line.lstrip().startswith("#")]
    missing = []
    for label, words in BRIEF_SECTIONS.items():
        if not any(any(word in heading for word in words) for heading in headings):
            missing.append(label)
    return missing


def _norm(path: str) -> str:
    return path.replace("\\", "/").strip().strip("/").lower().removeprefix("./")


def _overlap(a: str, b: str) -> bool:
    a, b = _norm(a), _norm(b)
    if not a or not b:
        return False
    if a == b:
        return True
    # A folder (or a glob with a folder prefix) covers the files below it.
    base_a, base_b = a.split("*", 1)[0].rstrip("/"), b.split("*", 1)[0].rstrip("/")
    if not base_a or not base_b:
        return True  # "*" alone covers everything
    return base_a == base_b or base_b.startswith(base_a + "/") or base_a.startswith(base_b + "/")


# The default order of the build when the plan gives no stages: earlier rank, earlier stage.
ROLE_RANK = {"designer": 0, "researcher": 0, "analyst": 0, "tester": 2, "reviewer": 3, "code-reviewer": 3}


def writes_files(spec: RunAgentSpec) -> bool:
    """True when the agent may change project files (a coder, or a custom agent with Edit or Write)."""
    if spec.base_role in CODING_ROLES:
        return True
    return spec.base_role == CUSTOM_ROLE and bool({"Edit", "Write"} & set(spec.tools or []))


def default_stages(specs: list[RunAgentSpec]) -> list[list[str]]:
    ranks: dict[int, list[str]] = {}
    for spec in specs:
        ranks.setdefault(ROLE_RANK.get(spec.base_role, 1), []).append(spec.name)
    return [ranks[r] for r in sorted(ranks)]


def plan_stages(run: Run, specs: list[RunAgentSpec]) -> list[list[str]]:
    """The approved order of the build: stages run one after another, the agents of one stage in parallel."""
    names = {s.name for s in specs}
    stored = (run.plan_json or {}).get("stages")
    if isinstance(stored, list):
        stages = [[n for n in stage if n in names] for stage in stored if isinstance(stage, list)]
        stages = [stage for stage in stages if stage]
        placed = {n for stage in stages for n in stage}
        missing = [s.name for s in specs if s.name not in placed]
        return stages + ([missing] if missing else [])
    return default_stages(specs)


def role_tools(definition: AgentDefinition) -> set[str] | None:
    """The tools a fixed role may use (None: all tools of the run except the disallowed ones)."""
    tools = definition.fields.get("tools")
    return set(tools) if isinstance(tools, list) else None


def _check_stages(stages: list[list[str]], specs: list[RunAgentSpec]) -> list[list[str]]:
    """Every planned agent exactly once; no empty stage."""
    names = {s.name for s in specs}
    seen: list[str] = []
    clean: list[list[str]] = []
    for stage in stages:
        stage = [str(n).strip().lower() for n in stage or [] if str(n).strip()]
        if not stage:
            continue
        unknown = [n for n in stage if n not in names]
        if unknown:
            raise ValidationFailedError(f"stages name agents that are not defined: {', '.join(unknown)}")
        twice = [n for n in stage if n in seen or stage.count(n) > 1]
        if twice:
            raise ValidationFailedError(f"stages: each agent runs once; repeated: {', '.join(sorted(set(twice)))}")
        seen += stage
        clean.append(stage)
    missing = sorted(names - set(seen))
    if missing:
        raise ValidationFailedError(f"stages: these agents have no stage: {', '.join(missing)}")
    return clean


class PlanService:
    def __init__(self, session: Session, workspace_id: str, source: EventSource):
        self.session = session
        self.workspace_id = workspace_id
        self.source = source
        self.events = EventService(session)

    def _planning_run(self, run_id: str) -> Run:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        if not run.coding_mode or run.phase != RunPhase.PLANNING.value:
            raise ValidationFailedError("Agents and the plan can be changed only in the planning phase of a coding run")
        return run

    def specs(self, run_id: str) -> list[RunAgentSpec]:
        return list(
            self.session.scalars(
                select(RunAgentSpec).where(RunAgentSpec.run_id == run_id).order_by(RunAgentSpec.created_at)
            )
        )

    def define_agent(
        self,
        run_id: str,
        name: str,
        base_role: str,
        model: str,
        description: str,
        brief_markdown: str,
        owned_files: list[str] | None = None,
        tools: list[str] | None = None,
        skills: list[str] | None = None,
    ) -> RunAgentSpec:
        run = self._planning_run(run_id)
        settings = get_settings()
        defs = load_definitions(coding=True)
        name = (name or "").strip().lower()
        if not NAME_RE.match(name):
            raise ValidationFailedError("name: 3-40 characters, lowercase letters, digits and '-', start with a letter")
        if name in defs or name in (CUSTOM_ROLE, "orchestrator"):
            raise ValidationFailedError(f"name '{name}' is a fixed role; choose a name for this agent, e.g. {name}-1")
        if base_role != CUSTOM_ROLE and base_role not in defs:
            raise ValidationFailedError(
                f"base_role must be one of: {', '.join([*defs, CUSTOM_ROLE])}", details={"field": "base_role"}
            )
        if model not in SUBAGENT_MODELS:
            raise ValidationFailedError("model must be sonnet or haiku (subagents never use opus)")
        description = (description or "").strip()
        if not 10 <= len(description) <= 400:
            raise ValidationFailedError("description: one sentence of 10-400 characters")
        brief = (brief_markdown or "").strip()
        if len(brief) < MIN_BRIEF_CHARS:
            raise ValidationFailedError(
                f"The brief is too short ({len(brief)} characters, minimum {MIN_BRIEF_CHARS}). The agent knows "
                "nothing except its brief: give the exact files, signatures, commands and checks."
            )
        if len(brief) > MAX_BRIEF_CHARS:
            raise ValidationFailedError(
                f"The brief is too long ({len(brief)} characters, maximum {MAX_BRIEF_CHARS}). Keep it exact and "
                "short (about 1,000-3,000 characters): the agent reads it again on every step."
            )
        missing = missing_sections(brief)
        if missing:
            raise ValidationFailedError("The brief misses these sections (Markdown headings): " + ", ".join(missing))

        # Tools: never more than the base role allows.
        if base_role == CUSTOM_ROLE:
            ceiling: set[str] | None = set(CUSTOM_TOOLS)
        else:
            ceiling = role_tools(defs[base_role])
            disallowed = defs[base_role].fields.get("disallowedTools")
            if ceiling is None and isinstance(disallowed, list):
                ceiling = set(CUSTOM_TOOLS) - set(disallowed)
        chosen = [t.strip() for t in (tools or []) if t and t.strip()]
        if chosen and ceiling is not None and not set(chosen) <= ceiling:
            extra = sorted(set(chosen) - ceiling)
            raise ValidationFailedError(f"tools not allowed for base role '{base_role}': {', '.join(extra)}")
        if base_role == CUSTOM_ROLE and not chosen:
            raise ValidationFailedError(f"A custom agent needs a tools list (from: {', '.join(CUSTOM_TOOLS)})")

        picked = sorted({s.strip() for s in (skills or []) if s and s.strip()})
        allowed = {s.name for s in skill_service.available_skills(settings)}
        unknown = [s for s in picked if s not in allowed]
        if unknown:
            raise ValidationFailedError(
                f"Skills not in the allowed list: {', '.join(unknown)}. Allowed: {', '.join(sorted(allowed)) or 'none'}"
            )

        files = [f.strip() for f in (owned_files or []) if f and f.strip()]
        if base_role in CODING_ROLES and not files:
            raise ValidationFailedError("A coder needs owned_files: the files or folders that only it may edit")
        writes = base_role in CODING_ROLES or (base_role == CUSTOM_ROLE and {"Edit", "Write"} & set(chosen))
        if writes:
            for other in self.specs(run.id):
                if other.name == name:
                    continue
                for mine in files:
                    for theirs in other.owned_files or []:
                        if _overlap(mine, theirs):
                            raise ValidationFailedError(
                                f"'{mine}' overlaps with '{theirs}' of agent {other.name}. "
                                "Give each file to one agent only."
                            )

        folder = briefs_dir(run.id)
        folder.mkdir(parents=True, exist_ok=True)
        brief_path = folder / f"{name}.md"
        brief_path.write_text(redact_text(brief, MAX_BRIEF_CHARS), encoding="utf-8")

        spec = self.session.scalar(select(RunAgentSpec).where(RunAgentSpec.run_id == run.id, RunAgentSpec.name == name))
        if spec is None:
            spec = RunAgentSpec(run_id=run.id, name=name)
            self.session.add(spec)
        spec.base_role = base_role
        spec.model = model
        spec.description = description
        spec.tools = chosen or None
        spec.skills = picked
        spec.owned_files = files
        spec.brief_path = str(brief_path)
        self.session.flush()
        self.events.emit(
            run,
            EventType.PLAN_AGENT_DEFINED,
            f"Planned agent {name} ({base_role}, {model})",
            source=self.source,
            payload={"name": name, "base_role": base_role, "model": model, "skills": picked, "owned_files": files},
        )
        return spec

    def remove_agent(self, run_id: str, name: str) -> None:
        run = self._planning_run(run_id)
        spec = self.session.scalar(select(RunAgentSpec).where(RunAgentSpec.run_id == run.id, RunAgentSpec.name == name))
        if spec is None:
            raise ValidationFailedError(f"No planned agent named {name}")
        self.session.delete(spec)
        Path(spec.brief_path).unlink(missing_ok=True)

    def propose(
        self,
        run_id: str,
        summary: str,
        steps: list[str],
        assumptions: list[str] | None = None,
        questions: list[str] | None = None,
        stages: list[list[str]] | None = None,
        review: bool = True,
    ) -> Run:
        run = self._planning_run(run_id)
        summary = (summary or "").strip()
        if len(summary) < 20:
            raise ValidationFailedError("summary: describe the plan in a few sentences")
        clean_steps = [s.strip() for s in steps if s and s.strip()]
        if not clean_steps:
            raise ValidationFailedError("steps: give the plan as a list of steps")
        specs = self.specs(run.id)
        if not specs:
            raise ValidationFailedError("Define the agents with define_agent before you propose the plan")
        order = _check_stages(stages, specs) if stages else default_stages(specs)
        plan: dict[str, Any] = dict(run.plan_json or {})
        plan.update(
            {
                "summary": redact_text(summary, 20_000),
                "steps": [redact_text(s, 2_000) for s in clean_steps[:60]],
                "assumptions": _clean_list(assumptions, 10),
                "questions": _clean_list(questions, MAX_PLAN_QUESTIONS),
                "stages": order,
                "review": bool(review),
                "proposed_at": utcnow().isoformat(),
            }
        )
        plan.pop("pending_revision", None)
        run.plan_json = plan
        run.phase = RunPhase.PLAN_REVIEW.value
        self.events.emit(
            run,
            EventType.PLAN_PROPOSED,
            "The orchestrator proposed a plan",
            source=self.source,
            payload={"steps": len(clean_steps), "agents": len(self.specs(run.id))},
        )
        return run

    def _second_opinion(self, run: Run, plan: dict[str, Any]) -> dict[str, Any]:
        """The ChatGPT review for the plan screen: the choices before approval, the choice after it."""
        settings = get_settings()
        if not settings.second_opinion or not plan.get("review", True):
            return {}
        if run.phase != RunPhase.PLAN_REVIEW.value:
            model = str(plan.get("second_opinion_model") or "")
            return {"second_opinion": bool(model) and model != NO_SECOND_OPINION, "second_opinion_model": model}
        info = cached_codex()
        if not info.ready:
            return {"second_opinion_problem": " ".join(info.problems)}
        try:
            model = choose_model("", info, settings)
        except ValueError as exc:
            return {"second_opinion_problem": str(exc)}
        return {"second_opinion": True, "second_opinion_model": model, "second_opinion_models": info.models or [model]}

    def _routing(self, run: Run, plan: dict[str, Any]) -> dict[str, dict[str, Any]]:
        """Which account does which job: the accounts of the roles before approval, the user's choice after it."""
        if run.phase != RunPhase.PLAN_REVIEW.value:
            return dict(run.routing_json or {})
        roles = {spec.name: spec.base_role for spec in self.specs(run.id)}
        if plan.get("review", True):
            roles[REVIEWER] = REVIEWER
        return plan_picks(self.session, self.workspace_id, roles)

    def read(self, run_id: str) -> dict[str, Any]:
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        plan = run.plan_json or {}
        agents = []
        for spec in self.specs(run.id):
            try:
                brief = Path(spec.brief_path).read_text(encoding="utf-8")
            except OSError:
                brief = ""
            agents.append(
                {
                    "id": spec.id,
                    "run_id": spec.run_id,
                    "name": spec.name,
                    "base_role": spec.base_role,
                    "model": spec.model,
                    "description": spec.description,
                    "tools": spec.tools,
                    "skills": spec.skills or [],
                    "owned_files": spec.owned_files or [],
                    "created_at": spec.created_at,
                    "brief_markdown": brief,
                }
            )
        return {
            "run_id": run.id,
            "phase": run.phase,
            "status": run.status,
            "summary": plan.get("summary"),
            "steps": plan.get("steps") or [],
            "revisions": plan.get("revisions") or [],
            "assumptions": plan.get("assumptions") or [],
            "questions": plan.get("questions") or [],
            "stages": plan_stages(run, self.specs(run.id)),
            "review": bool(plan.get("review", True)),
            **self._second_opinion(run, plan),
            "routing": self._routing(run, plan),
            "agents": agents,
            "git_branch": run.git_branch,
        }

    def copy_briefs(self, run_id: str) -> str:
        """Copy the briefs into the project (.agent-fleet/briefs/<run id>). Returns the folder."""
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        if not run.workspace_path:
            raise ValidationFailedError("This run works in its own folder; its briefs are already with the run")
        target = Path(run.workspace_path) / ".agent-fleet" / "briefs" / run.id[:8]
        target.mkdir(parents=True, exist_ok=True)
        for spec in self.specs(run.id):
            source = Path(spec.brief_path)
            if source.is_file():
                (target / source.name).write_text(source.read_text(encoding="utf-8"), encoding="utf-8")
        return str(target)

    def save_agent(self, run_id: str, name: str) -> str:
        """Save a planned agent as a reusable agent (data/agents/<name>.md). Returns the file path."""
        run = scoped.get_run(self.session, self.workspace_id, run_id)
        spec = self.session.scalar(select(RunAgentSpec).where(RunAgentSpec.run_id == run.id, RunAgentSpec.name == name))
        if spec is None:
            raise ValidationFailedError(f"No planned agent named {name}")
        definition = self.definition(spec, load_definitions(coding=True))
        definition.fields.pop("skills", None)  # plugin skill names belong to one run
        folder = saved_agents_dir()
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{spec.name}.md"
        path.write_text(to_markdown(definition), encoding="utf-8")
        return str(path)

    def definition(self, spec: RunAgentSpec, defs: dict[str, AgentDefinition]) -> AgentDefinition:
        """The Claude Code subagent definition of a planned agent."""
        try:
            brief = Path(spec.brief_path).read_text(encoding="utf-8")
        except OSError:
            brief = "(The brief file is missing. Ask the orchestrator for your instructions.)"
        if spec.base_role in defs:
            base = defs[spec.base_role]
            fields: dict[str, object] = {
                k: v for k, v in base.fields.items() if k in ("disallowedTools", "maxTurns", "effort", "tools")
            }
            base_prompt = base.prompt
        else:
            fields = {"disallowedTools": ["Agent"], "maxTurns": 100}
            base_prompt = CUSTOM_BASE_PROMPT
        if spec.tools:
            fields["tools"] = list(spec.tools)
        fields["description"] = spec.description
        fields["model"] = spec.model
        if spec.skills:
            fields["skills"] = [skill_service.qualified(s) for s in spec.skills]
        files = "\n".join(f"- {f}" for f in spec.owned_files or []) or "- (none: do not edit project files)"
        prompt = (
            f"{base_prompt}\n\nYOUR NAME IN THIS RUN: {spec.name}\nFILES YOU OWN (edit only these):\n{files}\n\n"
            f"YOUR BRIEF (written for you by the orchestrator; also saved at {spec.brief_path})\n\n{brief}"
        )
        return AgentDefinition(
            name=spec.name, description=spec.description, model=spec.model, prompt=prompt, fields=fields
        )
