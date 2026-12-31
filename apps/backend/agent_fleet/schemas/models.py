"""Pydantic response and request schemas for the REST API (and reused by the MCP tools)."""

from datetime import datetime
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field

from ..core.enums import (
    AgentStatus,
    ApprovalStatus,
    EventSource,
    ExecutionMode,
    MessageType,
    PermissionPolicy,
    ProviderConnectionStatus,
    ProviderName,
    RunnerStatus,
    RunSource,
    RunStatus,
    TaskPriority,
    TaskStatus,
)

T = TypeVar("T")


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


class ErrorBody(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorResponse(BaseModel):
    error: ErrorBody


# ---------- runs ----------
class RunCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    task_description: str = Field(min_length=1, max_length=20_000)
    execution_provider: ProviderName = ProviderName.CLAUDE_CODE_LOCAL
    workspace_path: str | None = Field(default=None, max_length=1_000)
    orchestrator_model: str | None = Field(
        default=None,
        max_length=64,
        description="opus, sonnet or haiku; for a quick run on another tool, a model of that tool. "
        "Default: AGENT_FLEET_DEFAULT_ORCHESTRATOR_MODEL",
    )
    account_id: str | None = Field(
        default=None, max_length=36, description="The account of the planner or of the quick run. Default: its role"
    )
    coding_mode: bool = Field(
        default=False,
        description="Local coding mode: plan, your approval, then build. Needs AGENT_FLEET_LOCAL_CODING=true",
    )
    coding_size: Literal["auto", "quick", "plan"] = Field(
        default="auto",
        description="Coding runs: quick = one Sonnet agent, no planning step; plan = Opus plans agents first; "
        "auto = Agent Fleet picks one from the task",
    )
    permission_policy: PermissionPolicy | None = Field(
        default=None, description="Default: AGENT_FLEET_DEFAULT_PERMISSION_POLICY (workspace_edit)"
    )
    max_concurrent_agents: int | None = Field(
        default=None, ge=1, le=20, description="Default: AGENT_FLEET_MAX_CONCURRENT_AGENTS"
    )
    usage_limit_pct: int | None = Field(
        default=None,
        ge=1,
        le=100,
        description="Stop the run at this percent of the 5-hour Claude limit. None: no limit",
    )
    token_budget: int | None = Field(
        default=None,
        ge=1_000,
        le=100_000_000,
        description="Stop the run when its agents used this many tokens (input incl. cache + output). None: no budget",
    )
    confirm_workspace_edit: bool = Field(
        default=False, description="Needed for workspace_edit only when workspace_path names your own folder"
    )
    web_access: bool | None = Field(
        default=None,
        description="Allow WebSearch, WebFetch and the Scrapling scraping tools. Default: AGENT_FLEET_ALLOW_WEB_TOOLS",
    )


class RunFileRead(BaseModel):
    path: str = Field(description="Path relative to the run's working folder")
    size: int
    modified_at: datetime


class RunLocationRead(BaseModel):
    folder: str = Field(description="The run's working folder (absolute path)")
    own_folder: bool = Field(description="True when Agent Fleet made the folder for this run")
    git_branch: str | None = None
    briefs_folder: str | None = Field(default=None, description="Folder of the agent briefs (coding runs)")


class RunOpenFolder(BaseModel):
    target: Literal["folder", "briefs"] = "folder"


class RunContinue(BaseModel):
    message: str = Field(min_length=1, max_length=20_000, description="The user's follow-up message")
    web_access: bool | None = Field(default=None, description="Default: the value of the earlier run")


class RunRetry(BaseModel):
    task_id: str | None = Field(default=None, description="Retry only this task. Omit to retry the whole run.")
    web_access: bool | None = Field(default=None, description="Default: the value of the original run")
    remove_usage_limit: bool = Field(
        default=False, description="Retry without the original run's usage limit and token budget"
    )


class RunRead(ORM):
    id: str
    workspace_id: str
    title: str
    task_description: str
    source: RunSource
    execution_mode: ExecutionMode
    provider: ProviderName
    root_agent_id: str | None
    status: RunStatus
    workspace_path: str | None
    permission_policy: PermissionPolicy
    orchestrator_model: str
    account_id: str | None = None
    max_concurrent_agents: int
    web_access: bool
    retry_of_run_id: str | None
    continued_from_run_id: str | None = None
    usage_limit_pct: int | None = None
    token_budget: int | None = None
    tokens_used: int = 0
    coding_mode: bool = False
    phase: str | None = None
    quick_run: bool = Field(default=False, description="Coding run without a planning step (one agent)")
    git_branch: str | None = None
    paused_seconds: int = 0
    session_id: str | None
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    final_summary: str | None
    error_message: str | None
    attempt_count: int
    cancel_requested: bool
    usage_json: dict[str, Any] | None
    event_count: int


class RunListItem(RunRead):
    agent_count: int = 0
    task_count: int = 0
    message_count: int = 0


# ---------- agents ----------
class AgentRead(ORM):
    id: str
    run_id: str
    name: str
    role: str
    model_alias: str
    provider: str
    account_label: str | None = None
    parent_agent_id: str | None
    status: AgentStatus
    current_task_id: str | None
    external_ref: str | None
    input_tokens: int | None
    output_tokens: int | None
    tool_call_count: int
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime


class AgentUpdate(BaseModel):
    status: AgentStatus


# ---------- tasks ----------
class TaskRead(ORM):
    id: str
    run_id: str
    title: str
    description: str
    assigned_agent_id: str | None
    created_by_agent_id: str | None
    parent_task_id: str | None
    priority: TaskPriority
    status: TaskStatus
    progress_percentage: int | None
    result_summary: str | None
    result_payload: dict[str, Any] | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class TaskUpdate(BaseModel):
    status: TaskStatus | None = None
    progress_percentage: int | None = Field(default=None, ge=0, le=100)


# ---------- messages and events ----------
class MessageRead(ORM):
    id: str
    run_id: str
    sender_agent_id: str | None
    receiver_agent_id: str | None
    task_id: str | None
    message_type: MessageType
    content: str
    metadata_json: dict[str, Any] | None
    timestamp: datetime


class EventRead(ORM):
    id: str
    run_id: str
    sequence_number: int
    event_type: str
    agent_id: str | None
    parent_agent_id: str | None
    task_id: str | None
    timestamp: datetime
    message: str
    payload: dict[str, Any] | None = None
    source: EventSource


class ApprovalRead(ORM):
    id: str
    run_id: str
    requested_by_agent_id: str | None
    action_type: str
    description: str
    status: ApprovalStatus
    created_at: datetime
    resolved_at: datetime | None
    tool_name: str | None = None
    tool_input_json: dict[str, Any] | None = None
    agent_name: str | None = None
    reason: str | None = None
    expires_at: datetime | None = None
    decision_note: str | None = None


class ApprovalDecision(BaseModel):
    note: str | None = Field(default=None, max_length=2_000, description="Optional note for the agent")


class PlanRevise(BaseModel):
    message: str = Field(min_length=1, max_length=5_000, description="What the orchestrator must change")


class AgentSpecRead(ORM):
    id: str
    run_id: str
    name: str
    base_role: str
    model: str
    description: str
    tools: list[str] | None
    skills: list[str]
    owned_files: list[str]
    created_at: datetime
    brief_markdown: str = ""


class PlanRead(BaseModel):
    run_id: str
    phase: str | None
    status: RunStatus
    summary: str | None
    steps: list[str]
    revisions: list[dict[str, Any]]
    assumptions: list[str] = []
    questions: list[str] = []
    # The build order: stages run one after another, the agents of one stage at the same time.
    stages: list[list[str]] = []
    review: bool = True
    # True: the task and the diff also go to a ChatGPT model (OpenAI) for a blind review.
    second_opinion: bool = False
    second_opinion_model: str = ""  # the user's choice, or the suggested model before approval
    second_opinion_models: list[str] = []  # the choices while the plan waits for review
    second_opinion_problem: str | None = None  # why ChatGPT cannot review now
    # {agent name: {"account_id", "model", "label", "engine"}}: who does which job.
    routing: dict[str, dict[str, Any]] = {}
    agents: list[AgentSpecRead]
    git_branch: str | None


class AgentRoute(BaseModel):
    account_id: str = Field(max_length=36)
    model: str = Field(default="", max_length=120)


class AccountSwitch(BaseModel):
    account_id: str = Field(max_length=36)
    model: str = Field(default="", max_length=120)


class PlanApprove(BaseModel):
    # A ChatGPT model for the blind review, "off" to skip it, or empty for the suggested model.
    second_opinion_model: str = Field(default="", max_length=64)
    # The agents whose account or model the user changed: {agent name: {"account_id", "model"}}.
    routing: dict[str, AgentRoute] = Field(default_factory=dict, max_length=40)


class FolderCheckRequest(BaseModel):
    path: str = Field(max_length=1_000)


class FolderCheckRead(BaseModel):
    ok: bool
    path: str
    reason: str
    is_git: bool
    branch: str | None
    has_uncommitted_changes: bool


class AppConfigRead(BaseModel):
    local_coding: bool
    default_orchestrator_model: str
    max_concurrent_agents: int
    run_timeout_seconds: int
    approval_timeout_seconds: int
    allowed_skills: list[str]


class HierarchyNode(BaseModel):
    agent_id: str
    name: str
    children: list["HierarchyNode"] = Field(default_factory=list)


class RunSnapshot(BaseModel):
    run: RunRead
    agents: list[AgentRead]
    hierarchy: list[HierarchyNode]
    tasks: list[TaskRead]
    recent_messages: list[MessageRead]
    event_counts: dict[str, int]
    total_events: int
    agent_status_counts: dict[str, int]
    task_status_counts: dict[str, int]


class AgentDetails(BaseModel):
    agent: AgentRead
    parent: AgentRead | None
    current_task: TaskRead | None
    children: list[AgentRead]
    recent_messages: list[MessageRead]
    tool_events: list[EventRead]
    tasks: list[TaskRead]


# ---------- system ----------
class ProviderStatus(BaseModel):
    provider: str
    label: str
    status: ProviderConnectionStatus
    message: str
    local_mode_supported: bool
    details: dict[str, Any] = Field(default_factory=dict)


class RunnerRead(ORM):
    id: str
    name: str
    runtime_type: str
    status: RunnerStatus
    last_seen_at: datetime | None
    details_json: dict[str, Any] | None
    online: bool = False


class RunnerStatusResponse(BaseModel):
    runners: list[RunnerRead]
    any_online: bool
    queued_runs: int
    active_runs: int


class IntegrationStatus(BaseModel):
    name: str
    status: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class SystemStatus(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    mode: Literal["local"]
    database: str
    providers: list[ProviderStatus]
    runner: RunnerStatusResponse
    integrations: list[IntegrationStatus]


class Overview(BaseModel):
    total_runs: int
    active_runs: int
    total_agents: int
    running_agents: int
    total_tasks: int
    total_messages: int
    total_events: int
    runs_by_status: dict[str, int]
    latest_run_id: str | None
