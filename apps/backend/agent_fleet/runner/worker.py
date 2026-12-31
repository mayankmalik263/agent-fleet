"""The local execution runner: polls the database queue, claims runs, runs Claude Code, records events.

It runs as its own process (agent-fleet-runner), separate from the API request lifecycle.
"""

import asyncio
import json
import logging
import socket
import subprocess
import sys
import time
from collections.abc import Callable
from functools import partial
from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from ..core.config import Settings, get_settings
from ..core.enums import (
    AgentStatus,
    EventSource,
    EventType,
    PermissionPolicy,
    ProviderName,
    RunPhase,
    RunStatus,
)
from ..core.errors import AgentFleetError
from ..core.redaction import redact_text
from ..core.state_machine import RUN_TERMINAL
from ..database import session_scope
from ..engines import Mode, SessionRequest
from ..models import LOCAL_WORKSPACE_ID, Agent, Run
from ..providers.base import ExecutionOutcome, ExecutionRequest
from ..providers.claude_cli import ClaudeInstallation, cached_detect, find_executable
from ..providers.claude_code import ClaudeCodeLocalRuntime
from ..services import skills as skill_service
from ..services.agents import AgentService
from ..services.approvals import paused_seconds
from ..services.events import EventService
from ..services.queue import RunQueue
from ..services.routing import Route, load_route, model_alias
from ..services.runs import MAX_DESCRIPTION, MODEL_ALIASES, RunService
from ..services.workspace_paths import git_executable, run_folder
from .agent_defs import AgentDefinition, agents_json, load_definitions
from .engine_session import run_engine_agent
from .event_mapper import AUTH_ERRORS, StreamMapper
from .pipeline import BuildPipeline, prepare_pipeline, project_listing, write_scripts_snapshot
from .policy import MCP_SERVER_NAME, RUN_SCRAPLING_TOOLS, SCRAPLING_SERVER_NAME
from .prompt import (
    build_planning_prompt,
    build_prompt,
    build_quick_prompt,
    build_revision_prompt,
)
from .switching import ask_for_account, out_of_room

# Wait before the second Claude Code check when the first one failed.
DETECT_RETRY_SECONDS = 3.0

log = logging.getLogger("agent_fleet.runner")

RECOVER_EVERY = 10.0


def explain_failure(outcome: ExecutionOutcome, api_errors: list[str]) -> str:
    """A user-facing reason. Known Claude API error categories get a clear explanation."""
    if any(e in AUTH_ERRORS for e in api_errors):
        return "Claude Code is not signed in or the account cannot be used. Run `claude auth login`."
    if "rate_limit" in api_errors:
        return "Claude usage or rate limit reached. Wait for the limit to reset, then start a new run."
    if "model_not_found" in api_errors:
        return "The selected model is not available for this Claude account."
    if "billing_error" in api_errors:
        return "Claude reported a billing problem for this account."
    return outcome.error or "Claude Code did not finish successfully."


class Runner:
    def __init__(
        self,
        settings: Settings | None = None,
        *,
        factory: sessionmaker[Session] | None = None,
        claude_command: list[str] | None = None,
        detector: Callable[[], ClaudeInstallation] | None = None,
        workspace_id: str = LOCAL_WORKSPACE_ID,
        python_executable: str | None = None,
    ):
        self.settings = settings or get_settings()
        self.factory = factory
        self.claude_command = claude_command
        self.detector = detector or (lambda: cached_detect(refresh=True))
        self.workspace_id = workspace_id
        self.python = python_executable or sys.executable
        self.runner_id: str | None = None
        self.name = f"{self.settings.runner_name}@{socket.gethostname()}"
        self.active: dict[str, asyncio.Task[None]] = {}
        self._stopping = False
        # Seconds each run waited for the user's approvals (updated by the lease check).
        self._paused: dict[str, float] = {}

    # ------------------------------------------------------------------ lifecycle
    def register(self) -> str:
        info = self.detector()
        details = {
            "claude_code_version": info.version,
            "claude_ready": info.ready,
            "problems": info.problems,
            "max_concurrent_runs": self.settings.runner_max_concurrent_runs,
        }
        with session_scope(self.factory) as s:
            device = RunQueue(s, self.workspace_id).register_runner(self.name, "claude_code_local", details)
            self.runner_id = device.id
        if not info.ready:
            log.warning("Claude Code is not ready: %s", " ".join(info.problems))
        return self.runner_id

    async def run_forever(self) -> None:
        if self.settings.commercial_mode:
            raise SystemExit("The local Claude Code connector is disabled when AGENT_FLEET_COMMERCIAL_MODE=true.")
        await asyncio.to_thread(self.register)
        log.info("runner %s online (max %s concurrent runs)", self.name, self.settings.runner_max_concurrent_runs)
        last_recover = 0.0
        try:
            while not self._stopping:
                if time.monotonic() - last_recover > RECOVER_EVERY:
                    await asyncio.to_thread(self._recover)
                    last_recover = time.monotonic()
                await self.tick()
                await asyncio.sleep(self.settings.runner_poll_seconds)
        finally:
            await self.shutdown()

    async def tick(self) -> str | None:
        """Heartbeat, then claim one run if there is capacity. Returns the claimed run id."""
        self.active = {k: t for k, t in self.active.items() if not t.done()}
        busy = bool(self.active)
        await asyncio.to_thread(self._heartbeat, busy)
        if len(self.active) >= self.settings.runner_max_concurrent_runs:
            return None
        run_id = await asyncio.to_thread(self._claim)
        if run_id:
            self.active[run_id] = asyncio.create_task(self.execute(run_id), name=f"run-{run_id}")
        return run_id

    async def shutdown(self) -> None:
        self._stopping = True
        for task in self.active.values():
            task.cancel()
        if self.active:
            await asyncio.gather(*self.active.values(), return_exceptions=True)
        if self.runner_id:
            with session_scope(self.factory) as s:
                RunQueue(s, self.workspace_id).mark_offline(self.runner_id)

    def _heartbeat(self, busy: bool) -> None:
        assert self.runner_id
        with session_scope(self.factory) as s:
            RunQueue(s, self.workspace_id).heartbeat(self.runner_id, busy)

    def _recover(self) -> None:
        with session_scope(self.factory) as s:
            # Never recover a run this runner is still executing (for example after the computer slept).
            changed = RunQueue(s, self.workspace_id).recover(skip_run_ids=set(self.active))
        if changed:
            log.warning("recovered %d run(s) left by a stopped runner", len(changed))

    def _claim(self) -> str | None:
        assert self.runner_id
        with session_scope(self.factory) as s:
            run = RunQueue(s, self.workspace_id).claim_next(self.runner_id)
            return run.id if run else None

    # ------------------------------------------------------------------ one run
    async def execute(self, run_id: str) -> None:
        try:
            route = await asyncio.to_thread(self._route, run_id)
            command = await self._claude_command(run_id, route)
            if command is None:
                return
            pipeline = await asyncio.to_thread(prepare_pipeline, self, run_id)
            if pipeline is not None:
                # A planned coding build: Agent Fleet runs the plan itself, one short session per agent.
                await BuildPipeline(self, pipeline, command).run()
                return
            await self._one_session_run(run_id, route, command)
        except asyncio.CancelledError:
            log.warning("runner stopping; failing run %s", run_id)
            await asyncio.to_thread(self._fail, run_id, "The runner was stopped while the run was active.")
            raise
        except AgentFleetError as exc:
            await asyncio.to_thread(self._fail, run_id, exc.message)
        except OSError as exc:
            await asyncio.to_thread(self._fail, run_id, f"Claude Code could not be started: {exc.strerror or exc}")
        except Exception as exc:
            log.exception("run %s failed in the runner", run_id)
            await asyncio.to_thread(self._fail, run_id, f"Runner error: {redact_text(str(exc), 500)}")
        finally:
            self._paused.pop(run_id, None)

    def _route(self, run_id: str) -> Route | None:
        """The account of the run's own session (the planner, or the one agent of a quick run)."""
        with session_scope(self.factory) as s:
            run = s.get(Run, run_id)
            if run is None or run.account_id is None:
                return None
            model = "" if run.orchestrator_model == "default" else run.orchestrator_model
            return load_route(s, self.workspace_id, {"account_id": run.account_id, "model": model})

    async def _claude_command(self, run_id: str, route: Route | None) -> list[str] | None:
        """The claude command. The usual sign-in is checked first; an account with its own sign-in reports its
        own problem when its session starts."""
        if route is not None and not route.usual_claude:
            return self.claude_command or [find_executable(self.settings) or "claude"]
        info = await asyncio.to_thread(self.detector)
        if not info.ready and info.found:
            # The check can fail once when the claude command answers with empty output (for example while
            # another Claude Code process ends). Check again before the run fails.
            await asyncio.sleep(DETECT_RETRY_SECONDS)
            info = await asyncio.to_thread(self.detector)
        if not info.ready:
            await asyncio.to_thread(self._fail, run_id, "Claude Code is not ready. " + " ".join(info.problems))
            return None
        return self.claude_command or [str(info.executable)]

    async def _one_session_run(self, run_id: str, route: Route | None, command: list[str]) -> None:
        """A normal run, the planning phase, or a quick run. At a limit the user chooses who goes on."""
        first = True
        while True:
            prepared = await asyncio.to_thread(self._prepare, run_id, first, route)
            if prepared is None:
                return
            mapper = StreamMapper(self.factory, self.workspace_id, run_id, prepared[1], prepared[2])
            if not first:
                mapper.before = await asyncio.to_thread(self._tokens_of, prepared[1])
            outcome = await self._session(run_id, route, command, prepared[0], mapper, allow_retry=first)
            limited = mapper.state.usage_limit_reached is None and out_of_room(outcome, mapper.state.api_errors)
            if route is None or not limited or not await self._keep_going_checked(run_id, mapper):
                break
            must_plan = await asyncio.to_thread(self._must_plan, run_id)
            keep_going = partial(self._keep_going_checked, run_id, mapper)
            chosen = await ask_for_account(self, run_id, route, "orchestrator", keep_going, must_plan=must_plan)
            if chosen is None:
                break
            route, first = chosen, False
            await asyncio.to_thread(self._move, run_id, chosen)
        await asyncio.to_thread(self._finish, run_id, outcome, mapper, route)

    async def _session(
        self,
        run_id: str,
        route: Route | None,
        command: list[str],
        request: ExecutionRequest,
        mapper: StreamMapper,
        *,
        allow_retry: bool,
    ) -> ExecutionOutcome:
        keep_going = partial(self._keep_going_checked, run_id, mapper)
        if route is not None and not route.claude:
            asked = SessionRequest(
                request.prompt,
                request.cwd,
                mode=Mode.EDIT,
                model=route.model,
                web=request.web_access,
                timeout_seconds=request.timeout_seconds,
            )
            return await run_engine_agent(
                route, asked, mapper, keep_going, asyncio.Lock(), lambda: self._paused.get(run_id, 0.0)
            )

        async def start(request: ExecutionRequest) -> tuple[ExecutionOutcome, ClaudeCodeLocalRuntime]:
            request.paused_seconds = lambda: self._paused.get(run_id, 0.0)
            request.config_dir = route.ref.home if route else None
            runtime = ClaudeCodeLocalRuntime(command, self.settings, on_parse_issue=mapper.note_parse_issue)
            outcome = await runtime.execute(
                request, on_message=lambda m: asyncio.to_thread(mapper.handle, m), keep_going=keep_going
            )
            return outcome, runtime

        outcome, runtime = await start(request)
        if allow_retry and request.resume_session_id and not outcome.success and _resume_failed(outcome, runtime):
            # The earlier session cannot be resumed (for example its file was removed): start a new one
            # with the approved plan in the prompt.
            await asyncio.to_thread(
                self._note, run_id, "The planning session could not be resumed; a new session starts"
            )
            again = await asyncio.to_thread(self._prepare, run_id, False, route)
            if again is not None:
                outcome, _ = await start(again[0])
        return outcome

    def _tokens_of(self, agent_id: str) -> tuple[int, int]:
        with session_scope(self.factory) as s:
            agent = s.get(Agent, agent_id)
            return (agent.input_tokens or 0, agent.output_tokens or 0) if agent else (0, 0)

    def _must_plan(self, run_id: str) -> bool:
        with session_scope(self.factory) as s:
            run = s.get(Run, run_id)
            return run is not None and not run.quick_run

    def _move(self, run_id: str, route: Route) -> None:
        """The run goes on with another account: its model names change with the tool."""
        with session_scope(self.factory) as s:
            run = s.get(Run, run_id)
            if run is None:
                return
            run.account_id = route.ref.id
            if route.claude and run.orchestrator_model not in MODEL_ALIASES:
                run.orchestrator_model = "sonnet"
            elif not route.claude:
                run.orchestrator_model = route.model[:64] or "default"

    def _prepare(
        self, run_id: str, allow_resume: bool = True, route: Route | None = None
    ) -> tuple[ExecutionRequest, str, dict[str, str]] | None:
        with session_scope(self.factory) as s:
            run = s.get(Run, run_id)
            if run is None or run.status in RUN_TERMINAL:
                return None
            defs = load_definitions(coding=run.coding_mode)
            run_dir = self.settings.data_dir / "runs" / run.id
            run_dir.mkdir(parents=True, exist_ok=True)
            cwd = run_folder(run.workspace_path, run.id, self.settings)
            cwd.mkdir(parents=True, exist_ok=True)

            root_id = run.root_agent_id
            if root_id is None:
                root = AgentService(s, self.workspace_id, EventSource.RUNNER).register(
                    run.id,
                    "orchestrator",
                    "orchestrator",
                    model_alias(run.orchestrator_model),
                    None,
                    status=AgentStatus.RUNNING,
                    provider=route.provider if route else ProviderName.CLAUDE_CODE_LOCAL.value,
                    account_label=route.ref.label if route else None,
                    external_ref="root",
                    idempotency_key="runner:root-agent",
                )
                root_id = root.id
            elif route is not None and (known := s.get(Agent, root_id)) is not None:
                known.provider, known.account_label = route.provider, route.ref.label
                known.model_alias = model_alias(run.orchestrator_model)

            if run.coding_mode:
                profile = "build" if run.phase == RunPhase.BUILD.value else "planning"
            else:
                profile = "run"
            mcp_config = self.mcp_config(run, profile, scrapling=run.web_access)
            mcp_path = run_dir / "mcp.json"
            mcp_path.write_text(json.dumps(mcp_config, indent=2), encoding="utf-8")
            if run.coding_mode:
                own_tools = route is None or route.claude
                return self._prepare_coding(s, run, root_id, defs, run_dir, cwd, mcp_path, allow_resume, own_tools)
            agents_path = run_dir / "agents.json"
            agents_path.write_text(agents_json(defs), encoding="utf-8")

            request = ExecutionRequest(
                run_id=run.id,
                workspace_id=self.workspace_id,
                prompt=build_prompt(
                    run,
                    root_id,
                    defs,
                    RunService(s, self.workspace_id, EventSource.RUNNER).thread(run.id)[:-1],
                ),
                cwd=cwd,
                model=run.orchestrator_model,
                permission_policy=run.permission_policy,
                mcp_config_path=mcp_path,
                agents_path=agents_path,
                timeout_seconds=self.settings.run_timeout_seconds,
                max_concurrent_agents=run.max_concurrent_agents,
                web_access=run.web_access,
            )
            return request, root_id, {name: d.model for name, d in defs.items()}

    def mcp_config(self, run: Run, profile: str, *, scrapling: bool) -> dict:
        """The --mcp-config of one Claude Code session: Agent Fleet's tools for this phase (profile), and
        Scrapling's page tools when the session may read the web."""
        config: dict = {
            "mcpServers": {
                MCP_SERVER_NAME: {
                    "type": "stdio",
                    "command": self.python,
                    # -I (isolated mode): the workspace folder is NOT put on sys.path, so files in it
                    # (for example a folder named "mcp") cannot shadow or inject Python modules.
                    "args": ["-I", "-m", "agent_fleet.mcp"],
                    "env": {
                        "AGENT_FLEET_DATABASE_URL": self.settings.database_url,
                        "AGENT_FLEET_WORKSPACE_ID": self.workspace_id,
                        "AGENT_FLEET_RUN_ID": run.id,
                        "AGENT_FLEET_LOG_LEVEL": "WARNING",
                        # Only the tools of this phase (fewer tool schemas = fewer input tokens per call).
                        "AGENT_FLEET_MCP_PROFILE": profile,
                    },
                }
            }
        }
        if scrapling:
            # Scrapling's MCP server (stealth HTTP and browser scraping), with the public-URL guard.
            config["mcpServers"][SCRAPLING_SERVER_NAME] = {
                "type": "stdio",
                "command": self.python,
                "args": ["-I", "-m", "agent_fleet.scraping"],
                "env": {
                    "AGENT_FLEET_LOG_LEVEL": "WARNING",
                    "AGENT_FLEET_SCRAPLING_TOOLS": ",".join(RUN_SCRAPLING_TOOLS),
                    # download_file saves into the run folder, so only runs that may edit files get it.
                    "AGENT_FLEET_DOWNLOADS": "1" if run.permission_policy == PermissionPolicy.WORKSPACE_EDIT else "0",
                    "AGENT_FLEET_DOWNLOAD_MAX_MB": str(self.settings.download_max_mb),
                },
            }
        return config

    # ------------------------------------------------------------------ local coding mode
    def _prepare_coding(
        self,
        s: Session,
        run: Run,
        root_id: str,
        defs: dict[str, AgentDefinition],
        run_dir: Path,
        cwd: Path,
        mcp_path: Path,
        allow_resume: bool,
        own_tools: bool,
    ) -> tuple[ExecutionRequest, str, dict[str, str]]:
        """Planning phase: read-only session that defines agents and proposes a plan. Build phase of a quick
        run: one session with the approval tool."""
        events = EventService(s)
        agents_path = run_dir / "agents.json"

        def request(prompt: str, policy: PermissionPolicy, **extra: object) -> ExecutionRequest:
            return ExecutionRequest(
                run_id=run.id,
                workspace_id=self.workspace_id,
                prompt=prompt,
                cwd=cwd,
                model=run.orchestrator_model,
                permission_policy=policy,
                mcp_config_path=mcp_path,
                agents_path=agents_path,
                timeout_seconds=self.settings.run_timeout_seconds,
                max_concurrent_agents=run.max_concurrent_agents,
                web_access=run.web_access,
                **extra,  # type: ignore[arg-type]
            )

        if run.phase == RunPhase.BUILD.value:
            # A quick run: one session does the task (planned builds run in runner/pipeline.py).
            if run.git_branch is None:
                self._make_branch(run, cwd, events)
            write_scripts_snapshot(run_dir, cwd)
            agents_path.write_text("{}", encoding="utf-8")  # no subagents, so no definitions in its context
            earlier = RunService(s, self.workspace_id, EventSource.RUNNER).thread(run.id)[:-1]
            quick = build_quick_prompt(run, earlier, own_tools=own_tools)
            return request(quick, run.permission_policy, coding_build=True), root_id, {}

        # Planning phase (first plan, or a revision the user asked for).
        agents_path.write_text(agents_json(defs), encoding="utf-8")
        pending = (run.plan_json or {}).get("pending_revision")
        if pending and run.session_id and allow_resume:
            req = request(
                build_revision_prompt(run, pending), PermissionPolicy.READ_ONLY, resume_session_id=run.session_id
            )
        else:
            skills = [(info.name, info.description) for info in skill_service.available_skills(self.settings)]
            earlier = RunService(s, self.workspace_id, EventSource.RUNNER).thread(run.id)[:-1]
            prompt = build_planning_prompt(run, root_id, defs, skills, earlier, project_listing(cwd))
            if pending:
                prompt += f"\nThe user reviewed an earlier plan and asked for these changes:\n{pending}\n"
            req = request(prompt, PermissionPolicy.READ_ONLY)
        return req, root_id, {name: d.model for name, d in defs.items()}

    def _make_branch(self, run: Run, cwd: Path, events: EventService) -> None:
        """Work on a new Git branch, so the user can review the changes or throw them away."""

        def git(*args: str) -> subprocess.CompletedProcess[str]:
            return subprocess.run([git_executable(), *args], cwd=cwd, capture_output=True, text=True, timeout=30)

        try:
            if git("rev-parse", "--is-inside-work-tree").stdout.strip() != "true":
                events.emit(
                    run,
                    EventType.EXECUTION_NOTICE,
                    "The project folder is not a Git repository: no branch was made",
                    source=EventSource.RUNNER,
                )
                return
            name = f"agent-fleet/{run.id[:8]}"
            exists = git("rev-parse", "--verify", "--quiet", f"refs/heads/{name}").returncode == 0
            done = git("checkout", name) if exists else git("checkout", "-b", name)
        except (OSError, subprocess.SubprocessError) as exc:
            events.emit(run, EventType.EXECUTION_NOTICE, f"Git branch failed: {exc}", source=EventSource.RUNNER)
            return
        if done.returncode != 0:
            events.emit(
                run,
                EventType.EXECUTION_NOTICE,
                f"Git branch failed: {redact_text(done.stderr.strip(), 300)}",
                source=EventSource.RUNNER,
            )
            return
        run.git_branch = name
        events.emit(
            run,
            EventType.GIT_BRANCH_CREATED,
            f"Working on the Git branch {name}",
            source=EventSource.RUNNER,
            payload={"branch": name, "existed": exists},
        )

    def _note(self, run_id: str, message: str) -> None:
        with session_scope(self.factory) as s:
            run = s.get(Run, run_id)
            if run is not None:
                EventService(s).emit(run, EventType.EXECUTION_NOTICE, message, source=EventSource.RUNNER)

    async def _keep_going_checked(self, run_id: str, mapper: StreamMapper) -> bool:
        """Stop when the run reached its optional usage limit or token budget, or when the lease says so."""
        if mapper.state.usage_limit_reached:
            return False
        return await asyncio.to_thread(self._keep_going, run_id)

    def _keep_going(self, run_id: str) -> bool:
        assert self.runner_id
        with session_scope(self.factory) as s:
            ok = RunQueue(s, self.workspace_id).renew_lease(run_id, self.runner_id)
            run = s.get(Run, run_id)
            if run is not None:
                self._paused[run_id] = paused_seconds(run)
            return ok

    def _finish(self, run_id: str, outcome: ExecutionOutcome, mapper: StreamMapper, route: Route | None = None) -> None:
        tool = route.engine.name if route else "Claude Code"
        with session_scope(self.factory) as s:
            run = s.get(Run, run_id, populate_existing=True)
            if run is None:
                return
            events = EventService(s)
            if run.runner_device_id != self.runner_id:
                # Another runner took over this run after our lease expired; do not change its state.
                events.emit(
                    run,
                    EventType.EXECUTION_NOTICE,
                    "A previous runner attempt ended after it lost the run",
                    source=EventSource.RUNNER,
                    payload={"runner_id": self.runner_id, "exit_code": outcome.exit_code},
                )
                return
            events.emit(
                run,
                EventType.EXECUTION_SESSION_ENDED,
                f"{tool} session ended (exit code {outcome.exit_code})",
                source=EventSource.RUNNER,
                agent_id=run.root_agent_id,
                payload={
                    "exit_code": outcome.exit_code,
                    "timed_out": outcome.timed_out,
                    "cancelled": outcome.cancelled,
                    "parse_issues": mapper.state.parse_issues,
                    "unknown_message_types": mapper.state.unknown_types,
                },
            )
            service = RunService(s, self.workspace_id, EventSource.RUNNER)
            if run.coding_mode and run.phase == RunPhase.PLAN_REVIEW.value and run.status not in RUN_TERMINAL:
                # The orchestrator proposed a plan: wait for the user's review. No process runs meanwhile, so
                # the run gives up its lease (recovery leaves it alone).
                if run.status == RunStatus.PLANNING:
                    service.transition(run, RunStatus.RUNNING, "Claude Code session is running")
                if run.status == RunStatus.RUNNING:
                    service.transition(run, RunStatus.AWAITING_APPROVAL, "Plan ready: waiting for your review")
                run.runner_device_id = None
                run.lease_expires_at = None
                events.emit(
                    run,
                    EventType.APPROVAL_REQUESTED,
                    "Review the plan: approve it or ask for changes",
                    source=EventSource.RUNNER,
                    payload={"kind": "plan"},
                )
                events.emit(
                    run,
                    EventType.RUNNER_DISCONNECTED,
                    "Runner finished the planning phase",
                    source=EventSource.RUNNER,
                    payload={"runner_id": self.runner_id, "phase": "planning"},
                )
                return
            if run.status not in RUN_TERMINAL:
                if outcome.success:
                    text = (outcome.result_text or "").strip() or f"{tool} finished without a final text result."
                    summary = redact_text(text, MAX_DESCRIPTION - 100)  # room for the truncation note
                    if run.status == RunStatus.PLANNING:
                        service.transition(run, RunStatus.RUNNING, "Claude Code session is running")
                    service.complete(run.id, summary)
                    if route is None or route.claude:  # the other tools have no complete_run
                        events.emit(
                            run,
                            EventType.EXECUTION_NOTICE,
                            "The orchestrator did not call complete_run; the final Claude Code result was used",
                            source=EventSource.RUNNER,
                        )
                else:
                    run.error_message = mapper.state.usage_limit_reached or explain_failure(
                        outcome, mapper.state.api_errors
                    )
                    service.fail(run.id, run.error_message)
            elif run.status == RunStatus.COMPLETED and not outcome.success and not outcome.cancelled:
                events.emit(
                    run,
                    EventType.EXECUTION_NOTICE,
                    "The run was completed by the orchestrator, but the Claude Code process ended with an error: "
                    + explain_failure(outcome, mapper.state.api_errors)[:500],
                    source=EventSource.RUNNER,
                )
            run.lease_expires_at = None
            events.emit(
                run,
                EventType.RUNNER_DISCONNECTED,
                "Runner finished the run",
                source=EventSource.RUNNER,
                payload={"runner_id": self.runner_id},
            )

    def _fail(self, run_id: str, reason: str) -> None:
        try:
            with session_scope(self.factory) as s:
                run = s.get(Run, run_id, populate_existing=True)
                if run is None or run.status in RUN_TERMINAL or run.runner_device_id != self.runner_id:
                    return
                # Failures here need a person (setup, start-up error), so the run is failed, not re-queued.
                run.error_message = reason
                RunService(s, self.workspace_id, EventSource.RUNNER).fail(run.id, reason)
        except Exception:
            log.exception("could not mark run %s as failed", run_id)


def _resume_failed(outcome: ExecutionOutcome, runtime: ClaudeCodeLocalRuntime) -> bool:
    """True when Claude Code could not find the session to resume (no session started)."""
    if outcome.session_id is not None or outcome.cancelled or outcome.timed_out:
        return False
    text = " ".join([outcome.error or "", *runtime.stderr_tail]).lower()
    return "no conversation found" in text or ("session" in text and "not found" in text)
