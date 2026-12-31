"""Application settings. All values come from environment variables with the AGENT_FLEET_ prefix."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from .enums import PermissionPolicy

# apps/backend/agent_fleet/core/config.py -> repository root is four levels up.
REPO_ROOT = Path(__file__).resolve().parents[4]
BACKEND_ROOT = REPO_ROOT / "apps" / "backend"
DATA_DIR = REPO_ROOT / "data"
# Agent Fleet's own skills (for example the website design pack). Always allowed in coding runs.
BUILTIN_SKILLS_DIR = REPO_ROOT / "skills"


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.replace(";", ",").split(",") if item.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AGENT_FLEET_", env_file=REPO_ROOT / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    # Persistence. data_dir holds per-run files (MCP config, agent definitions) and default workspaces.
    data_dir: Path = DATA_DIR
    database_url: str = f"sqlite:///{(DATA_DIR / 'agent_fleet.sqlite3').as_posix()}"
    sqlite_busy_timeout_ms: int = 15_000

    # REST API
    api_host: str = "127.0.0.1"
    api_port: int = 8420
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    log_level: str = "INFO"

    # Local runner
    runner_name: str = "local-runner"
    runner_poll_seconds: float = 2.0
    runner_lease_seconds: int = 90
    runner_max_concurrent_runs: int = Field(default=1, ge=1, le=8)
    # Local coding runs can take hours. Time spent waiting for the user's approval does not count.
    run_timeout_seconds: int = Field(default=10_800, ge=30)
    run_max_attempts: int = Field(default=2, ge=1, le=5)
    max_concurrent_agents: int = Field(default=6, ge=1, le=20)

    # Claude Code runtime
    claude_path: str | None = None
    claude_detect_timeout_seconds: float = 20.0
    allowed_workspace_roots: str = ""
    # Web access (WebSearch, WebFetch and the Scrapling scraping tools) is on unless a run turns it off.
    allow_web_tools: bool = True
    # Policy for runs that do not choose one. workspace_edit lets agents create files (datasets, code,
    # documents). Without a workspace_path a run edits only its own folder in data/workspaces.
    default_permission_policy: PermissionPolicy = PermissionPolicy.WORKSPACE_EDIT
    # Size limit of the download_file tool (runs with web access and file edits). Larger files: link only.
    download_max_mb: int = Field(default=1024, ge=1, le=100_000)
    # Test runners (pytest, npm test) execute project code; add them only for trusted workspaces.
    edit_bash_allowlist: str = "git status,git diff *,git log *"
    keep_api_key_env: bool = False

    # Orchestrator model for runs that do not choose one (opus, sonnet or haiku). Subagents never use opus.
    default_orchestrator_model: str = "sonnet"

    # Local coding mode (off by default). On: runs may work in any folder that passes the folder check,
    # coding runs plan first (the user approves the plan) and then build, shell commands are checked one by
    # one, and commands that need the user ask in the dashboard (see runner/commands.py).
    local_coding: bool = False
    # How long a command approval waits for the user. Then it is denied.
    approval_timeout_seconds: int = Field(default=3600, ge=10, le=86_400)
    # Skills that the orchestrator may give to agents in coding runs (names of skill folders), and the
    # folders to find them in. Each run gets copies, so agents cannot change the originals.
    allowed_skills: str = ""
    skill_dirs: str = "~/.claude/skills"
    # Size limit for one copied skill folder.
    skill_max_mb: int = Field(default=20, ge=1, le=500)

    # Second opinion from a ChatGPT model through the user's Codex login (see providers/codex_cli.py).
    # On (default): planned coding runs also send the task and the diff to OpenAI for a blind review. The user
    # picks the model, or skips the review, when they approve the plan. Without a signed-in Codex nothing is sent.
    # The second-opinion MCP server does not need this switch.
    second_opinion: bool = True
    codex_path: str | None = None
    # Empty: the newest coding model that Codex lists for the account.
    second_opinion_model: str = ""
    second_opinion_effort: str = "medium"
    second_opinion_timeout_seconds: int = Field(default=600, ge=30, le=3600)

    # Other tools (see engines/). Empty: Agent Fleet looks in the usual places.
    antigravity_path: str | None = None
    deepseek_harness_dir: str | None = None
    # How many chat answers may run at the same time.
    max_concurrent_chats: int = Field(default=4, ge=1, le=16)

    # Commercial use of the local Claude Code connector stays off until provider terms are reviewed.
    commercial_mode: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return _split(self.cors_origins)

    @property
    def workspace_roots(self) -> list[Path]:
        roots = [Path(p).expanduser().resolve() for p in _split(self.allowed_workspace_roots)]
        return [self.data_dir / "workspaces", *roots]

    @property
    def builtin_skill_names(self) -> list[str]:
        if not BUILTIN_SKILLS_DIR.is_dir():
            return []
        return sorted(p.name for p in BUILTIN_SKILLS_DIR.iterdir() if (p / "SKILL.md").is_file())

    @property
    def allowed_skill_names(self) -> list[str]:
        """Agent Fleet's own skills first, then the user's list (AGENT_FLEET_ALLOWED_SKILLS)."""
        builtin = self.builtin_skill_names
        return builtin + [name for name in _split(self.allowed_skills) if name not in builtin]

    @property
    def skill_search_dirs(self) -> list[Path]:
        return [BUILTIN_SKILLS_DIR, *(Path(p).expanduser() for p in _split(self.skill_dirs))]

    @property
    def edit_bash_patterns(self) -> list[str]:
        return _split(self.edit_bash_allowlist)

    @property
    def api_base_url(self) -> str:
        return f"http://{self.api_host}:{self.api_port}"

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
