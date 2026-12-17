"""Turn a run's permission policy into Claude Code CLI options.

Read-only: built-in tools limited to Read/Grep/Glob/Agent, mode dontAsk (anything not pre-approved is
denied, never prompted). Workspace edit (the default): adds Edit/Write and an explicit Bash allowlist in
acceptEdits mode; destructive commands are denied. Web access adds WebSearch/WebFetch and the Scrapling
scraping tools (a second MCP server, see agent_fleet.scraping).
`--permission-prompts none` makes sure an unattended run never waits for an approval.
Never used: --dangerously-skip-permissions, bypassPermissions.
"""

from ..core.config import Settings
from ..core.enums import PermissionPolicy

MCP_SERVER_NAME = "agent-fleet"
MCP_TOOLS = (
    "register_agent",
    "update_agent_status",
    "create_task",
    "update_task_status",
    "submit_task_result",
    "send_agent_message",
    "append_run_event",
    "get_run_snapshot",
    "get_agent_details",
    "complete_run",
    "fail_run",
    "query_code_graph",
    "define_agent",
    "remove_agent",
    "propose_plan",
)
# Claude Code calls this tool for every permission prompt of a coding build (--permission-prompt-tool).
APPROVAL_TOOL = f"mcp__{MCP_SERVER_NAME}__approve_tool_use"
SCRAPLING_SERVER_NAME = "scrapling"
# The tools of Scrapling's MCP server (scrapling.core.ai.ScraplingMCPServer). Agents use them to read pages
# that WebFetch cannot: JavaScript sites, social media, pages with bot protection.
SCRAPLING_TOOLS = (
    "make_request",
    "browser_fetch_once",
    "open_request_session",
    "session_make_request",
    "browser_open",
    "browser_fetch",
    "browser_extract",
    "browser_actions",
    "browser_evaluate",
    "browser_screenshot",
    "browser_observe",
    "browser_network_requests",
    "browser_network_request",
    "browser_save_state",
    "browser_load_state",
    "list_sessions",
    "close_session",
)
# The Scrapling tools that runs get (the scrapling server hides the others; see scraping/server.py).
RUN_SCRAPLING_TOOLS = ("make_request", "browser_fetch_once")
# Our own tool on the scrapling server (agent_fleet/scraping/download.py). It writes files, so only
# workspace_edit runs get it.
DOWNLOAD_TOOL = "download_file"
READ_TOOLS = ("Read", "Grep", "Glob", "Agent")
WEB_TOOLS = ("WebSearch", "WebFetch")
EDIT_TOOLS = ("Edit", "Write", "Bash")
DENY_ALWAYS_READ_ONLY = ("Bash", "Edit", "Write", "NotebookEdit")
DENY_DESTRUCTIVE = (
    "Bash(rm *)",
    "Bash(rmdir *)",
    "Bash(del *)",
    "Bash(git push *)",
    "Bash(git reset *)",
    "Bash(git clean *)",
    "Bash(git checkout *)",
    "Bash(curl *)",
    "Bash(wget *)",
    "Bash(sudo *)",
    "Bash(chmod *)",
    "Bash(chown *)",
    "Bash(Remove-Item *)",
    "Bash(format *)",
    "Bash(shutdown *)",
    "Bash(git diff --output*)",
    "Bash(git log --output*)",
)


def mcp_tool_rules(*, web: bool = False) -> list[str]:
    rules = [f"mcp__{MCP_SERVER_NAME}__{name}" for name in MCP_TOOLS]
    if web:
        rules += [f"mcp__{SCRAPLING_SERVER_NAME}__{name}" for name in SCRAPLING_TOOLS]
    return rules


def policy_args(policy: PermissionPolicy, settings: Settings, *, web_access: bool | None = None) -> list[str]:
    allow_web = settings.allow_web_tools if web_access is None else web_access
    web = list(WEB_TOOLS) if allow_web else []
    if policy == PermissionPolicy.READ_ONLY:
        tools = [*READ_TOOLS, *web]
        allowed = [*tools, *mcp_tool_rules(web=allow_web)]
        return [
            "--tools",
            ",".join(tools),
            "--permission-mode",
            "dontAsk",
            "--allowedTools",
            ",".join(allowed),
            "--disallowedTools",
            ",".join(DENY_ALWAYS_READ_ONLY),
        ]
    tools = [*READ_TOOLS, *EDIT_TOOLS, *web]
    bash_rules = [f"Bash({pattern})" for pattern in settings.edit_bash_patterns]
    downloads = [f"mcp__{SCRAPLING_SERVER_NAME}__{DOWNLOAD_TOOL}"] if allow_web else []
    allowed = [*READ_TOOLS, "Edit", "Write", *web, *bash_rules, *mcp_tool_rules(web=allow_web), *downloads]
    return [
        "--tools",
        ",".join(tools),
        "--permission-mode",
        "acceptEdits",
        "--allowedTools",
        ",".join(allowed),
        "--disallowedTools",
        ",".join(DENY_DESTRUCTIVE),
    ]


# Local coding build: commands that are refused before they reach Agent Fleet's approval tool.
CODING_DENY = (
    "Bash(git push*)",
    "Bash(git reset --hard*)",
    "Bash(git clean*)",
    "Bash(sudo *)",
    "Bash(chmod *)",
    "Bash(chown *)",
    "Bash(format *)",
    "Bash(shutdown *)",
    "Bash(git diff --output*)",
    "Bash(git log --output*)",
)


def coding_build_args(
    settings: Settings, *, web_access: bool, skills: bool, tools: list[str] | None = None
) -> list[str]:
    """The build phase of a local coding run.

    Edits inside the project are accepted (acceptEdits). Bash is NOT pre-approved: every command that
    Claude Code itself does not consider read-only goes to Agent Fleet's approve_tool_use tool, which
    allows it, asks the user in the dashboard, or denies it (runner/commands.py). Never bypassPermissions.
    tools: a planned agent's own built-in tools. They never widen the build's tools and never include Agent.
    """
    web = list(WEB_TOOLS) if web_access else []
    extra = ["Skill"] if skills else []
    names = [*READ_TOOLS, *EDIT_TOOLS, *web, *extra]
    if tools is not None:
        names = [t for t in names if t in tools and t != "Agent"]
    downloads = [f"mcp__{SCRAPLING_SERVER_NAME}__{DOWNLOAD_TOOL}"] if web_access else []
    allowed = [t for t in names if t != "Bash"] + [*mcp_tool_rules(web=web_access), *downloads]
    return [
        "--tools",
        ",".join(names),
        "--permission-mode",
        "acceptEdits",
        "--allowedTools",
        ",".join(allowed),
        "--disallowedTools",
        ",".join(CODING_DENY),
        "--permission-prompts",
        "host",
        "--permission-prompt-tool",
        APPROVAL_TOOL,
    ]
