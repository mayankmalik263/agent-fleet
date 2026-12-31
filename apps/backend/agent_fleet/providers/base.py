"""Provider and runtime interfaces. The orchestration core depends on these, not on Claude Code.

- ModelProvider: a source of model execution (local Claude Code today, BYOK API later).
- ProviderHealthCheck: reports whether the provider can run work right now.
- ExecutionRuntime: runs one whole orchestration session for a run and streams structured messages.
- AgentExecutor: runs one agent task (for API-style providers that execute agents one by one).
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from ..core.enums import PermissionPolicy, ProviderConnectionStatus


@dataclass
class ProviderHealth:
    provider: str
    label: str
    status: ProviderConnectionStatus
    message: str
    local_mode_supported: bool
    details: dict[str, Any] = field(default_factory=dict)


@dataclass
class ExecutionRequest:
    run_id: str
    workspace_id: str
    prompt: str
    cwd: Path
    model: str
    permission_policy: PermissionPolicy
    mcp_config_path: Path
    agents_path: Path
    timeout_seconds: int
    max_concurrent_agents: int
    web_access: bool = False
    # Local coding mode.
    coding_build: bool = False  # build phase: approval tool, wider tools, skills
    resume_session_id: str | None = None  # continue the planning session (--resume)
    plugin_dir: Path | None = None  # the run's skills plugin (--plugin-dir)
    add_dirs: list[Path] = field(default_factory=list)  # more folders the agents may read (--add-dir)
    # One planned agent of the build pipeline: only these built-in tools (never Agent).
    tools: list[str] | None = None
    # Seconds the run waited for the user's approvals; they do not count toward the timeout.
    paused_seconds: Callable[[], float] | None = None
    # The sign-in folder of another Claude account (CLAUDE_CONFIG_DIR). None: the usual sign-in.
    config_dir: str | None = None


@dataclass
class ExecutionOutcome:
    exit_code: int | None
    success: bool
    session_id: str | None = None
    result_text: str | None = None
    error: str | None = None
    timed_out: bool = False
    cancelled: bool = False
    usage: dict[str, Any] | None = None
    limited: bool = False  # the account has no room left
    refused: list[str] = field(default_factory=list)  # names of steps that the tool refused


# Called for every parsed stream message; return value is ignored. Must not raise for bad input.
MessageSink = Callable[[dict[str, Any]], Awaitable[None]]
# Polled by the runtime; returns False when the run must stop (cancelled or lease lost).
KeepGoing = Callable[[], Awaitable[bool]]


class ProviderHealthCheck(Protocol):
    def check(self, *, refresh: bool = False) -> ProviderHealth: ...


class ExecutionRuntime(Protocol):
    name: str

    async def execute(
        self, request: ExecutionRequest, on_message: MessageSink, keep_going: KeepGoing
    ) -> ExecutionOutcome: ...


class AgentExecutor(Protocol):
    async def run_agent_task(
        self, *, run_id: str, agent_id: str, task_id: str, model: str, instructions: str
    ) -> dict[str, Any]: ...


class ModelProvider(Protocol):
    name: str
    label: str
    model_aliases: tuple[str, ...]

    def health(self, *, refresh: bool = False) -> ProviderHealth: ...

    def runtime(self) -> ExecutionRuntime: ...
