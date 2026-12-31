"""The build phase of a planned coding run: Agent Fleet runs the approved plan itself.

The plan gives stages. Stages run one after another; the agents of one stage run at the same time (at most
the run's agent limit). Each planned agent is its own short Claude Code session with only its brief, its
model, its tools and its skills. It knows the user's task, the plan summary and the short reports of the
agents before it; the work itself is handed over through files in the project folder.

After the last stage an optional code-reviewer checks the work. When it asks for fixes, the agents that
write files get ONE fix round and the testers check once more. Then Agent Fleet writes the final answer
from the agents' reports. No orchestrator session waits during the build (lean swarm plan, part 2), so the
expensive planning model is used only for the plan.

A ChatGPT model that the user picks with the plan reviews the diff at the same time as the code-reviewer. It is
a blind review: it gets the task and the diff, not the agents' reports. If it fails, the run goes on.

Stop, the token budget and the usage limit stop every running session at once.
"""

import asyncio
import json
import logging
import subprocess
import time
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import TYPE_CHECKING, Any

from sqlalchemy.orm import Session

from ..core.enums import (
    AgentStatus,
    EventSource,
    EventType,
    MessageType,
    ProviderName,
    RunPhase,
    RunStatus,
    TaskStatus,
)
from ..core.redaction import redact_text
from ..core.state_machine import AGENT_TERMINAL, RUN_TERMINAL
from ..database import session_scope
from ..engines import Mode, SessionRequest
from ..models import Agent, Run, Task
from ..providers.base import ExecutionOutcome, ExecutionRequest
from ..providers.claude_code import ClaudeCodeLocalRuntime
from ..providers.codex_cli import CODEX_PROVIDER, NO_SECOND_OPINION, CodexAnswer, ask_codex, cached_codex, choose_model
from ..second_opinion.review import ReviewError, collect_change, review_prompt
from ..services import skills as skill_service
from ..services.agents import AgentService
from ..services.events import EventService
from ..services.messages import MessageService
from ..services.plans import PlanService, plan_stages, writes_files
from ..services.routing import REVIEWER, Route, load_route, model_alias
from ..services.runs import MAX_DESCRIPTION, RunService, is_quick
from ..services.tasks import TaskService
from ..services.workspace_paths import git_executable, run_folder
from .agent_defs import load_definitions
from .commands import scripts_snapshot
from .engine_session import run_engine_agent
from .event_mapper import SUBAGENT_RESULT_CHARS, StreamMapper
from .policy import EDIT_TOOLS, READ_TOOLS, WEB_TOOLS
from .prompt import build_agent_prompt
from .switching import ask_for_account, out_of_room

if TYPE_CHECKING:
    from .worker import Runner

log = logging.getLogger("agent_fleet.runner.pipeline")

# The lease is renewed at most this often, however many sessions run at the same time.
LEASE_EVERY = 2.0
SECOND_REVIEWER = "chatgpt-reviewer"
# For the agent that takes over when an account had no room left.
GO_ON = (
    "YOU TAKE OVER: another account started this work and reached its limit. Its changes are in the project folder. "
    "Look at what is done (for example with git status and git diff), then do only what is missing in the brief.\n\n"
)
SUMMARY_REPORT_CHARS = 700
LISTING_LINES = 150
LISTING_SCAN_MAX = 5_000
LISTING_SKIP = {".git", "node_modules", ".venv", "venv", "__pycache__", ".next", "dist", "build", ".agent-fleet"}


def project_listing(root: Path, limit: int = LISTING_LINES) -> str:
    """The project's files for the planning prompt, so the planner does not spend turns listing folders."""
    files: list[str] = []
    try:
        done = subprocess.run(  # noqa: S603
            [git_executable(), "ls-files", "--cached", "--others", "--exclude-standard"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=15,
        )
        if done.returncode == 0:
            files = [line for line in done.stdout.splitlines() if line.strip()]
    except (OSError, subprocess.SubprocessError):
        files = []
    if not files and root.is_dir():
        for path in sorted(root.rglob("*")):
            if len(files) >= LISTING_SCAN_MAX:
                break
            if any(part in LISTING_SKIP for part in path.relative_to(root).parts):
                continue
            if path.is_file():
                files.append(path.relative_to(root).as_posix())
    if not files:
        return "(the folder is empty)"
    shown = files[:limit]
    more = f"\n... and {len(files) - limit} more files" if len(files) > limit else ""
    return "\n".join(shown) + more


def write_scripts_snapshot(run_dir: Path, cwd: Path) -> None:
    """The package.json scripts at the start of the build: a script that an agent changes later needs the
    user's approval before it runs."""
    snapshot_file = run_dir / "scripts_snapshot.json"
    if not snapshot_file.exists():
        snapshot_file.write_text(json.dumps(scripts_snapshot(cwd)), encoding="utf-8")


@dataclass
class AgentJob:
    name: str
    role: str
    model: str
    description: str
    role_prompt: str  # the base role's instructions + the brief
    tools: list[str]
    skills: list[str]
    writes: bool
    route: Route | None = None  # None: the usual Claude Code sign-in


@dataclass
class PipelineSetup:
    run_id: str
    root_id: str
    cwd: Path
    plugin: Path | None
    mcp_path: Path
    mcp_web_path: Path | None
    agents_path: Path
    jobs: dict[str, AgentJob]
    stages: list[list[str]]
    reviewer: AgentJob | None
    second_model: str | None  # the ChatGPT model of the blind review; None: no such review


@dataclass
class AgentResult:
    name: str
    success: bool
    report: str = ""
    error: str | None = None
    cancelled: bool = False
    limited: bool = False  # the account has no room left
    refused: list[str] = field(default_factory=list)  # steps that the tool refused


def _job_tools(fields: dict[str, Any], web_access: bool) -> list[str]:
    tools = fields.get("tools")
    names = list(tools) if isinstance(tools, list) else [*READ_TOOLS, *EDIT_TOOLS, *WEB_TOOLS, "Skill"]
    if not web_access:
        names = [t for t in names if t not in WEB_TOOLS]
    return [t for t in names if t != "Agent"]


def prepare_pipeline(runner: "Runner", run_id: str) -> PipelineSetup | None:
    """Everything the build needs, or None when this run is not a planned coding build."""
    with session_scope(runner.factory) as s:
        run = s.get(Run, run_id)
        if (
            run is None
            or run.status in RUN_TERMINAL
            or not run.coding_mode
            or run.phase != RunPhase.BUILD.value
            or is_quick(run)
        ):
            return None
        settings = runner.settings
        events = EventService(s)
        plans = PlanService(s, runner.workspace_id, EventSource.RUNNER)
        specs = plans.specs(run.id)
        if not specs:
            return None
        run_dir = settings.data_dir / "runs" / run.id
        run_dir.mkdir(parents=True, exist_ok=True)
        cwd = run_folder(run.workspace_path, run.id, settings)
        cwd.mkdir(parents=True, exist_ok=True)
        if run.git_branch is None:
            runner._make_branch(run, cwd, events)
        write_scripts_snapshot(run_dir, cwd)

        defs = load_definitions(coding=True)
        plugin, problems = skill_service.build_plugin(
            run_dir, [name for spec in specs for name in spec.skills or []], settings
        )
        if problems:
            events.emit(
                run,
                EventType.EXECUTION_NOTICE,
                "Some skills could not be loaded: " + "; ".join(problems)[:500],
                source=EventSource.RUNNER,
            )
        jobs: dict[str, AgentJob] = {}
        for spec in specs:
            definition = plans.definition(spec, defs)
            jobs[spec.name] = AgentJob(
                name=spec.name,
                role=spec.base_role,
                model=spec.model,
                description=spec.description,
                role_prompt=definition.prompt,
                tools=_job_tools(definition.fields, run.web_access),
                skills=[skill_service.qualified(n) for n in spec.skills or []] if plugin else [],
                writes=writes_files(spec),
            )
        reviewer = None
        if (run.plan_json or {}).get("review", True) and REVIEWER in defs:
            base = defs[REVIEWER]
            reviewer = AgentJob(
                name=REVIEWER,
                role=REVIEWER,
                model=base.model if base.model in ("sonnet", "haiku") else "sonnet",
                description="Reviews the build against the task and the plan.",
                role_prompt=base.prompt,
                tools=_job_tools(base.fields, False),
                skills=[],
                writes=False,
            )

        picks = run.routing_json or {}
        for job in [*jobs.values(), *([reviewer] if reviewer else [])]:
            job.route = load_route(s, runner.workspace_id, picks.get(job.name))

        mcp_path = run_dir / "mcp_agent.json"
        mcp_path.write_text(json.dumps(runner.mcp_config(run, "agent", scrapling=False), indent=2), encoding="utf-8")
        mcp_web_path = None
        if run.web_access:
            mcp_web_path = run_dir / "mcp_agent_web.json"
            mcp_web_path.write_text(
                json.dumps(runner.mcp_config(run, "agent", scrapling=True), indent=2), encoding="utf-8"
            )
        agents_path = run_dir / "agents_none.json"
        agents_path.write_text("{}", encoding="utf-8")  # no subagents in a pipeline session

        root_id = run.root_agent_id
        if root_id is None:
            root_id = (
                AgentService(s, runner.workspace_id, EventSource.RUNNER)
                .register(
                    run.id,
                    "orchestrator",
                    "orchestrator",
                    run.orchestrator_model,
                    None,
                    status=AgentStatus.RUNNING,
                    external_ref="root",
                    idempotency_key="runner:root-agent",
                )
                .id
            )
        stages = plan_stages(run, specs)
        second = (run.plan_json or {}).get("second_opinion_model")  # none when Codex was not ready at approval
        if run.status == RunStatus.PLANNING:
            RunService(s, runner.workspace_id, EventSource.RUNNER).transition(
                run, RunStatus.RUNNING, "Agent Fleet runs the approved plan"
            )
        events.emit(
            run,
            EventType.EXECUTION_NOTICE,
            f"Agent Fleet runs the plan: {len(specs)} agents in {len(stages)} stages"
            + (", then the code-reviewer" if reviewer else ""),
            source=EventSource.RUNNER,
            agent_id=root_id,
            payload={"stages": stages, "review": reviewer is not None},
            idempotency_key="pipeline:start",
        )
        return PipelineSetup(
            run_id=run.id,
            root_id=root_id,
            cwd=cwd,
            plugin=plugin,
            mcp_path=mcp_path,
            mcp_web_path=mcp_web_path,
            agents_path=agents_path,
            jobs=jobs,
            stages=stages,
            reviewer=reviewer,
            second_model=second if settings.second_opinion and second != NO_SECOND_OPINION else None,
        )


def needs_fix(report: str) -> bool:
    """True when the code-reviewer's verdict asks for fixes ("Verdict: fix 1, 2 first.")."""
    return "verdict: fix" in report.lower()


def _verdict(report: str) -> str:
    return next((ln.strip() for ln in reversed(report.splitlines()) if "verdict" in ln.lower()), "")


class BuildPipeline:
    def __init__(self, runner: "Runner", setup: PipelineSetup, command: list[str]):
        self.runner = runner
        self.setup = setup
        self.command = command
        self.run_id = setup.run_id
        # One stream message at a time across the parallel sessions: they all write the same run row.
        self.lock = asyncio.Lock()
        self.mappers: list[StreamMapper] = []
        self.stop_reason: str | None = None
        self.lost = False
        self._lease_at = 0.0
        self._lease_ok = True
        self.reports: list[tuple[str, str]] = []
        self.results: list[AgentResult] = []
        self.review: AgentResult | None = None
        self.second: AgentResult | None = None  # the ChatGPT review; never fails the run
        self.fixed = False
        # The user said that another account goes on: {full account id: the new route}. It holds for the run.
        self.moved: dict[str, Route] = {}
        self.asking = asyncio.Lock()

    # ------------------------------------------------------------------ flow
    async def run(self) -> None:
        try:
            ok = True
            for stage in self.setup.stages:
                ok = await self._stage([self.setup.jobs[name] for name in stage])
                if not ok:
                    break
            if ok and self.setup.reviewer is not None:
                async with asyncio.TaskGroup() as group:
                    group.create_task(self._stage([self.setup.reviewer], review=True))
                    if self.setup.second_model:
                        group.create_task(self._second_opinion())
                reviews = [r for r in (self.review, self.second) if r and r.success and needs_fix(r.report)]
                if reviews and self.review and self.review.success:
                    await self._fix_round("\n\n".join(f"[{r.name}]\n{r.report.strip()[:6_000]}" for r in reviews))
        finally:
            await asyncio.to_thread(self._finish)

    async def _stage(self, jobs: list[AgentJob], *, review: bool = False, extra: str = "", suffix: str = "") -> bool:
        if self._stopped():
            return False
        limit = asyncio.Semaphore(self._max_parallel())
        reports = list(self.reports)  # agents of one stage see the same earlier reports

        async def one(job: AgentJob) -> AgentResult:
            async with limit:
                return await self._work(job, reports, extra, suffix)

        results = await asyncio.gather(*(one(job) for job in jobs))
        for result in results:
            self.results.append(result)
            if result.success:
                self.reports.append((result.name, result.report))
            if review:
                self.review = result
        return all(r.success for r in results) and not self._stopped()

    async def _fix_round(self, review_report: str) -> None:
        writers = [job for job in self.setup.jobs.values() if job.writes]
        testers = [job for job in self.setup.jobs.values() if job.role == "tester"]
        if not writers:
            return
        self.fixed = True
        blind = (
            f"The {SECOND_REVIEWER} saw only the diff: check each finding in the code, and skip the wrong ones. "
            if f"[{SECOND_REVIEWER}]" in review_report
            else ""
        )
        fix = (
            'FIX ROUND: a reviewer checked the build and asks for fixes. Fix only the "Must fix" '
            "findings that concern YOUR files, with the smallest change, and run the checks of your brief again. "
            f"{blind}Change nothing else. This is the only fix round.\n\nTHE REVIEW\n{review_report}\n\n"
        )
        if not await self._stage(writers, extra=fix, suffix="fix"):
            return
        if testers:
            again = (
                "CHECK AGAIN: the coders fixed the review findings. Run your checks again and report the real "
                "results.\n\n"
            )
            await self._stage(testers, extra=again, suffix="recheck")

    # ------------------------------------------------------------------ the second opinion
    async def _second_opinion(self) -> None:
        """The blind review by a ChatGPT model. Every problem ends in self.second, never in a failed run."""
        settings = self.runner.settings
        info = await asyncio.to_thread(cached_codex)
        try:
            model = choose_model(self.setup.second_model or "", info, settings) if info.ready else ""
            problem = " ".join(info.problems)
            change = None if problem else await asyncio.to_thread(collect_change, self.setup.cwd)
        except (ValueError, ReviewError) as exc:
            model, problem, change = "", str(exc), None
        if change is None or not change.files:
            self.second = AgentResult(SECOND_REVIEWER, False, error=problem or "There is no change to review.")
            await asyncio.to_thread(self._notice, f"No second opinion from ChatGPT: {self.second.error}")
            return
        sent = f"Files sent to OpenAI: {', '.join(change.files[:40])}"
        if change.left_out:
            sent += f"\nNot sent: {', '.join(change.left_out[:40])}"
        job = AgentJob(
            name=SECOND_REVIEWER,
            role=REVIEWER,
            model=model,
            description="Second opinion: a ChatGPT model reviews the diff without the agents' reports.",
            role_prompt=f"Blind review of the task and the diff.\n{sent}",
            tools=[],
            skills=[],
            writes=False,
        )
        started = await asyncio.to_thread(self._start_agent, job, job.name, [], "", CODEX_PROVIDER)
        if started is None:
            return
        agent_id, task_id, _ = started
        prompt = review_prompt(await asyncio.to_thread(self._task_text), change)
        answer = await ask_codex(prompt, model=model, settings=settings, installation=info, keep_going=self._keep_going)
        self.second = AgentResult(job.name, answer.ok, answer.text, answer.error, answer.cancelled)
        await asyncio.to_thread(self._end_second, agent_id, task_id, self.second, answer)

    def _task_text(self) -> str:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id)
            return run.task_description if run else ""

    def _notice(self, text: str) -> None:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id)
            if run is not None:
                EventService(s).emit(run, EventType.EXECUTION_NOTICE, text[:500], source=EventSource.RUNNER)

    def _end_second(self, agent_id: str, task_id: str, result: AgentResult, answer: CodexAnswer) -> None:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id, populate_existing=True)
            agent = s.get(Agent, agent_id)
            if run is None or agent is None or run.status in RUN_TERMINAL:
                return
            # ChatGPT tokens: shown for this agent, not counted in the run's Claude budget (event_mapper).
            agent.input_tokens, agent.output_tokens = answer.input_tokens, answer.output_tokens
            self._close_agent(s, run, agent_id, task_id, result)

    # ------------------------------------------------------------------ one agent
    async def _work(self, job: AgentJob, reports: list[tuple[str, str]], extra: str, suffix: str) -> AgentResult:
        """One agent's job. When its account has no room left, the user chooses the account that goes on."""
        name = f"{job.name}-{suffix}" if suffix else job.name
        attempt = 1
        while True:
            route = self._current(job.route)
            label = name if attempt == 1 else f"{name}-{attempt}"
            result = await self._session(replace(job, route=route), label, reports, extra)
            if not result.limited or route is None or self._stopped():
                return result
            chosen = await self._ask(route, label)
            if chosen is None:
                return result
            attempt += 1
            if attempt == 2:
                extra = f"{extra}{GO_ON}"

    def _current(self, route: Route | None) -> Route | None:
        seen: set[str] = set()
        while route is not None and route.ref.id in self.moved and route.ref.id not in seen:
            seen.add(route.ref.id)
            route = self.moved[route.ref.id]
        return route

    async def _ask(self, route: Route, label: str) -> Route | None:
        async with self.asking:  # agents of one stage can reach the limit together: one question is enough
            now = self._current(route)
            if now is not None and now.ref.id != route.ref.id:
                return now
            chosen = await ask_for_account(self.runner, self.run_id, route, label, self._keep_going)
            if chosen is not None and chosen.ref.id != route.ref.id:
                # An account that got work back is not "moved" any more: this keeps the chain free of circles.
                self.moved.pop(chosen.ref.id, None)
                self.moved[route.ref.id] = chosen
            return chosen

    async def _session(self, job: AgentJob, label: str, reports: list[tuple[str, str]], extra: str) -> AgentResult:
        if self._stopped():
            return AgentResult(label, False, cancelled=True)
        started = await asyncio.to_thread(self._start_agent, job, label, reports, extra)
        if started is None:
            return AgentResult(label, False, cancelled=True)
        agent_id, task_id, prompt = started
        web = bool(set(job.tools) & set(WEB_TOOLS)) and self.setup.mcp_web_path is not None
        mapper = StreamMapper(
            self.runner.factory, self.runner.workspace_id, self.run_id, agent_id, {}, agent_session=True
        )
        self.mappers.append(mapper)
        if job.route is not None and not job.route.claude:
            mode = Mode.EDIT if job.writes or job.role == "tester" else Mode.READ
            asked = SessionRequest(
                prompt,
                self.setup.cwd,
                mode=mode,
                model=job.route.model,
                web=web,
                timeout_seconds=self.runner.settings.run_timeout_seconds,
            )
            outcome = await run_engine_agent(
                job.route, asked, mapper, self._keep_going, self.lock, lambda: self.runner._paused.get(self.run_id, 0.0)
            )
            result = self._result(label, outcome, mapper)
            await asyncio.to_thread(self._end_agent, agent_id, task_id, result, outcome, mapper, job.route.engine.name)
            return result
        request = ExecutionRequest(
            run_id=self.run_id,
            workspace_id=self.runner.workspace_id,
            prompt=prompt,
            cwd=self.setup.cwd,
            model=self._claude_model(job),
            permission_policy=self._policy(),
            mcp_config_path=self.setup.mcp_web_path if web and self.setup.mcp_web_path else self.setup.mcp_path,
            agents_path=self.setup.agents_path,
            timeout_seconds=self.runner.settings.run_timeout_seconds,
            max_concurrent_agents=1,
            web_access=web,
            coding_build=True,
            plugin_dir=self.setup.plugin if job.skills else None,
            # The agent reads its skills' reference files (for example website-craft/references) there.
            add_dirs=[self.setup.plugin] if job.skills and self.setup.plugin else [],
            tools=job.tools,
            paused_seconds=lambda: self.runner._paused.get(self.run_id, 0.0),
            config_dir=job.route.ref.home if job.route else None,
        )
        runtime = ClaudeCodeLocalRuntime(self.command, self.runner.settings, on_parse_issue=mapper.note_parse_issue)

        async def on_message(message: dict[str, Any]) -> None:
            async with self.lock:
                await asyncio.to_thread(mapper.handle, message)

        try:
            outcome = await runtime.execute(request, on_message=on_message, keep_going=self._keep_going)
        except OSError as exc:
            outcome = ExecutionOutcome(exit_code=None, success=False, error=f"Claude Code could not start: {exc}")
        result = self._result(label, outcome, mapper)
        await asyncio.to_thread(self._end_agent, agent_id, task_id, result, outcome, mapper)
        return result

    def _result(self, label: str, outcome: ExecutionOutcome, mapper: StreamMapper) -> AgentResult:
        from .worker import explain_failure  # the worker imports this module

        report = (outcome.result_text or "").strip()
        if outcome.success:
            text = report or f"{label} finished without a written report."
            return AgentResult(label, True, report=text, refused=outcome.refused)
        return AgentResult(
            label,
            False,
            report=report,
            error=mapper.state.usage_limit_reached or explain_failure(outcome, mapper.state.api_errors),
            cancelled=outcome.cancelled,
            limited=mapper.state.usage_limit_reached is None and out_of_room(outcome, mapper.state.api_errors),
        )

    @staticmethod
    def _claude_model(job: AgentJob) -> str:
        return job.route.model if job.route and job.route.model else job.model

    def _start_agent(
        self,
        job: AgentJob,
        label: str,
        reports: list[tuple[str, str]],
        extra: str,
        provider: str = ProviderName.CLAUDE_CODE_LOCAL.value,
    ) -> tuple[str, str, str] | None:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id, populate_existing=True)
            if run is None or run.status in RUN_TERMINAL:
                return None
            route = job.route
            guides = None
            if route is not None and not route.claude:
                provider = route.provider
                folder = self.setup.plugin / "skills" if self.setup.plugin else None
                guides = [str(folder / s.split(":")[-1] / "SKILL.md") for s in job.skills] if folder else []
                model = model_alias(route.model)
            else:
                model = self._claude_model(job)
            prompt = build_agent_prompt(run, label, job.role_prompt, job.skills, reports, extra, skill_files=guides)
            agent = AgentService(s, self.runner.workspace_id, EventSource.RUNNER).register(
                run.id,
                label,
                job.role,
                model,
                self.setup.root_id,
                status=AgentStatus.RUNNING,
                provider=provider,
                account_label=route.ref.label if route else None,
                external_ref=f"pipeline:{label}",
                enforce_capacity=False,
                idempotency_key=f"pipeline:{label}:agent",
            )
            tasks = TaskService(s, self.runner.workspace_id, EventSource.RUNNER)
            kind = "Fix round: " if extra.startswith("FIX ROUND") else "Goes on: " if extra.endswith(GO_ON) else ""
            kind = "Check again: " if extra.startswith("CHECK AGAIN") else kind
            title = f"{kind}{job.description}"[:200]
            task = tasks.create(
                run.id,
                title,
                redact_text(extra + job.role_prompt, 4_000),
                agent.id,
                created_by_agent_id=self.setup.root_id,
            )
            tasks.update_status(run.id, task.id, TaskStatus.IN_PROGRESS)
            MessageService(s, self.runner.workspace_id, EventSource.RUNNER).send(
                run.id,
                self.setup.root_id,
                f"Started: {title}\n\n{redact_text(extra or job.role_prompt[-1_500:], 1_500)}",
                message_type=MessageType.INSTRUCTION,
                receiver_agent_id=agent.id,
                task_id=task.id,
                idempotency_key=f"pipeline:{label}:instruction",
            )
            return agent.id, task.id, prompt

    def _end_agent(
        self,
        agent_id: str,
        task_id: str,
        result: AgentResult,
        outcome: ExecutionOutcome,
        mapper: StreamMapper,
        tool: str = "Claude Code",
    ) -> None:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id, populate_existing=True)
            if run is None:
                return
            EventService(s).emit(
                run,
                EventType.EXECUTION_SESSION_ENDED,
                f"{result.name}: {tool} session ended (exit code {outcome.exit_code})",
                source=EventSource.RUNNER,
                agent_id=agent_id,
                payload={
                    "exit_code": outcome.exit_code,
                    "timed_out": outcome.timed_out,
                    "cancelled": outcome.cancelled,
                    "parse_issues": mapper.state.parse_issues,
                    "unknown_message_types": mapper.state.unknown_types,
                },
            )
            if run.status in RUN_TERMINAL:
                return
            self._close_agent(s, run, agent_id, task_id, result)

    def _close_agent(self, s: Session, run: Run, agent_id: str, task_id: str, result: AgentResult) -> None:
        """Write the end of an agent: its status, its task and its report."""
        agent = s.get(Agent, agent_id)
        if agent is not None and agent.status not in AGENT_TERMINAL:
            AgentService(s, self.runner.workspace_id, EventSource.RUNNER).update_status(
                run.id,
                agent_id,
                AgentStatus.COMPLETED if result.success else AgentStatus.FAILED,
                message=f"{result.name} {'finished' if result.success else 'failed'}",
                idempotency_key=f"pipeline:{result.name}:agent-end",
            )
        tasks = TaskService(s, self.runner.workspace_id, EventSource.RUNNER)
        task = s.get(Task, task_id)
        report = redact_text(result.report, SUBAGENT_RESULT_CHARS) if result.report else ""
        if task is not None and result.success:
            tasks.submit_result(run.id, task_id, agent_id, report)
            MessageService(s, self.runner.workspace_id, EventSource.RUNNER).send(
                run.id,
                agent_id,
                report,
                message_type=MessageType.RESULT,
                receiver_agent_id=self.setup.root_id,
                idempotency_key=f"pipeline:{result.name}:result",
            )
        elif task is not None:
            tasks.update_status(run.id, task_id, TaskStatus.FAILED, error_message=(result.error or "")[:1_000])

    # ------------------------------------------------------------------ stop checks
    def _stopped(self) -> bool:
        if self.stop_reason or self.lost:
            return True
        for mapper in self.mappers:
            if mapper.state.usage_limit_reached:
                self.stop_reason = mapper.state.usage_limit_reached
                return True
        return False

    async def _keep_going(self) -> bool:
        """Polled by every running session. Any session that reaches the budget stops all of them."""
        if self._stopped():
            return False
        now = time.monotonic()
        if now - self._lease_at >= LEASE_EVERY:
            self._lease_at = now
            self._lease_ok = await asyncio.to_thread(self.runner._keep_going, self.run_id)
            if not self._lease_ok:
                self.lost = True
        return self._lease_ok and not self._stopped()

    def _max_parallel(self) -> int:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id)
            return max(1, run.max_concurrent_agents if run else 1)

    def _policy(self) -> Any:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id)
            assert run is not None
            return run.permission_policy

    # ------------------------------------------------------------------ the end
    def _finish(self) -> None:
        with session_scope(self.runner.factory) as s:
            run = s.get(Run, self.run_id, populate_existing=True)
            if run is None:
                return
            events = EventService(s)
            if run.runner_device_id != self.runner.runner_id:
                events.emit(
                    run,
                    EventType.EXECUTION_NOTICE,
                    "A previous runner attempt ended after it lost the run",
                    source=EventSource.RUNNER,
                    payload={"runner_id": self.runner.runner_id},
                )
                return
            service = RunService(s, self.runner.workspace_id, EventSource.RUNNER)
            if run.status not in RUN_TERMINAL:
                failed = next((r for r in self.results if not r.success), None)
                if self.stop_reason:
                    run.error_message = self.stop_reason
                    service.fail(run.id, self.stop_reason)
                elif failed is not None:
                    reason = (
                        f"The agent {failed.name} failed: {failed.error or 'no reason given'} "
                        "The work of the agents before it stays in the project folder. Retry the run to plan again."
                    )
                    run.error_message = reason
                    service.fail(run.id, reason)
                else:
                    service.complete(run.id, self._summary(run))
            run.lease_expires_at = None
            events.emit(
                run,
                EventType.RUNNER_DISCONNECTED,
                "Runner finished the run",
                source=EventSource.RUNNER,
                payload={"runner_id": self.runner.runner_id},
            )

    def _summary(self, run: Run) -> str:
        """The final answer, written by Agent Fleet from the agents' reports (no model call)."""
        lines = ["The build is done. Here is what each agent reported.", ""]
        refused = [f"{r.name} ({', '.join(r.refused)})" for r in self.results if r.refused]
        if refused:
            lines = [f"**Check this first:** some steps were refused and not done: {'; '.join(refused)}.", "", *lines]
        for result in self.results:
            text = result.report.strip()
            if len(text) > SUMMARY_REPORT_CHARS:
                text = text[:SUMMARY_REPORT_CHARS].rstrip() + " …"
            text = text.replace("\n", "\n  ")
            lines.append(f"- **{result.name}**: {text}")
        if self.review is not None:
            lines += ["", f"Review: {_verdict(self.review.report) or 'see the code-reviewer report above.'}"]
            if self.second is not None and self.second.success:
                verdict = _verdict(self.second.report) or "no clear verdict."
                lines += [f"Second opinion (ChatGPT): {verdict}", "", self.second.report.strip()[:3_000], ""]
            elif self.second is not None:
                lines.append(f"Second opinion (ChatGPT): not available. {self.second.error}")
            if self.fixed:
                lines.append("The coders fixed the review findings in one fix round.")
        changed = self._changed_files()
        if changed:
            lines += ["", "Changed files:", *[f"- `{f}`" for f in changed[:30]]]
            if len(changed) > 30:
                lines.append(f"- … and {len(changed) - 30} more")
        lines.append("")
        if run.git_branch:
            lines.append(
                f"The changes are on the Git branch `{run.git_branch}` and are not committed. Check them, then "
                "commit with `git add -A` and `git commit`."
            )
        else:
            lines.append("The folder is not a Git repository, so the changes are not on a branch.")
        return redact_text("\n".join(lines), MAX_DESCRIPTION - 100)

    def _changed_files(self) -> list[str]:
        try:
            done = subprocess.run(  # noqa: S603
                [git_executable(), "status", "--porcelain", "--untracked-files=all"],
                cwd=self.setup.cwd,
                capture_output=True,
                text=True,
                timeout=15,
            )
        except (OSError, subprocess.SubprocessError):
            return []
        if done.returncode != 0:
            return []
        return [line[3:].strip() for line in done.stdout.splitlines() if len(line) > 3]
