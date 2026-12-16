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
from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from ..core.config import Settings, get_settings
from ..core.enums import AgentStatus, EventSource, EventType, PermissionPolicy, RunPhase, RunStatus
from ..core.redaction import redact_text
from ..core.state_machine import RUN_TERMINAL
from ..database import session_scope
from ..models import LOCAL_WORKSPACE_ID, Run
from ..providers.base import ExecutionOutcome, ExecutionRequest
from ..providers.claude_cli import ClaudeInstallation, cached_detect
from ..providers.claude_code import ClaudeCodeLocalRuntime
from ..services import skills as skill_service
from ..services.agents import AgentService
from ..services.approvals import paused_seconds
from ..services.events import EventService
from ..services.plans import PlanService
from ..services.queue import RunQueue
from ..services.runs import MAX_DESCRIPTION, RunService, is_quick
from ..services.workspace_paths import git_executable, run_folder
from .agent_defs import AgentDefinition, agents_json, load_definitions
from .commands import scripts_snapshot
from .event_mapper import AUTH_ERRORS, StreamMapper
from .policy import MCP_SERVER_NAME, RUN_SCRAPLING_TOOLS, SCRAPLING_SERVER_NAME
from .prompt import (
    build_build_prompt,
    build_planning_prompt,
    build_prompt,
    build_quick_prompt,
    build_revision_prompt,
)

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
        mapper: StreamMapper | None = None
        outcome: ExecutionOutcome | None = None
        try:
            info = await asyncio.to_thread(self.detector)
            if not info.ready and info.found:
                # The check can fail once when the claude command answers with empty output (for example while
                # another Claude Code process ends). Check again before the run fails.
                await asyncio.sleep(DETECT_RETRY_SECONDS)
                info = await asyncio.to_thread(self.detector)
            if not info.ready:
                await asyncio.to_thread(self._fail, run_id, "Claude Code is not ready. " + " ".join(info.problems))
                return
            command = self.claude_command or [str(info.executable)]
            prepared = await asyncio.to_thread(self._prepare, run_id)
            if prepared is None:
                return
            request, root_agent_id, agent_models = prepared
            request.paused_seconds = lambda: self._paused.get(run_id, 0.0)
            mapper = StreamMapper(self.factory, self.workspace_id, run_id, root_agent_id, agent_models)
            runtime = ClaudeCodeLocalRuntime(command, self.settings, on_parse_issue=mapper.note_parse_issue)
            outcome = await runtime.execute(
                request,
                on_message=lambda m: asyncio.to_thread(mapper.handle, m),
                keep_going=lambda: self._keep_going_checked(run_id, mapper),
            )
            if request.resume_session_id and not outcome.success and _resume_failed(outcome, runtime):
                # The earlier session cannot be resumed (for example its file was removed): start a new one
                # with the approved plan in the prompt.
                await asyncio.to_thread(
                    self._note, run_id, "The planning session could not be resumed; a new session starts"
                )
                retry = await asyncio.to_thread(self._prepare, run_id, False)
                if retry is not None:
                    request = retry[0]
                    request.paused_seconds = lambda: self._paused.get(run_id, 0.0)
                    runtime = ClaudeCodeLocalRuntime(command, self.settings, on_parse_issue=mapper.note_parse_issue)
                    outcome = await runtime.execute(
                        request,
                        on_message=lambda m: asyncio.to_thread(mapper.handle, m),
                        keep_going=lambda: self._keep_going_checked(run_id, mapper),
                    )
            await asyncio.to_thread(self._finish, run_id, outcome, mapper)
        except asyncio.CancelledError:
            log.warning("runner stopping; failing run %s", run_id)
            await asyncio.to_thread(self._fail, run_id, "The runner was stopped while the run was active.")
            raise
        except OSError as exc:
            await asyncio.to_thread(self._fail, run_id, f"Claude Code could not be started: {exc.strerror or exc}")
        except Exception as exc:
            log.exception("run %s failed in the runner", run_id)
            await asyncio.to_thread(self._fail, run_id, f"Runner error: {redact_text(str(exc), 500)}")
        finally:
            self._paused.pop(run_id, None)

    def _prepare(self, run_id: str, allow_resume: bool = True) -> tuple[ExecutionRequest, str, dict[str, str]] | None:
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
                    run.orchestrator_model,
                    None,
                    status=AgentStatus.RUNNING,
                    external_ref="root",
                    idempotency_key="runner:root-agent",
                )
                root_id = root.id

            if run.coding_mode:
                profile = "build" if run.phase == RunPhase.BUILD.value else "planning"
            else:
                profile = "run"
            mcp_config = {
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
            if run.web_access:
                # Scrapling's MCP server (stealth HTTP and browser scraping), with the public-URL guard.
                mcp_config["mcpServers"][SCRAPLING_SERVER_NAME] = {
                    "type": "stdio",
                    "command": self.python,
                    "args": ["-I", "-m", "agent_fleet.scraping"],
                    "env": {
                        "AGENT_FLEET_LOG_LEVEL": "WARNING",
                        "AGENT_FLEET_SCRAPLING_TOOLS": ",".join(RUN_SCRAPLING_TOOLS),
                        # download_file saves into the run folder, so only runs that may edit files get it.
                        "AGENT_FLEET_DOWNLOADS": "1"
                        if run.permission_policy == PermissionPolicy.WORKSPACE_EDIT
                        else "0",
                        "AGENT_FLEET_DOWNLOAD_MAX_MB": str(self.settings.download_max_mb),
                    },
                }
            mcp_path = run_dir / "mcp.json"
            mcp_path.write_text(json.dumps(mcp_config, indent=2), encoding="utf-8")
            if run.coding_mode:
                return self._prepare_coding(s, run, root_id, defs, run_dir, cwd, mcp_path, allow_resume)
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
    ) -> tuple[ExecutionRequest, str, dict[str, str]]:
        """Planning phase: read-only session that defines agents and proposes a plan. Build phase: resume
        that session with the planned agents, the approval tool and the picked skills."""
        plans = PlanService(s, self.workspace_id, EventSource.RUNNER)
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
            specs = plans.specs(run.id)
            if run.git_branch is None:
                self._make_branch(run, cwd, events)
            snapshot_file = run_dir / "scripts_snapshot.json"
            if not snapshot_file.exists():
                # The package.json scripts at the start of the build: a script that an agent changes later
                # needs the user's approval before it runs.
                snapshot_file.write_text(json.dumps(scripts_snapshot(cwd)), encoding="utf-8")
            if is_quick(run):
                # One session does the task: no subagents, so no agent definitions in its context.
                agents_path.write_text("{}", encoding="utf-8")
                earlier = RunService(s, self.workspace_id, EventSource.RUNNER).thread(run.id)[:-1]
                return request(build_quick_prompt(run, earlier), run.permission_policy, coding_build=True), root_id, {}
            plugin, problems = skill_service.build_plugin(
                run_dir, [name for spec in specs for name in spec.skills or []], self.settings
            )
            if problems:
                events.emit(
                    run,
                    EventType.EXECUTION_NOTICE,
                    "Some skills could not be loaded: " + "; ".join(problems)[:500],
                    source=EventSource.RUNNER,
                )
            build_defs = dict(defs)
            for spec in specs:
                definition = plans.definition(spec, defs)
                if plugin is None:
                    definition.fields.pop("skills", None)
                build_defs[spec.name] = definition
            agents_path.write_text(agents_json(build_defs), encoding="utf-8")
            resume = run.session_id if allow_resume else None
            prompt = build_build_prompt(run, root_id, specs, resumed=bool(resume))
            req = request(prompt, run.permission_policy, coding_build=True, resume_session_id=resume, plugin_dir=plugin)
            return req, root_id, {name: d.model for name, d in build_defs.items()}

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
            prompt = build_planning_prompt(run, root_id, defs, skills, earlier)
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
        """Stop when the run reached its optional usage limit, or when the lease says so."""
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

    def _finish(self, run_id: str, outcome: ExecutionOutcome, mapper: StreamMapper) -> None:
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
                f"Claude Code session ended (exit code {outcome.exit_code})",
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
                    text = (outcome.result_text or "").strip() or "Claude Code finished without a final text result."
                    summary = redact_text(text, MAX_DESCRIPTION - 100)  # room for the truncation note
                    if run.status == RunStatus.PLANNING:
                        service.transition(run, RunStatus.RUNNING, "Claude Code session is running")
                    service.complete(run.id, summary)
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
